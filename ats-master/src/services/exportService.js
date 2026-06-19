'use strict';

const ExcelJS = require('exceljs');
const supabase = require('../config/supabase');
const { applyApplicationFilters } = require('./applicationQuery');

function buildApplicationsQuery(filters) {
  let query = supabase
    .from('applications')
    .select('*, candidates!inner(full_name, email, phone, source, uploaded_at_effective), job_openings(title, department)')
    .order('created_at', { ascending: false });

  return applyApplicationFilters(query, filters, { forceExcludeArchived: true });
}

function flattenRow(row, requestedFields) {
  const flat = {
    id: row.id,
    candidate_name: row.candidates?.full_name,
    candidate_email: row.candidates?.email,
    candidate_phone: row.candidates?.phone,
    source: row.candidates?.source,
    job_title: row.job_openings?.title,
    department: row.job_openings?.department,
    current_stage: row.current_stage,
    screening_result: row.screening_result,
    ai_call_attempts: row.ai_call_attempts,
    created_at: row.created_at,
    stage_updated_at: row.stage_updated_at,
    overall_feedback: row.overall_feedback,
  };

  const aiFields = row.aggregated_ai_fields || {};
  if (requestedFields?.length) {
    for (const f of requestedFields) {
      if (f in aiFields) flat[f] = aiFields[f];
    }
  } else {
    for (const [k, v] of Object.entries(aiFields)) {
      flat[`ai_${k}`] = v;
    }
  }

  return flat;
}

function buildBuffer(flatRows, format, sheetName) {
  let buffer;
  let contentType;
  let ext;

  if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(sheetName);
    if (flatRows.length) {
      sheet.columns = Object.keys(flatRows[0]).map((k) => ({ header: k, key: k }));
      for (const row of flatRows) sheet.addRow(row);
    }
    return workbook.xlsx.writeBuffer().then((workbookBuffer) => ({
      buffer: workbookBuffer,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ext: 'xlsx',
    }));
  }

  const csvStr = flatRows.length
    ? [Object.keys(flatRows[0]).join(','), ...flatRows.map((r) => Object.values(r).map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n')
    : '';
  buffer = Buffer.from(csvStr, 'utf-8');
  contentType = 'text/csv';
  ext = 'csv';

  return Promise.resolve({ buffer, contentType, ext });
}

async function uploadExportBuffer({ exportId, buffer, contentType, ext, requestedBy }) {
  const fileName = `${exportId}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from('exports')
    .upload(fileName, buffer, { contentType, upsert: true });

  if (uploadError) throw uploadError;

  const { data: { signedUrl } } = await supabase.storage
    .from('exports')
    .createSignedUrl(fileName, 7 * 24 * 60 * 60); // 7 days

  await supabase
    .from('exports')
    .update({ status: 'done', download_url: signedUrl, completed_at: new Date().toISOString() })
    .eq('id', exportId);

  console.log(`[export] Export ${exportId} ready for user ${requestedBy}: ${signedUrl}`);
}

async function generateExportFile({ exportId, filters, format, fields, requestedBy }) {
  const { data: rows, error } = await buildApplicationsQuery(filters);
  if (error) throw error;

  const requestedFields = fields ? fields.split(',').map((f) => f.trim()) : null;
  const flatRows = rows.map((r) => flattenRow(r, requestedFields));
  const exportFile = await buildBuffer(flatRows, format, 'Applications');
  await supabase
    .from('exports')
    .update({ row_count: flatRows.length })
    .eq('id', exportId);
  await uploadExportBuffer({ exportId, requestedBy, ...exportFile });
}

function flattenCallLogRow(row) {
  return {
    id: row.id,
    application_id: row.application_id,
    candidate_name: row.applications?.candidates?.full_name || '',
    candidate_email: row.applications?.candidates?.email || '',
    candidate_phone: row.applications?.candidates?.phone || '',
    job_title: row.applications?.job_openings?.title || '',
    vendor: row.vendor || '',
    call_type: row.call_type || '',
    outcome: row.outcome || '',
    called_at: row.called_at || '',
    duration_seconds: row.duration_seconds || '',
    recording_url: row.parsed_fields?.recordingUrl || '',
    summary: row.summary || '',
  };
}

async function generateCallLogExportFile({ exportId, filters, format, requestedBy }) {
  const { job_opening_id, vendor, outcome, from, to } = filters || {};

  let query = supabase
    .from('call_logs')
    .select('*, applications!inner(job_opening_id, job_openings(title), candidates(full_name, email, phone))')
    .order('called_at', { ascending: false });

  if (job_opening_id) query = query.eq('applications.job_opening_id', job_opening_id);
  if (vendor) query = query.eq('vendor', vendor);
  if (outcome) query = query.eq('outcome', outcome);
  if (from) query = query.gte('called_at', from);
  if (to) query = query.lte('called_at', to);

  const { data: rows, error } = await query;
  if (error) throw error;

  const flatRows = (rows || []).map(flattenCallLogRow);
  const exportFile = await buildBuffer(flatRows, format, 'Call Logs');
  await supabase
    .from('exports')
    .update({ row_count: flatRows.length })
    .eq('id', exportId);
  await uploadExportBuffer({ exportId, requestedBy, ...exportFile });
}

module.exports = { generateExportFile, generateCallLogExportFile };
