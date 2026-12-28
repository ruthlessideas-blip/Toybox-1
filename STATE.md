# State

## Done, waiting for the owner's test on real phones
- Slice 1: upload, sorting, live room with remote, viewer, big screen and reactions.
- Slice 1.5 (owner's request, ahead of the interviewer): videos, dated days with a name and note, hand-written
  moments, moving and adding files to a chosen day, and family members who add their own photos by QR code.

## Going live: ready, not deployed yet
- Starting a trip needs the site password (Cloudflare secret `CREATE_PASSWORD`; `tripdeck` in local dev).
- Waiting on the owner to turn on R2 in the Cloudflare dashboard and approve the `cf` sign-in. Then `npm run deploy`.

## Known limits
- Test files are generated. No real iPhone photo or clip has been through it, and only Chromium was tested.
- Safari cannot encode WebP, so iPhone uploads are stored as JPEG under 250 KB.
- Clips become 720p H.264 (about 20 MB a minute, 5 minutes at most). If the browser cannot decode a clip (HEVC in
  many desktop browsers), it is stored as it is and may only play on Apple devices. The viewer says so.
- Free R2 storage is 10 GB, roughly 8 hours of video or 40,000 photos across all trips.
- Android clips store UTC only; local time is estimated from GPS or the uploading device.
- Keys live in the browser. An owner who loses the browser and the remote QR code cannot edit the trip. A family
  member who switches phones joins again as a new person.

## Decisions beyond the handoff
- Day numbers come from real dates, so a day without photos still counts.
- Viewer phones start silent; the big screen plays sound.
- The server places new photos, one import at a time, so relatives uploading together do not create duplicates.
- `cf` replaces Wrangler (see CLAUDE.md).

## Next
- Slice 2: interviewer, audience cut
- Slice 3: three themes, animated map
- Slice 4: wake lock, preloading, bookmarks
