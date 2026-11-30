import { http } from '../sdk/http'

// The owner's own Gemini key. It lives only on the server (inside the request
// templates in actions.json) — the page never sees it, only an answer or a code.
export const AI_MODEL = 'gemini-2.5-flash'

function readText(json) {
  const cand = json && Array.isArray(json.candidates) ? json.candidates[0] : null
  const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : []
  return parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('').trim()
}

/** Turn any failure into an i18n key so the UI states the real cause. */
export function aiErrorKey(e) {
  const code = (e && e.code) || ''
  const status = (e && e.status) || 0
  if (code === 'SECRET_MISSING') return 'aiNeedsKey'
  if (code === 'HOST_NOT_APPROVED') return 'aiNeedsApproval'
  if (code === 'ACTION_NOT_FOUND' || code === 'ACTION_INVALID') return 'aiNotDeployed'
  if (code === 'ACTION_FORBIDDEN') return 'aiForbidden'
  if (code === 'QUOTA_EXCEEDED') return 'aiQuota'
  if (code === 'EMPTY_REPLY') return 'aiEmpty'
  if (status === 400 || status === 401 || status === 403) return 'aiBadKey'
  if (status === 429) return 'aiQuota'
  return 'aiError'
}

/** Is the owner's key connected and working right now? Asks the real API. */
export async function aiCheck() {
  try {
    const out = await http.actionJSON('geminiPing')
    const models = (out && Array.isArray(out.models) ? out.models : []).length
    return { ok: true, models }
  } catch (e) {
    return { ok: false, key: aiErrorKey(e), code: (e && e.code) || '', status: (e && e.status) || 0 }
  }
}

export async function aiTranslate(text, target) {
  const prompt =
    'Translate the following chat message into ' + target +
    '. Reply with the translation only: no quotation marks, no notes, no explanation. ' +
    'Keep emoji, names and links as they are.\n\n' + text
  const json = await http.actionJSON('geminiTranslate', { prompt })
  const out = readText(json)
  if (!out) throw Object.assign(new Error('EMPTY_REPLY'), { code: 'EMPTY_REPLY' })
  return out
}

export async function aiPolish(text, language) {
  const prompt =
    'Rewrite this chat message so it reads clearly and politely in ' + language +
    '. Keep the same meaning, keep it short, keep facts, names and numbers untouched. ' +
    'Reply with the rewritten message only: no quotation marks, no explanation.\n\n' + text
  const json = await http.actionJSON('geminiRewrite', { prompt })
  const out = readText(json)
  if (!out) throw Object.assign(new Error('EMPTY_REPLY'), { code: 'EMPTY_REPLY' })
  return out
}
