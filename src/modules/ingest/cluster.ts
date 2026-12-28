import type { Stop, StopPlan } from '../../shared/types';

export const MAX_GAP_MS = 90 * 60_000;
export const MAX_DISTANCE_M = 500;

export interface PhotoMeta {
  id: string;
  takenAt: string | null;
  lat: number | null;
  lng: number | null;
}

interface Point {
  lat: number;
  lng: number;
}

interface Cluster {
  photos: PhotoMeta[];
  start: number;
  end: number;
  center: Point | null;
}

// Camera times are local wall-clock; reading them all as UTC keeps gaps correct everywhere.
const ms = (takenAt: string) => Date.parse(`${takenAt}Z`);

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

function centerOf(photos: PhotoMeta[]): Point | null {
  const points = photos.map(point).filter((p) => p !== null);
  if (!points.length) return null;
  const mean = (pick: (p: Point) => number) => points.reduce((sum, p) => sum + pick(p), 0) / points.length;
  return { lat: mean((p) => p.lat), lng: mean((p) => p.lng) };
}

/** A new stop starts after a 90 min gap or a 500 m move. Undated photos come back as `unsorted`. */
export function clusterPhotos(photos: PhotoMeta[]): { clusters: Cluster[]; unsorted: PhotoMeta[] } {
  const clusters: Cluster[] = [];
  const dated = photos.filter((p) => p.takenAt).sort((a, b) => ms(a.takenAt!) - ms(b.takenAt!));
  for (const photo of dated) {
    const time = ms(photo.takenAt!);
    const current = clusters.at(-1);
    if (current && time - current.end <= MAX_GAP_MS && near(current.center, point(photo))) {
      current.photos.push(photo);
      current.end = time;
      current.center = centerOf(current.photos);
    } else {
      clusters.push({ photos: [photo], start: time, end: time, center: point(photo) });
    }
  }
  return { clusters, unsorted: photos.filter((p) => !p.takenAt) };
}

/**
 * Fits a batch of new photos into a trip: joins an existing stop when time and place match,
 * otherwise adds stops. Returns every stop in story order plus the stop each new photo belongs to.
 */
export function planImport(
  existing: Stop[],
  photos: PhotoMeta[],
  newId: () => string,
): { stops: StopPlan[]; stopOf: Map<string, string> } {
  const { clusters, unsorted } = clusterPhotos(photos);
  const stopOf = new Map<string, string>();
  const planned = existing.map((stop) => {
    const times = stop.photos.flatMap((p) => (p.takenAt ? [ms(p.takenAt)] : []));
    return {
      id: stop.id,
      center: point(stop),
      start: times.length ? Math.min(...times) : Infinity,
      end: times.length ? Math.max(...times) : -Infinity,
      sorted: stop.dayNumber !== null,
    };
  });

  for (const cluster of clusters) {
    let stop = planned.find(
      (s) =>
        s.sorted &&
        cluster.start - s.end <= MAX_GAP_MS &&
        s.start - cluster.end <= MAX_GAP_MS &&
        near(s.center, cluster.center),
    );
    if (stop) {
      stop.start = Math.min(stop.start, cluster.start);
      stop.end = Math.max(stop.end, cluster.end);
    } else {
      stop = { id: newId(), center: cluster.center, start: cluster.start, end: cluster.end, sorted: true };
      planned.push(stop);
    }
    for (const photo of cluster.photos) stopOf.set(photo.id, stop.id);
  }

  if (unsorted.length) {
    let stop = planned.find((s) => !s.sorted);
    if (!stop) {
      stop = { id: newId(), center: null, start: Infinity, end: -Infinity, sorted: false };
      planned.push(stop);
    }
    for (const photo of unsorted) stopOf.set(photo.id, stop.id);
  }

  const rank = (s: { sorted: boolean; start: number }) => (s.sorted ? s.start : Infinity);
  planned.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
  const day = (time: number) => Math.floor(time / 86_400_000);
  const firstDay = day(Math.min(...planned.map((s) => s.start)));
  return {
    stops: planned.map((s) => ({
      id: s.id,
      // A stop whose photos were all deleted has no time left; keep it sorted under day 1.
      dayNumber: s.sorted ? (Number.isFinite(s.start) ? day(s.start) - firstDay + 1 : 1) : null,
      lat: s.center?.lat ?? null,
      lng: s.center?.lng ?? null,
    })),
    stopOf,
  };
}
