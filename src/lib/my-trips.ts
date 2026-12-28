import type { Role } from '../shared/types';

export interface MyTrip {
  slug: string;
  title: string;
  editKey: string;
  role?: Role; // missing on trips saved before family sharing, which were all owned
}

const STORE = 'tripdeck:trips';

export function myTrips(): MyTrip[] {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '[]');
  } catch {
    return [];
  }
}

export function rememberTrip(trip: MyTrip): void {
  localStorage.setItem(STORE, JSON.stringify([trip, ...myTrips().filter((t) => t.slug !== trip.slug)]));
}

export function forgetTrip(slug: string): void {
  localStorage.setItem(STORE, JSON.stringify(myTrips().filter((t) => t.slug !== slug)));
}

export function editKeyFor(slug: string): string | undefined {
  return myTrips().find((t) => t.slug === slug)?.editKey;
}

/** The key only if this browser belongs to the owner: family members cannot present. */
export function presenterKeyFor(slug: string): string | undefined {
  const trip = myTrips().find((t) => t.slug === slug);
  return trip && trip.role !== 'member' ? trip.editKey : undefined;
}

/**
 * Owner links carry the key after "#", which browsers never send to a server.
 * Save it, then drop it from the address bar so a screenshot or shared URL does not leak it.
 */
export function adoptKeyFromUrl(slug: string): void {
  const key = new URLSearchParams(location.hash.slice(1)).get('key');
  if (!key) return;
  const known = myTrips().find((t) => t.slug === slug);
  rememberTrip({ slug, title: known?.title ?? 'Shared trip', editKey: key, role: 'owner' });
  history.replaceState(null, '', location.pathname);
}
