// The one place that holds the key: it reads PINCAST_KEY from the server's settings and makes the client.
import { DEFAULT_BASE_URL, Pincast, PincastError, keyInfo } from '@pincast/api'
import { APP, SET_ID } from '../shared/app.js'

const TIMEOUT_MS = 8000

/** The key from the server's settings, or null: with no key the app answers from the sample. */
export const keyFrom = env => (env.PINCAST_KEY || '').trim() || null

/**
 * The starter's rule: a key for another app is refused before any call, with a sentence that names the
 * app it is for and never repeats the key. Answers null when the key is for this app.
 */
export function keyRefusal(key, appId = APP.id) {
  const info = keyInfo(key)
  if (!info) return { status: 500, body: { error: "This key doesn't have the shape pck_<app id>_<secret>. Check PINCAST_KEY in .env." } }
  if (info.app !== appId) return { status: 500, body: { error: `This key is for the app ${info.app}. Set APP.id in shared/app.js to your app's id.` } }
  return null
}

/**
 * The client for one request. retries: 0, so a 429 goes straight back to the page with its Retry-After
 * instead of holding the page while the client waits it out.
 */
export const pincastFor = (key, env, fetchImpl = fetch) => new Pincast({
  key,
  baseUrl: (env.PINCAST_API || '').trim() || DEFAULT_BASE_URL,
  fetch: fetchImpl,
  retries: 0,
  timeoutMs: TIMEOUT_MS,
})

const KEY_CODES = new Set(['key_invalid', 'key_expired', 'key_conflict', 'key_ability_missing', 'key_kind_refused'])

/**
 * A PincastError as the page's answer: { status, body, retryAfter? }. It branches on error.code and the
 * status, never on the message, and the sentence it gives never carries the key.
 */
export function refusal(error) {
  if (!(error instanceof PincastError)) return { status: 500, body: { error: 'Something went wrong on the server.' } }
  const code = error.code
  if (error.status === 429 || code === 'rate_limited' || code === 'quota_exceeded') {
    const retryAfter = error.retryAfter == null ? null : String(error.retryAfter)
    return { status: 429, retryAfter, body: { error: 'Too many calls to the Pincast API. Wait a moment and try again.' } }
  }
  if (error.status == null && code == null) return { status: 502, body: { error: "Couldn't reach the Pincast API." } }
  if (code === 'key_missing') return { status: 502, body: { error: 'The Pincast API got no key.' } }
  if (KEY_CODES.has(code) || (error.status === 403 && !code)) return { status: 502, body: { error: 'The Pincast API refused this key. Check PINCAST_KEY.' } }
  if (code === 'set_not_registered' || (error.status === 404 && !code)) return { status: 502, body: { error: `Set ${SET_ID} isn't registered for this app yet. Run npm run setup to send it.` } }
  if (code === 'card_not_registered') return { status: 502, body: { error: "This stop's card isn't registered yet. Run npm run setup to send the set again." } }
  if (code === 'card_retired') return { status: 409, body: { error: 'This stop is retired and takes no new stamps.' } }
  if (code === 'test_person_required') return { status: 502, body: { error: 'A test key writes only for test people, whose ids start test_.' } }
  if (code === 'test_limit_reached') return { status: 502, body: { error: 'This test app is full. Claim it to raise its limits.' } }
  if (code === 'actor_signed_in') return { status: 409, body: { error: 'This guest id holds cards as a signed-in person, so a guest collect is refused.' } }
  return { status: 502, body: { error: `The Pincast API answered ${error.status ?? 'nothing'}${code ? ` (${code})` : ''}.` } }
}

/** One line for the server's log: the call, the status and the code. Never the key, never the message. */
export const logLine = (what, error) =>
  `${what}: ${error instanceof PincastError ? `${error.status ?? 'no answer'}${error.code ? ` ${error.code}` : ''}` : 'failed'}`
