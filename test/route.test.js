// GET /api/collection: this device's guest's cards, against the starter's local mock of the API.
import { afterEach, describe, expect, it } from 'vitest'
import { actorId } from '../server/guest.js'
import { collectionRoute, readCollection } from '../server/route.js'
import { GUEST, OTHER_GUEST, cookie, keptLog, localOnly, noNetwork, serve, setCookieToken } from './helpers.js'
import { MOCK_KEY, WRONG_KEY, heldCard, startMockApi } from './mock-api.js'

let mock
let server
afterEach(async () => {
  if (mock) await mock.close()
  if (server) await server.close()
  mock = null
  server = null
})

const live = (extra = {}) => ({ PINCAST_KEY: MOCK_KEY, PINCAST_API: mock.url, ...extra })
const guest = (token = GUEST) => ({ token, fresh: false })
const heldTitles = body => body.collection.cards.filter(c => c.held).map(c => c.title)

describe('with no key', () => {
  it('answers from the sample and makes no network call', async () => {
    const { status, body } = await readCollection({}, guest(), noNetwork)
    expect(status).toBe(200)
    expect(body.source).toBe('sample')
    expect(body.collection.cards).toHaveLength(6)
    expect(heldTitles(body)).toEqual(['The Net Loft', 'The Tide Clock', 'The Ferry Bell'])
  })

  it('treats a blank key as no key', async () => {
    const { body } = await readCollection({ PINCAST_KEY: '   ' }, guest(), noNetwork)
    expect(body.source).toBe('sample')
  })
})

describe('with a key', () => {
  it("reads the set's collects for this device's guest, as a test_ id under a test key", async () => {
    mock = await startMockApi({ holdings: { [`test_${GUEST}`]: [heldCard('stamp:far-pier-light')] } })
    const { status, body } = await readCollection(live(), guest(), localOnly)
    expect(status).toBe(200)
    expect(body.source).toBe('live')
    expect(heldTitles(body)).toEqual(['The Far Pier Light'])
    expect(mock.calls).toEqual([{ method: 'GET', path: '/v1/sets/harbor-tour-stamps/collects', actors: [`test_${GUEST}`], key: MOCK_KEY }])
  })

  it('a guest the server has just made holds nothing, and costs no call', async () => {
    mock = await startMockApi()
    const { status, body } = await readCollection(live(), { token: GUEST, fresh: true }, localOnly)
    expect(status).toBe(200)
    expect(body.source).toBe('live')
    expect(heldTitles(body)).toEqual([])
    expect(mock.calls).toHaveLength(0)
  })

  it('never sends the key to the browser or the log, on success or on a refusal', async () => {
    mock = await startMockApi({ holdings: { [`test_${GUEST}`]: [heldCard('stamp:net-loft')] } })
    const log = keptLog()
    expect(JSON.stringify((await readCollection(live(), guest(), localOnly, { log })).body)).not.toContain(MOCK_KEY)
    expect(JSON.stringify((await readCollection(live({ PINCAST_KEY: WRONG_KEY }), guest(), localOnly, { log })).body)).not.toContain(WRONG_KEY)
    expect(log.lines).toEqual(['getCollects: 403 key_invalid'])
    expect(log.lines.join('\n')).not.toContain(MOCK_KEY)
    expect(log.lines.join('\n')).not.toContain(WRONG_KEY)
  })

  it('refuses a key for another app before calling the API', async () => {
    mock = await startMockApi()
    const other = 'pck_other-app_mock0secret0mock0secret'
    const { status, body } = await readCollection(live({ PINCAST_KEY: other }), guest(), localOnly)
    expect(status).toBe(500)
    expect(body.error).toContain('other-app')
    expect(body.error).not.toContain('mock0secret')
    expect(mock.calls).toHaveLength(0)
  })

  it('refuses a key with the wrong shape without repeating it', async () => {
    mock = await startMockApi()
    const { status, body } = await readCollection(live({ PINCAST_KEY: 'not-a-key-at-all' }), guest(), localOnly)
    expect(status).toBe(500)
    expect(body.error).not.toContain('not-a-key-at-all')
    expect(mock.calls).toHaveLength(0)
  })

  it('under a live key the actor is the guest token itself', () => {
    expect(actorId(GUEST, MOCK_KEY)).toBe(`test_${GUEST}`)
    expect(actorId(GUEST, 'pck_harbor-tour_sk_live0secret0live0secret')).toBe(GUEST)
  })
})

describe('when the API refuses', () => {
  it('403: says the key was refused', async () => {
    mock = await startMockApi()
    const { status, body } = await readCollection(live({ PINCAST_KEY: WRONG_KEY }), guest(), localOnly, { log: keptLog() })
    expect(status).toBe(502)
    expect(body.error).toContain('refused')
  })

  it('404: says to register the set first', async () => {
    mock = await startMockApi({ sets: [] })
    const { status, body } = await readCollection(live(), guest(), localOnly, { log: keptLog() })
    expect(status).toBe(502)
    expect(body.error).toContain('npm run setup')
  })

  it('429: passes Retry-After on, and calls once', async () => {
    mock = await startMockApi({ limited: true })
    const { status, retryAfter } = await readCollection(live(), guest(), localOnly, { log: keptLog() })
    expect(status).toBe(429)
    expect(retryAfter).toBe('7')
    expect(mock.calls).toHaveLength(1)
  })

  it('an answer for another app is an error, not a crash', async () => {
    mock = await startMockApi({ app: 'other-app' })
    const { status, body } = await readCollection(live(), guest(), localOnly)
    expect(status).toBe(502)
    expect(body.error).toBeTruthy()
  })

  it('an API it cannot reach is a 502', async () => {
    const { status, body } = await readCollection({ PINCAST_KEY: MOCK_KEY, PINCAST_API: 'http://127.0.0.1:9/v1' }, guest(), localOnly, { log: keptLog() })
    expect(status).toBe(502)
    expect(body.error).toContain('reach')
  })
})

describe('the route over HTTP', () => {
  it('answers GET with JSON that is not cached, and gives a new phone a guest cookie', async () => {
    server = await serve(collectionRoute({}, noNetwork))
    const res = await fetch(server.url)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect((await res.json()).source).toBe('sample')
    const set = res.headers.get('set-cookie')
    expect(setCookieToken(res)).toMatch(/^[a-f0-9]{32}$/)
    expect(set).toContain('HttpOnly')
    expect(set).toContain('SameSite=Lax')
    expect(set).not.toContain('Secure')
  })

  it('marks the cookie Secure behind an https proxy, and keeps a cookie it already gave', async () => {
    server = await serve(collectionRoute({}, noNetwork))
    const https = await fetch(server.url, { headers: { 'x-forwarded-proto': 'https' } })
    expect(https.headers.get('set-cookie')).toContain('Secure')
    const again = await fetch(server.url, { headers: { cookie: cookie() } })
    expect(again.headers.get('set-cookie')).toBeNull()
  })

  it('takes no person from the browser: the cookie decides, never ?actor=', async () => {
    mock = await startMockApi({ holdings: { [`test_${GUEST}`]: [heldCard('stamp:net-loft')], [`test_${OTHER_GUEST}`]: [heldCard('stamp:far-pier-light')], 'someone-else': [heldCard('stamp:ferry-bell')] } })
    server = await serve(collectionRoute(live(), localOnly))
    const body = await (await fetch(`${server.url}?actor=someone-else&actor=test_${OTHER_GUEST}`, { headers: { cookie: cookie() } })).json()
    expect(heldTitles(body)).toEqual(['The Net Loft'])
    expect(mock.calls.map(c => c.actors)).toEqual([[`test_${GUEST}`]])
  })

  it('ignores a cookie this server could not have made', async () => {
    mock = await startMockApi()
    server = await serve(collectionRoute(live(), localOnly))
    const res = await fetch(server.url, { headers: { cookie: 'pincast_guest=someone-else' } })
    expect(setCookieToken(res)).toMatch(/^[a-f0-9]{32}$/)
    expect(mock.calls).toHaveLength(0)
  })

  it('refuses anything but GET and HEAD', async () => {
    server = await serve(collectionRoute({}, noNetwork))
    const res = await fetch(server.url, { method: 'POST' })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('GET, HEAD')
  })
})
