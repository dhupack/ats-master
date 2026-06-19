'use strict';

// Role hierarchy and feature access map
const ROLES = ['admin', 'recruiter_lead', 'recruiter', 'interviewer', 'ai_specialist'];

/**
 * Returns middleware that allows only users whose role is in the given list.
 * Usage: router.get('/path', requireRole('admin', 'hr_head'), handler)
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthenticated' });
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions' });
    }
    next();
  };
}

module.exports = { requireRole, ROLES };
