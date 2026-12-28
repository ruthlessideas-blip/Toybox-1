import { DurableObject } from 'cloudflare:workers';
import { REACTIONS, type ClientMessage, type RoomState, type ServerMessage } from '../shared/types';

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
}

type Role = 'presenter' | 'viewer';
interface Attachment {
  role: Role;
  lastReactionAt: number;
}

const REACTION_COOLDOWN_MS = 200;

/** One room per trip. Holds the canonical slide position; every message is checked here. */
export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // The Worker has already authenticated the caller and sets these headers itself.
  async fetch(request: Request): Promise<Response> {
    const role: Role = request.headers.get('x-room-role') === 'presenter' ? 'presenter' : 'viewer';
    this.setSlideCount(Number(request.headers.get('x-slide-count')));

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
  deckChanged(slideCount: number): void {
    this.setSlideCount(slideCount);
    this.broadcast({ type: 'deck-changed' });
    this.broadcastState();
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): void {
    const message = parse(raw);
    if (!message) return;
    const attachment = ws.deserializeAttachment() as Attachment;
    const state = this.state;

    if (message.type === 'goto') {
      if (attachment.role !== 'presenter') return;
      state.currentSlideIndex = clamp(message.index, this.slideCount);
      this.state = state;
      this.broadcastState();
      return;
    }

    const now = Date.now();
    if (now - attachment.lastReactionAt < REACTION_COOLDOWN_MS) return;
    ws.serializeAttachment({ ...attachment, lastReactionAt: now });
    state.reactionCounts[message.emoji] += 1;
    this.state = state;
    this.broadcast({ type: 'reaction', emoji: message.emoji, counts: state.reactionCounts });
  }

  webSocketClose(ws: WebSocket): void {
    this.broadcastState(ws);
  }

  webSocketError(ws: WebSocket): void {
    this.broadcastState(ws);
  }

  private get state(): RoomState {
    return (
      this.ctx.storage.kv.get<RoomState>('state') ?? {
        currentSlideIndex: 0,
        themeId: 'scrapbook',
        audienceCut: 'everyone',
        reactionCounts: { '❤️': 0, '😂': 0, '🤯': 0 },
      }
    );
  }

  private set state(state: RoomState) {
    this.ctx.storage.kv.put('state', state);
  }

  private get slideCount(): number {
    return this.ctx.storage.kv.get<number>('slideCount') ?? 0;
  }

  private setSlideCount(count: number): void {
    this.ctx.storage.kv.put('slideCount', count);
    const state = this.state;
    const index = clamp(state.currentSlideIndex, count);
    if (index !== state.currentSlideIndex) this.state = { ...state, currentSlideIndex: index };
  }

  private broadcastState(leaving?: WebSocket): void {
    const viewers = this.ctx
      .getWebSockets()
      .filter((ws) => ws !== leaving && (ws.deserializeAttachment() as Attachment | null)?.role === 'viewer');
    this.broadcast({ type: 'state', state: this.state, viewers: viewers.length }, leaving);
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

function clamp(index: number, count: number): number {
  return Math.max(0, Math.min(index, count - 1));
}

function parse(raw: string | ArrayBuffer): ClientMessage | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  try {
    const m = JSON.parse(raw);
    if (m?.type === 'goto' && Number.isInteger(m.index)) return { type: 'goto', index: m.index };
    if (m?.type === 'react' && REACTIONS.includes(m.emoji)) return { type: 'react', emoji: m.emoji };
  } catch {
    // Not JSON: ignore.
  }
  return null;
}
