# Pincast tour stamps example

A walking tour app where the guide or a partner shop's staff hold up a QR stamp at each stop, and every visitor who scans it collects that stop's card. Your server checks the stamp, Pincast records the card, and the [Placecard kit's](https://www.npmjs.com/package/@pincast/placecard-kit) card table shows it. Each stamp is a Pincast card.

Pincast doesn't check where a person is: your app decides.

## Run it

You need Node 20.12 or later. No key and no account.

```sh
git clone https://github.com/pincastFM/pincast-tour-stamps-example
cd pincast-tour-stamps-example
npm ci
npm run dev
```

Open http://localhost:5173. Three sample cards from the six stops of a made-up Harbor Tour are on the table. With no key, the app never calls Pincast. The stamp check still runs and says what it would record.

To stamp a card:

1. Open http://localhost:5173/staff, pick a stop and type the sample PIN, `sample-staff-pin`.
2. Open the stamp link under the QR code in a second tab. It reads "Stamped: <stop>".

`npm run dev` uses a sample `STAFF_PIN` and `STAMP_SECRET` when `.env` sets none. `npm start` refuses them.

To scan with a real phone, start the app with `npm run dev -- --host` and open the staff page at the network address Vite prints, so the QR code points there. The phone has to be on the same network.

## Record real collects

```sh
npm run setup
```

With no `PINCAST_KEY` in `.env`, setup makes a test app with no account and saves its key in `.env` without printing it. It also writes a long random `STAMP_SECRET` and `STAFF_PIN` there, registers the set in `data/set.json`, and prints the claim link and the date the test app ends. Run it again any time: with a key in `.env`, it only sends the set. From then on, the staff page asks for the `STAFF_PIN` in `.env`.

A test key writes only for test people, whose ids start `test_`, so the app sends `test_` and the phone's guest token.

Building on Pincast is free: keys, the card kit, sign-in, test apps and a listing cost nothing.

## How the check works

1. On the staff page, the server compares the PIN with `STAFF_PIN` (both hashed, then compared in constant time).
2. It makes a token: the stop's id, a time 10 minutes on, and an HMAC-SHA256 of those two keyed with `STAMP_SECRET`. The QR code and the link both open `/stamp?t=<token>`.
3. A visitor's phone opens the link. The page takes the token out of the address bar and sends it to `POST /api/found`.
4. The server checks the token's shape, then its signature (a constant-time compare), then that the stop is on the tour, then the time. A token with another stop's id or a later time written in fails the signature.
5. Then it records the card: `postCollect('harbor-tour-stamps', { card: 'stamp:<stop>', actor: { id, source: 'anonymous' }, at })`. The person is this phone's guest, from a cookie the server made.

A whole group may scan the same code while it lasts.

## What the check can't stop

Anyone who sees the QR code while it lasts can use it, a photo forwarded to a friend included, so this is a light check. One shared PIN stands in for staff accounts, and a phone that scans the same code twice records the card twice. For checks that need no staff, see the park trail example (the phone's location, which can be faked) and the mural walk example (a code on a plaque, which works for anyone who has it).

`STAMP_SECRET` and `STAFF_PIN` must be long random values kept out of the repository. Anyone who holds `STAMP_SECRET` can make stamps, and anyone who holds `STAFF_PIN` can open the staff page. Keep them in `.env`, which git ignores, or in your host's settings.

## Where things are

| File | What it does |
| :- | :- |
| `shared/app.js` | The app's id, name and color, its set, its face, its rarity words and how long a stamp lasts. |
| `data/set.json` | The set and its six cards: the exact body of `PUT /v1/sets/harbor-tour-stamps`. It holds no stamp settings. |
| `data/sample-collects.json` | A saved answer of `GET /v1/sets/:set/collects`, used when there's no key. |
| `server/stamps.js` | The presence check: makes and checks stamps, compares the PIN, reads `STAFF_PIN` and `STAMP_SECRET`. |
| `server/staff.js` | `/api/staff`: the stops, and a new stamp with its link and QR code for the right PIN. |
| `server/qr.js` | The stamp's link as a QR code in SVG, with [qrcode-generator](https://www.npmjs.com/package/qrcode-generator) (MIT). |
| `server/found.js` | `POST /api/found`: checks the stamp, then records the collect. |
| `server/route.js` | `GET /api/collection`: this phone's cards. |
| `server/guest.js` | The guest cookie, and the actor id Pincast gets for it. |
| `server/pincast.js` | The one file that reads the key: the client, and a sentence for each refusal. |
| `server/index.js` | The production server. In development, Vite mounts the same routes. |
| `scripts/setup.js` | `npm run setup`. |
| `src/VisitorPage.vue` | The card table, and the stamp's landing panel. |
| `src/StaffPage.vue` | The staff page: stop, PIN, QR code and countdown. |
| `src/harbor.css` | The theme, and the app's own face under `.ttf[data-face="stamp"]`. |

The settings live in `.env` (see `.env.example`): `PINCAST_KEY`, `STAFF_PIN`, `STAMP_SECRET`, and `PUBLIC_URL`, the address visitors' phones open when it differs from the one the staff page was opened on.

## Three rules this app follows

- **The key stays on the server.** In the running app, only `server/pincast.js` reads it; `npm run setup` reads it from `.env`. The page gets the finished collection.
- **The browser never chooses the person.** The server makes a random guest token, keeps it in an httpOnly cookie, and reads it back. No route takes a person's id from the page.
- **Presence data stays in the app.** `STAMP_SECRET` and `STAFF_PIN` live in the server's settings, never in `data/set.json` and never in browser code.

## Check it

```sh
npm test        # 73 tests, none of which reach Pincast
npm run build   # builds the page into dist
npm start       # serves dist and the routes on http://127.0.0.1:4173
```

The tests cover good, expired, forged and other-stop stamps; right, wrong and missing PINs; a test key always sending a `test_` id; the browser unable to set the person; `at` sent on every collect; no network call with no key; the key never in an answer or a log line; `npm run setup` against a local mock; and the kit's conformance suite. A change to the theme or the face's markup changes the goldens in `test/goldens`. Read the difference, then write them again with `UPDATE_GOLDENS=1 npm test`.

## Next

- **A live key.** A live key writes real data, and no API call deletes it. [Test and live](https://docs.pincast.fm/concepts/test-and-live) covers how to get one. Put it in `PINCAST_KEY`, set `APP.id` in `shared/app.js` to the part of the key between `pck_` and the next underscore, run `UPDATE_GOLDENS=1 npm test`, then `npm run setup`. Under a live key, the actor id is the guest token itself.
- **Sign-in and claims.** A guest's cards belong to one phone's cookie. Once a person signs in, one Pincast account holds them, and Placecard shows them all. See https://docs.pincast.fm for sign-in and claims.
- **Using a coding agent?** `npx skills add pincastFM/skills`

## License

MIT. See [LICENSE](LICENSE).
