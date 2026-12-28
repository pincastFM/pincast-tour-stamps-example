// POST /api/found: a visitor's phone sends the stamp it scanned, { t }. The server checks the stamp, then
// records that stop's card for this device's guest.
import { SET_ID } from '../shared/app.js'
import { actorId, readGuest } from './guest.js'
import { guarded, readJson, refuseMethod, sendJson } from './http.js'
import { keyFrom, keyRefusal, logLine, pincastFor, refusal } from './pincast.js'
import { checkStamp, stampSettings } from './stamps.js'

/**
 * What POST /api/found answers: { status, body, retryAfter? }. The stamp check runs first, with or without
 * a key. With no key, it says what it would record and makes no network call. `form` is { t }: anything
 * else in it, a person's id included, is ignored.
 */
export async function recordStamp(env = process.env, guest, form, fetchImpl = fetch, { appId, allowSample = false, log = console, now = () => new Date() } = {}) {
  const settings = stampSettings(env, { allowSample })
  if (!settings.ok) return { status: 500, body: { error: settings.error } }
  const checked = checkStamp(form?.t, settings.secret, now())
  if (!checked.ok) return { status: checked.status, body: { error: checked.error } }
  const { stop, issuedAt } = checked
  const stamped = { id: stop.id, title: stop.title, number: stop.number }

  const key = keyFrom(env)
  if (!key) {
    return {
      status: 200,
      body: { recorded: false, stop: stamped, message: `With a key, this would record ${stop.title} for this phone's guest.` },
    }
  }
  const refused = keyRefusal(key, appId)
  if (refused) return refused
  // Only GET /api/collection makes a guest. If this route made one and its answer got lost, the next scan
  // would come from a second person.
  if (!guest?.token) return { status: 409, body: { error: 'This phone has no guest yet. Allow cookies, then scan the stamp again.' } }

  const actor = { id: actorId(guest.token, key), source: 'anonymous' }
  // `at` is the time the stamp was made, not the time of the scan. Pincast answers a collect sent again with
  // the same card, person and `at` the way it answered the first and changes nothing, so a second scan of one
  // stamp counts once, and a stamp made later at the same stop counts as another visit.
  let answer
  try {
    answer = await pincastFor(key, env, fetchImpl).postCollect(SET_ID, { card: stop.card, actor, at: issuedAt.toISOString() })
  } catch (error) {
    log.error(logLine('postCollect', error))
    return refusal(error)
  }
  const first = answer?.first === true
  const count = Number.isInteger(answer?.count) ? answer.count : null
  const message = first || !count
    ? 'Its card is on your table now.'
    : `You hold its card already, and this phone has collected it ${count} times.`
  return { status: 200, body: { recorded: true, stop: stamped, first, count, message } }
}

/** The route as Node middleware: Vite mounts it in dev, server/index.js in production. */
export function foundRoute(env = process.env, fetchImpl = fetch, options = {}) {
  return guarded(async (req, res) => {
    if (refuseMethod(req, res, ['POST'])) return
    const form = await readJson(req)
    if (!form.ok) return sendJson(res, { status: form.status, body: { error: form.error } })
    sendJson(res, await recordStamp(env, { token: readGuest(req) }, form.value, fetchImpl, options))
  })
}
