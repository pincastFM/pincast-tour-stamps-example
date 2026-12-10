// npm run setup: one command to record real collects.
//
// 1. Stamps: when .env has no STAMP_SECRET or STAFF_PIN, it writes long random ones there. It never prints them.
// 2. The key: with no PINCAST_KEY in .env, it asks Pincast for a test app once (no key or account needed),
//    saves the key in .env readable only by your account, never prints it, sets APP.id in shared/app.js and the
//    goldens to the new app's id, and prints the claim link and the date the test app ends. Each POST /test-apps
//    makes a new app, so a run that finds a key never makes another.
// 3. The set: with the key, it registers data/set.json with PUT /v1/sets/harbor-tour-stamps.
// A key for another app than APP.id is refused, as the routes refuse it: the starter's rule.
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes, randomInt } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'
import { DEFAULT_BASE_URL, Pincast, PincastError, keyInfo } from '@pincast/api'
import { SET_ID } from '../shared/app.js'
import { MIN_PIN_LENGTH, MIN_SECRET_LENGTH, SAMPLE_STAFF_PIN, SAMPLE_STAMP_SECRET } from '../server/stamps.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const APP_ID_RE = /export const APP = \{ id: '([a-z0-9-]{1,64})',/
const TEST_APP_NAME = 'Harbor Tour Stamps'

/** The app id that shared/app.js names. */
export function readAppId(root) {
  const m = APP_ID_RE.exec(readFileSync(join(root, 'shared', 'app.js'), 'utf8'))
  if (!m) throw new Error('APP.id not found in shared/app.js')
  return m[1]
}

/** Puts the new app's id in shared/app.js and in the goldens, which draw it into every card's data-id. */
export function setAppId(root, from, to) {
  const appFile = join(root, 'shared', 'app.js')
  writeFileSync(appFile, readFileSync(appFile, 'utf8').replace(APP_ID_RE, `export const APP = { id: '${to}',`))
  const goldens = join(root, 'test', 'goldens')
  if (!existsSync(goldens)) return
  for (const file of readdirSync(goldens).filter(f => f.endsWith('.html'))) {
    const path = join(goldens, file)
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(`data-id="${from}:`, `data-id="${to}:`))
  }
}

/**
 * Sets these names in .env, keeping its other lines. The new file is made with mode 600 and then moved over
 * .env, so a key or a secret is never in a file anyone else can read.
 */
export function updateEnv(envPath, values) {
  const lines = existsSync(envPath)
    ? readFileSync(envPath, 'utf8').split('\n')
    : ['# Made by npm run setup. This file holds your key and the stamp settings, so keep it private.']
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
  for (const [name, value] of Object.entries(values)) {
    const at = lines.findIndex(l => new RegExp(`^\\s*${name}\\s*=`).test(l))
    if (at >= 0) lines[at] = `${name}=${value}`
    else lines.push(`${name}=${value}`)
  }
  const temp = `${envPath}.new-${randomBytes(6).toString('hex')}`
  try {
    writeFileSync(temp, `${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 })
    renameSync(temp, envPath)
  } finally {
    rmSync(temp, { force: true })
  }
}

// A staff PIN people can type on a phone: four groups of four, from letters and digits that are hard to misread
// (no i, l, o, 0 or 1). Sixteen characters of 31, about 79 bits.
const PIN_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'
export const newStaffPin = () => Array.from({ length: 4 }, () =>
  Array.from({ length: 4 }, () => PIN_LETTERS[randomInt(PIN_LETTERS.length)]).join('')).join('-')
export const newStampSecret = () => randomBytes(32).toString('base64url')

const said = e => (e instanceof PincastError ? `${e.status ?? 'no answer'}${e.code ? ` ${e.code}` : ''}` : 'failed')
const wait = e => (e instanceof PincastError && e.retryAfter != null ? `${e.retryAfter} seconds` : 'a while')

function testAppRefusal(e) {
  if (e instanceof PincastError && e.status === 429) return `Pincast has made all the test apps it makes for now. Wait ${wait(e)}, then run npm run setup again.`
  if (e instanceof PincastError && e.status == null) return "Couldn't reach the Pincast API, so no test app was made. Check your connection, then run npm run setup again."
  return `Pincast didn't make a test app (${said(e)}). See https://docs.pincast.fm for what to do.`
}

function putSetRefusal(e) {
  const code = e instanceof PincastError ? e.code : null
  if (e instanceof PincastError && e.status === 429) return `Too many calls to the Pincast API. Wait ${wait(e)}, then run npm run setup again.`
  if (e instanceof PincastError && e.status == null) return "Couldn't reach the Pincast API. Check your connection, then run npm run setup again."
  if (code?.startsWith('key_')) return `Pincast refused the key in .env (${code}). Check PINCAST_KEY.`
  if (code === 'test_limit_reached') return 'This test app is full. Claim it to raise its limits, then run npm run setup again.'
  const fix = e instanceof PincastError && e.fix ? ` ${e.fix}` : ''
  return `Pincast didn't take the set in data/set.json (${said(e)}).${fix}`
}

/**
 * The whole command. Answers its exit code. It prints nothing that holds the key, the PIN or the secret, and in
 * tests it runs against a local mock: pass env.PINCAST_API and fetchImpl.
 */
export async function runSetup({
  root = ROOT,
  env = process.env,
  fetchImpl = fetch,
  out = text => process.stdout.write(text),
  err = text => process.stderr.write(text),
} = {}) {
  const envPath = join(root, '.env')
  const fileEnv = existsSync(envPath) ? parseEnv(readFileSync(envPath, 'utf8')) : {}
  const baseUrl = (env.PINCAST_API || fileEnv.PINCAST_API || '').trim() || DEFAULT_BASE_URL
  let key = (fileEnv.PINCAST_KEY || '').trim()
  let appId = readAppId(root)

  // 1. The stamp settings. Values already in .env stay as they are; a short or sample one gets a warning.
  const made = {}
  if (!(fileEnv.STAMP_SECRET || '').trim()) made.STAMP_SECRET = newStampSecret()
  if (!(fileEnv.STAFF_PIN || '').trim()) made.STAFF_PIN = newStaffPin()
  if (Object.keys(made).length) {
    try {
      updateEnv(envPath, made)
    } catch (e) {
      err(`Couldn't write ${Object.keys(made).join(' and ')} to .env (${e?.code ?? 'write failed'}). Fix the folder, then run npm run setup again.\n`)
      return 1
    }
    out(`Wrote a long random ${Object.keys(made).join(' and a ')} to .env. The staff page asks for STAFF_PIN: read it there.\n`)
  }
  const pin = (fileEnv.STAFF_PIN || '').trim()
  const secret = (fileEnv.STAMP_SECRET || '').trim()
  if (pin && (pin === SAMPLE_STAFF_PIN || pin.length < MIN_PIN_LENGTH)) {
    out(`STAFF_PIN in .env is the sample or shorter than ${MIN_PIN_LENGTH} characters, so npm start will refuse it. Empty it and run npm run setup again for a long random one.\n`)
  }
  if (secret && (secret === SAMPLE_STAMP_SECRET || secret.length < MIN_SECRET_LENGTH)) {
    out(`STAMP_SECRET in .env is the sample or shorter than ${MIN_SECRET_LENGTH} characters, so npm start will refuse it. Empty it and run npm run setup again for a long random one.\n`)
  }

  // 2. The key.
  if (!key) {
    let app
    try {
      // retries: 0, so this call goes out once, whatever answers.
      app = await new Pincast({ key: null, baseUrl, fetch: fetchImpl, retries: 0 }).postTestApp({ name: TEST_APP_NAME })
    } catch (e) {
      err(`${testAppRefusal(e)}\n`)
      return 1
    }
    try {
      updateEnv(envPath, { PINCAST_KEY: app.key, PINCAST_CLAIM_URL: `"${app.claim.url}"` })
    } catch (e) {
      err(`Pincast made the test app ${app.app.id}, but its key couldn't be saved in .env (${e?.code ?? 'write failed'}). Nobody holds that key now, so that app ends on its own. Fix the folder, then run npm run setup again.\n`)
      return 1
    }
    key = app.key
    try {
      setAppId(root, appId, app.app.id)
    } catch (e) {
      err(`The key is saved in .env, but the app's id couldn't be written (${e?.code ?? 'write failed'}). Set APP.id in shared/app.js to ${app.app.id}, run UPDATE_GOLDENS=1 npm test, then npm run setup again.\n`)
      return 1
    }
    appId = app.app.id
    const endsOn = String(app.app.expiresAt).slice(0, 10)
    out(`Pincast made the test app ${appId}. Its key is saved in .env, which only your account can read and git ignores.\n`)
    out(`shared/app.js and the goldens in test/goldens now name ${appId}.\n\n`)
    out(`To keep this app past ${endsOn}, open this link while signed in to Pincast. It works once, and .env keeps a copy as PINCAST_CLAIM_URL:\n\n  ${app.claim.url}\n\nClaiming the app accepts the Pincast developer terms: https://pincast.fm/developers/terms\n\n`)
  } else {
    const info = keyInfo(key)
    if (!info) {
      err("PINCAST_KEY in .env doesn't have the shape pck_<app id>_<secret>. Check it, or empty it and run npm run setup to make a test app.\n")
      return 1
    }
    if (info.app !== appId) {
      err(`The key in .env is for the app ${info.app}, and shared/app.js names ${appId}. Set APP.id in shared/app.js to ${info.app}, run UPDATE_GOLDENS=1 npm test, then npm run setup again.\n`)
      return 1
    }
    if (!info.test) out('This is a live key: the set is real data, and no API call deletes it.\n')
  }

  // 3. The set.
  const set = JSON.parse(readFileSync(join(root, 'data', 'set.json'), 'utf8'))
  try {
    const answer = await new Pincast({ key, baseUrl, fetch: fetchImpl, retries: 0 }).putSet(SET_ID, set)
    const c = answer.cards
    out(`Pincast has the set ${SET_ID} for ${appId}: ${c.created} cards new, ${c.updated} changed, ${c.unchanged} as they were.\n`)
  } catch (e) {
    err(`${putSetRefusal(e)}\n`)
    return 1
  }
  out('Next: npm run dev, then open http://localhost:5173/staff in one tab and the stamp link it shows in another.\n')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await runSetup()
}
