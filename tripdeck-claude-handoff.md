# TripDeck — Interactive Trip Story & Live QR Presenter (Layers 0–2 Claude Handoff)

> **Built with Gap Closer (Layer 0 Dream + Layer 1 Idea Gaps + Layer 2 Claude Execution Contract)**
> Ready to drop straight into Claude Code.

---

## Layer 0 · Locked Dream Vision
1. **Effortless Upload & Interview:** Dump 20–100 trip photos from your phone -> the app auto-groups them by day and location, then interviews you like a curious friend (voice-ramble mic OR quick structured fill-in cards: Place, Best Part, Funny Detail, 1–10 Rating) to build crisp story cards + private speaking cues.
2. **Switchable Visual Themes per Audience:** One trip, instant 1-tap theme switch depending on who you're showing:
   - **Theme A — Travel Scrapbook / Magazine** (warm paper, polaroid frames, stamped map pins, editorial journal notes)
   - **Theme B — Cinematic Documentary** (dark full-bleed photos, animated MapLibre route flyovers from stop to stop)
   - **Theme C — Playful Highlight Reel** (bold chapters + fun auto/custom awards like *"Best Meal,"* *"Funniest Fail,"* *"Would Go Back?"*)
   - Plus an optional **Audience Cut Toggle** (hide/show specific stops or inside-joke notes for parents vs. friends).
3. **Three Presentation Modes:**
   - **Mode 1 — Solo on Phone** (swipeable story cards)
   - **Mode 2 — Laptop / TV Present** (widescreen keyboard-controlled presentation)
   - **Mode 3 — Live QR Follow-Along Room (The Magic Moment):** Family scans a QR code on your screen -> **your phone becomes a Presenter Remote** (showing private speaking cues like *"Tell them about the crazy waiter!"*) while **everyone's phone syncs live** to the exact photo, map flyover, and caption—plus viewers can tap floating reactions (`❤️ 😂 🤯`) or bookmark a spot (*"Save this restaurant"*).

---

## Layer 1 · Verified 2026 Stack, Gaps & Day-1 Traps

### Verified `$0` Stack (Matches Auston's Existing Cloudflare Setup — Zero 7-Day Sleep Trap!)
| Layer | Tool | Why | Cost |
| :--- | :--- | :--- | :--- |
| Frontend + Edge API | **Cloudflare Pages / Workers** (React + TypeScript + Tailwind) | Never sleeps (unlike Supabase Free's 7-day inactivity pause) | `$0` (100k req/day) |
| Database | **Cloudflare D1** (SQLite) | 5 GB free, 5M row reads/day, zero sleep | `$0` |
| Photo Storage | **Cloudflare R2** | 10 GB free + **$0 egress fees** when 8 family phones load 50 photos at once | `$0` |
| Live QR Sync | **Cloudflare Durable Objects** (WebSockets) | `<50ms` live slide sync + reactions + instant late-joiner state sync | `$0` (free tier) |
| Route Map | **MapLibre GL JS + OpenFreeMap** | Smooth animated `flyTo` route map, zero API key | `$0` |
| HEIC & EXIF | **`exifr` + `ExifReader` fallback + `heifer-js`** | Fixes iPhone 17/iOS 26 HEIC GPS bug + converts to `<250KB` WebP client-side | `$0` |
| Voice Interview | **`Web Speech API` + text fallback** (+ optional LLM polish via `src/lib/ai.ts`) | Hands-free 15s voice rambles on mobile Safari/Chrome | `$0` (or BYOK) |

### Make-or-Break Gaps & Exact Closures
1. **iPhone 17 / iOS 26 `.HEIC` GPS Bug:** Standard `exifr` silently returns `undefined` for GPS on newer iPhone 17 HEICs (`ftyp` box expanded to 52 bytes with `MiHA`/`heix`). **Closure:** Run `exifr` first -> dynamically fall back to `ExifReader` whenever GPS is missing on a `.HEIC` -> decode via native Safari `ImageDecoder` or `heifer-js` (Rust WASM) to compressed `1600px` WebP (`<250KB`) *after* extracting EXIF date/GPS.
2. **Texted / Stripped Photos Without GPS:** Photos sent over SMS/WhatsApp have no EXIF GPS. **Closure:** Group photos with timestamps first (cluster gaps > 90 min or > 500m Haversine distance), and give unlocated photos a 1-tap **"Assign to Stop / Drop Map Pin"** chip.
3. **Late-Joiner Sync & Phone Screen Sleep in QR Room:** When Uncle Bob scans the QR code on Slide 7, he must land immediately on Slide 7, and Grandma's phone shouldn't lock mid-story. **Closure:** Durable Object holds canonical `{ currentSlideIndex, themeId, audienceCut, reactionCounts }`, sends it immediately on WebSocket `open`, preloads `slideIndex + 1` and `slideIndex + 2` WebPs in the background, and activates the browser **Screen Wake Lock API** (`navigator.wakeLock.request('screen')`) on viewer phones.
4. **Privacy & Search Indexing:** Unlisted trip/room links use unguessable random tokens (`nanoid(16)`), send `X-Robots-Tag: noindex, nofollow`, and strip raw EXIF metadata from stored WebPs (keeping only stop-level city/venue coordinates you approve).

### Data Schema (Cloudflare D1)
- `trips` (`id`, `slug`, `title`, `date_range`, `default_theme`, `created_at`)
- `stops` (`id`, `trip_id`, `order_index`, `day_number`, `title`, `location_name`, `lat`, `lng`, `story_text`, `presenter_cue`, `rating`, `award_badge`, `hide_in_family_cut`)
- `photos` (`id`, `stop_id`, `r2_key`, `caption`, `taken_at`, `order_index`)
- `bookmarks` (`id`, `trip_id`, `stop_id`, `viewer_name`, `created_at`)

### 30-Minute Riskiest-Thing Proof Test (Slice 1)
Drop 10 real iPhone `.HEIC` / `.JPG` photos -> confirm client-side EXIF extraction + WebP compression + auto-clustering into stops -> start a Live QR Room -> scan on a second device (or second browser window) -> swipe on Device A (Presenter Remote showing private cue) and verify Device B jumps instantaneously to the matching slide and sends a live `😂` reaction back.

---

## Layer 2 · Claude Execution Contract (Mandatory Guardrails)

### 1. Pre-Flight Audit (Run Before Coding)
- **Runtime:** 100% Cloudflare Workers/Pages + Browser compatible (zero local FFmpeg/native binary dependencies). Local dev runs cleanly via `wrangler dev` + Vite with local D1/R2/Durable Object emulation.
- **Env Vars (`.env.example`):** App must work 100% at `$0` with **zero paid API keys** (rule-based voice transcript cleanup + Web Speech API works offline/free; optional `AI_PROVIDER` + BYOK key in `src/lib/ai.ts` upgrades voice rambles into polished captions + suggested interview questions).

### 2. Zero-Mock Rule
- Real EXIF parsing (`exifr` + `ExifReader`), real client-side WebP compression, real MapLibre `flyTo` map, real QR code generation (`qrcode`), and real WebSocket room sync (Durable Objects). No fake `setTimeout` sync or hardcoded dummy uploaders.

### 3. Visual Self-Critique Loop (`scripts/inspect.mjs`)
- Playwright script must test and screenshot **Desktop (`1440x900`)** and **Mobile (`390x844`)** across:
  1. All 3 themes (`Scrapbook`, `Cinematic`, `Playful Reel`)
  2. Presenter Remote view (private cue visible, large thumb Next/Prev controls)
  3. Synced Viewer view (two browser contexts connected to the same live room verifying Slide 1 -> Slide 2 sync + reaction toast!)
- Run at least **2 visual polish passes** inspecting screenshots before reporting a slice done.

### 4. Verification Gate & Anti-Drift Memory
- Ship `npm run verify` (`tsc --noEmit` + `npm run build` + unit tests for EXIF/clustering + Playwright 2-client sync & zero-console-error check).
- Maintain root `CLAUDE.md` and `STATE.md` (<60 lines) updated after every slice, plus isolated folders (`/modules/ingest`, `/modules/interview`, `/modules/themes`, `/modules/live-room`) and `src/lib/ai.ts`.

### 5. Vertical Slices (Stop & Report After Each Slice)
- **Slice 1 (30-Min Proof Test):** Photo upload (`exifr` + `ExifReader` + `heifer-js` WebP) + auto-clustering into stops + basic Live QR Room (2-device WebSocket sync + Presenter Remote private cue + `❤️ 😂 🤯` reactions). -> *Run `npm run verify` & STOP.*
- **Slice 2 (Voice + Card Interviewer):** Friend-style stop interviewer (Web Speech API mic + quick structured fields + optional AI polish via `src/lib/ai.ts`) + unlocated photo pin fallback + Audience Cut toggle. -> *Run `npm run verify` & STOP.*
- **Slice 3 (All 3 Switchable Themes + Animated MapLibre Route):** Build Travel Scrapbook, Cinematic Documentary (with `flyTo` route map), and Playful Highlight Reel (custom awards) with instant live theme switching synced to viewers. -> *Run `npm run verify` & STOP.*
- **Slice 4 (Polish & Deploy):** Wake Lock API, next-2-slide WebP preloader, viewer Spot Bookmark export, `noindex` headers, and 1-command Cloudflare Workers deploy. -> *Run `npm run verify` & STOP.*

---

## Copy-Ready Kickoff Prompt for Claude Code
> *"Read `tripdeck-claude-handoff.md`. Follow both Layer 1 and Layer 2 strictly. Set up `CLAUDE.md`, `STATE.md`, `.env.example`, `src/lib/ai.ts`, and `npm run verify` first, then build **Slice 1** (HEIC/EXIF upload + stop clustering + 2-client Live QR Presenter Remote & Viewer sync with reactions), verify it with Playwright on Desktop + Mobile, and stop so I can test Slice 1."*
