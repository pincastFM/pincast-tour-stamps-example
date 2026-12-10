// Who this app is. APP.id is the app id in your key: npm run setup puts it here when it makes a test app, and for a live key you set it yourself.
export const APP = { id: 'test-tourstamps', name: 'Harbor Tour', color: '#1F5F7A' }

// The set this app shows, as it's named in /v1/sets/:set.
export const SET_ID = 'harbor-tour-stamps'

// The app's own face: the kit's destination face draws it, under the id `stamp`.
export const FACES = { stamp: { base: 'destination' } }

// The rarity words on this set's cards, low to high.
export const RARITIES = ['Common', 'Uncommon', 'Rare']

// A card's key is `stamp:` and the stop's id, the same id a stamp's token carries.
export const CARD_PREFIX = 'stamp:'

// How long a stamp lasts once the staff page makes it, in minutes.
export const STAMP_MINUTES = 10
