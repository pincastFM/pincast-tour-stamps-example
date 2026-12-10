// The page's calls to its own server. The page sends a stamp's token or the staff form, never a person's id:
// the server knows the guest from this device's cookie.

async function call(url, init) {
  let res
  try {
    res = await fetch(url, init)
  } catch {
    return { ok: false, error: "Couldn't reach this app's server. Check your connection and try again." }
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) return { ok: false, status: res.status, error: body.error || `The server answered ${res.status}.` }
  return { ok: true, ...body }
}

const postJson = (url, body) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** A scanned stamp to POST /api/found: { ok, recorded, stop, message } or { ok: false, error }. */
export const sendStamp = t => postJson('/api/found', { t })

/** The staff page's stops and the server's settings: { ok, ready, sample, error, minutes, stops }. */
export const loadStaff = () => call('/api/staff')

/** A new stamp for one stop: { ok, stop, url, expiresAt, minutes, qr } or { ok: false, error }. */
export const requestStamp = (pin, stop) => postJson('/api/staff', { pin, stop })
