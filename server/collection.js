import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ttFromAppSet } from '@pincast/placecard-kit/registry'
import { APP, CARD_PREFIX, FACES, RARITIES, SET_ID } from '../shared/app.js'

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data')
const readData = file => JSON.parse(readFileSync(join(dataDir, file), 'utf8'))

// The API doesn't return a set's cards, so the app keeps the set it sent to PUT /v1/sets/:set.
export const set = { id: SET_ID, app: APP.id, ...readData('set.json') }

// A saved answer of GET /v1/sets/:set/collects, so the app runs with no key.
export const sampleCollects = { ...readData('sample-collects.json'), app: APP.id, set: SET_ID }

// The tour's stops in walking order. A stop's id is its card's key without `stamp:`, and it is the id a stamp carries.
export const stops = set.cards
  .filter(c => c.key.startsWith(CARD_PREFIX))
  .map(c => ({ id: c.key.slice(CARD_PREFIX.length), card: c.key, title: c.title, number: c.data?.number ?? 0 }))
  .sort((a, b) => a.number - b.number)

export const stopById = id => stops.find(s => s.id === id) ?? null

// One person's collects (or null when there are none to read) as the collection the table draws.
export const toCollection = collects => ttFromAppSet(set, collects, {
  apps: [APP],
  faces: FACES,
  rarities: { [APP.id]: RARITIES },
  // The open card's button. Unset, it reads "Open in Harbor Tour", which a phone cuts off in a wide font.
  rules: { [APP.id]: { set: () => ({ action: 'Open' }) } },
})
