'use strict';

const crypto = require('crypto');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_TOKEN_INFO_URL = 'https://oauth2.googleapis.com/tokeninfo';
const ALLOWED_HOSTED_DOMAINS = new Set(['axestrack.com', 'it.axestrack.com']);

function getAppBaseUrl() {
  return (
    process.env.APP_BASE_URL ||
    process.env.PUBLIC_APP_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '');
}

function getEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be configured`);
  return value;
}

function createState(payload) {
  const secret = getEnv('JWT_SECRET');
  const body = Buffer.from(JSON.stringify({
    ...payload,
    ts: Date.now(),
    nonce: crypto.randomBytes(12).toString('hex'),
  }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function parseState(state) {
  const secret = getEnv('JWT_SECRET');
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig) throw new Error('Invalid OAuth state');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    throw new Error('Invalid OAuth state signature');
  }
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  const ageMs = Date.now() - Number(payload.ts || 0);
  if (!payload.ts || ageMs < 0 || ageMs > 15 * 60 * 1000) {
    throw new Error('OAuth state expired');
  }
  return payload;
}

function buildGoogleAuthUrl({
  mode,
  statePayload,
  scopes,
  redirectPath,
  loginHint,
  forceConsent = false,
}) {
  const query = new URLSearchParams({
    client_id: getEnv('GOOGLE_CLIENT_ID'),
    redirect_uri: `${getAppBaseUrl()}${redirectPath}`,
    response_type: 'code',
    scope: scopes.join(' '),
    state: createState({ mode, ...statePayload }),
    include_granted_scopes: 'true',
  });

  if (mode === 'connect') {
    query.set('access_type', 'offline');
    query.set('prompt', forceConsent ? 'consent select_account' : 'consent');
  } else {
    query.set('prompt', 'select_account');
  }

  if (loginHint) query.set('login_hint', loginHint);
  return `${GOOGLE_AUTH_URL}?${query.toString()}`;
}

async function exchangeCodeForTokens({ code, redirectPath }) {
  const params = new URLSearchParams({
    code,
    client_id: getEnv('GOOGLE_CLIENT_ID'),
    client_secret: getEnv('GOOGLE_CLIENT_SECRET'),
    redirect_uri: `${getAppBaseUrl()}${redirectPath}`,
    grant_type: 'authorization_code',
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error_description || data.error || 'Google token exchange failed');
  }
  return data;
}

async function fetchGoogleIdentity(idToken) {
  if (!idToken) throw new Error('Missing Google ID token');
  const response = await fetch(`${GOOGLE_TOKEN_INFO_URL}?id_token=${encodeURIComponent(idToken)}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error_description || data.error) {
    throw new Error(data.error_description || data.error || 'Could not verify Google identity');
  }

  const email = String(data.email || '').trim().toLowerCase();
  const hostedDomain = String(data.hd || '').trim().toLowerCase();
  if (!email || !ALLOWED_HOSTED_DOMAINS.has(hostedDomain)) {
    throw new Error('Only Axestrack Google Workspace accounts can access this app');
  }

  return {
    googleSub: String(data.sub || ''),
    email,
    emailVerified: String(data.email_verified || 'false') === 'true',
    name: data.name || email.split('@')[0],
    hostedDomain,
    avatarUrl: data.picture || null,
  };
}

module.exports = {
  ALLOWED_HOSTED_DOMAINS,
  buildGoogleAuthUrl,
  exchangeCodeForTokens,
  fetchGoogleIdentity,
  getAppBaseUrl,
  parseState,
};
