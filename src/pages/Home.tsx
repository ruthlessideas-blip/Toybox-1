import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { myTrips, rememberTrip, type MyTrip } from '../lib/my-trips';

export function Home() {
  const [title, setTitle] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trips = myTrips();

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const trip = await api<MyTrip>('/api/trips', { method: 'POST', json: { title, password } });
      rememberTrip({ ...trip, role: 'owner' });
      location.href = `/t/${trip.slug}`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-xl content-center gap-10 px-5 py-12">
      <header className="grid gap-3">
        <p className="brand">TripDeck</p>
        <h1 className="text-5xl leading-[0.98] font-extrabold tracking-tight sm:text-6xl">
          Show the trip, not your camera roll.
        </h1>
      </header>

      <form onSubmit={create} className="envelope grid gap-3 p-6">
        <label htmlFor="trip-title" className="font-semibold">
          Name your trip
        </label>
        <input
          id="trip-title"
          className="field text-lg"
          placeholder="Lisbon, summer 2026"
          maxLength={120}
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <label htmlFor="password" className="font-semibold">
          Password
        </label>
        <input
          id="password"
          type="password"
          className="field text-lg"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p className="text-muted">Only for starting a trip. Family join with your link and never need it.</p>
        <button className="btn btn-primary justify-self-start" disabled={busy}>
          {busy ? 'Creating…' : 'Create trip'}
        </button>
        {error && <p role="alert" className="text-red">{error}</p>}
      </form>

      {trips.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-lg font-bold">Your trips</h2>
          <ul className="divide-y divide-line border-y border-line">
            {trips.map((trip) => (
              <li key={trip.slug}>
                <a className="flex min-h-13 items-center justify-between gap-3 py-3 font-medium hover:text-blue" href={`/t/${trip.slug}`}>
                  <span className="min-w-0 truncate">{trip.title}</span>
                  <span aria-hidden="true">→</span>
                </a>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">Trips are remembered in this browser only.</p>
        </section>
      )}
    </main>
  );
}
