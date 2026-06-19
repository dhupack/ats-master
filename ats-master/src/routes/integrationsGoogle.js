'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/requireRole');
const {
  buildGoogleAuthUrl,
  exchangeCodeForTokens,
  fetchGoogleIdentity,
  getAppBaseUrl,
  parseState,
} = require('../services/googleOAuth');
const {
  disconnectGoogleConnection,
  getGoogleConnection,
  saveGoogleConnection,
} = require('../services/googleWorkspace');

const router = Router();

function settingsRedirect(params = {}) {
  const query = new URLSearchParams(params);
  return `${getAppBaseUrl()}/settings${query.toString() ? `?${query.toString()}` : ''}`;
}

router.get('/connect', requireAuth, requireRole('admin', 'recruiter_lead', 'recruiter', 'ai_specialist'), async (req, res) => {
  try {
    const url = buildGoogleAuthUrl({
      mode: 'connect',
      statePayload: { userId: req.user.id },
      scopes: [
        'openid',
        'email',
        'profile',
        'https://www.googleapis.com/auth/gmail.modify',
        'https://www.googleapis.com/auth/gmail.send',
        'https://www.googleapis.com/auth/calendar.events',
      ],
      redirectPath: '/v1/integrations/google/callback',
      loginHint: req.user.email,
      forceConsent: true,
    });
    res.json({ url });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Could not start Google connection' });
  }
});

router.get('/callback', async (req, res) => {
  try {
    const state = parseState(req.query.state);
    if (state.mode !== 'connect' || !state.userId) {
      throw new Error('Invalid Google connection flow');
    }

    const [{ data: user, error: userError }, tokens] = await Promise.all([
      supabase.from('users').select('id, email').eq('id', state.userId).maybeSingle(),
      exchangeCodeForTokens({
        code: req.query.code,
        redirectPath: '/v1/integrations/google/callback',
      }),
    ]);

    if (userError) throw userError;
    if (!user) throw new Error('User not found for Google connection');

    const identity = await fetchGoogleIdentity(tokens.id_token);
    if (identity.email !== String(user.email || '').toLowerCase()) {
      throw new Error('Connect the same Google account you use to sign in');
    }

    await saveGoogleConnection({
      userId: user.id,
      email: identity.email,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      scope: tokens.scope,
      tokenType: tokens.token_type,
      expiryDate: tokens.expires_in
        ? new Date(Date.now() + Number(tokens.expires_in) * 1000).toISOString()
        : null,
    });

    res.redirect(settingsRedirect({ google: 'connected' }));
  } catch (error) {
    res.redirect(settingsRedirect({ google_error: error.message || 'Google connection failed' }));
  }
});

router.use(requireAuth);

router.get('/status', requireRole('admin', 'recruiter_lead', 'recruiter', 'ai_specialist'), async (req, res) => {
  const connection = await getGoogleConnection(req.user.id);
  res.json({
    connected: Boolean(connection && connection.status === 'active'),
    connection: connection ? {
      email: connection.email,
      status: connection.status,
      scope: connection.scope,
      expiry_date: connection.expiry_date,
      last_synced_at: connection.last_synced_at,
      last_error: connection.last_error,
    } : null,
  });
});

router.delete('/disconnect', requireRole('admin', 'recruiter_lead', 'recruiter', 'ai_specialist'), async (req, res) => {
  await disconnectGoogleConnection(req.user.id);
  res.json({ success: true });
});

module.exports = router;
