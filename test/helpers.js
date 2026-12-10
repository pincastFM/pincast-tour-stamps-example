// What the route tests share: a route on a local port, a guest cookie, and a fetch that reaches only 127.0.0.1.
import { createServer } from 'node:http'
import { GUEST_COOKIE } from '../server/guest.js'

/** Serves one Node handler on a free local port: { url, close }. */
export async function serve(handler) {
  const server = createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve) }),
  }
}

export const GUEST = '0123456789abcdef0123456789abcdef'
export const OTHER_GUEST = 'fedcba9876543210fedcba9876543210'
export const cookie = (token = GUEST) => `${GUEST_COOKIE}=${token}`

/** The guest token a Set-Cookie header holds, or null. */
export const setCookieToken = res => new RegExp(`${GUEST_COOKIE}=([a-f0-9]{32})`).exec(res.headers.get('set-cookie') || '')?.[1] ?? null

/** A fetch for the tests: it calls the local mock and refuses any other address. */
export const localOnly = (url, init) => {
  if (!String(url).startsWith('http://127.0.0.1:')) throw new Error(`the tests call the local mock only, not ${url}`)
  return fetch(url, init)
}

/** A fetch that fails the test if anything calls it. */
export const noNetwork = () => { throw new Error('no network call should be made') }

/** A log that keeps its lines, so a test can read them. */
export function keptLog() {
  const lines = []
  const keep = (...parts) => { lines.push(parts.map(String).join(' ')) }
  return { lines, error: keep, warn: keep, log: keep, info: keep }
}
