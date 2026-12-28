// @vitest-environment jsdom
// The page's order of calls: the cards' first answer sets the guest cookie, so nothing is recorded before it.
import { createApp } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { sampleCollects, toCollection } from '../server/collection.js'

let app
afterEach(() => { app?.unmount(); vi.unstubAllGlobals(); vi.resetModules() })

it.each([['answers late', false], ['gets lost', true]])('sends a scanned stamp after it, when the first call for the cards %s', async (_, lost) => {
  const calls = []
  let finish
  const first = new Promise((resolve, reject) => { finish = () => (lost ? reject(new TypeError('Failed to fetch')) : resolve()) })
  vi.stubGlobal('fetch', async (path) => {
    calls.push(path)
    if (path === '/api/found') return Response.json({ recorded: true, stop: { id: 'net-loft', title: 'The Net Loft', number: 1 }, message: 'Stamped.' })
    if (calls.length === 1) await first
    return Response.json({ source: 'live', collection: toCollection(sampleCollects) })
  })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  history.replaceState(null, '', '/stamp?t=token')
  document.body.innerHTML = '<div id="app"></div>'
  app = createApp((await import('../src/VisitorPage.vue')).default)
  app.mount('#app')
  await new Promise(resolve => setTimeout(resolve, 50))
  expect(calls).toEqual(['/api/collection'])

  finish()
  await vi.waitFor(() => expect(calls).toContain('/api/found'))
  expect(calls.indexOf('/api/found')).toBe(1)
})
