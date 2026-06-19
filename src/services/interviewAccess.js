'use strict';

const INTERVIEW_ENABLED_ROLES = new Set(['admin', 'recruiter_lead', 'recruiter', 'interviewer']);

function defaultCanInterview(role) {
  return INTERVIEW_ENABLED_ROLES.has(String(role || '').trim());
}

function canUserInterview(user) {
  if (!user) return false;
  if (typeof user.can_interview === 'boolean') return user.can_interview;
  return defaultCanInterview(user.role);
}

module.exports = {
  canUserInterview,
  defaultCanInterview,
  INTERVIEW_ENABLED_ROLES,
};
