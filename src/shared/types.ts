export const REACTIONS = ['❤️', '😂', '🤯'] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface Photo {
  id: string;
  caption: string;
  takenAt: string | null; // local wall-clock time from the camera, e.g. 2026-07-14T19:22:00
}

/** What anyone with the room link may see. Never add presenter-only fields here. */
export interface PublicStop {
  id: string;
  dayNumber: number | null;
  title: string;
  locationName: string;
  storyText: string;
  photos: Photo[];
}

export interface Stop extends PublicStop {
  lat: number | null;
  lng: number | null;
  presenterCue: string;
}

export interface Deck<S extends PublicStop = PublicStop> {
  slug: string;
  title: string;
  stops: S[];
}

export interface StopPlan {
  id: string;
  dayNumber: number | null;
  lat: number | null;
  lng: number | null;
}

export interface RoomState {
  currentSlideIndex: number;
  themeId: string;
  audienceCut: string;
  reactionCounts: Record<Reaction, number>;
}

export type ClientMessage = { type: 'goto'; index: number } | { type: 'react'; emoji: Reaction };

export type ServerMessage =
  | { type: 'state'; state: RoomState; viewers: number }
  | { type: 'reaction'; emoji: Reaction; counts: RoomState['reactionCounts'] }
  | { type: 'deck-changed' };

export interface Slide<S extends PublicStop = PublicStop> {
  photo: Photo;
  stop: S;
  heading: string;
}

/** "Day 2 · Stop 1" until the stop gets a real title. */
export function stopHeading(stops: PublicStop[], stop: PublicStop): string {
  if (stop.title) return stop.title;
  if (stop.dayNumber === null) return 'Unsorted photos';
  const sameDay = stops.filter((s) => s.dayNumber === stop.dayNumber);
  return `Day ${stop.dayNumber} · Stop ${sameDay.indexOf(stop) + 1}`;
}

/** One slide per photo, in story order. */
export function buildSlides<S extends PublicStop>(stops: S[]): Slide<S>[] {
  return stops.flatMap((stop) =>
    stop.photos.map((photo) => ({ photo, stop, heading: stopHeading(stops, stop) })),
  );
}
