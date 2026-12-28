import type { Day, Deck, Member, PublicStop, Stop, Trip } from '../shared/types';
import type { Access, TripRow } from './access';

/** The trip as `access` may see it. */
export async function loadTrip(db: D1Database, trip: TripRow, access: Access): Promise<Trip> {
  const owner = access.role === 'owner';
  const [stops, photos, days, members] = await db.batch<any>([
    db.prepare('SELECT * FROM stops WHERE trip_id = ? ORDER BY date IS NULL, date, starts_at IS NULL, starts_at, rowid').bind(trip.id),
    db
      .prepare(
        `SELECT p.*, m.name AS member_name FROM photos p
         JOIN stops s ON s.id = p.stop_id LEFT JOIN members m ON m.id = p.added_by
         WHERE s.trip_id = ? ORDER BY p.taken_at IS NULL, p.taken_at, p.order_index, p.rowid`,
      )
      .bind(trip.id),
    db.prepare('SELECT * FROM days WHERE trip_id = ?').bind(trip.id),
    db
      .prepare(
        `SELECT id, name, (SELECT COUNT(*) FROM photos WHERE added_by = members.id) AS count
         FROM members WHERE trip_id = ? AND removed = 0 ORDER BY created_at`,
      )
      .bind(trip.id),
  ]);

  const mine = (addedBy: string | null) => owner || addedBy === access.memberId;
  const byDate = new Map<string | null, Day<Stop>>();
  const dayFor = (date: string | null) => {
    let day = byDate.get(date);
    if (!day) byDate.set(date, (day = { date, number: null, title: '', note: '', stops: [] }));
    return day;
  };

  for (const d of days.results) Object.assign(dayFor(d.date), { title: d.title, note: d.note });
  for (const s of stops.results) {
    const stopPhotos = photos.results.filter((p) => p.stop_id === s.id);
    // Uploads that failed or were moved can leave an empty stop behind; hide it until it is used again.
    if (!stopPhotos.length && !s.manual && !s.title && !s.story_text) continue;
    dayFor(s.date).stops.push({
      id: s.id,
      title: s.title,
      locationName: s.location_name,
      storyText: s.story_text,
      startsAt: s.starts_at,
      presenterCue: owner ? s.presenter_cue : '',
      mine: mine(s.added_by),
      photos: stopPhotos.map((p) => ({
        id: p.id,
        kind: p.kind,
        hasPoster: !!p.has_poster,
        takenAt: p.taken_at,
        addedBy: p.member_name,
        mine: mine(p.added_by),
      })),
    });
  }

  const ordered = [...byDate.values()].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
  const first = ordered[0]?.date;
  for (const day of ordered) {
    if (day.date && first) day.number = (Date.parse(day.date) - Date.parse(first)) / 86_400_000 + 1;
  }
  return {
    slug: trip.slug,
    title: trip.title,
    days: ordered,
    role: access.role,
    memberName: access.name,
    inviteKey: owner ? trip.invite_key : null,
    members: owner ? (members.results as Member[]) : [],
  };
}

/** Allow-list for viewers: cues, coordinates, keys and edit rights must never be added here. */
export function toPublic(trip: Deck<Stop>): Deck {
  return {
    slug: trip.slug,
    title: trip.title,
    days: trip.days.map(({ date, number, title, note, stops }) => ({
      date,
      number,
      title,
      note,
      stops: stops.map(
        ({ id, title, locationName, storyText, startsAt, photos }): PublicStop => ({
          id,
          title,
          locationName,
          storyText,
          startsAt,
          photos: photos.map(({ id, kind, hasPoster, takenAt, addedBy }) => ({ id, kind, hasPoster, takenAt, addedBy })),
        }),
      ),
    })),
  };
}
