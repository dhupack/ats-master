'use strict';

const jwt = require('jsonwebtoken');
const supabase = require('../config/supabase');

async function requireAuth(req, res, next) {
  const header = req.headers['authorization'];
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }

  const token = header.slice(7);
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  const { data: user } = await supabase
    .from('users')
    .select('id, name, email, role, status, can_interview, created_at, avatar_url, google_hosted_domain, last_login_at')
    .eq('id', payload.sub)
    .maybeSingle();

  if (!user) return res.status(401).json({ error: 'User not found' });

  if (user.status === 'pending') {
    return res.status(403).json({ error: 'Your account is awaiting approval.' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Your account has been suspended.' });
  }

  req.user = user;
  next();
}

module.exports = { requireAuth };
