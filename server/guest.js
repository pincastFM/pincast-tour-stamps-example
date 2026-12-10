// The person is a guest on this device: a random token the server makes and keeps in an httpOnly cookie.
// The page can't read it or choose it, and no route takes a person's id from the browser.
import { randomBytes } from 'node:crypto'
import { isTestKey } from '@pincast/api'

export const GUEST_COOKIE = 'pincast_guest'
const TOKEN_RE = /^[a-f0-9]{32}$/
const ONE_YEAR = 60 * 60 * 24 * 365

/** The guest token in the request's cookie, or null when there is none or it isn't one this server makes. */
export function readGuest(req) {
  for (const part of String(req.headers?.cookie || '').split(';')) {
    const at = part.indexOf('=')
    if (at < 0 || part.slice(0, at).trim() !== GUEST_COOKIE) continue
    const token = part.slice(at + 1).trim()
    return TOKEN_RE.test(token) ? token : null
  }
  return null
}

/** True when the page came over https, here or at a proxy in front of this server. */
export const overHttps = req => Boolean(req.socket?.encrypted)
  || String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https'

/** The Set-Cookie value for a guest token: httpOnly, SameSite=Lax, and Secure over https. */
export const guestCookie = (token, secure) =>
  `${GUEST_COOKIE}=${token}; Path=/; Max-Age=${ONE_YEAR}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`

/**
 * This request's guest: the token from its cookie, or a new one, sent back in Set-Cookie.
 * Call it before the answer's headers go out. `fresh` is true for a new guest, who holds nothing yet.
 */
export function guestFor(req, res) {
  const token = readGuest(req)
  if (token) return { token, fresh: false }
  const made = randomBytes(16).toString('hex')
  res.setHeader('Set-Cookie', guestCookie(made, overHttps(req)))
  return { token: made, fresh: true }
}

/**
 * The actor id Pincast gets for this guest. A test key writes only for ids that start test_, so under one
 * the id is test_ and the token; under a live key it is the token itself. A guest token is never a person's id.
 */
export const actorId = (token, key) => (isTestKey(key) ? `test_${token}` : token)
