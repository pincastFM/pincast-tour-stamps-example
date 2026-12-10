// Small helpers the routes share: send JSON that is never cached, and read a small JSON body.

export function sendJson(res, { status, body, retryAfter }, head = false) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  if (retryAfter != null) res.setHeader('Retry-After', String(retryAfter))
  res.end(head ? undefined : JSON.stringify(body))
}

const MAX_BODY = 2048

/**
 * The request's JSON body: { ok: true, value } or { ok: false, status, error }. It takes only
 * Content-Type application/json, which a form on another site can't send without asking first.
 */
export async function readJson(req) {
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) {
    return { ok: false, status: 415, error: 'Send it as JSON.' }
  }
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) return { ok: false, status: 413, error: 'That is more than this page sends.' }
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object')
    return { ok: true, value }
  } catch {
    return { ok: false, status: 400, error: 'Send it as a JSON object.' }
  }
}

/** A route that throws answers 500 with a plain sentence, and the server keeps running. */
export const guarded = handler => async (req, res) => {
  try {
    await handler(req, res)
  } catch {
    if (!res.headersSent) sendJson(res, { status: 500, body: { error: 'Something went wrong on the server.' } })
    else res.end()
  }
}

/** Answers 405 with an Allow header when the method isn't one of `allowed`. True when it answered. */
export function refuseMethod(req, res, allowed) {
  if (allowed.includes(req.method)) return false
  res.setHeader('Allow', allowed.join(', '))
  sendJson(res, { status: 405, body: { error: `Use ${allowed.join(' or ')}.` } })
  return true
}
