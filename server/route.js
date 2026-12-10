// GET /api/collection: this device's guest's cards, as the collection the table draws.
import { SET_ID } from '../shared/app.js'
import { sampleCollects, toCollection } from './collection.js'
import { actorId, guestFor } from './guest.js'
import { guarded, refuseMethod, sendJson } from './http.js'
import { keyFrom, keyRefusal, logLine, pincastFor, refusal } from './pincast.js'

/**
 * What GET /api/collection answers for this device's guest: { status, body, retryAfter? }.
 * With no key it answers from the sample and makes no network call. A new guest holds nothing yet,
 * so it makes no call either.
 */
export async function readCollection(env = process.env, guest, fetchImpl = fetch, { appId, log = console } = {}) {
  const key = keyFrom(env)
  if (!key) return { status: 200, body: { source: 'sample', collection: toCollection(sampleCollects) } }

  const refused = keyRefusal(key, appId)
  if (refused) return refused

  // The person is the guest from this device's cookie, never an id the browser sends.
  if (!guest || guest.fresh) return { status: 200, body: { source: 'live', collection: toCollection(null) } }

  let collects
  try {
    collects = await pincastFor(key, env, fetchImpl).getCollects(SET_ID, { actor: actorId(guest.token, key) })
  } catch (error) {
    log.error(logLine('getCollects', error))
    return refusal(error)
  }
  try {
    return { status: 200, body: { source: 'live', collection: toCollection(collects) } }
  } catch {
    return { status: 502, body: { error: 'The Pincast API sent an answer this app could not read.' } }
  }
}

/** The route as Node middleware: Vite mounts it in dev, server/index.js in production. */
export function collectionRoute(env = process.env, fetchImpl = fetch, options = {}) {
  return guarded(async (req, res) => {
    if (refuseMethod(req, res, ['GET', 'HEAD'])) return
    const guest = guestFor(req, res)
    sendJson(res, await readCollection(env, guest, fetchImpl, options), req.method === 'HEAD')
  })
}
