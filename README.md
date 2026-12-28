# Pincast tour stamps example

A walking tour app where a guide or a partner shop's staff hold up a QR stamp on a phone at each stop, and every visitor who scans it collects that stop's card. Your server checks the stamp, and Pincast records the card, which the [Placecard kit's](https://www.npmjs.com/package/@pincast/placecard-kit) card table then shows. A whole group may scan the same code during the ten minutes it lasts. Pincast doesn't check where a person is: your app decides.

The tour is a made-up Harbor Tour with six stops, and each stamp is a Pincast card.

## Run it

You need Node 20.12 or later, and no key or account.

```sh
git clone https://github.com/pincastFM/pincast-tour-stamps-example
cd pincast-tour-stamps-example
npm ci
npm run dev
```

Open http://localhost:5173. Three sample cards sit on the table. With no key, the app never calls Pincast: the check still runs and says what it would record.

To stamp a card:

1. Open http://localhost:5173/staff, pick a stop and type the sample PIN, `sample-staff-pin`.
2. Open the stamp link under the QR code in a second tab. The page reads "Stamped:" and the stop's name.

`npm run dev` uses a sample `STAFF_PIN` and `STAMP_SECRET` when `.env` sets none, and `npm start` refuses them.

### On a phone

Start the dev server with `npm run dev:phone` instead, and open the staff page at the Network address it prints, so the QR code points there. Then scan the code with a phone on the same Wi-Fi.

## Record real collects

```sh
npm run setup
```

With no `PINCAST_KEY` in `.env`, setup asks Pincast for a test app, which needs no account. It saves the key in `.env` without printing it (only your account can read the file, and git ignores it), writes the test app's id into `shared/app.js` and the goldens, and prints the date the test app ends and a one-time link that keeps it past that date when you open it signed in to Pincast. Claiming the app accepts the Pincast developer terms (https://pincast.fm/developers/terms). Then it registers the set `harbor-tour-stamps` from `data/set.json`. The set's `meta.listed` is `false`, which keeps it off the Placecard map and front page. Setup also writes a long random `STAMP_SECRET` and `STAFF_PIN` into `.env` when it holds none, and never prints them. From then on, the staff page asks for the `STAFF_PIN` in `.env`.

Each request for a test app makes a new one, so setup asks only when `.env` has no key. With a key there, it sends the set again and nothing else. It refuses a key for any app other than `APP.id` in `shared/app.js`, and says what to change.

Run `npm run dev` again. The line at the top reads "Live from the Pincast API: the stamps collected on this phone.", and each scan of a fresh stamp records that stop's card for the guest on this phone. A test key writes only for test people, whose ids start `test_`, so the app sends `test_` plus the guest's token as the person's id.

Building on Pincast is free: keys, the card kit, sign-in, test apps and a listing cost nothing.

## How the check works

1. When staff type the PIN on the staff page, the server hashes it and `STAFF_PIN` and compares them in constant time.
2. It makes a token from the stop's id, a time ten minutes on, and an HMAC-SHA256 of those two keyed with `STAMP_SECRET`. The QR code and the link both open `/stamp?t=<token>`.
3. A visitor's phone opens the link. The page takes the token out of the address bar, waits for its first call, `GET /api/collection`, then sends the token to `POST /api/found`.
4. The server checks the token's shape, then its signature (a constant-time compare), then that the stop is on the tour, then the time. A token someone edits to another stop's id or a later time fails the signature.
5. Then it records the card: `postCollect('harbor-tour-stamps', { card: 'stamp:<stop>', actor: { id, source: 'anonymous' }, at })`. The person is this phone's guest, from a cookie the server made. `at` is the time the staff page made the stamp, so a second scan of one stamp changes nothing, and a stamp made later at the same stop counts as another visit.
6. Only `GET /api/collection` makes a guest. A stamp from a phone with no guest cookie answers 409 and records nothing: if this route made the guest and its answer got lost, the next scan would come from a second person.

## What the check can't stop

Anyone who sees the QR code while it lasts can use it, and a visitor can text a photo of it to a friend. One shared PIN stands in for staff accounts. For checks that need no staff, the [park trail example](https://github.com/pincastFM/pincast-park-trail-example) checks the phone's location, which anyone can fake, and the [mural walk example](https://github.com/pincastFM/pincast-mural-walk-example) asks for the code on a plaque, which works for anyone who has it.

Make `STAMP_SECRET` and `STAFF_PIN` long random values, and keep them out of the repository: in `.env`, which git ignores, or in your host's settings. Anyone who holds `STAMP_SECRET` can make stamps, and anyone who holds `STAFF_PIN` can open the staff page.

## Where things are

| File | What it does |
| :- | :- |
| `server/stamps.js` | The presence check: makes and checks stamps, compares the PIN, reads `STAFF_PIN` and `STAMP_SECRET`. |
| `server/staff.js` | `/api/staff`: the stops, and for the right PIN a new stamp with its link and QR code. |
| `server/qr.js` | The stamp's link as a QR code in SVG, with [qrcode-generator](https://www.npmjs.com/package/qrcode-generator) (MIT). |
| `server/found.js` | `POST /api/found`: checks the stamp, then records the collect. |
| `server/route.js` | `GET /api/collection`: this phone's cards. |
| `server/guest.js` | The guest cookie, and the actor id the server sends Pincast for it. |
| `server/pincast.js` | The one file that reads the key: the `@pincast/api` client, and a sentence for each refusal. |
| `server/index.js` | The production server. In development, Vite mounts the same routes. |
| `scripts/setup.js` | `npm run setup`. |
| `shared/app.js` | The app's id, name and color, its set, its face, its rarity words and how long a stamp lasts. |
| `data/set.json` | The set and its six cards: the exact body of `PUT /v1/sets/harbor-tour-stamps`. It holds no stamp settings. The API doesn't send a set's cards back, so the app keeps this copy. |
| `data/sample-collects.json` | A saved answer of `GET /v1/sets/:set/collects`, which the app shows when there's no key. |
| `src/VisitorPage.vue` | The card table, and the stamp's landing panel. |
| `src/StaffPage.vue` | The staff page: stop, PIN, QR code and countdown. |
| `src/harbor.css` | The theme, and the app's own face under `.ttf[data-face="stamp"]`. |
| `test/` | The tests. None of them reach Pincast. |

The settings live in `.env` (see `.env.example`): `PINCAST_KEY`, `PINCAST_CLAIM_URL` after setup, `STAFF_PIN`, `STAMP_SECRET`, and `PUBLIC_URL`, the address visitors' phones open when it differs from the address you opened the staff page on.

## Three rules this app follows

- **The key stays on the server.** In the running app, only `server/pincast.js` reads it, and `npm run setup` reads it from `.env`. The server sends the page the finished collection.
- **The browser never chooses the person.** The server makes a random guest token, keeps it in an `HttpOnly`, `SameSite=Lax` cookie (and marks it `Secure` over HTTPS) and reads it back. No route takes a person's id from the page: the server sets it from the guest cookie.
- **Presence data stays in the app.** `STAMP_SECRET` and `STAFF_PIN` live in the server's settings, never in `data/set.json`, the page's code or a call to Pincast.

## Check it

```sh
npm test        # 77 tests, none of which reach Pincast
npm run build   # builds the page into dist
npm start       # serves dist and the routes on http://127.0.0.1:4173
```

The tests cover good, expired, forged and other-stop stamps; right, wrong and missing PINs; a whole group on one code; a test key always sending a `test_` id; the browser unable to set the person; the stamp's time sent as `at`, the same on a second scan; no network call with no key; the key in no answer and no log line; `npm run setup` against a local mock; and the kit's conformance suite.

A change to the theme or the face's markup changes the goldens in `test/goldens`. Write them again with `npm run goldens`, then read the difference.

## Next

- **A live key.** A live key writes real data, and no API call deletes it. [Test and live](https://docs.pincast.fm/concepts/test-and-live) covers taking an app live on the dashboard, which makes the key. Put it in `.env` as `PINCAST_KEY`, set `APP.id` in `shared/app.js` to your app's id (the part of the key between `pck_` and the next underscore), run `npm run goldens`, then `npm run setup`. Under a live key, the app sends the guest's token itself as the person's id.
- **Sign-in and claims.** A guest's cards belong to the cookie on one phone. When the guest signs in, a claim moves the cards to them. From then on one Pincast account holds them, and Placecard, where a person sees every card they've collected, shows them all. See [docs.pincast.fm](https://docs.pincast.fm).
- **Using a coding agent?** `npx skills add pincastFM/skills`

## License

MIT. See [LICENSE](LICENSE).
