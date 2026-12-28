import { exports } from 'cloudflare:workers';
import { nanoid } from 'nanoid';
import { buildSlides, type Deck, type PublicStop, type Stop, type StopPlan } from '../shared/types';
import type { Env } from './room';

export { Room } from './room';

declare global {
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import('./index');
      durableNamespaces: 'Room';
    }
  }
}

const MAX_PHOTO_BYTES = 1_000_000;
const MAX_PHOTOS_PER_TRIP = 300;
const ID = /^[\w-]{16,32}$/;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Trip {
  id: string;
  slug: string;
  title: string;
  edit_key_hash: string;
}

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: 'Something went wrong on the server.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

async function route(request: Request, env: Env): Promise<Response> {
  const parts = new URL(request.url).pathname.split('/').filter(Boolean);
  const { method } = request;

  if (parts[0] === 'img' && parts.length === 2 && method === 'GET') return getPhoto(env, parts[1]);
  if (parts[0] !== 'api') throw new HttpError(404, 'Not found');
  const [, area, slug, child, childId] = parts;

  if (area === 'trips' && !slug && method === 'POST') return createTrip(request, env);
  if (!slug) throw new HttpError(404, 'Not found');
  const trip = await env.DB.prepare('SELECT * FROM trips WHERE slug = ?').bind(slug).first<Trip>();
  if (!trip) throw new HttpError(404, 'This trip does not exist, or its link is incomplete.');

  if (area === 'rooms' && method === 'GET') {
    if (!child) return json(toPublic(await loadDeck(env, trip)));
    if (child === 'ws') return joinRoom(request, env, trip);
  }

  if (area === 'trips') {
    const key = request.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!(await keyMatches(trip, key))) throw new HttpError(403, 'You need the owner link to edit this trip.');
    if (!child && method === 'GET') return json(await loadDeck(env, trip));

    if (!child && method === 'DELETE') await deleteTrip(env, trip);
    else if (!child && method === 'PATCH') await renameTrip(request, env, trip);
    else if (child === 'stops' && !childId && method === 'PUT') await saveStopPlan(request, env, trip);
    else if (child === 'stops' && childId && method === 'PATCH') await editStop(request, env, trip, childId);
    else if (child === 'photos' && childId && method === 'PUT') await addPhoto(request, env, trip, childId);
    else if (child === 'photos' && childId && method === 'DELETE') await deletePhoto(env, trip, childId);
    else throw new HttpError(404, 'Not found');

    const slides = buildSlides((await loadDeck(env, trip)).stops).length;
    await room(trip).deckChanged(slides);
    return json({ ok: true });
  }
  throw new HttpError(404, 'Not found');
}

async function createTrip(request: Request, env: Env): Promise<Response> {
  const title = text((await body(request)).title, 120);
  if (!title) throw new HttpError(400, 'Give the trip a name.');
  const slug = nanoid(16);
  const editKey = nanoid(24);
  await env.DB.prepare('INSERT INTO trips (id, slug, title, edit_key_hash) VALUES (?, ?, ?, ?)')
    .bind(nanoid(16), slug, title, await sha256(editKey))
    .run();
  return json({ slug, title, editKey }, 201);
}

async function renameTrip(request: Request, env: Env, trip: Trip): Promise<void> {
  const title = text((await body(request)).title, 120);
  if (!title) throw new HttpError(400, 'Give the trip a name.');
  await env.DB.prepare('UPDATE trips SET title = ? WHERE id = ?').bind(title, trip.id).run();
}

async function deleteTrip(env: Env, trip: Trip): Promise<void> {
  const { results } = await env.DB.prepare(
    'SELECT r2_key FROM photos WHERE stop_id IN (SELECT id FROM stops WHERE trip_id = ?)',
  )
    .bind(trip.id)
    .all<{ r2_key: string }>();
  if (results.length) await env.PHOTOS.delete(results.map((r) => r.r2_key));
  await env.DB.prepare('DELETE FROM trips WHERE id = ?').bind(trip.id).run();
}

/** Inserts new stops and re-orders existing ones. Never touches text the owner has written. */
async function saveStopPlan(request: Request, env: Env, trip: Trip): Promise<void> {
  const stops = (await body(request)).stops as StopPlan[];
  const valid =
    Array.isArray(stops) &&
    stops.length > 0 &&
    stops.length <= MAX_PHOTOS_PER_TRIP &&
    stops.every(
      (s) =>
        ID.test(s?.id) &&
        (s.dayNumber === null || Number.isInteger(s.dayNumber)) &&
        [s.lat, s.lng].every((n) => n === null || Number.isFinite(n)),
    );
  if (!valid) throw new HttpError(400, 'Invalid stop list.');
  const upsert = env.DB.prepare(
    `INSERT INTO stops (id, trip_id, order_index, day_number, lat, lng) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET order_index = excluded.order_index, day_number = excluded.day_number
     WHERE trip_id = excluded.trip_id`,
  );
  await env.DB.batch(stops.map((s, i) => upsert.bind(s.id, trip.id, i, s.dayNumber, s.lat, s.lng)));
}

async function editStop(request: Request, env: Env, trip: Trip, stopId: string): Promise<void> {
  const b = await body(request);
  const result = await env.DB.prepare(
    `UPDATE stops SET title = ?, location_name = ?, story_text = ?, presenter_cue = ?
     WHERE id = ? AND trip_id = ?`,
  )
    .bind(text(b.title, 120), text(b.locationName, 120), text(b.storyText, 2000), text(b.presenterCue, 1000), stopId, trip.id)
    .run();
  if (!result.meta.changes) throw new HttpError(404, 'That stop no longer exists.');
}

async function addPhoto(request: Request, env: Env, trip: Trip, photoId: string): Promise<void> {
  const params = new URL(request.url).searchParams;
  const stopId = params.get('stop') ?? '';
  const takenAt = params.get('takenAt');
  const order = Number(params.get('order'));
  if (!ID.test(photoId) || !Number.isInteger(order)) throw new HttpError(400, 'Invalid photo details.');
  if (takenAt && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(takenAt)) throw new HttpError(400, 'Invalid photo date.');

  const check = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM stops WHERE id = ?1 AND trip_id = ?2) AS stop_ok,
            (SELECT COUNT(*) FROM photos p JOIN stops s ON s.id = p.stop_id WHERE s.trip_id = ?2) AS total,
            (SELECT COUNT(*) FROM photos WHERE id = ?3) AS taken`,
  )
    .bind(stopId, trip.id, photoId)
    .first<{ stop_ok: number; total: number; taken: number }>();
  if (!check?.stop_ok) throw new HttpError(404, 'That stop no longer exists.');
  if (check.taken) return; // A retry of an upload that already landed.
  if (check.total >= MAX_PHOTOS_PER_TRIP) throw new HttpError(400, `A trip can hold ${MAX_PHOTOS_PER_TRIP} photos.`);

  if (Number(request.headers.get('Content-Length')) > MAX_PHOTO_BYTES) throw new HttpError(413, 'Photo is too large.');
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new HttpError(413, 'Photo is too large.');
  const contentType = sniffImage(new Uint8Array(bytes));
  if (!contentType) throw new HttpError(415, 'Only WebP and JPEG photos can be stored.');

  const key = `photos/${photoId}`;
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType } });
  await env.DB.prepare('INSERT INTO photos (id, stop_id, r2_key, taken_at, order_index) VALUES (?, ?, ?, ?, ?)')
    .bind(photoId, stopId, key, takenAt, order)
    .run();
}

async function deletePhoto(env: Env, trip: Trip, photoId: string): Promise<void> {
  const row = await env.DB.prepare(
    'DELETE FROM photos WHERE id = ? AND stop_id IN (SELECT id FROM stops WHERE trip_id = ?) RETURNING r2_key',
  )
    .bind(photoId, trip.id)
    .first<{ r2_key: string }>();
  if (!row) throw new HttpError(404, 'That photo is already gone.');
  await env.PHOTOS.delete(row.r2_key);
}

async function getPhoto(env: Env, id: string): Promise<Response> {
  const object = await env.PHOTOS.get(`photos/${id}`);
  if (!object) throw new HttpError(404, 'Photo not found');
  return new Response(object.body, {
    headers: {
      ...PRIVACY_HEADERS,
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
}

/** The presenter key travels as a WebSocket subprotocol, so it never lands in a logged URL. */
async function joinRoom(request: Request, env: Env, trip: Trip): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') throw new HttpError(426, 'Expected a WebSocket.');
  const key = request.headers.get('Sec-WebSocket-Protocol')?.split(',')[1]?.trim();
  if (key && !(await keyMatches(trip, key))) throw new HttpError(403, 'Wrong presenter key.');
  const slides = buildSlides((await loadDeck(env, trip)).stops).length;
  const headers = new Headers(request.headers);
  headers.set('x-room-role', key ? 'presenter' : 'viewer');
  headers.set('x-slide-count', String(slides));
  return room(trip).fetch(new Request(request, { headers }));
}

function room(trip: Trip) {
  return exports.Room.getByName(trip.id);
}

async function loadDeck(env: Env, trip: Trip): Promise<Deck<Stop>> {
  const [stops, photos] = await env.DB.batch<any>([
    env.DB.prepare('SELECT * FROM stops WHERE trip_id = ? ORDER BY order_index').bind(trip.id),
    env.DB.prepare(
      `SELECT p.* FROM photos p JOIN stops s ON s.id = p.stop_id WHERE s.trip_id = ?
       ORDER BY p.taken_at IS NULL, p.taken_at, p.order_index, p.id`,
    ).bind(trip.id),
  ]);
  const title = await env.DB.prepare('SELECT title FROM trips WHERE id = ?').bind(trip.id).first<string>('title');
  return {
    slug: trip.slug,
    title: title ?? trip.title,
    stops: stops.results.map((s) => ({
      id: s.id,
      dayNumber: s.day_number,
      title: s.title,
      locationName: s.location_name,
      storyText: s.story_text,
      lat: s.lat,
      lng: s.lng,
      presenterCue: s.presenter_cue,
      photos: photos.results
        .filter((p) => p.stop_id === s.id)
        .map((p) => ({ id: p.id, caption: p.caption, takenAt: p.taken_at })),
    })),
  };
}

/** Allow-list: private cues and coordinates must never reach viewers. */
function toPublic(deck: Deck<Stop>): Deck {
  return {
    slug: deck.slug,
    title: deck.title,
    stops: deck.stops.map(
      ({ id, dayNumber, title, locationName, storyText, photos }): PublicStop => ({
        id,
        dayNumber,
        title,
        locationName,
        storyText,
        photos,
      }),
    ),
  };
}

async function keyMatches(trip: Trip, key: string | null | undefined): Promise<boolean> {
  return !!key && (await sha256(key)) === trip.edit_key_hash;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sniffImage(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

async function body(request: Request): Promise<Record<string, unknown>> {
  const value = await request.json().catch(() => null);
  if (!value || typeof value !== 'object') throw new HttpError(400, 'Expected JSON.');
  return value as Record<string, unknown>;
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

const PRIVACY_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { ...PRIVACY_HEADERS, 'Cache-Control': 'no-store' } });
}
