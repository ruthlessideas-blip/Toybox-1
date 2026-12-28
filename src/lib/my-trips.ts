export interface MyTrip {
  slug: string;
  title: string;
  editKey: string;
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

/**
 * Owner links carry the key after "#", which browsers never send to a server.
 * Save it, then drop it from the address bar so a screenshot or shared URL does not leak it.
 */
export function adoptKeyFromUrl(slug: string): void {
  const key = new URLSearchParams(location.hash.slice(1)).get('key');
  if (!key) return;
  const known = myTrips().find((t) => t.slug === slug);
  rememberTrip({ slug, title: known?.title ?? 'Shared trip', editKey: key });
  history.replaceState(null, '', location.pathname);
}
