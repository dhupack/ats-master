const BASE = '/v1'
const AUTH_EXPIRED_EVENT = 'atats:auth-expired'

function token() {
  return localStorage.getItem('atats_token') || ''
}

function clearStoredSession() {
  localStorage.removeItem('atats_token')
  localStorage.removeItem('atats_user')
}

function notifyAuthExpired() {
  clearStoredSession()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT))
  }
}

function normalizeErrorMessage(message, fallback) {
  const text = String(message || '').replace(/\s+/g, ' ').trim()
  if (!text) return fallback

  const normalized = text.charAt(0).toUpperCase() + text.slice(1)
  return /[.!?]$/.test(normalized) ? normalized : `${normalized}.`
}

async function request(method, path, body, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
  const headers = {
    Authorization: `Bearer ${token()}`,
    ...(options.headers || {}),
  }

  if (!isFormData) {
    headers['Content-Type'] = 'application/json'
  }

  let res
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : (isFormData ? body : JSON.stringify(body)),
    })
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.')
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401) {
      notifyAuthExpired()
      const authError = new Error('Your session expired. Please sign in again.')
      authError.status = res.status
      authError.data = data
      throw authError
    }
    const fallback =
      res.status >= 500
        ? 'The server could not complete this request. Please try again.'
        : `${res.status} ${res.statusText}`
    const error = new Error(normalizeErrorMessage(data.error, fallback))
    error.status = res.status
    error.data = data
    throw error
  }
  return data
}

export const api = {
  get:    (path)        => request('GET',    path),
  post:   (path, body)  => request('POST',   path, body),
  put:    (path, body)  => request('PUT',    path, body),
  patch:  (path, body)  => request('PATCH',  path, body),
  del:    (path)        => request('DELETE', path),
  upload: (path, body)  => request('POST',   path, body),
}

export { AUTH_EXPIRED_EVENT }
