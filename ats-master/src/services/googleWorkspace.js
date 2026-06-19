'use strict';

const supabase = require('../config/supabase');
const { decryptText, encryptText } = require('./googleCrypto');

const GOOGLE_GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GOOGLE_CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

function parseJsonSafe(value, fallback) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return value;
  try {
    return JSON.parse(value || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function base64UrlEncode(value) {
  return Buffer.from(String(value), 'utf8').toString('base64url');
}

function decodeBase64UrlToUtf8(value) {
  return Buffer.from(String(value || ''), 'base64url').toString('utf8');
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatAddressList(values = []) {
  return values
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join(', ');
}

function parseAddressHeader(value) {
  return String(value || '')
    .split(',')
    .map((entry) => {
      const match = entry.match(/<([^>]+)>/);
      return normalizeEmail(match ? match[1] : entry);
    })
    .filter(Boolean);
}

function extractHeader(headers = [], name) {
  const match = headers.find((header) => String(header.name || '').toLowerCase() === String(name).toLowerCase());
  return match?.value || '';
}

function flattenMessageParts(payload, bucket = { text: [], html: [] }) {
  if (!payload) return bucket;

  if (payload.body?.data) {
    const content = decodeBase64UrlToUtf8(payload.body.data);
    if (payload.mimeType === 'text/plain') bucket.text.push(content);
    if (payload.mimeType === 'text/html') bucket.html.push(content);
  }

  for (const part of payload.parts || []) {
    flattenMessageParts(part, bucket);
  }

  return bucket;
}

async function getGoogleConnection(userId) {
  const { data, error } = await supabase
    .from('google_connections')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return data || null;
}

async function saveGoogleConnection({
  userId,
  email,
  accessToken,
  refreshToken,
  scope,
  tokenType,
  expiryDate,
}) {
  const existing = await getGoogleConnection(userId);
  const payload = {
    user_id: userId,
    email,
    access_token_encrypted: encryptText(accessToken),
    refresh_token_encrypted: refreshToken
      ? encryptText(refreshToken)
      : (existing?.refresh_token_encrypted || null),
    scope: scope || null,
    token_type: tokenType || 'Bearer',
    expiry_date: expiryDate || null,
    status: 'active',
    last_error: null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('google_connections')
    .upsert(payload, { onConflict: 'user_id' })
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

async function refreshGoogleAccessToken(connection) {
  const refreshToken = decryptText(connection.refresh_token_encrypted);
  if (!refreshToken) throw new Error('Google connection is missing a refresh token');

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || '',
    client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    await supabase
      .from('google_connections')
      .update({
        status: 'error',
        last_error: data.error_description || data.error || 'Google token refresh failed',
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', connection.user_id);
    throw new Error(data.error_description || data.error || 'Google token refresh failed');
  }

  const expiryDate = data.expires_in
    ? new Date(Date.now() + Number(data.expires_in) * 1000).toISOString()
    : connection.expiry_date;

  return saveGoogleConnection({
    userId: connection.user_id,
    email: connection.email,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    scope: data.scope || connection.scope,
    tokenType: data.token_type || connection.token_type,
    expiryDate,
  });
}

async function getAuthorizedGoogleConnection(userId) {
  let connection = await getGoogleConnection(userId);
  if (!connection || connection.status !== 'active') {
    throw new Error('Connect your Google account before using Gmail or Calendar');
  }

  const accessToken = decryptText(connection.access_token_encrypted);
  const expiryDate = connection.expiry_date ? new Date(connection.expiry_date).getTime() : 0;
  if (!accessToken || (expiryDate && expiryDate <= Date.now() + 60 * 1000)) {
    connection = await refreshGoogleAccessToken(connection);
  }

  return {
    ...connection,
    accessToken: decryptText(connection.access_token_encrypted),
    refreshToken: connection.refresh_token_encrypted ? decryptText(connection.refresh_token_encrypted) : null,
  };
}

async function googleApiRequest(connection, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${connection.accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && connection.refresh_token_encrypted) {
    const refreshed = await getAuthorizedGoogleConnection(connection.user_id);
    return googleApiRequest(refreshed, url, options);
  }
  if (!response.ok) {
    throw new Error(data.error?.message || data.error_description || data.error || 'Google API request failed');
  }
  return data;
}

function buildMimeMessage({
  from,
  to = [],
  cc = [],
  bcc = [],
  subject,
  text,
  html,
  threadId,
}) {
  const boundary = `boundary_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const lines = [
    `From: ${from}`,
    `To: ${formatAddressList(to)}`,
  ];
  if (cc.length) lines.push(`Cc: ${formatAddressList(cc)}`);
  if (bcc.length) lines.push(`Bcc: ${formatAddressList(bcc)}`);
  if (threadId) lines.push(`References: <${threadId}>`);
  lines.push(`Subject: ${subject}`);
  lines.push('MIME-Version: 1.0');

  if (html) {
    lines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    lines.push('');
    lines.push(`--${boundary}`);
    lines.push('Content-Type: text/plain; charset="UTF-8"');
    lines.push('');
    lines.push(text || stripHtml(html) || '');
    lines.push(`--${boundary}`);
    lines.push('Content-Type: text/html; charset="UTF-8"');
    lines.push('');
    lines.push(html);
    lines.push(`--${boundary}--`);
  } else {
    lines.push('Content-Type: text/plain; charset="UTF-8"');
    lines.push('');
    lines.push(text || '');
  }

  return base64UrlEncode(lines.join('\r\n'));
}

async function fetchGmailMessage(connection, messageId) {
  return googleApiRequest(
    connection,
    `${GOOGLE_GMAIL_BASE}/messages/${messageId}?format=full`
  );
}

function mapGmailMessageToRecord(message, applicationId, ownerUserId) {
  const headers = message.payload?.headers || [];
  const subject = extractHeader(headers, 'Subject');
  const fromAddress = extractHeader(headers, 'From');
  const toAddresses = parseAddressHeader(extractHeader(headers, 'To'));
  const ccAddresses = parseAddressHeader(extractHeader(headers, 'Cc'));
  const bccAddresses = parseAddressHeader(extractHeader(headers, 'Bcc'));
  const parts = flattenMessageParts(message.payload);
  const internalDate = Number(message.internalDate || 0);

  return {
    application_id: applicationId,
    gmail_message_id: message.id,
    gmail_thread_id: message.threadId,
    owner_user_id: ownerUserId,
    direction: (message.labelIds || []).includes('SENT') ? 'outbound' : 'inbound',
    sync_status: 'synced',
    from_address: fromAddress,
    to_addresses: toAddresses,
    cc_addresses: ccAddresses,
    bcc_addresses: bccAddresses,
    subject,
    snippet: message.snippet || '',
    body_text: parts.text.join('\n\n').trim() || stripHtml(parts.html.join('\n\n')),
    body_html: parts.html.join('\n\n').trim() || null,
    sent_at: internalDate ? new Date(internalDate).toISOString() : null,
    received_at: internalDate ? new Date(internalDate).toISOString() : null,
    raw_payload: message,
    updated_at: new Date().toISOString(),
  };
}

async function upsertApplicationEmail(record) {
  if (!record.gmail_message_id) {
    const { error } = await supabase
      .from('application_emails')
      .insert(record);
    if (error) throw error;
    return;
  }

  const { data: existing, error: loadError } = await supabase
    .from('application_emails')
    .select('id')
    .eq('gmail_message_id', record.gmail_message_id)
    .maybeSingle();
  if (loadError) throw loadError;

  if (existing?.id) {
    const { error } = await supabase
      .from('application_emails')
      .update(record)
      .eq('id', existing.id);
    if (error) throw error;
    return;
  }

  const { error } = await supabase
    .from('application_emails')
    .insert(record);
  if (error) throw error;
}

async function sendApplicationEmail({
  application,
  senderUser,
  connection,
  to,
  cc = [],
  bcc = [],
  subject,
  text,
  html,
  threadId = null,
}) {
  const raw = buildMimeMessage({
    from: `${senderUser.name || senderUser.email} <${senderUser.email}>`,
    to,
    cc,
    bcc,
    subject,
    text,
    html,
    threadId,
  });

  const payload = threadId ? { raw, threadId } : { raw };
  const sent = await googleApiRequest(connection, `${GOOGLE_GMAIL_BASE}/messages/send`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const fullMessage = await fetchGmailMessage(connection, sent.id);

  const record = {
    ...mapGmailMessageToRecord(fullMessage, application.id, senderUser.id),
    direction: 'outbound',
  };
  await upsertApplicationEmail(record);
  return record;
}

async function listApplicationEmails(applicationId) {
  const { data, error } = await supabase
    .from('application_emails')
    .select('*')
    .eq('application_id', applicationId)
    .order('received_at', { ascending: true, nullsFirst: false })
    .order('sent_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });

  if (error) throw error;
  return data || [];
}

async function syncApplicationEmails({
  application,
  ownerUserId,
}) {
  const connection = await getAuthorizedGoogleConnection(ownerUserId);
  const existingEmails = await listApplicationEmails(application.id);
  const threadIds = Array.from(new Set(existingEmails.map((item) => item.gmail_thread_id).filter(Boolean)));
  const candidateEmail = normalizeEmail(application.candidates?.email);

  if (!threadIds.length && candidateEmail) {
    const query = encodeURIComponent(`from:${candidateEmail} OR to:${candidateEmail}`);
    const search = await googleApiRequest(connection, `${GOOGLE_GMAIL_BASE}/messages?q=${query}&maxResults=20`);
    for (const message of search.messages || []) {
      const fullMessage = await fetchGmailMessage(connection, message.id);
      const record = mapGmailMessageToRecord(fullMessage, application.id, ownerUserId);
      await upsertApplicationEmail(record);
      if (record.gmail_thread_id) threadIds.push(record.gmail_thread_id);
    }
  }

  const uniqueThreadIds = Array.from(new Set(threadIds.filter(Boolean)));
  for (const threadId of uniqueThreadIds) {
    const thread = await googleApiRequest(connection, `${GOOGLE_GMAIL_BASE}/threads/${threadId}?format=full`);
    for (const message of thread.messages || []) {
      const record = mapGmailMessageToRecord(message, application.id, ownerUserId);
      await upsertApplicationEmail(record);
    }
  }

  await supabase
    .from('google_connections')
    .update({
      last_synced_at: new Date().toISOString(),
      status: 'active',
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', ownerUserId);

  return listApplicationEmails(application.id);
}

async function createCalendarInterviewEvent({
  connection,
  candidateEmail,
  interviewerEmail,
  recruiterEmail,
  title,
  notes,
  scheduledAt,
  durationMinutes,
}) {
  const start = new Date(scheduledAt);
  const end = new Date(start.getTime() + Number(durationMinutes || 30) * 60 * 1000);
  const conferenceRequestId = `atats-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return googleApiRequest(
    connection,
    `${GOOGLE_CALENDAR_BASE}/events?conferenceDataVersion=1&sendUpdates=all`,
    {
      method: 'POST',
      body: JSON.stringify({
        summary: title,
        description: notes || '',
        start: {
          dateTime: start.toISOString(),
          timeZone: 'Asia/Kolkata',
        },
        end: {
          dateTime: end.toISOString(),
          timeZone: 'Asia/Kolkata',
        },
        attendees: Array.from(new Set([candidateEmail, interviewerEmail, recruiterEmail].filter(Boolean)))
          .filter(Boolean)
          .map((email) => ({ email })),
        conferenceData: {
          createRequest: {
            requestId: conferenceRequestId,
            conferenceSolutionKey: { type: 'hangoutsMeet' },
          },
        },
      }),
    }
  );
}

async function disconnectGoogleConnection(userId) {
  const { error } = await supabase
    .from('google_connections')
    .update({
      status: 'disconnected',
      access_token_encrypted: encryptText(`disconnected-${Date.now()}`),
      refresh_token_encrypted: null,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId);

  if (error) throw error;
}

module.exports = {
  createCalendarInterviewEvent,
  disconnectGoogleConnection,
  getAuthorizedGoogleConnection,
  getGoogleConnection,
  listApplicationEmails,
  mapGmailMessageToRecord,
  normalizeEmail,
  saveGoogleConnection,
  sendApplicationEmail,
  syncApplicationEmails,
};
