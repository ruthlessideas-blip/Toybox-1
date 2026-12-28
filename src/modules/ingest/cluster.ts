import type { ImportItem } from '../../shared/types';

export const MAX_GAP_MS = 90 * 60_000;
export const MAX_DISTANCE_M = 500;

/** The time and place a stop covers. `date` null collects undated photos. */
export interface StopSpan {
  id: string;
  date: string | null;
  startsAt: string | null;
  endsAt: string | null;
  lat: number | null;
  lng: number | null;
}

interface Point {
  lat: number;
  lng: number;
}

interface Cluster {
  photos: ImportItem[];
  startsAt: string;
  endsAt: string;
  center: Point | null;
}

// Camera times are local wall-clock; reading them all as UTC keeps gaps correct everywhere.
const ms = (time: string) => Date.parse(`${time}Z`);

export function haversineMeters(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

function point(p: { lat: number | null; lng: number | null }): Point | null {
  return p.lat === null || p.lng === null ? null : { lat: p.lat, lng: p.lng };
}

const near = (a: Point | null, b: Point | null) => !a || !b || haversineMeters(a, b) <= MAX_DISTANCE_M;

function centerOf(photos: ImportItem[]): Point | null {
  const points = photos.map(point).filter((p) => p !== null);
  if (!points.length) return null;
  const mean = (pick: (p: Point) => number) => points.reduce((sum, p) => sum + pick(p), 0) / points.length;
  return { lat: mean((p) => p.lat), lng: mean((p) => p.lng) };
}

/** A new stop starts after a 90 min gap or a 500 m move. Undated photos come back as `undated`. */
export function clusterPhotos(photos: ImportItem[]): { clusters: Cluster[]; undated: ImportItem[] } {
  const clusters: Cluster[] = [];
  const dated = photos.filter((p) => p.takenAt).sort((a, b) => ms(a.takenAt!) - ms(b.takenAt!));
  for (const photo of dated) {
    const time = photo.takenAt!;
    const current = clusters.at(-1);
    if (current && ms(time) - ms(current.endsAt) <= MAX_GAP_MS && near(current.center, point(photo))) {
      current.photos.push(photo);
      current.endsAt = time;
      current.center = centerOf(current.photos);
    } else {
      clusters.push({ photos: [photo], startsAt: time, endsAt: time, center: point(photo) });
    }
  }
  return { clusters, undated: photos.filter((p) => !p.takenAt) };
}

/**
 * Fits new photos into a trip. They join a stop whose time and place match, or get a new one.
 * With `date`, everything lands on that day even if the camera says otherwise.
 * Returns the stops to write and the stop each photo belongs to.
 */
export function planImport(
  existing: StopSpan[],
  photos: ImportItem[],
  newId: () => string,
  date?: string,
): { changed: StopSpan[]; stopOf: Record<string, string> } {
  const stops = existing.map((s) => ({ ...s }));
  const changed = new Set<StopSpan>();
  const stopOf: Record<string, string> = {};

  const offDay = date ? photos.filter((p) => p.takenAt?.slice(0, 10) !== date) : [];
  const { clusters, undated } = clusterPhotos(photos.filter((p) => !offDay.includes(p)));

  for (const cluster of clusters) {
    let stop = stops.find(
      (s) =>
        s.startsAt &&
        s.endsAt &&
        s.date &&
        (!date || s.date === date) &&
        ms(cluster.startsAt) - ms(s.endsAt) <= MAX_GAP_MS &&
        ms(s.startsAt) - ms(cluster.endsAt) <= MAX_GAP_MS &&
        near(point(s), cluster.center),
    );
    if (stop) {
      if (cluster.startsAt < stop.startsAt!) stop.startsAt = cluster.startsAt;
      if (cluster.endsAt > stop.endsAt!) stop.endsAt = cluster.endsAt;
      if (stop.lat === null) Object.assign(stop, cluster.center);
    } else {
      stop = {
        id: newId(),
        date: cluster.startsAt.slice(0, 10),
        startsAt: cluster.startsAt,
        endsAt: cluster.endsAt,
        lat: cluster.center?.lat ?? null,
        lng: cluster.center?.lng ?? null,
      };
      stops.push(stop);
    }
    changed.add(stop);
    for (const photo of cluster.photos) stopOf[photo.id] = stop.id;
  }

  // Everything without a usable time shares one loose stop: on the chosen day, or in "Unsorted".
  const loose = date ? offDay : undated;
  if (loose.length) {
    let stop = stops.find((s) => s.date === (date ?? null) && !s.startsAt);
    if (!stop) {
      stop = { id: newId(), date: date ?? null, startsAt: null, endsAt: null, lat: null, lng: null };
      changed.add(stop);
    }
    for (const photo of loose) stopOf[photo.id] = stop.id;
  }
  return { changed: [...changed], stopOf };
}
