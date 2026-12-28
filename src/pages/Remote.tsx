import { useRef, type PointerEvent } from 'react';
import { api } from '../lib/api';
import { FloatingReactions, QrCode } from '../modules/live-room/parts';
import { useRoom } from '../modules/live-room/useRoom';
import { useSlideKeys } from '../modules/live-room/useSlideKeys';
import { buildSlides, REACTIONS, type Deck, type Stop } from '../shared/types';
import { Message } from './Message';

const SWIPE_PX = 50;

export function Remote({ slug, editKey }: { slug: string; editKey: string }) {
  const { deck, room, viewers, connected, error, floating, send } = useRoom<Stop>(
    slug,
    () => api<Deck<Stop>>(`/api/trips/${slug}`, { slug }),
    editKey,
  );
  const slides = deck ? buildSlides(deck.stops) : [];
  const index = Math.min(room?.currentSlideIndex ?? 0, Math.max(0, slides.length - 1));
  const go = (to: number) => {
    if (to >= 0 && to < slides.length) send({ type: 'goto', index: to });
  };
  useSlideKeys((delta) => go(index + delta));

  const startX = useRef<number | null>(null);
  const swipe = {
    onPointerDown: (e: PointerEvent) => (startX.current = e.clientX),
    onPointerUp: (e: PointerEvent) => {
      if (startX.current === null) return;
      const moved = e.clientX - startX.current;
      startX.current = null;
      if (Math.abs(moved) > SWIPE_PX) go(index + (moved < 0 ? 1 : -1));
    },
    onPointerCancel: () => (startX.current = null),
  };

  if (!deck && error) return <Message title="The remote did not open">{error}</Message>;
  if (!deck || !room) return <p className="p-6">Connecting…</p>;
  const slide = slides[index];
  if (!slide) return <Message title="No photos yet">Add photos to this trip, then come back to present.</Message>;
  const next = slides[index + 1];

  return (
    <main className="mx-auto grid h-dvh max-w-2xl grid-rows-[auto_1fr_auto] bg-navy text-white" data-testid="remote">
      <header className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
        <a href={`/t/${slug}`} className="grid min-h-11 items-center underline underline-offset-4">Edit trip</a>
        <span role="status">{connected ? `${viewers} watching` : 'Reconnecting…'}</span>
        <span data-testid="position" className="tabular-nums">{index + 1} / {slides.length}</span>
      </header>

      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-4">
        <div className="shrink-0 touch-pan-y select-none" {...swipe}>
          <img
            src={`/img/${slide.photo.id}`}
            alt={slide.heading}
            draggable={false}
            className="h-[30dvh] w-full rounded-sm bg-black object-contain"
          />
        </div>
        <h1 className="text-2xl leading-tight font-bold">{slide.heading}</h1>
        <section className="cue" aria-label="Private cue">
          <p className="text-sm font-semibold">Only you see this</p>
          <p data-testid="cue" className="text-2xl leading-snug font-semibold text-balance whitespace-pre-line">
            {slide.stop.presenterCue || 'No cue for this stop.'}
          </p>
        </section>
        <div className="mt-auto flex items-center justify-between gap-3">
          <p className="flex gap-4 text-lg tabular-nums" aria-label="Reactions so far">
            {REACTIONS.map((emoji) => (
              <span key={emoji}>{emoji} {room.reactionCounts[emoji]}</span>
            ))}
          </p>
          <details className="join">
            <summary className="btn btn-outline"><span className="when-closed">Join code</span><span className="when-open">Close</span></summary>
            <div className="join-sheet">
              <div className="w-56"><QrCode value={`${location.origin}/r/${slug}`} label="QR code for viewers to join" /></div>
              <p className="text-ink">Scan to follow along</p>
            </div>
          </details>
        </div>
      </div>

      <nav className="grid grid-cols-[1fr_2fr] gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]" aria-label="Slides">
        <button className="btn btn-outline h-20 text-lg" disabled={index === 0} onClick={() => go(index - 1)}>Back</button>
        <button className="btn btn-light h-20 min-w-0 flex-col gap-0 text-xl" disabled={!next} onClick={() => go(index + 1)}>
          {next ? 'Next' : 'Last photo'}
          {next && next.stop !== slide.stop && (
            <span className="w-full truncate text-sm font-normal">{next.heading}</span>
          )}
        </button>
      </nav>
      <FloatingReactions items={floating} />
    </main>
  );
}
