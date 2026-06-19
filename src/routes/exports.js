'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { addJob } = require('../jobs/queue');
const { generateExportFile, generateCallLogExportFile } = require('../services/exportService');

const EXPORT_THRESHOLD = 1000;

const router = Router();

function canViewAllExports(user) {
  return ['admin', 'recruiter_lead'].includes(user?.role);
}

function applyExportVisibility(query, reqUser, scope = 'mine') {
  const wantsAll = scope === 'all' && canViewAllExports(reqUser);
  if (!wantsAll) {
    query = query.eq('requested_by', reqUser.id);
  }
  return { query, effectiveScope: wantsAll ? 'all' : 'mine' };
}

function applyExportFilters(query, filters = {}) {
  const { exportType, status } = filters;
  if (exportType) query = query.eq('export_type', exportType);
  if (status) query = query.eq('status', status);
  return query;
}

async function createExportRecord({ requestedBy, exportType, filters, format }) {
  const { data: exportRecord, error } = await supabase
    .from('exports')
    .insert({
      requested_by: requestedBy,
      status: 'processing',
      export_type: exportType,
      filters,
      format,
    })
    .select()
    .single();

  if (error) throw new Error('Failed to create export record');
  return exportRecord;
}

async function loadExportById(id) {
  const { data, error } = await supabase
    .from('exports')
    .select('id, requested_by, status, export_type, format, filters, download_url, row_count, created_at, completed_at')
    .eq('id', id)
    .maybeSingle();

  if (error) throw new Error('Failed to load export');
  return data;
}

async function decorateExports(rows) {
  const exportsList = rows || [];
  const requesterIds = Array.from(new Set(exportsList.map((row) => row.requested_by).filter(Boolean)));
  let usersById = {};

  if (requesterIds.length) {
    const { data: users } = await supabase
      .from('users')
      .select('id, name, email')
      .in('id', requesterIds);

    usersById = Object.fromEntries((users || []).map((user) => [user.id, user]));
  }

  return exportsList.map((row) => ({
    ...row,
    requested_by_user: row.requested_by ? usersById[row.requested_by] || null : null,
  }));
}

async function computeExportStats(reqUser, scope, filters = {}) {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  let totalQuery = supabase.from('exports').select('id', { count: 'exact', head: true });
  let processingQuery = supabase.from('exports').select('id', { count: 'exact', head: true }).eq('status', 'processing');
  let failedQuery = supabase.from('exports').select('id', { count: 'exact', head: true }).eq('status', 'failed');
  let completedTodayQuery = supabase
    .from('exports')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'done')
    .gte('completed_at', todayStart.toISOString());

  totalQuery = applyExportFilters(applyExportVisibility(totalQuery, reqUser, scope).query, filters);
  processingQuery = applyExportFilters(applyExportVisibility(processingQuery, reqUser, scope).query, filters);
  failedQuery = applyExportFilters(applyExportVisibility(failedQuery, reqUser, scope).query, filters);
  completedTodayQuery = applyExportFilters(applyExportVisibility(completedTodayQuery, reqUser, scope).query, filters);

  const [totalResult, processingResult, failedResult, completedTodayResult] = await Promise.all([
    totalQuery,
    processingQuery,
    failedQuery,
    completedTodayQuery,
  ]);

  return {
    total: totalResult.count || 0,
    processing: processingResult.count || 0,
    failed: failedResult.count || 0,
    completed_today: completedTodayResult.count || 0,
  };
}

// GET /export
router.get('/', async (req, res) => {
  const {
    scope = 'mine',
    export_type: exportType = '',
    status = '',
    page = 1,
    limit = 20,
  } = req.query;

  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
  const offset = (safePage - 1) * safeLimit;

  const filterState = {
    exportType: exportType || null,
    status: status || null,
  };

  let listQuery = supabase
    .from('exports')
    .select('id, requested_by, status, export_type, format, filters, download_url, row_count, created_at, completed_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + safeLimit - 1);

  const { query: visibleQuery, effectiveScope } = applyExportVisibility(listQuery, req.user, scope);
  listQuery = applyExportFilters(visibleQuery, filterState);

  const { data, error, count } = await listQuery;
  if (error) return res.status(500).json({ error: 'Failed to fetch exports' });

  const [items, stats] = await Promise.all([
    decorateExports(data || []),
    computeExportStats(req.user, effectiveScope, filterState),
  ]);

  res.json({
    data: items,
    total: count || 0,
    page: safePage,
    limit: safeLimit,
    scope: effectiveScope,
    stats,
  });
});

// GET /export/applications
router.get('/applications', async (req, res) => {
  const { format = 'csv', fields, ...filters } = req.query;

  if (!['csv', 'xlsx'].includes(format)) {
    return res.status(400).json({ error: 'format must be csv or xlsx' });
  }

  let countQuery = supabase
    .from('applications')
    .select('id', { count: 'exact', head: true });

  if (filters.job_opening_id) countQuery = countQuery.eq('job_opening_id', filters.job_opening_id);
  if (filters.current_stage) countQuery = countQuery.eq('current_stage', filters.current_stage);

  const { count } = await countQuery;

  if (count > EXPORT_THRESHOLD) {
    let exportRecord;
    try {
      exportRecord = await createExportRecord({
        requestedBy: req.user.id,
        exportType: 'applications',
        filters,
        format,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }

    const job = await addJob('generate-export', {
      exportId: exportRecord.id,
      filters,
      format,
      fields: fields || null,
      requestedBy: req.user.id,
    });

    if (!job) {
      await generateExportFile({
        exportId: exportRecord.id,
        filters,
        format,
        fields: fields || null,
        requestedBy: req.user.id,
      });

      const done = await loadExportById(exportRecord.id);
      return res.json({ export_id: exportRecord.id, status: 'done', download_url: done.download_url, row_count: done.row_count });
    }

    return res.status(202).json({ export_id: exportRecord.id, status: 'processing' });
  }

  let exportRecord;
  try {
    exportRecord = await createExportRecord({
      requestedBy: req.user.id,
      exportType: 'applications',
      filters,
      format,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  await generateExportFile({
    exportId: exportRecord.id,
    filters,
    format,
    fields: fields || null,
    requestedBy: req.user.id,
  });

  const done = await loadExportById(exportRecord.id);
  res.json({ export_id: exportRecord.id, status: 'done', download_url: done.download_url, row_count: done.row_count });
});

// GET /export/call-logs
router.get('/call-logs', async (req, res) => {
  const { job_opening_id, vendor, outcome, from, to, format = 'csv' } = req.query;

  if (!['csv', 'xlsx'].includes(format)) {
    return res.status(400).json({ error: 'format must be csv or xlsx' });
  }

  const filters = { job_opening_id, vendor, outcome, from, to };

  let exportRecord;
  try {
    exportRecord = await createExportRecord({
      requestedBy: req.user.id,
      exportType: 'call_logs',
      filters,
      format,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  await generateCallLogExportFile({
    exportId: exportRecord.id,
    filters,
    format,
    requestedBy: req.user.id,
  });

  const done = await loadExportById(exportRecord.id);
  res.json({ export_id: exportRecord.id, status: 'done', download_url: done.download_url, row_count: done.row_count });
});

// GET /export/:export_id/status
router.get('/:export_id/status', async (req, res) => {
  let data;
  try {
    data = await loadExportById(req.params.export_id);
  } catch {
    return res.status(500).json({ error: 'Failed to load export' });
  }

  if (!data) return res.status(404).json({ error: 'Export not found' });
  if (data.requested_by !== req.user.id && !canViewAllExports(req.user)) {
    return res.status(403).json({ error: 'You do not have access to this export' });
  }

  res.json({
    status: data.status,
    download_url: data.download_url,
    row_count: data.row_count,
    export_type: data.export_type,
    format: data.format,
  });
});

module.exports = router;
