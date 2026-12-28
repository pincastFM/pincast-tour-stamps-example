// POST /api/found: the stamp check, then the collect, against @pincast/api/mock. The tests never reach Pincast.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startMock } from '@pincast/api/mock'
import { foundRoute, recordStamp } from '../server/found.js'
import { makeStamp } from '../server/stamps.js'
import { GUEST, OTHER_GUEST, cookie, keptLog, localOnly, noNetwork, serve, setCookieToken } from './helpers.js'
import { MOCK_KEY, WRONG_KEY } from './mock-api.js'

const SECRET = 'test-secret-0123456789-0123456789-abcdef'
const PIN = 'k7pm-q2xw-9hrt-c4vn'
const AT = new Date('2026-12-10T15:00:00.000Z')
const later = minutes => new Date(AT.getTime() + minutes * 60 * 1000)
const stamp = (stop = 'net-loft', secret = SECRET, at = AT) => makeStamp(stop, secret, at).token

let api
let server
let log
beforeEach(async () => {
  api = await startMock({ key: MOCK_KEY })
  log = keptLog()
})
afterEach(async () => {
  await api.close()
  if (server) await server.close()
  server = null
})

const env = (extra = {}) => ({ PINCAST_KEY: MOCK_KEY, PINCAST_API: api.url, STAFF_PIN: PIN, STAMP_SECRET: SECRET, ...extra })
const guest = (token = GUEST) => ({ token, fresh: false })
const record = (t, { at = later(2), e = env(), g = guest(), fetchImpl = localOnly, form } = {}) =>
  recordStamp(e, g, form ?? { t }, fetchImpl, { log, now: () => at })
const collects = () => api.requests.filter(r => r.operationId === 'postCollect')
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })

describe('a good stamp', () => {
  it("records the stop's card for this guest, as a test_ id under a test key, with the stamp's time as `at`", async () => {
    const { status, body } = await record(stamp('net-loft'))
    expect(status).toBe(200)
    expect(body).toMatchObject({ recorded: true, stop: { id: 'net-loft', title: 'The Net Loft', number: 1 } })
    expect(body.message).toBeTruthy()
    expect(collects()).toHaveLength(1)
    const sent = collects()[0]
    expect(sent.path).toBe('/sets/harbor-tour-stamps/collects')
    expect(sent.headers['x-pincast-key']).toBe(MOCK_KEY)
    expect(sent.body).toEqual({ card: 'stamp:net-loft', actor: { id: `test_${GUEST}`, source: 'anonymous' }, at: AT.toISOString() })
  })

  it('a phone that scans one stamp twice sends the same `at` both times, so Pincast counts it once', async () => {
    const t = stamp('tide-clock')
    expect((await record(t, { at: later(1) })).status).toBe(200)
    expect((await record(t, { at: later(8) })).status).toBe(200)
    expect(collects().map(r => r.body.at)).toEqual([AT.toISOString(), AT.toISOString()])
  })

  it('a stamp made later at the same stop sends a later `at`: another visit', async () => {
    expect((await record(stamp('tide-clock', SECRET, AT), { at: later(1) })).status).toBe(200)
    expect((await record(stamp('tide-clock', SECRET, later(30)), { at: later(31) })).status).toBe(200)
    expect(collects().map(r => r.body.at)).toEqual([AT.toISOString(), later(30).toISOString()])
  })

  it('a whole group may scan the same code while it lasts: one collect for each phone', async () => {
    const t = stamp('ferry-bell')
    expect((await record(t, { g: guest(GUEST), at: later(1) })).status).toBe(200)
    expect((await record(t, { g: guest(OTHER_GUEST), at: later(9) })).status).toBe(200)
    expect(collects().map(r => r.body.actor.id)).toEqual([`test_${GUEST}`, `test_${OTHER_GUEST}`])
    expect(collects().map(r => r.body.card)).toEqual(['stamp:ferry-bell', 'stamp:ferry-bell'])
  })
})

describe('a stamp the check refuses never reaches Pincast', () => {
  it('expired: 410', async () => {
    const { status, body } = await record(stamp('net-loft'), { at: later(11) })
    expect(status).toBe(410)
    expect(body.error).toContain('ran out')
    expect(api.requests).toHaveLength(0)
  })

  it('forged, with another secret: 403', async () => {
    const { status } = await record(stamp('net-loft', 'forged-secret-0123456789-0123456789-abc'))
    expect(status).toBe(403)
    expect(api.requests).toHaveLength(0)
  })

  it("other stop: one stop's token with another stop's id written in: 403", async () => {
    const [, exp, sig] = stamp('net-loft').split('.')
    const { status } = await record(`far-pier-light.${exp}.${sig}`)
    expect(status).toBe(403)
    expect(api.requests).toHaveLength(0)
  })

  it('missing or broken: 400', async () => {
    expect((await record(undefined, { form: {} })).status).toBe(400)
    expect((await record('net-loft.not-a-stamp')).status).toBe(400)
    expect(api.requests).toHaveLength(0)
  })

  it('a server with no STAMP_SECRET on npm start: 500, with what to set', async () => {
    const { status, body } = await record(stamp(), { e: env({ STAMP_SECRET: '' }) })
    expect(status).toBe(500)
    expect(body.error).toContain('STAMP_SECRET')
    expect(api.requests).toHaveLength(0)
  })
})

describe('with no key', () => {
  it('still checks the stamp, says what it would record, and makes no network call', async () => {
    const e = { STAFF_PIN: PIN, STAMP_SECRET: SECRET }
    const good = await record(stamp('tide-clock'), { e, fetchImpl: noNetwork })
    expect(good.status).toBe(200)
    expect(good.body).toMatchObject({ recorded: false, stop: { id: 'tide-clock', title: 'The Tide Clock' } })
    expect(good.body.message).toBe("With a key, this would record The Tide Clock for this phone's guest.")
    const expired = await record(stamp('tide-clock'), { e, fetchImpl: noNetwork, at: later(12) })
    expect(expired.status).toBe(410)
  })
})

describe('the key', () => {
  it('a key for another app is refused before any call, without repeating its secret', async () => {
    const { status, body } = await record(stamp(), { e: env({ PINCAST_KEY: 'pck_other-app_mock0secret0mock0secret' }) })
    expect(status).toBe(500)
    expect(body.error).toContain('other-app')
    expect(body.error).not.toContain('mock0secret')
    expect(api.requests).toHaveLength(0)
  })

  it('never appears in an answer or a log line, on a refusal either', async () => {
    const { status, body } = await record(stamp(), { e: env({ PINCAST_KEY: WRONG_KEY }) })
    expect(status).toBe(502)
    expect(body.error).toContain('refused this key')
    expect(log.lines).toEqual(['postCollect: 403 key_invalid'])
    for (const text of [JSON.stringify(body), ...log.lines]) {
      expect(text).not.toContain(WRONG_KEY)
      expect(text).not.toContain(MOCK_KEY)
    }
  })

  it('429: passes Retry-After on, and calls once', async () => {
    api.answerNext({ status: 429, code: 'rate_limited', fix: 'Wait.', headers: { 'Retry-After': '7' } })
    const { status, retryAfter, body } = await record(stamp())
    expect(status).toBe(429)
    expect(retryAfter).toBe('7')
    expect(body.error).toContain('Too many calls')
    expect(collects()).toHaveLength(1)
  })
})

describe('the route over HTTP', () => {
  it("takes the person from this device's cookie, never from the body", async () => {
    server = await serve(foundRoute(env(), localOnly, { log }))
    const res = await post(server.url, { t: stamp('net-loft', SECRET, new Date()), actor: { id: 'test_someone-else', source: 'logto' }, person: 'test_someone-else', id: 'test_x' }, { cookie: cookie() })
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(collects()[0].body.actor).toEqual({ id: `test_${GUEST}`, source: 'anonymous' })
  })

  it('never makes a guest for a stamp, and refuses a cookie this server did not make', async () => {
    server = await serve(foundRoute(env(), localOnly, { log }))
    for (const none of ['', 'pincast_guest=someone-else']) {
      const res = await post(server.url, { t: stamp('kipper-row-smokehouse', SECRET, new Date()) }, { cookie: none })
      expect(res.status).toBe(409)
      expect(setCookieToken(res)).toBeNull()
      expect((await res.json()).error).toContain('scan the stamp again')
    }
    expect(api.requests).toHaveLength(0)
  })

  it('a 429 keeps its Retry-After header on the way to the page', async () => {
    api.answerNext({ status: 429, code: 'rate_limited', fix: 'Wait.', headers: { 'Retry-After': '7' } })
    server = await serve(foundRoute(env(), localOnly, { log }))
    const res = await post(server.url, { t: stamp('net-loft', SECRET, new Date()) }, { cookie: cookie() })
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('7')
  })

  it('takes JSON only, by POST only', async () => {
    server = await serve(foundRoute(env(), localOnly, { log }))
    const form = await fetch(server.url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 't=x' })
    expect(form.status).toBe(415)
    const get = await fetch(server.url)
    expect(get.status).toBe(405)
    expect(get.headers.get('allow')).toBe('POST')
    expect(api.requests).toHaveLength(0)
  })
})
