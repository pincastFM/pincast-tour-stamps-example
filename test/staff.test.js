// /api/staff: the stops, the PIN, and the stamp it makes. These calls never reach Pincast.
import { afterEach, describe, expect, it } from 'vitest'
import { baseUrlFor, makeStaffStamp, staffRoute } from '../server/staff.js'
import { SAMPLE_STAFF_PIN, SAMPLE_STAMP_SECRET, checkStamp } from '../server/stamps.js'
import { qrPath } from '../server/qr.js'
import { serve } from './helpers.js'

const PIN = 'k7pm-q2xw-9hrt-c4vn'
const SECRET = 'test-secret-0123456789-0123456789-abcdef'
const ENV = { STAFF_PIN: PIN, STAMP_SECRET: SECRET }
const AT = new Date('2026-12-10T15:00:00.000Z')

let server
afterEach(async () => { if (server) await server.close(); server = null })

const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })

describe('GET /api/staff', () => {
  it('lists the stops and says the settings are ready, without the PIN or the secret', async () => {
    server = await serve(staffRoute(ENV))
    const res = await fetch(server.url)
    const text = await res.text()
    const body = JSON.parse(text)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(body).toMatchObject({ ready: true, sample: false, minutes: 10 })
    expect(body.stops.map(s => s.id)).toEqual(['net-loft', 'tide-clock', 'cleat-street-chandlery', 'ferry-bell', 'kipper-row-smokehouse', 'far-pier-light'])
    expect(text).not.toContain(PIN)
    expect(text).not.toContain(SECRET)
  })

  it('under npm run dev with nothing set, says it runs on the sample settings', async () => {
    server = await serve(staffRoute({}, { allowSample: true }))
    const body = await (await fetch(server.url)).json()
    expect(body).toMatchObject({ ready: true, sample: true })
    expect(JSON.stringify(body)).not.toContain(SAMPLE_STAMP_SECRET)
  })

  it('on the production server with nothing set, says what to set', async () => {
    server = await serve(staffRoute({}))
    const body = await (await fetch(server.url)).json()
    expect(body.ready).toBe(false)
    expect(body.error).toContain('STAFF_PIN')
  })
})

describe('POST /api/staff', () => {
  it('the right PIN gets a stamp: a link on this address, good for ten minutes, and its QR code', async () => {
    server = await serve(staffRoute(ENV, { now: () => AT }))
    const res = await post(server.url, { pin: PIN, stop: 'cleat-street-chandlery' })
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.stop).toEqual({ id: 'cleat-street-chandlery', title: 'Cleat Street Chandlery' })
    expect(body.url.startsWith(`${server.url}stamp?t=cleat-street-chandlery.`)).toBe(true)
    expect(body.expiresAt).toBe('2026-12-10T15:10:00.000Z')
    expect(body.minutes).toBe(10)
    const token = new URL(body.url).searchParams.get('t')
    expect(checkStamp(token, SECRET, AT)).toMatchObject({ ok: true, stop: { id: 'cleat-street-chandlery' } })
    expect(body.qr).toEqual(qrPath(body.url))
    // The top left finder pattern's first row: seven dark modules, inside the four-module quiet zone.
    expect(body.qr.path.startsWith('M4 4h7v1h-7z')).toBe(true)
    expect(JSON.stringify(body)).not.toContain(PIN)
    expect(JSON.stringify(body)).not.toContain(SECRET)
  })

  it('a wrong PIN gets 403 and no stamp, whatever the stop', async () => {
    server = await serve(staffRoute(ENV))
    for (const stop of ['net-loft', 'no-such-stop']) {
      const res = await post(server.url, { pin: 'k7pm-q2xw-9hrt-c4vm', stop })
      const body = await res.json()
      expect(res.status).toBe(403)
      expect(body).toEqual({ error: "That isn't the staff PIN." })
    }
  })

  it('the sample PIN works only under npm run dev', async () => {
    const dev = await serve(staffRoute({}, { allowSample: true }))
    expect((await post(dev.url, { pin: SAMPLE_STAFF_PIN, stop: 'net-loft' })).status).toBe(200)
    await dev.close()
    server = await serve(staffRoute({ STAFF_PIN: SAMPLE_STAFF_PIN, STAMP_SECRET: SAMPLE_STAMP_SECRET }))
    const res = await post(server.url, { pin: SAMPLE_STAFF_PIN, stop: 'net-loft' })
    expect(res.status).toBe(500)
    expect((await res.json()).error).toContain('npm run dev')
  })

  it('a missing PIN is 400 and an unknown stop is 404', async () => {
    server = await serve(staffRoute(ENV))
    expect((await post(server.url, { stop: 'net-loft' })).status).toBe(400)
    expect((await post(server.url, { pin: '  ', stop: 'net-loft' })).status).toBe(400)
    expect((await post(server.url, { pin: PIN, stop: 'old-boathouse' })).status).toBe(404)
    expect((await post(server.url, { pin: PIN })).status).toBe(404)
  })

  it('takes JSON only, and GET, HEAD or POST', async () => {
    server = await serve(staffRoute(ENV))
    const form = await fetch(server.url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `pin=${PIN}&stop=net-loft` })
    expect(form.status).toBe(415)
    const put = await fetch(server.url, { method: 'PUT' })
    expect(put.status).toBe(405)
    expect(put.headers.get('allow')).toBe('GET, HEAD, POST')
  })
})

describe("the stamp link's address", () => {
  const req = (host, headers = {}) => ({ headers: { host, ...headers }, socket: {} })

  it('is PUBLIC_URL when it is set', () => {
    expect(baseUrlFor(req('127.0.0.1:5173'), { PUBLIC_URL: 'https://tour.example.org/' })).toBe('https://tour.example.org')
    const made = makeStaffStamp(ENV, { pin: PIN, stop: 'net-loft' }, baseUrlFor(req('x'), { PUBLIC_URL: 'https://tour.example.org' }), { now: () => AT })
    expect(made.body.url.startsWith('https://tour.example.org/stamp?t=net-loft.')).toBe(true)
  })

  it('else the address the staff page came to, https behind an https proxy', () => {
    expect(baseUrlFor(req('192.168.1.20:5173'), {})).toBe('http://192.168.1.20:5173')
    expect(baseUrlFor(req('tour.example.org', { 'x-forwarded-proto': 'https' }), {})).toBe('https://tour.example.org')
  })

  it('refuses a Host or PUBLIC_URL it cannot use, with a sentence', () => {
    expect(baseUrlFor(req('evil.example/path?x=1'), {})).toBeNull()
    expect(baseUrlFor(req(''), {})).toBeNull()
    expect(baseUrlFor(req('x'), { PUBLIC_URL: 'javascript:alert(1)' })).toBeNull()
    expect(baseUrlFor(req('x'), { PUBLIC_URL: 'not a url' })).toBeNull()
    const made = makeStaffStamp(ENV, { pin: PIN, stop: 'net-loft' }, null)
    expect(made.status).toBe(500)
    expect(made.body.error).toContain('PUBLIC_URL')
  })
})
