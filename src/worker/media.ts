import { MAX_VIDEO_BYTES } from '../shared/types';
import type { Access, TripRow } from './access';
import { HttpError, ID, isLocalTime, PRIVACY_HEADERS } from './http';
import type { Env } from './room';

const MAX_IMAGE_BYTES = 1_000_000;
const MAX_ITEMS_PER_TRIP = 2000;

export async function addMedia(request: Request, env: Env, trip: TripRow, access: Access, id: string): Promise<void> {
  const params = new URL(request.url).searchParams;
  const stopId = params.get('stop') ?? '';
  const takenAt = params.get('takenAt');
  const order = Number(params.get('order'));
  const kind = params.get('kind') === 'video' ? 'video' : 'photo';
  if (!ID.test(id) || !Number.isInteger(order)) throw new HttpError(400, 'Invalid photo details.');
  if (takenAt !== null && !isLocalTime(takenAt)) throw new HttpError(400, 'Invalid photo date.');

  const check = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM stops WHERE id = ?1 AND trip_id = ?2) AS stop_ok,
            (SELECT COUNT(*) FROM photos p JOIN stops s ON s.id = p.stop_id WHERE s.trip_id = ?2) AS total,
            (SELECT COUNT(*) FROM photos WHERE id = ?3) AS taken`,
  )
    .bind(stopId, trip.id, id)
    .first<{ stop_ok: number; total: number; taken: number }>();
  if (!check?.stop_ok) throw new HttpError(404, 'That moment no longer exists.');
  if (check.taken) return; // A retry of an upload that already landed.
  if (check.total >= MAX_ITEMS_PER_TRIP) throw new HttpError(400, `A trip can hold ${MAX_ITEMS_PER_TRIP} photos and videos.`);

  const key = `${kind}s/${id}`;
  await store(request, env, key, kind);
  await env.DB.prepare(
    'INSERT INTO photos (id, stop_id, r2_key, taken_at, order_index, kind, added_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, stopId, key, takenAt, order, kind, access.memberId)
    .run();
}

export async function addPoster(request: Request, env: Env, trip: TripRow, access: Access, id: string): Promise<void> {
  const media = await editableMedia(env, trip, access, id);
  if (media.kind !== 'video') throw new HttpError(400, 'Only videos have a cover image.');
  await store(request, env, `posters/${id}`, 'photo');
  await env.DB.prepare('UPDATE photos SET has_poster = 1 WHERE id = ?').bind(id).run();
}

export async function deleteMedia(env: Env, trip: TripRow, access: Access, id: string): Promise<void> {
  const media = await editableMedia(env, trip, access, id);
  await env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(id).run();
  await env.PHOTOS.delete([media.r2_key, `posters/${id}`]);
}

export async function editableMedia(env: Env, trip: TripRow, access: Access, id: string) {
  const media = await env.DB.prepare(
    `SELECT p.kind, p.r2_key, p.added_by FROM photos p JOIN stops s ON s.id = p.stop_id WHERE p.id = ? AND s.trip_id = ?`,
  )
    .bind(id, trip.id)
    .first<{ kind: string; r2_key: string; added_by: string | null }>();
  if (!media) throw new HttpError(404, 'That photo or video is already gone.');
  if (access.role !== 'owner' && media.added_by !== access.memberId)
    throw new HttpError(403, 'You can only change photos and videos you added.');
  return media;
}

/** Streams the body to R2 (videos do not fit in Worker memory), then checks what really arrived. */
async function store(request: Request, env: Env, key: string, kind: 'photo' | 'video'): Promise<void> {
  const size = Number(request.headers.get('Content-Length'));
  if (!size || !request.body) throw new HttpError(411, 'The upload was empty.');
  if (size > (kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) throw new HttpError(413, 'This file is too large.');
  await env.PHOTOS.put(key, request.body);
  const head = await env.PHOTOS.get(key, { range: { offset: 0, length: 12 } });
  const type = head && sniff(new Uint8Array(await head.arrayBuffer()));
  if (!type?.startsWith(kind === 'video' ? 'video/' : 'image/')) {
    await env.PHOTOS.delete(key);
    throw new HttpError(415, 'This file type cannot be stored.');
  }
}

function sniff(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (ascii(4, 8) === 'ftyp') return 'video/mp4';
  return null;
}

/** Photos, and the cover image of videos. */
export async function serveImage(env: Env, id: string): Promise<Response> {
  const object = (await env.PHOTOS.get(`photos/${id}`)) ?? (await env.PHOTOS.get(`posters/${id}`));
  if (!object) throw new HttpError(404, 'Photo not found');
  const bytes = await object.arrayBuffer();
  return new Response(bytes, {
    headers: { ...PRIVACY_HEADERS, ...CACHE, 'Content-Type': sniff(new Uint8Array(bytes, 0, 12)) ?? 'application/octet-stream' },
  });
}

/** iPhones refuse to play a video unless the server answers byte-range requests. */
export async function serveVideo(request: Request, env: Env, id: string): Promise<Response> {
  const key = `videos/${id}`;
  const info = await env.PHOTOS.head(key);
  if (!info) throw new HttpError(404, 'Video not found');
  const headers = { ...PRIVACY_HEADERS, ...CACHE, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' };

  const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
  if (!match || (!match[1] && !match[2])) {
    const object = await env.PHOTOS.get(key);
    return new Response(object?.body, { headers: { ...headers, 'Content-Length': String(info.size) } });
  }
  const start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${info.size}` } });
  const length = end - start + 1;
  const object = await env.PHOTOS.get(key, { range: { offset: start, length } });
  return new Response(object?.body, {
    status: 206,
    headers: { ...headers, 'Content-Length': String(length), 'Content-Range': `bytes ${start}-${end}/${info.size}` },
  });
}

const CACHE = { 'Cache-Control': 'private, max-age=31536000, immutable' };
