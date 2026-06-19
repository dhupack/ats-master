'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { issueAuthToken } = require('../services/authTokens');
const {
  buildGoogleAuthUrl,
  exchangeCodeForTokens,
  fetchGoogleIdentity,
  getAppBaseUrl,
  parseState,
} = require('../services/googleOAuth');
const { defaultCanInterview } = require('../services/interviewAccess');

const router = Router();

function frontendLoginUrl(params = {}) {
  const query = new URLSearchParams(params);
  return `${getAppBaseUrl()}/login${query.toString() ? `?${query.toString()}` : ''}`;
}

function issueSessionPayload(user) {
  const token = issueAuthToken(user);
  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      can_interview: user.can_interview,
      created_at: user.created_at,
      avatar_url: user.avatar_url || null,
      google_hosted_domain: user.google_hosted_domain || null,
      last_login_at: user.last_login_at || null,
    },
  };
}

router.post('/signup', async (req, res) => {
  res.status(410).json({
    error: 'Password sign-up is no longer supported. Use Google Workspace sign-in instead.',
  });
});

router.post('/login', async (req, res) => {
  res.status(410).json({
    error: 'Password sign-in is no longer supported. Continue with Google Workspace.',
  });
});

router.get('/google/start', async (req, res) => {
  try {
    const redirect = req.query.redirect || '/';
    const loginHint = String(req.query.login_hint || '').trim().toLowerCase();
    const url = buildGoogleAuthUrl({
      mode: 'auth',
      statePayload: { redirect },
      scopes: ['openid', 'email', 'profile'],
      redirectPath: '/v1/auth/google/callback',
      loginHint,
    });
    res.redirect(url);
  } catch (error) {
    res.redirect(frontendLoginUrl({ error: error.message }));
  }
});

router.get('/google/callback', async (req, res) => {
  try {
    const state = parseState(req.query.state);
    const tokens = await exchangeCodeForTokens({
      code: req.query.code,
      redirectPath: '/v1/auth/google/callback',
    });
    const identity = await fetchGoogleIdentity(tokens.id_token);

    let { data: user, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('google_sub', identity.googleSub)
      .maybeSingle();

    if (userError) throw userError;

    if (!user) {
      const existingByEmail = await supabase
        .from('users')
        .select('*')
        .eq('email', identity.email)
        .maybeSingle();
      if (existingByEmail.error) throw existingByEmail.error;
      user = existingByEmail.data || null;
    }

    if (!user) {
      const created = await supabase
        .from('users')
        .insert({
          name: identity.name,
          email: identity.email,
          role: 'recruiter',
          status: 'pending',
          can_interview: true,
          google_sub: identity.googleSub,
          google_hosted_domain: identity.hostedDomain,
          avatar_url: identity.avatarUrl,
          last_login_at: new Date().toISOString(),
        })
        .select('*')
        .single();
      if (created.error) throw created.error;
      user = created.data;
    } else {
      const updated = await supabase
        .from('users')
        .update({
          name: user.name || identity.name,
          email: identity.email,
          google_sub: identity.googleSub,
          google_hosted_domain: identity.hostedDomain,
          avatar_url: identity.avatarUrl,
          last_login_at: new Date().toISOString(),
          can_interview: typeof user.can_interview === 'boolean' ? user.can_interview : defaultCanInterview(user.role),
        })
        .eq('id', user.id)
        .select('*')
        .single();
      if (updated.error) throw updated.error;
      user = updated.data;
    }

    const session = issueSessionPayload(user);
    const params = {
      token: session.token,
      redirect: state.redirect || '/',
      status: user.status,
    };
    if (user.status !== 'active') {
      params.message = 'Your Google Workspace account is pending approval.';
    }
    res.redirect(frontendLoginUrl(params));
  } catch (error) {
    res.redirect(frontendLoginUrl({ error: error.message || 'Google sign-in failed' }));
  }
});

/**
 * GET /v1/auth/me
 * Returns the current authenticated user.
 */
router.get('/me', requireAuth, (req, res) => {
  res.json(req.user);
});

router.post('/logout', (_req, res) => {
  res.json({ success: true });
});

module.exports = router;
