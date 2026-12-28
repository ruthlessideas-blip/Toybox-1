import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, Deck, PublicStop, Reaction, RoomState, ServerMessage } from '../../shared/types';

export interface FloatingReaction {
  id: number;
  emoji: Reaction;
  x: number; // 0-100, percent across the screen
}

const HEARTBEAT_MS = 20_000;
const FLOAT_MS = 2600;

/** Live connection to a trip's room. Reconnects by itself and always resyncs to the server's slide. */
export function useRoom<S extends PublicStop>(slug: string, loadDeck: () => Promise<Deck<S>>, presenterKey?: string) {
  const [deck, setDeck] = useState<Deck<S> | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [viewers, setViewers] = useState(0);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [floating, setFloating] = useState<FloatingReaction[]>([]);
  const socket = useRef<WebSocket | null>(null);
  const load = useRef(loadDeck);
  load.current = loadDeck;

  useEffect(() => {
    let stopped = false;
    let attempts = 0;
    let nextId = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let awaitingPong = false;

    const refreshDeck = () =>
      load.current().then(
        (d) => {
          if (stopped) return;
          setDeck(d);
          setError(null);
        },
        (e: Error) => !stopped && setError(e.message),
      );

    const connect = () => {
      clearTimeout(retry);
      if (stopped) return;
      const url = `${location.origin.replace(/^http/, 'ws')}/api/rooms/${slug}/ws`;
      const ws = new WebSocket(url, presenterKey ? ['tripdeck', presenterKey] : ['tripdeck']);
      socket.current = ws;
      ws.onopen = () => {
        attempts = 0;
        awaitingPong = false;
        setConnected(true);
        void refreshDeck(); // the trip may have changed while we were away
      };
      ws.onmessage = (event) => {
        awaitingPong = false;
        if (event.data === 'pong') return;
        const message = JSON.parse(event.data) as ServerMessage;
        if (message.type === 'state') {
          setRoom(message.state);
          setViewers(message.viewers);
        } else if (message.type === 'deck-changed') {
          void refreshDeck();
        } else {
          setRoom((r) => r && { ...r, reactionCounts: message.counts });
          const reaction = { id: nextId++, emoji: message.emoji, x: 12 + Math.random() * 76 };
          setFloating((list) => [...list.slice(-24), reaction]);
          setTimeout(() => setFloating((list) => list.filter((f) => f !== reaction)), FLOAT_MS);
        }
      };
      ws.onclose = () => {
        if (stopped || socket.current !== ws) return;
        socket.current = null;
        setConnected(false);
        retry = setTimeout(connect, Math.min(8000, 400 * 2 ** attempts++));
      };
    };

    // Phones drop sockets without telling the page; a missed pong forces a reconnect.
    const drop = () => {
      const ws = socket.current;
      if (!ws) return;
      ws.close();
      ws.onclose?.(new CloseEvent('close'));
    };
    const heartbeat = setInterval(() => {
      const ws = socket.current;
      if (ws?.readyState !== WebSocket.OPEN) return;
      if (awaitingPong) return drop();
      awaitingPong = true;
      ws.send('ping');
    }, HEARTBEAT_MS);
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      if (socket.current) return;
      attempts = 0;
      connect();
    };

    void refreshDeck();
    connect();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      socket.current?.close();
      socket.current = null;
    };
  }, [slug, presenterKey]);

  const send = useCallback((message: ClientMessage) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message));
  }, []);

  return { deck, room, viewers, connected, error, floating, send };
}
