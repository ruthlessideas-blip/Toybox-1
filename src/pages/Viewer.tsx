import { api } from '../lib/api';
import { presenterKeyFor } from '../lib/my-trips';
import { FloatingReactions, QrCode } from '../modules/live-room/parts';
import { SlideVideo } from '../modules/live-room/SlideVideo';
import { currentIndex, useRoom } from '../modules/live-room/useRoom';
import { useSlideKeys } from '../modules/live-room/useSlideKeys';
import { buildSlides, dateLabel, dayName, isVideo, slideHeading } from '../shared/slides';
import { REACTIONS, type Deck, type Reaction } from '../shared/types';
import { Message } from './Message';

const REACTION_NAMES: Record<Reaction, string> = { '❤️': 'Love it', '😂': 'Funny', '🤯': 'Mind blown' };

export function Viewer({ slug, bigScreen }: { slug: string; bigScreen: boolean }) {
  // The owner's own laptop can also drive the slides with arrow keys.
  const presenterKey = bigScreen ? presenterKeyFor(slug) : undefined;
  const { deck, room, connected, error, floating, send } = useRoom(slug, () => api<Deck>(`/api/rooms/${slug}`), presenterKey);
  const slides = deck ? buildSlides(deck) : [];
  const index = currentIndex(slides, room);
  useSlideKeys(
    presenterKey
      ? (delta) => slides[index + delta] && send({ type: 'goto', id: slides[index + delta].id })
      : undefined,
  );

  if (error && !slides.length) return <Message title="This room did not open">{error}</Message>;
  if (!deck || !room) return <p className="grid min-h-dvh place-items-center bg-black text-white">Joining…</p>;
  const slide = slides[index];
  if (!slide) return <Message title={deck.title}>Nothing here yet. This page updates when photos are added.</Message>;

  const { day } = slide;
  const heading = slideHeading(slide);
  const media = slide.kind === 'media' ? slide.media : null;
  const cover = day.stops.flatMap((s) => s.photos).find((m) => m.kind === 'photo' || m.hasPoster);
  const backdrop = media ? (isVideo(media) && !media.hasPoster ? null : media) : cover;
  const large = bigScreen ? 'text-2xl' : 'text-lg';

  return (
    <main className={`viewer ${bigScreen ? 'is-big' : ''}`} data-testid="viewer" data-slide={index} data-id={slide.id}>
      {backdrop && <img src={`/img/${backdrop.id}`} alt="" aria-hidden="true" className="viewer-backdrop" />}
      {media &&
        (isVideo(media) ? (
          <SlideVideo key={media.id} media={media} playback={room.playback} sound={bigScreen} className="viewer-photo" />
        ) : (
          <img key={media.id} src={`/img/${media.id}`} alt={heading} className="viewer-photo" />
        ))}

      <header className="viewer-top">
        <span className="truncate">{deck.title}</span>
        <span className="shrink-0 tabular-nums">{connected ? `${index + 1} / ${slides.length}` : 'Reconnecting…'}</span>
      </header>

      {slide.kind !== 'media' && (
        <section key={slide.id} className="viewer-card" data-testid="card">
          {slide.kind === 'day' ? (
            <>
              <p className="day-number">{dayName(day)}</p>
              <p className="card-date">{dateLabel(day.date!, 'long')}</p>
              {day.title && <h1 className="card-title">{day.title}</h1>}
              {day.note && <p className={`max-w-[50ch] whitespace-pre-line ${large}`}>{day.note}</p>}
            </>
          ) : (
            <>
              <p className="font-semibold">{day.date && `${dayName(day)} · ${dateLabel(day.date)}`}</p>
              <h1 className="card-title">{heading}</h1>
              {slide.stop.title && slide.stop.locationName && <p className={large}>{slide.stop.locationName}</p>}
              <p className={`max-w-[50ch] whitespace-pre-line ${large}`}>{slide.stop.storyText}</p>
            </>
          )}
        </section>
      )}

      <section className="viewer-caption">
        <div className="grid min-w-0 gap-1">
          {slide.kind === 'media' && (
            <>
              <p className={`font-semibold ${bigScreen ? 'text-2xl' : ''}`} data-testid="day-label">
                {day.date ? `${dayName(day)} · ${dateLabel(day.date)}` : ''}
              </p>
              <h1 className={bigScreen ? 'text-6xl font-extrabold' : 'text-3xl font-extrabold'}>{heading}</h1>
              {slide.stop.title && slide.stop.locationName && <p className={bigScreen ? 'text-2xl' : ''}>{slide.stop.locationName}</p>}
              {slide.stop.storyText && (
                <p className={`max-w-[60ch] whitespace-pre-line ${large} ${bigScreen ? '' : 'max-h-[20dvh] overflow-y-auto'}`}>
                  {slide.stop.storyText}
                </p>
              )}
              {slide.media.addedBy && <p className={bigScreen ? 'text-xl' : 'text-sm'}>Added by {slide.media.addedBy}</p>}
            </>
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
