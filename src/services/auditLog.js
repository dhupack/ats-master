'use strict';

const supabase = require('../config/supabase');

async function logAuditEvent({
  entityType,
  entityId,
  actionType,
  summary,
  metadata = {},
  actorId = null,
}) {
  if (!entityType || !entityId || !actionType || !summary) return null;

  const { data, error } = await supabase
    .from('audit_logs')
    .insert({
      entity_type: entityType,
      entity_id: entityId,
      action_type: actionType,
      summary,
      metadata,
      created_by: actorId,
    })
    .select('*')
    .maybeSingle();

  if (error) {
    console.warn(`[audit] Failed to log ${actionType} on ${entityType}:${entityId}: ${error.message}`);
    return null;
  }

  return data;
}

async function decorateAuditLogs(rows) {
  const items = rows || [];
  const actorIds = Array.from(new Set(items.map((row) => row.created_by).filter(Boolean)));
  let usersById = {};

  if (actorIds.length) {
    const { data: users, error } = await supabase
      .from('users')
      .select('id, name, email, role')
      .in('id', actorIds);

    if (!error) {
      usersById = Object.fromEntries((users || []).map((user) => [user.id, user]));
    }
  }

  return items.map((row) => ({
    ...row,
    actor: row.created_by ? usersById[row.created_by] || null : null,
  }));
}

async function listAuditLogsForEntity(entityType, entityId, limit = 50) {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .eq('entity_type', entityType)
    .eq('entity_id', entityId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    console.warn(`[audit] Failed to load audit logs for ${entityType}:${entityId}: ${error.message}`);
    return [];
  }
  return decorateAuditLogs(data || []);
}

module.exports = {
  decorateAuditLogs,
  listAuditLogsForEntity,
  logAuditEvent,
};
