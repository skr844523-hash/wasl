// AI calls go straight from this device to the Gemini API with the owner's own key.
// The key never lives in the code or the database — the owner pastes it once in the
// admin panel and it stays on that device (localStorage).
import { AI_MODEL_NAME } from './ai-model'

const KEY_STORE = 'wasl.gemini_key'

export function getAiKey() {
  try { return localStorage.getItem(KEY_STORE) || '' } catch { return '' }
}
export function setAiKey(key) {
  try {
    const clean = String(key || '').trim()
    clean ? localStorage.setItem(KEY_STORE, clean) : localStorage.removeItem(KEY_STORE)
    return true
  } catch { return false }
}

function sdkError(message, code, status) {
  return Object.assign(new Error(message || code || 'ERROR'), { code: code || 'ERROR', status: status || 0 })
}

async function gemini(path, body, { timeoutMs = 40000 } = {}) {
  const key = getAiKey()
  if (!key) throw sdkError('SECRET_MISSING', 'SECRET_MISSING', 0)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/' + path + (path.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(key), {
      method: body ? 'POST' : 'GET',
      signal: ctrl.signal,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch (e) {
    throw sdkError(e && e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK', e && e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK', 0)
  } finally {
    clearTimeout(timer)
  }
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = (json && json.error && json.error.message) || 'Request failed'
    const code = res.status === 429 ? 'QUOTA_EXCEEDED' : 'ERROR'
    throw sdkError(msg, code, res.status)
  }
  return json
}

export const http = {
  async actionJSON(name, params = {}) {
    if (name === 'geminiPing') {
      const out = await gemini('models', null, { timeoutMs: 15000 })
      return { ok: true, models: out.models || [] }
    }
    return gemini('models/' + AI_MODEL_NAME + ':generateContent', {
      contents: [{ parts: [{ text: String(params.prompt || '') }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: 1024 },
    })
  },
}
