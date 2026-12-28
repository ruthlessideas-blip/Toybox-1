import { HttpError } from './http';

export interface TripRow {
  id: string;
  slug: string;
  title: string;
  edit_key_hash: string;
  invite_key: string;
}

/** Owners can change anything. Members can add, and change only what they added. */
export type Access = { role: 'owner'; memberId: null; name: null } | { role: 'member'; memberId: string; name: string };

export async function authenticate(db: D1Database, trip: TripRow, key: string | null | undefined): Promise<Access> {
  if (key) {
    const hash = await sha256(key);
    if (hash === trip.edit_key_hash) return { role: 'owner', memberId: null, name: null };
    const member = await db
      .prepare('SELECT id, name FROM members WHERE trip_id = ? AND key_hash = ? AND removed = 0')
      .bind(trip.id, hash)
      .first<{ id: string; name: string }>();
    if (member) return { role: 'member', memberId: member.id, name: member.name };
  }
  throw new HttpError(403, 'You do not have access to edit this trip. Ask its owner for the family link.');
}

export function ownerOnly(access: Access): void {
  if (access.role !== 'owner') throw new HttpError(403, 'Only the trip owner can do that.');
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
