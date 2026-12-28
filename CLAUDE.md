# TripDeck

Turns trip photos into a story you present live: your phone is the remote, viewers follow by QR code.
The spec is `tripdeck-claude-handoff.md`. Build one slice at a time, then stop and report. Progress is in `STATE.md`.

## Commands
- `npm run dev`: app on local D1, R2 and Durable Objects. `--host` is on, so phones on the same Wi-Fi can join.
- `npm run verify`: types, unit tests, build, then real browsers. Must pass before a slice is done. Screenshots land in `screenshots/`.

## Layout
- `src/worker/`: API (`index.ts`) and the live room Durable Object (`room.ts`)
- `src/modules/ingest/`: EXIF, HEIC decoding, compression, grouping into stops
- `src/modules/live-room/`: WebSocket hook, QR code, reactions
- `src/pages/`: Home, Editor, Remote, Viewer (also the big screen)
- `src/lib/ai.ts`: story text cleanup. Must always work with no API key.
- Later slices add `src/modules/interview/` and `src/modules/themes/`.

## Rules
- Cloudflare config is `cloudflare.config.ts` with the `cf` CLI. The current Vite plugin ignores `wrangler.jsonc`.
- Viewers get only what `toPublic()` lists. Never add cues, coordinates or keys to it.
- The owner key goes in the URL fragment, the Authorization header, or the WebSocket subprotocol. Never in a query string.
- Camera times are local wall-clock strings. Do not turn them into zoned dates.
- No mocks: tests use real files, real sockets and real storage.
