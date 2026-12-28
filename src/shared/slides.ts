import type { Day, Deck, Media, PublicStop } from './types';

export type Slide<S extends PublicStop = PublicStop> = { id: string; day: Day<S> } & (
  | { kind: 'day' }
  | { kind: 'text'; stop: S }
  | { kind: 'media'; stop: S; media: S['photos'][number] }
);

/** Each day opens with its own card, then its photos, videos and written moments. */
export function buildSlides<S extends PublicStop>(deck: Deck<S>): Slide<S>[] {
  return deck.days.flatMap((day) => {
    const content = day.stops.flatMap((stop): Slide<S>[] => {
      if (stop.photos.length)
        return stop.photos.map((media) => ({ kind: 'media' as const, id: media.id, day, stop, media }));
      return stop.title || stop.storyText ? [{ kind: 'text', id: stop.id, day, stop }] : [];
    });
    const opens = day.date && (content.length || day.title || day.note);
    return opens ? [{ kind: 'day' as const, id: `day:${day.date}`, day }, ...content] : content;
  });
}

export function dayName(day: Day): string {
  return day.number === null ? 'Unsorted' : `Day ${day.number}`;
}

export function dateLabel(date: string, style: 'short' | 'long' = 'short'): string {
  // A calendar date, not a moment in time: format it in UTC so no time zone can shift it.
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    timeZone: 'UTC',
    weekday: style,
    month: style,
    day: 'numeric',
  });
}

export function stopHeading(day: Day, stop: PublicStop): string {
  if (stop.title || stop.locationName) return stop.title || stop.locationName;
  if (!day.date) return 'Unsorted photos';
  if (!stop.startsAt) return 'More from this day';
  const hour = Number(stop.startsAt.slice(11, 13));
  return hour < 5 ? 'Late night' : hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 21 ? 'Evening' : 'Night';
}

export function slideHeading(slide: Slide): string {
  return slide.kind === 'day' ? slide.day.title || dayName(slide.day) : stopHeading(slide.day, slide.stop);
}

export const isVideo = (media: Media) => media.kind === 'video';
