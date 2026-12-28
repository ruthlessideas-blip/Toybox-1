import { exports } from 'cloudflare:workers';
import { nanoid } from 'nanoid';
import { buildSlides } from '../shared/slides';
import { MAX_IMPORT_FILES, type ImportItem } from '../shared/types';
import { authenticate, ownerOnly, sha256, type Access, type TripRow } from './access';
import { loadTrip, toPublic } from './deck';
import { HttpError, ID, isDate, isLocalTime, json, readJson, text } from './http';
import { addMedia, addPoster, deleteMedia, editableMedia, serveImage, serveVideo } from './media';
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

const OWNER: Access = { role: 'owner', memberId: null, name: null };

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
  if (method === 'GET' && parts.length === 2 && parts[0] === 'img') return serveImage(env, parts[1]);
  if (method === 'GET' && parts.length === 2 && parts[0] === 'video') return serveVideo(request, env, parts[1]);
  if (parts[0] !== 'api') throw new HttpError(404, 'Not found');

  const [, area, slug, child] = parts;
  if (area === 'trips' && !slug && method === 'POST') return createTrip(request, env);
  if (!slug) throw new HttpError(404, 'Not found');
  const trip = await env.DB.prepare('SELECT * FROM trips WHERE slug = ?').bind(slug).first<TripRow>();
  if (!trip) throw new HttpError(404, 'This trip does not exist, or its link is incomplete.');

  if (area === 'rooms' && method === 'GET') {
    if (!child) return json(toPublic(await loadTrip(env.DB, trip, OWNER)));
    if (child === 'ws') return joinRoom(request, env, trip);
  }
  if (area === 'trips') {
    if (child === 'join' && method === 'POST') return joinTrip(request, env, trip);
    const access = await authenticate(env.DB, trip, request.headers.get('Authorization')?.replace(/^Bearer /, ''));
    if (!child && method === 'GET') return json(await loadTrip(env.DB, trip, access));
    const result = await change(`${method} ${parts.slice(3, 4).join('')}`, parts, request, env, trip, access);
    await exports.Room.getByName(trip.id).deckChanged(await slideIds(env, trip));
    return json(result ?? { ok: true });
  }
  throw new HttpError(404, 'Not found');
}

/** Every change to an existing trip. Viewers are told to refresh afterwards. */
async function change(
  action: string,
  parts: string[],
  request: Request,
  env: Env,
  trip: TripRow,
  access: Access,
): Promise<unknown> {
  const [, , , , id = '', extra] = parts;
  switch (action) {
    case 'DELETE ':
      ownerOnly(access);
      return deleteTrip(env, trip);
    case 'POST import':
      return importPlan(request, env, trip);
    case 'PUT photos':
      return extra === 'poster' ? addPoster(request, env, trip, access, id) : addMedia(request, env, trip, access, id);
    case 'PATCH photos':
      return moveMedia(request, env, trip, access, id);
    case 'DELETE photos':
      return deleteMedia(env, trip, access, id);
    case 'POST stops':
      return addStop(request, env, trip, access);
    case 'PATCH stops':
      return editStop(request, env, trip, access, id);
    case 'DELETE stops':
      return deleteStop(env, trip, access, id);
    case 'PUT days':
      ownerOnly(access);
      return saveDay(request, env, trip, id);
    case 'DELETE days':
      ownerOnly(access);
      return env.DB.prepare('DELETE FROM days WHERE trip_id = ? AND date = ?').bind(trip.id, id).run().then(() => undefined);
    case 'POST invite':
      ownerOnly(access);
      return env.DB.prepare('UPDATE trips SET invite_key = ? WHERE id = ?').bind(nanoid(24), trip.id).run().then(() => undefined);
    case 'DELETE members':
      ownerOnly(access);
      return env.DB.prepare('UPDATE members SET removed = 1 WHERE id = ? AND trip_id = ?').bind(id, trip.id).run().then(() => undefined);
    default:
      throw new HttpError(404, 'Not found');
  }
}

/** Only people with the site password can start trips, so strangers cannot fill the storage. */
async function createTrip(request: Request, env: Env): Promise<Response> {
  const { success } = await env.CREATE_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'local' });
  if (!success) throw new HttpError(429, 'Too many tries. Wait a minute, then try again.');
  const body = await readJson(request);
  // Comparing hashes keeps response time from hinting at the password. A missing secret locks everyone out.
  if (!env.CREATE_PASSWORD || (await sha256(text(body.password, 200))) !== (await sha256(env.CREATE_PASSWORD)))
    throw new HttpError(403, 'That password is not right.');
  const title = text(body.title, 120);
  if (!title) throw new HttpError(400, 'Give the trip a name.');
  const slug = nanoid(16);
  const editKey = nanoid(24);
  await env.DB.prepare('INSERT INTO trips (id, slug, title, edit_key_hash, invite_key) VALUES (?, ?, ?, ?, ?)')
    .bind(nanoid(16), slug, title, await sha256(editKey), nanoid(24))
    .run();
  return json({ slug, title, editKey }, 201);
}

/** Trades the shared family link for a personal key, so each person's photos stay theirs. */
async function joinTrip(request: Request, env: Env, trip: TripRow): Promise<Response> {
  const body = await readJson(request);
  if (body.invite !== trip.invite_key) throw new HttpError(403, 'This family link no longer works. Ask for a new one.');
  const name = text(body.name, 40);
  if (!name) throw new HttpError(400, 'Enter your name.');
  const editKey = nanoid(24);
  await env.DB.prepare('INSERT INTO members (id, trip_id, name, key_hash) VALUES (?, ?, ?, ?)')
    .bind(nanoid(16), trip.id, name, await sha256(editKey))
    .run();
  return json({ slug: trip.slug, title: trip.title, editKey }, 201);
}

async function deleteTrip(env: Env, trip: TripRow): Promise<void> {
  const { results } = await env.DB.prepare(
    'SELECT id, r2_key FROM photos WHERE stop_id IN (SELECT id FROM stops WHERE trip_id = ?)',
  )
    .bind(trip.id)
    .all<{ id: string; r2_key: string }>();
  const keys = results.flatMap((r) => [r.r2_key, `posters/${r.id}`]);
  while (keys.length) await env.PHOTOS.delete(keys.splice(0, 1000)); // R2 takes 1000 keys at a time
  await env.DB.prepare('DELETE FROM trips WHERE id = ?').bind(trip.id).run();
}

async function importPlan(request: Request, env: Env, trip: TripRow): Promise<{ stopOf: Record<string, string> }> {
  const body = await readJson(request);
  const items = body.items as ImportItem[];
  const number = (n: unknown) => n === null || Number.isFinite(n);
  const valid =
    Array.isArray(items) &&
    items.length > 0 &&
    items.length <= MAX_IMPORT_FILES &&
    items.every((i) => ID.test(i?.id) && (i.takenAt === null || isLocalTime(i.takenAt)) && number(i.lat) && number(i.lng));
  if (!valid) throw new HttpError(400, 'Invalid photo list.');

  if (body.stopId !== undefined) {
    await requireStop(env, trip, String(body.stopId));
    return { stopOf: Object.fromEntries(items.map((i) => [i.id, String(body.stopId)])) };
  }
  if (body.date !== undefined && !isDate(body.date)) throw new HttpError(400, 'Invalid date.');
  const stopOf = await exports.Room.getByName(trip.id).planImport(trip.id, items, body.date as string | undefined);
  return { stopOf };
}

async function moveMedia(request: Request, env: Env, trip: TripRow, access: Access, id: string): Promise<void> {
  await editableMedia(env, trip, access, id);
  const { stopId, date } = await readJson(request);
  let target: string;
  if (typeof stopId === 'string') {
    await requireStop(env, trip, stopId);
    target = stopId;
  } else {
    if (!isDate(date)) throw new HttpError(400, 'Choose a day.');
    const item = { id, takenAt: null, lat: null, lng: null };
    target = (await exports.Room.getByName(trip.id).planImport(trip.id, [item], date))[id];
  }
  await env.DB.prepare('UPDATE photos SET stop_id = ? WHERE id = ?').bind(target, id).run();
}

async function requireStop(env: Env, trip: TripRow, id: string): Promise<{ added_by: string | null }> {
  const stop = await env.DB.prepare('SELECT added_by FROM stops WHERE id = ? AND trip_id = ?')
    .bind(id, trip.id)
    .first<{ added_by: string | null }>();
  if (!stop) throw new HttpError(404, 'That moment no longer exists.');
  return stop;
}

async function editableStop(env: Env, trip: TripRow, access: Access, id: string): Promise<void> {
  const stop = await requireStop(env, trip, id);
  if (access.role !== 'owner' && stop.added_by !== access.memberId)
    throw new HttpError(403, 'You can only change moments you added.');
}

async function addStop(request: Request, env: Env, trip: TripRow, access: Access): Promise<{ id: string }> {
  const { date } = await readJson(request);
  if (!isDate(date)) throw new HttpError(400, 'Choose a day.');
  const id = nanoid(16);
  await env.DB.prepare('INSERT INTO stops (id, trip_id, date, manual, added_by) VALUES (?, ?, ?, 1, ?)')
    .bind(id, trip.id, date, access.memberId)
    .run();
  return { id };
}

async function editStop(request: Request, env: Env, trip: TripRow, access: Access, id: string): Promise<void> {
  await editableStop(env, trip, access, id);
  const b = await readJson(request);
  await env.DB.prepare('UPDATE stops SET title = ?, location_name = ?, story_text = ? WHERE id = ?')
    .bind(text(b.title, 120), text(b.locationName, 120), text(b.storyText, 2000), id)
    .run();
  if (access.role === 'owner')
    await env.DB.prepare('UPDATE stops SET presenter_cue = ? WHERE id = ?').bind(text(b.presenterCue, 1000), id).run();
}

async function deleteStop(env: Env, trip: TripRow, access: Access, id: string): Promise<void> {
  await editableStop(env, trip, access, id);
  const { results } = await env.DB.prepare('SELECT id, r2_key, added_by FROM photos WHERE stop_id = ?')
    .bind(id)
    .all<{ id: string; r2_key: string; added_by: string | null }>();
  if (access.role !== 'owner' && results.some((p) => p.added_by !== access.memberId))
    throw new HttpError(403, 'Other people have photos in this moment, so only the trip owner can delete it.');
  await env.DB.prepare('DELETE FROM stops WHERE id = ?').bind(id).run();
  const keys = results.flatMap((p) => [p.r2_key, `posters/${p.id}`]);
  while (keys.length) await env.PHOTOS.delete(keys.splice(0, 1000));
}

async function saveDay(request: Request, env: Env, trip: TripRow, date: string): Promise<void> {
  if (!isDate(date)) throw new HttpError(400, 'Choose a valid date.');
  const b = await readJson(request);
  await env.DB.prepare(
    `INSERT INTO days (trip_id, date, title, note) VALUES (?, ?, ?, ?)
     ON CONFLICT(trip_id, date) DO UPDATE SET title = excluded.title, note = excluded.note`,
  )
    .bind(trip.id, date, text(b.title, 120), text(b.note, 2000))
    .run();
}

/** The presenter key travels as a WebSocket subprotocol, so it never lands in a logged URL. */
async function joinRoom(request: Request, env: Env, trip: TripRow): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') throw new HttpError(426, 'Expected a WebSocket.');
  const key = request.headers.get('Sec-WebSocket-Protocol')?.split(',')[1]?.trim();
  if (key) ownerOnly(await authenticate(env.DB, trip, key));
  const room = exports.Room.getByName(trip.id);
  await room.setSlides(await slideIds(env, trip));
  const headers = new Headers(request.headers);
  headers.set('x-room-role', key ? 'presenter' : 'viewer');
  return room.fetch(new Request(request, { headers }));
}

async function slideIds(env: Env, trip: TripRow): Promise<string[]> {
  return buildSlides(await loadTrip(env.DB, trip, OWNER)).map((slide) => slide.id);
}
