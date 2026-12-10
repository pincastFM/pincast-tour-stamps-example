// The staff page's route, /api/staff. A guide or a partner shop's staff picks the stop, types STAFF_PIN,
// and gets a stamp: a link to /stamp?t=<token> and its QR code, good for STAMP_MINUTES.
//   GET  the stops to pick from, and whether the server's settings are ready (no PIN needed)
//   POST { pin, stop }: a new stamp for that stop
import { stops, stopById } from './collection.js'
import { overHttps } from './guest.js'
import { guarded, readJson, refuseMethod, sendJson } from './http.js'
import { qrPath } from './qr.js'
import { STAMP_MINUTES, makeStamp, pinMatches, stampSettings } from './stamps.js'

const HOST_RE = /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:.]+\])(?::[0-9]{1,5})?$/i

/**
 * Where the stamp's link points: PUBLIC_URL when it is set (the address visitors' phones open), else the
 * address this request came to. Null when neither is a usable http or https address.
 */
export function baseUrlFor(req, env) {
  const configured = String(env.PUBLIC_URL || '').trim()
  if (configured) {
    try {
      const url = new URL(configured)
      return /^https?:$/.test(url.protocol) && !url.search && !url.hash ? url.href.replace(/\/+$/, '') : null
    } catch {
      return null
    }
  }
  const host = String(req.headers?.host || '').trim()
  return HOST_RE.test(host) ? `${overHttps(req) ? 'https' : 'http'}://${host.toLowerCase()}` : null
}

/** What GET /api/staff answers: the stops, and the settings' state. Never the PIN or the secret. */
export function staffInfo(env, { allowSample = false } = {}) {
  const settings = stampSettings(env, { allowSample })
  return {
    status: 200,
    body: {
      ready: settings.ok,
      sample: settings.ok && settings.sample,
      ...(settings.ok ? {} : { error: settings.error }),
      minutes: STAMP_MINUTES,
      stops: stops.map(s => ({ id: s.id, title: s.title })),
    },
  }
}

/**
 * What POST /api/staff answers: { status, body }. `form` is { pin, stop }; nothing else in it is read.
 * The PIN is checked before the stop, so a wrong PIN learns nothing about the stops.
 */
export function makeStaffStamp(env, form, baseUrl, { allowSample = false, now = () => new Date() } = {}) {
  const settings = stampSettings(env, { allowSample })
  if (!settings.ok) return { status: 500, body: { error: settings.error } }
  if (typeof form?.pin !== 'string' || !form.pin.trim()) return { status: 400, body: { error: 'Type the staff PIN.' } }
  if (!pinMatches(form.pin, settings.pin)) return { status: 403, body: { error: "That isn't the staff PIN." } }
  const stop = typeof form.stop === 'string' ? stopById(form.stop) : null
  if (!stop) return { status: 404, body: { error: 'Pick a stop on the tour.' } }
  if (!baseUrl) {
    return { status: 500, body: { error: 'This server can\'t tell its own address. Set PUBLIC_URL to the address visitors open, such as https://tour.example.org.' } }
  }
  const { token, expiresAt } = makeStamp(stop.id, settings.secret, now())
  const url = `${baseUrl}/stamp?t=${token}`
  return { status: 200, body: { stop: { id: stop.id, title: stop.title }, url, expiresAt, minutes: STAMP_MINUTES, qr: qrPath(url) } }
}

/** /api/staff as Node middleware. `allowSample` is true only under npm run dev. */
export function staffRoute(env = process.env, { allowSample = false, now } = {}) {
  return guarded(async (req, res) => {
    if (refuseMethod(req, res, ['GET', 'HEAD', 'POST'])) return
    if (req.method !== 'POST') return sendJson(res, staffInfo(env, { allowSample }), req.method === 'HEAD')
    const form = await readJson(req)
    if (!form.ok) return sendJson(res, { status: form.status, body: { error: form.error } })
    sendJson(res, makeStaffStamp(env, form.value, baseUrlFor(req, env), { allowSample, now }))
  })
}
