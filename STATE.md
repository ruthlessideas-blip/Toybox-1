# State

## Slice 1: built, waiting for the owner's test on real phones
Upload (EXIF, HEIC, WebP), grouping into stops, live room with remote, viewer, big screen and reactions.

## Known limits
- Test photos are generated, including the iOS 26 HEIC. No real iPhone photo has been through it yet.
- Tested in Chromium only. Safari cannot encode WebP, so iPhone uploads are stored as JPEG under 250 KB.
- Undated photos go to "Unsorted photos". Moving them to a stop is Slice 2.
- The owner key lives in the browser and the remote QR code. Lose both and the trip cannot be edited.
- Anyone who finds the site can create trips. Decide on a limit or a password before deploying (Slice 4).
- `heifer-js` is new and pinned to an exact version.

## Decisions beyond the handoff
- `trips.edit_key_hash` added, so viewers cannot present, edit or read cues.
- Each trip has one permanent room at `/r/:slug`.
- `cf` replaces Wrangler (see CLAUDE.md).

## Next
- Slice 2: interviewer, unsorted photo placement, audience cut
- Slice 3: three themes, animated map
- Slice 4: wake lock, preloading, bookmarks, deploy
