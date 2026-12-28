export const REACTIONS = ['❤️', '😂', '🤯'] as const;
export type Reaction = (typeof REACTIONS)[number];

export const MAX_VIDEO_BYTES = 95_000_000; // Cloudflare refuses request bodies over 100 MB on the free plan
export const MAX_IMPORT_FILES = 500;

export interface Media {
  id: string;
  kind: 'photo' | 'video';
  hasPoster: boolean; // videos only: a still image exists at /img/:id
  takenAt: string | null; // local wall-clock time from the camera, e.g. 2026-07-14T19:22:00
  addedBy: string | null; // family member's name, null for the owner
}

/** What anyone with the room link may see. Never add presenter-only fields here. */
export interface PublicStop {
  id: string;
  title: string;
  locationName: string;
  storyText: string;
  startsAt: string | null;
  photos: Media[];
}

/** What people who can edit the trip see. `mine` means this person may change it. */
export interface Stop extends PublicStop {
  presenterCue: string; // always empty for family members
  mine: boolean;
  photos: (Media & { mine: boolean })[];
}

export interface Day<S extends PublicStop = PublicStop> {
  date: string | null; // null holds photos that could not be dated
  number: number | null;
  title: string;
  note: string;
  stops: S[];
}

export interface Deck<S extends PublicStop = PublicStop> {
  slug: string;
  title: string;
  days: Day<S>[];
}

export type Role = 'owner' | 'member';

export interface Member {
  id: string;
  name: string;
  count: number;
}

export interface Trip extends Deck<Stop> {
  role: Role;
  memberName: string | null;
  inviteKey: string | null; // owner only
  members: Member[]; // owner only
}

export interface CaptureInfo {
  takenAt: string | null;
  lat: number | null;
  lng: number | null;
}

export type ImportItem = CaptureInfo & { id: string };

/** Where new files go: sorted automatically, onto a chosen day, or into a chosen moment. */
export type ImportTarget = { date?: string; stopId?: string };

export interface RoomState {
  currentSlideId: string | null;
  currentSlideIndex: number;
  themeId: string;
  audienceCut: string;
  reactionCounts: Record<Reaction, number>;
  playback: { playing: boolean; position: number }; // seconds into the current video, at send time
}

export type ClientMessage =
  | { type: 'goto'; id: string }
  | { type: 'playback'; playing: boolean; restart: boolean }
  | { type: 'react'; emoji: Reaction };

export type ServerMessage =
  | { type: 'state'; state: RoomState; viewers: number }
  | { type: 'reaction'; emoji: Reaction; counts: RoomState['reactionCounts'] }
  | { type: 'deck-changed' };
