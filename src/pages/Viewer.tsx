import { api } from '../lib/api';
import { editKeyFor } from '../lib/my-trips';
import { FloatingReactions, QrCode } from '../modules/live-room/parts';
import { useRoom } from '../modules/live-room/useRoom';
import { useSlideKeys } from '../modules/live-room/useSlideKeys';
import { buildSlides, REACTIONS, type Deck, type Reaction } from '../shared/types';
import { Message } from './Message';

const REACTION_NAMES: Record<Reaction, string> = { '❤️': 'Love it', '😂': 'Funny', '🤯': 'Mind blown' };

export function Viewer({ slug, bigScreen }: { slug: string; bigScreen: boolean }) {
  // The owner's own laptop can also drive the slides with arrow keys.
  const presenterKey = bigScreen ? editKeyFor(slug) : undefined;
  const { deck, room, connected, error, floating, send } = useRoom(
    slug,
    () => api<Deck>(`/api/rooms/${slug}`),
    presenterKey,
  );
  const slides = deck ? buildSlides(deck.stops) : [];
  const index = Math.min(room?.currentSlideIndex ?? 0, Math.max(0, slides.length - 1));
  useSlideKeys(presenterKey ? (delta) => send({ type: 'goto', index: index + delta }) : undefined);

  if (error && !slides.length) return <Message title="This room did not open">{error}</Message>;
  if (!deck || !room) return <p className="grid min-h-dvh place-items-center bg-black text-white">Joining…</p>;
  const slide = slides[index];
  if (!slide) return <Message title={deck.title}>No photos here yet. This page updates when they are added.</Message>;
  const { photo, stop, heading } = slide;

  return (
    <main className="viewer" data-testid="viewer" data-slide={index} data-photo={photo.id}>
      <img src={`/img/${photo.id}`} alt="" aria-hidden="true" className="viewer-backdrop" />
      <img key={photo.id} src={`/img/${photo.id}`} alt={heading} className="viewer-photo" />

      <header className="viewer-top">
        <span className="truncate">{deck.title}</span>
        <span className="shrink-0 tabular-nums">{connected ? `${index + 1} / ${slides.length}` : 'Reconnecting…'}</span>
      </header>

      <section className="viewer-caption">
        <div key={stop.id} className="grid min-w-0 gap-1">
          <h1 className={bigScreen ? 'text-6xl font-extrabold' : 'text-3xl font-extrabold'}>{heading}</h1>
          {stop.locationName && <p className={bigScreen ? 'text-2xl' : ''}>{stop.locationName}</p>}
          {stop.storyText && (
            <p className={`max-w-[60ch] whitespace-pre-line ${bigScreen ? 'text-2xl' : 'max-h-[24dvh] overflow-y-auto text-lg'}`}>
              {stop.storyText}
            </p>
          )}
        </div>
        {bigScreen ? (
          <figure className="grid shrink-0 justify-items-center gap-2">
            <div className="w-40"><QrCode value={`${location.origin}/r/${slug}`} label="QR code to follow along" /></div>
            <figcaption className="font-semibold">Scan to follow along</figcaption>
          </figure>
        ) : (
          <div className="grid grid-cols-3 gap-3" role="group" aria-label="React">
            {REACTIONS.map((emoji) => (
              <button key={emoji} className="react" aria-label={REACTION_NAMES[emoji]} onClick={() => send({ type: 'react', emoji })}>
                {emoji}
              </button>
            ))}
          </div>
        )}
      </section>
      <FloatingReactions items={floating} />
    </main>
  );
}
