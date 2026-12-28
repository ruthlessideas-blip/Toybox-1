import { useRef, type PointerEvent } from 'react';
import { api } from '../lib/api';
import { FloatingReactions, QrCode } from '../modules/live-room/parts';
import { SlideVideo } from '../modules/live-room/SlideVideo';
import { currentIndex, useRoom } from '../modules/live-room/useRoom';
import { useSlideKeys } from '../modules/live-room/useSlideKeys';
import { buildSlides, dateLabel, dayName, isVideo, slideHeading } from '../shared/slides';
import { REACTIONS, type Trip } from '../shared/types';
import { Message } from './Message';

const SWIPE_PX = 50;

export function Remote({ slug, editKey }: { slug: string; editKey: string }) {
  const { deck, room, viewers, connected, error, floating, send } = useRoom(
    slug,
    () => api<Trip>(`/api/trips/${slug}`, { slug }),
    editKey,
  );
  const slides = deck ? buildSlides(deck) : [];
  const index = currentIndex(slides, room);
  const go = (to: number) => {
    if (slides[to]) send({ type: 'goto', id: slides[to].id });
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
  if (deck?.role === 'member') return <Message title="Only the trip owner can present">You can still add photos and follow along.</Message>;
  if (!deck || !room) return <p className="p-6">Connecting…</p>;
  const slide = slides[index];
  if (!slide) return <Message title="Nothing to show yet">Add photos to this trip, then come back to present.</Message>;
  const next = slides[index + 1];
  const { day } = slide;
  const cue = slide.kind === 'day' ? day.note : slide.stop.presenterCue;

  return (
    <main className="mx-auto grid h-dvh max-w-2xl grid-rows-[auto_1fr_auto] bg-navy text-white" data-testid="remote">
      <header className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
        <a href={`/t/${slug}`} className="grid min-h-11 items-center underline underline-offset-4">Edit trip</a>
        <span role="status">{connected ? `${viewers} watching` : 'Reconnecting…'}</span>
        <span data-testid="position" className="tabular-nums">{index + 1} / {slides.length}</span>
      </header>

      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-4">
        <div data-testid="swipe" className="h-[30dvh] shrink-0 touch-pan-y overflow-hidden rounded-sm bg-black select-none" {...swipe}>
          {slide.kind !== 'media' ? (
            <div className="grid h-full place-content-center gap-1 border-2 border-white/25 bg-navy p-4 text-center">
              <p className="text-3xl font-extrabold">{slide.kind === 'day' ? dayName(day) : 'Written moment'}</p>
              {day.date && <p>{dateLabel(day.date, 'long')}</p>}
            </div>
          ) : isVideo(slide.media) ? (
            <SlideVideo key={slide.id} media={slide.media} playback={room.playback} sound={null} className="h-full w-full object-contain" />
          ) : (
            <img src={`/img/${slide.media.id}`} alt={slideHeading(slide)} draggable={false} className="h-full w-full object-contain" />
          )}
        </div>
        {slide.kind === 'media' && isVideo(slide.media) && (
          <div className="grid grid-cols-2 gap-3">
            <button className="btn btn-outline" onClick={() => send({ type: 'playback', playing: !room.playback.playing, restart: false })}>
              {room.playback.playing ? 'Pause video' : 'Play video'}
            </button>
            <button className="btn btn-outline" onClick={() => send({ type: 'playback', playing: true, restart: true })}>Start over</button>
          </div>
        )}
        <div>
          {slide.kind !== 'day' && day.date && <p className="text-white/85">{dayName(day)} · {dateLabel(day.date)}</p>}
          <h1 className="text-2xl leading-tight font-bold">{slideHeading(slide)}</h1>
        </div>
        <section className="cue" aria-label={slide.kind === 'day' ? 'Day note' : 'Private cue'}>
          <p className="text-sm font-semibold">{slide.kind === 'day' ? 'On everyone\u2019s screen' : 'Only you see this'}</p>
          <p data-testid="cue" className="text-2xl leading-snug font-semibold text-balance whitespace-pre-line">
            {cue || (slide.kind === 'day' ? 'No note for this day.' : 'No cue for this moment.')}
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
          {next ? 'Next' : 'Last slide'}
          {next && slideHeading(next) !== slideHeading(slide) && (
            <span className="w-full truncate text-sm font-normal">{slideHeading(next)}</span>
          )}
        </button>
      </nav>
      <FloatingReactions items={floating} />
    </main>
  );
}
