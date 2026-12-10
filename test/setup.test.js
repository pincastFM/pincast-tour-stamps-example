// npm run setup, run only against @pincast/api/mock in a copy of this app. It never reaches Pincast:
// every call goes through a fetch that refuses any address but the local mock.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { keyInfo } from '@pincast/api'
import { startMock } from '@pincast/api/mock'
import { readAppId, runSetup } from '../scripts/setup.js'
import { localOnly } from './helpers.js'

const here = dirname(fileURLToPath(import.meta.url))
const app = resolve(here, '..')
const MADE_APP = 'test-k3f7x2m4qa' // the test app in the API file's example answer, which the mock gives

let root
let api
let printed
const run = () => runSetup({ root, env: { PINCAST_API: api.url }, fetchImpl: localOnly, out: t => { printed.out += t }, err: t => { printed.err += t } })
const envFile = () => parseEnv(readFileSync(join(root, '.env'), 'utf8'))
const ops = () => api.requests.map(r => r.operationId)

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tour-stamps-setup-'))
  for (const dir of ['shared', 'data', 'test/goldens']) cpSync(join(app, dir), join(root, dir), { recursive: true })
  api = await startMock()
  printed = { out: '', err: '' }
})
afterEach(async () => {
  await api.close()
  rmSync(root, { recursive: true, force: true })
})

describe('npm run setup with no .env', () => {
  it('makes one test app, saves its key with mode 600 without printing it, then registers the set', async () => {
    const before = readAppId(root)
    expect(await run()).toBe(0)
    expect(ops()).toEqual(['postTestApp', 'putSet'])

    const env = envFile()
    expect(keyInfo(env.PINCAST_KEY)).toMatchObject({ app: MADE_APP, test: true })
    expect(env.PINCAST_CLAIM_URL).toMatch(/^https:\/\/pincast\.fm\/developers\/claim#code=pcc_/)
    expect(statSync(join(root, '.env')).mode & 0o777).toBe(0o600)
    expect(printed.out + printed.err).not.toContain(env.PINCAST_KEY)
    expect(printed.out).toContain(env.PINCAST_CLAIM_URL)
    expect(printed.out).toContain('2026-11-29')

    expect(readAppId(root)).toBe(MADE_APP)
    const golden = readFileSync(join(root, 'test/goldens/tour-stamps.table-phone.html'), 'utf8')
    expect(golden).toContain(`data-id="${MADE_APP}:harbor-tour-stamps:`)
    expect(golden).not.toContain(`data-id="${before}:`)

    const put = api.requests[1]
    expect(put.path).toBe('/sets/harbor-tour-stamps')
    expect(put.headers['x-pincast-key']).toBe(env.PINCAST_KEY)
    expect(put.body).toEqual(JSON.parse(readFileSync(join(root, 'data/set.json'), 'utf8')))
  })

  it('writes a long random STAMP_SECRET and STAFF_PIN, and never prints them', async () => {
    expect(await run()).toBe(0)
    const env = envFile()
    expect(env.STAMP_SECRET).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(env.STAFF_PIN).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
    expect(printed.out + printed.err).not.toContain(env.STAMP_SECRET)
    expect(printed.out + printed.err).not.toContain(env.STAFF_PIN)
    expect(printed.out).toContain('STAFF_PIN')
  })
})

describe('npm run setup with a key in .env', () => {
  const keyFor = id => `pck_${id}_mock0secret0mock0secret`

  it('never asks for a test app again: it only sends the set, and keeps the stamp settings it finds', async () => {
    const appId = readAppId(root)
    writeFileSync(join(root, '.env'), `PINCAST_KEY=${keyFor(appId)}\nSTAFF_PIN=kept-pin-0123456789\nSTAMP_SECRET=kept-secret-0123456789-0123456789-abc\n`, { mode: 0o600 })
    expect(await run()).toBe(0)
    expect(ops()).toEqual(['putSet'])
    const env = envFile()
    expect(env.PINCAST_KEY).toBe(keyFor(appId))
    expect(env.STAFF_PIN).toBe('kept-pin-0123456789')
    expect(env.STAMP_SECRET).toBe('kept-secret-0123456789-0123456789-abc')
    expect(printed.out + printed.err).not.toContain('mock0secret')
  })

  it('refuses a key for another app before any call', async () => {
    writeFileSync(join(root, '.env'), `PINCAST_KEY=${keyFor('test-aaaaaaaaaa')}\n`, { mode: 0o600 })
    expect(await run()).toBe(1)
    expect(api.requests).toHaveLength(0)
    expect(printed.err).toContain('test-aaaaaaaaaa')
    expect(printed.err).not.toContain('mock0secret')
  })

  it('refuses a key with the wrong shape without repeating it', async () => {
    writeFileSync(join(root, '.env'), 'PINCAST_KEY=not-a-key-at-all\n', { mode: 0o600 })
    expect(await run()).toBe(1)
    expect(api.requests).toHaveLength(0)
    expect(printed.err).not.toContain('not-a-key-at-all')
  })

  it('warns about a sample STAFF_PIN without changing it', async () => {
    writeFileSync(join(root, '.env'), `PINCAST_KEY=${keyFor(readAppId(root))}\nSTAFF_PIN=sample-staff-pin\n`, { mode: 0o600 })
    expect(await run()).toBe(0)
    expect(envFile().STAFF_PIN).toBe('sample-staff-pin')
    expect(printed.out).toContain('npm start will refuse it')
  })
})

describe('when Pincast refuses', () => {
  it('a test app limit: one call, no key written, and when to try again', async () => {
    api.answerNext({ status: 429, code: 'test_apps_limit', fix: 'Try tomorrow.', headers: { 'Retry-After': '3600' } })
    expect(await run()).toBe(1)
    expect(ops()).toEqual(['postTestApp'])
    expect(envFile().PINCAST_KEY).toBeUndefined()
    expect(printed.err).toContain('3600 seconds')
  })
})
