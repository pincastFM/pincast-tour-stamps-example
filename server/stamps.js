// The presence check: a stamp that a guide or a partner shop's staff hands out at a stop.
//
// A stamp is a token: the stop's id, the time it runs out, and an HMAC-SHA256 of those two, keyed with
// STAMP_SECRET. Only a server that holds STAMP_SECRET can make one, and this server checks the signature
// and the time before it records anything. The token says nothing about who scans it: anyone who sees the
// code before it runs out can use it, which is how a whole group scans one code.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { STAMP_MINUTES } from '../shared/app.js'
import { stopById } from './collection.js'

export { STAMP_MINUTES }

// The sample settings work only under npm run dev, so a clone runs with nothing set. The production server
// (npm start) refuses them, and refuses short values.
export const SAMPLE_STAFF_PIN = 'sample-staff-pin'
export const SAMPLE_STAMP_SECRET = 'sample-stamp-secret-for-npm-run-dev-only'
export const MIN_PIN_LENGTH = 12
export const MIN_SECRET_LENGTH = 32

/**
 * STAFF_PIN and STAMP_SECRET from the server's settings: { ok: true, pin, secret, sample } or
 * { ok: false, error }. With `allowSample` (npm run dev only), a setting left out takes its sample value.
 * The error names the setting and never repeats its value.
 */
export function stampSettings(env, { allowSample = false } = {}) {
  let pin = String(env.STAFF_PIN ?? '').trim()
  let secret = String(env.STAMP_SECRET ?? '').trim()
  if (allowSample) {
    pin ||= SAMPLE_STAFF_PIN
    secret ||= SAMPLE_STAMP_SECRET
  }
  const sample = pin === SAMPLE_STAFF_PIN || secret === SAMPLE_STAMP_SECRET
  const fix = 'Run npm run setup to write long random ones to .env.'
  if (!pin) return { ok: false, error: `This server has no STAFF_PIN. ${fix}` }
  if (!secret) return { ok: false, error: `This server has no STAMP_SECRET. ${fix}` }
  if (sample && !allowSample) {
    return { ok: false, error: `The sample STAFF_PIN and STAMP_SECRET work only under npm run dev. ${fix}` }
  }
  if (pin !== SAMPLE_STAFF_PIN && pin.length < MIN_PIN_LENGTH) {
    return { ok: false, error: `STAFF_PIN is shorter than ${MIN_PIN_LENGTH} characters. ${fix}` }
  }
  if (secret !== SAMPLE_STAMP_SECRET && secret.length < MIN_SECRET_LENGTH) {
    return { ok: false, error: `STAMP_SECRET is shorter than ${MIN_SECRET_LENGTH} characters. ${fix}` }
  }
  return { ok: true, pin, secret, sample }
}

// Both sides are hashed first, so the compare takes the same time whatever was typed and however long it is.
const digest = text => createHash('sha256').update(String(text), 'utf8').digest()

/** True when `given` is the staff PIN. */
export const pinMatches = (given, pin) =>
  typeof given === 'string' && given.trim().length > 0 && timingSafeEqual(digest(given.trim()), digest(pin))

// A token reads <stop id>.<runs out, in Unix seconds>.<signature>. The signature is the HMAC-SHA256 of the
// text before the last dot, in base64url: 43 characters.
const TOKEN_RE = /^([a-z0-9][a-z0-9-]{0,63})\.([0-9]{1,12})\.([A-Za-z0-9_-]{43})$/
const MAX_TOKEN = 160
const sign = (payload, secret) => createHmac('sha256', secret).update(payload, 'utf8').digest('base64url')

/** A stamp for one stop: { token, expiresAt }. It runs out STAMP_MINUTES after `now`. */
export function makeStamp(stopId, secret, now = new Date()) {
  const exp = Math.floor(now.getTime() / 1000) + STAMP_MINUTES * 60
  const payload = `${stopId}.${exp}`
  return { token: `${payload}.${sign(payload, secret)}`, expiresAt: new Date(exp * 1000).toISOString() }
}

const ASK = 'Ask your guide or the staff at the stop for a new one.'

const ago = seconds => {
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return 'a moment ago'
  return minutes === 1 ? 'a minute ago' : `${minutes} minutes ago`
}

/**
 * Checks a stamp's token: { ok: true, stop, issuedAt } or { ok: false, status, error }. In order: its shape,
 * its signature (a constant-time compare), its stop, then its time. A token for one stop with another stop's
 * id written in fails the signature, like any token this server didn't make. `issuedAt` is when the staff
 * page made the stamp: STAMP_MINUTES before it runs out.
 */
export function checkStamp(token, secret, now = new Date()) {
  if (typeof token !== 'string' || !token.trim()) {
    return { ok: false, status: 400, error: 'This link has no stamp in it. Scan the code again.' }
  }
  const m = token.length <= MAX_TOKEN ? TOKEN_RE.exec(token.trim()) : null
  if (!m) return { ok: false, status: 400, error: `This stamp link is broken. Scan the code again. ${ASK}` }
  const [, stopId, exp, given] = m
  const expected = sign(`${stopId}.${exp}`, secret)
  if (!timingSafeEqual(Buffer.from(given, 'utf8'), Buffer.from(expected, 'utf8'))) {
    return { ok: false, status: 403, error: `This stamp didn't come from this tour's staff page. ${ASK}` }
  }
  const stop = stopById(stopId)
  if (!stop) return { ok: false, status: 404, error: `This stamp is for a stop that isn't on the tour any more. ${ASK}` }
  const left = Number(exp) - Math.floor(now.getTime() / 1000)
  if (left < 0) return { ok: false, status: 410, error: `This stamp for ${stop.title} ran out ${ago(-left)}. ${ASK}` }
  return { ok: true, stop, issuedAt: new Date((Number(exp) - STAMP_MINUTES * 60) * 1000) }
}
