// The presence check on its own: making and checking stamps, the staff PIN, and the stamp settings.
import { describe, expect, it } from 'vitest'
import {
  MIN_PIN_LENGTH, MIN_SECRET_LENGTH, SAMPLE_STAFF_PIN, SAMPLE_STAMP_SECRET, STAMP_MINUTES,
  checkStamp, makeStamp, pinMatches, stampSettings,
} from '../server/stamps.js'
import { createHmac } from 'node:crypto'

const SECRET = 'test-secret-0123456789-0123456789-abcdef'
const OTHER_SECRET = 'other-secret-0123456789-0123456789-abcdef'
const AT = new Date('2026-12-10T15:00:00.000Z')
const later = minutes => new Date(AT.getTime() + minutes * 60 * 1000)
const parts = token => token.split('.')

describe('a stamp', () => {
  it('holds the stop, a time ten minutes on, and a signature', () => {
    const { token, expiresAt } = makeStamp('net-loft', SECRET, AT)
    const [stop, exp, sig] = parts(token)
    expect(STAMP_MINUTES).toBe(10)
    expect(stop).toBe('net-loft')
    expect(Number(exp)).toBe(AT.getTime() / 1000 + 600)
    expect(expiresAt).toBe('2026-12-10T15:10:00.000Z')
    expect(sig).toBe(createHmac('sha256', SECRET).update(`net-loft.${exp}`).digest('base64url'))
  })

  it('is good for its stop until it runs out, for anyone who scans it', () => {
    const { token } = makeStamp('ferry-bell', SECRET, AT)
    for (const when of [AT, later(5), later(10)]) {
      const checked = checkStamp(token, SECRET, when)
      expect(checked.ok).toBe(true)
      expect(checked.stop).toMatchObject({ id: 'ferry-bell', card: 'stamp:ferry-bell', title: 'The Ferry Bell' })
    }
  })

  it('expired: refused with 410 and a sentence that says to ask for a new one', () => {
    const { token } = makeStamp('ferry-bell', SECRET, AT)
    const checked = checkStamp(token, SECRET, new Date(later(10).getTime() + 1000))
    expect(checked).toMatchObject({ ok: false, status: 410 })
    expect(checked.error).toContain('ran out')
    expect(checked.error).toContain('The Ferry Bell')
    expect(checkStamp(token, SECRET, later(13)).error).toContain('3 minutes ago')
  })

  it('forged: a token signed with another secret is refused with 403', () => {
    const { token } = makeStamp('net-loft', OTHER_SECRET, AT)
    expect(checkStamp(token, SECRET, AT)).toMatchObject({ ok: false, status: 403 })
  })

  it("other stop: one stop's token with another stop's id written in is refused", () => {
    const [, exp, sig] = parts(makeStamp('net-loft', SECRET, AT).token)
    expect(checkStamp(`far-pier-light.${exp}.${sig}`, SECRET, AT)).toMatchObject({ ok: false, status: 403 })
  })

  it('a later time written into a good token is refused', () => {
    const [stop, exp, sig] = parts(makeStamp('net-loft', SECRET, AT).token)
    expect(checkStamp(`${stop}.${Number(exp) + 3600}.${sig}`, SECRET, later(30))).toMatchObject({ ok: false, status: 403 })
  })

  it('a signature changed in one character is refused', () => {
    const { token } = makeStamp('net-loft', SECRET, AT)
    const last = token.at(-1) === 'A' ? 'B' : 'A'
    expect(checkStamp(token.slice(0, -1) + last, SECRET, AT)).toMatchObject({ ok: false, status: 403 })
  })

  it('a signed token for a stop that is not on the tour is refused with 404', () => {
    const exp = AT.getTime() / 1000 + 600
    const sig = createHmac('sha256', SECRET).update(`old-boathouse.${exp}`).digest('base64url')
    expect(checkStamp(`old-boathouse.${exp}.${sig}`, SECRET, AT)).toMatchObject({ ok: false, status: 404 })
  })

  it('missing or broken: refused with 400', () => {
    for (const bad of [undefined, null, '', '   ', 42, { t: 'x' }]) {
      expect(checkStamp(bad, SECRET, AT)).toMatchObject({ ok: false, status: 400 })
    }
    for (const bad of ['net-loft', 'net-loft.123', 'Net-Loft.1796900000.' + 'A'.repeat(43), 'net-loft.1796900000.' + 'A'.repeat(42), 'x'.repeat(400)]) {
      expect(checkStamp(bad, SECRET, AT)).toMatchObject({ ok: false, status: 400 })
    }
  })
})

describe('the staff PIN', () => {
  it('matches only the PIN itself, with spaces round it trimmed', () => {
    expect(pinMatches('k7pm-q2xw-9hrt-c4vn', 'k7pm-q2xw-9hrt-c4vn')).toBe(true)
    expect(pinMatches('  k7pm-q2xw-9hrt-c4vn ', 'k7pm-q2xw-9hrt-c4vn')).toBe(true)
    expect(pinMatches('k7pm-q2xw-9hrt-c4vm', 'k7pm-q2xw-9hrt-c4vn')).toBe(false)
    expect(pinMatches('k7pm', 'k7pm-q2xw-9hrt-c4vn')).toBe(false)
    expect(pinMatches('', 'k7pm-q2xw-9hrt-c4vn')).toBe(false)
    expect(pinMatches(undefined, 'k7pm-q2xw-9hrt-c4vn')).toBe(false)
  })
})

describe('the stamp settings', () => {
  const good = { STAFF_PIN: 'k7pm-q2xw-9hrt-c4vn', STAMP_SECRET: SECRET }

  it('takes long values from the environment', () => {
    expect(stampSettings(good)).toEqual({ ok: true, pin: good.STAFF_PIN, secret: SECRET, sample: false })
  })

  it('under npm run dev, a setting left out takes its sample value', () => {
    expect(stampSettings({}, { allowSample: true })).toEqual({ ok: true, pin: SAMPLE_STAFF_PIN, secret: SAMPLE_STAMP_SECRET, sample: true })
    expect(stampSettings({ STAFF_PIN: good.STAFF_PIN }, { allowSample: true })).toMatchObject({ ok: true, pin: good.STAFF_PIN, secret: SAMPLE_STAMP_SECRET })
  })

  it('the production server refuses missing, sample and short values, and never repeats one', () => {
    expect(stampSettings({}).error).toContain('STAFF_PIN')
    expect(stampSettings({ STAFF_PIN: good.STAFF_PIN }).error).toContain('STAMP_SECRET')
    expect(stampSettings({ ...good, STAFF_PIN: SAMPLE_STAFF_PIN }).error).toContain('npm run dev')
    expect(stampSettings({ ...good, STAMP_SECRET: SAMPLE_STAMP_SECRET }).error).toContain('npm run dev')
    const shortPin = stampSettings({ ...good, STAFF_PIN: 'x'.repeat(MIN_PIN_LENGTH - 1) })
    expect(shortPin).toMatchObject({ ok: false })
    expect(shortPin.error).not.toContain('x'.repeat(MIN_PIN_LENGTH - 1))
    const shortSecret = stampSettings({ ...good, STAMP_SECRET: 'y'.repeat(MIN_SECRET_LENGTH - 1) })
    expect(shortSecret).toMatchObject({ ok: false })
    expect(shortSecret.error).not.toContain('y'.repeat(MIN_SECRET_LENGTH - 1))
  })
})
