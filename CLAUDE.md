# TripDeck

Turns a family's trip photos and videos into a day-by-day story you present live: your phone is the remote, viewers follow by QR code.
The spec is `tripdeck-claude-handoff.md`. Build one slice at a time, then stop and report. Progress is in `STATE.md`.

## Commands
- `npm run dev`: app on local D1, R2 and Durable Objects. `--host` is on, so phones on the same Wi-Fi can join.
- `npm run verify`: types, unit tests, build, then real browsers. Must pass before a slice is done. Screenshots land in `screenshots/`.
- `npm run deploy`: upgrades the live database and puts the app online. Needs `cf auth login`. See `scripts/deploy.mjs` for the first run.

## Layout
- `src/worker/`: routes (`index.ts`), who may do what (`access.ts`), what each person sees (`deck.ts`), files (`media.ts`), live room (`room.ts`)
- `src/shared/`: types, and `slides.ts`, which turns a trip into the slide order used by server and screens
- `src/modules/ingest/`: photo and video metadata, conversion, sorting into stops
- `src/modules/live-room/`: WebSocket hook, synced video, QR code, reactions
- `src/pages/`: Home, Join (family), `editor/`, Remote, Viewer (also the big screen)
- `src/lib/ai.ts`: story text cleanup. Must always work with no API key.
- Later slices add `src/modules/interview/` and `src/modules/themes/`.

## Rules
- Cloudflare config is `cloudflare.config.ts` with the `cf` CLI. The current Vite plugin ignores `wrangler.jsonc`.
- "Stop" in code is "moment" in the interface.
- Owners can change anything. Members (family) can add, and change only what they added. The Worker enforces it.
- Slides are tracked by id, never by position: family can add photos mid-show.
- New database changes go in a new file in `migrations/`. Never edit an applied one.
- Viewers get only what `toPublic()` lists. Never add cues, coordinates or keys to it.
- The owner key goes in the URL fragment, the Authorization header, or the WebSocket subprotocol. Never in a query string.
- Camera times are local wall-clock strings. Do not turn them into zoned dates.
- No mocks: tests use real files, real sockets and real storage.
