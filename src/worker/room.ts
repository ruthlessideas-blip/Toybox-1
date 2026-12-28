import { DurableObject } from 'cloudflare:workers';
import { nanoid } from 'nanoid';
import { planImport, type StopSpan } from '../modules/ingest/cluster';
import { REACTIONS, type ClientMessage, type ImportItem, type RoomState, type ServerMessage } from '../shared/types';

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  CREATE_PASSWORD: string;
  CREATE_LIMIT: RateLimit;
}

type Role = 'presenter' | 'viewer';
interface Attachment {
  role: Role;
  lastReactionAt: number;
}

/** `position` was true at `at` (server clock); while playing, time passed since then is added. */
type StoredPlayback = { playing: boolean; position: number; at: number };
type StoredState = Omit<RoomState, 'playback'> & { playback: StoredPlayback };

const REACTION_COOLDOWN_MS = 200;

/** One room per trip. Holds the canonical slide position; every message is checked here. */
export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // The Worker has already authenticated the caller and sets the role header itself.
  async fetch(request: Request): Promise<Response> {
    const role: Role = request.headers.get('x-room-role') === 'presenter' ? 'presenter' : 'viewer';
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role, lastReactionAt: 0 } satisfies Attachment);
    this.broadcastState(); // includes the new socket, so late joiners land on the live slide
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': 'tripdeck' },
    });
  }

  /** Called by the Worker after any edit to the trip. */
  deckChanged(slideIds: string[]): void {
    this.setSlides(slideIds);
    this.broadcast({ type: 'deck-changed' });
    this.broadcastState();
  }

  /** Follows the current slide to its new position, so adding photos mid-show does not move anyone. */
  setSlides(slideIds: string[]): void {
    this.ctx.storage.kv.put('slides', slideIds);
    const state = this.state;
    const found = slideIds.indexOf(state.currentSlideId ?? '');
    if (found >= 0) state.currentSlideIndex = found;
    else {
      state.currentSlideIndex = Math.max(0, Math.min(state.currentSlideIndex, slideIds.length - 1));
      state.currentSlideId = slideIds[state.currentSlideIndex] ?? null;
      state.playback = startNow();
    }
    this.state = state;
  }

  /** Runs here, one at a time, so relatives uploading together share stops instead of duplicating them. */
  async planImport(tripId: string, items: ImportItem[], date?: string): Promise<Record<string, string>> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const db = this.env.DB;
      const { results } = await db
        .prepare(
          `SELECT id, date, starts_at AS startsAt, ends_at AS endsAt, lat, lng FROM stops
           WHERE trip_id = ? AND manual = 0`,
        )
        .bind(tripId)
        .all<StopSpan>();
      const { changed, stopOf } = planImport(results, items, () => nanoid(16), date);
      const upsert = db.prepare(
        `INSERT INTO stops (id, trip_id, date, starts_at, ends_at, lat, lng) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET starts_at = excluded.starts_at, ends_at = excluded.ends_at,
           lat = excluded.lat, lng = excluded.lng`,
      );
      if (changed.length)
        await db.batch(changed.map((s) => upsert.bind(s.id, tripId, s.date, s.startsAt, s.endsAt, s.lat, s.lng)));
      return stopOf;
    });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): void {
    const message = parse(raw);
    if (!message) return;
    const attachment = ws.deserializeAttachment() as Attachment;
    const state = this.state;

    if (message.type === 'react') {
      const now = Date.now();
      if (now - attachment.lastReactionAt < REACTION_COOLDOWN_MS) return;
      ws.serializeAttachment({ ...attachment, lastReactionAt: now });
      state.reactionCounts[message.emoji] += 1;
      this.state = state;
      this.broadcast({ type: 'reaction', emoji: message.emoji, counts: state.reactionCounts });
      return;
    }

    if (attachment.role !== 'presenter') return;
    if (message.type === 'goto') {
      const index = (this.ctx.storage.kv.get<string[]>('slides') ?? []).indexOf(message.id);
      if (index < 0 || message.id === state.currentSlideId) return;
      state.currentSlideId = message.id;
      state.currentSlideIndex = index;
      state.playback = startNow(); // a video starts by itself when its slide comes up
    } else {
      const position = message.restart ? 0 : positionOf(state.playback);
      state.playback = { playing: message.playing, position, at: Date.now() };
    }
    this.state = state;
    this.broadcastState();
  }

  webSocketClose(ws: WebSocket): void {
    this.broadcastState(ws);
  }

  webSocketError(ws: WebSocket): void {
    this.broadcastState(ws);
  }

  private get state(): StoredState {
    return {
      currentSlideId: null,
      currentSlideIndex: 0,
      themeId: 'scrapbook',
      audienceCut: 'everyone',
      reactionCounts: { '❤️': 0, '😂': 0, '🤯': 0 },
      playback: startNow(),
      ...this.ctx.storage.kv.get<StoredState>('state'),
    };
  }

  private set state(state: StoredState) {
    this.ctx.storage.kv.put('state', state);
  }

  private broadcastState(leaving?: WebSocket): void {
    const viewers = this.ctx
      .getWebSockets()
      .filter((ws) => ws !== leaving && (ws.deserializeAttachment() as Attachment | null)?.role === 'viewer');
    const state = this.state;
    const playback = { playing: state.playback.playing, position: positionOf(state.playback) };
    this.broadcast({ type: 'state', state: { ...state, playback }, viewers: viewers.length }, leaving);
  }

  private broadcast(message: ServerMessage, except?: WebSocket): void {
    const text = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      try {
        ws.send(text);
      } catch {
        // Socket is already closing; its close event updates the viewer count.
      }
    }
  }
}

const startNow = (): StoredPlayback => ({ playing: true, position: 0, at: Date.now() });

function positionOf(playback: StoredPlayback): number {
  return playback.position + (playback.playing ? (Date.now() - playback.at) / 1000 : 0);
}

function parse(raw: string | ArrayBuffer): ClientMessage | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  try {
    const m = JSON.parse(raw);
    if (m?.type === 'goto' && typeof m.id === 'string') return { type: 'goto', id: m.id };
    if (m?.type === 'playback' && typeof m.playing === 'boolean')
      return { type: 'playback', playing: m.playing, restart: m.restart === true };
    if (m?.type === 'react' && REACTIONS.includes(m.emoji)) return { type: 'react', emoji: m.emoji };
  } catch {
    // Not JSON: ignore.
  }
  return null;
}
