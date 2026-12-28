import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { editKeyFor, rememberTrip, type MyTrip } from '../lib/my-trips';
import type { Deck } from '../shared/types';
import { Message } from './Message';

export function Join({ slug }: { slug: string }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const invite = new URLSearchParams(location.hash.slice(1)).get('invite');

  useEffect(() => {
    // Someone who already joined, or the owner checking the link, goes straight in if their key still works.
    if (editKeyFor(slug)) {
      api(`/api/trips/${slug}`, { slug }).then(() => location.replace(`/t/${slug}`), () => {});
    }
    api<Deck>(`/api/rooms/${slug}`).then(setDeck, (e: Error) => setError(e.message));
  }, [slug]);

  if (!deck) return error ? <Message title="This link did not open">{error}</Message> : <p className="p-6">Opening trip…</p>;

  const join = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const trip = await api<MyTrip>(`/api/trips/${slug}/join`, { method: 'POST', json: { invite, name } });
      rememberTrip({ ...trip, role: 'member' });
      location.replace(`/t/${slug}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-xl content-center gap-8 px-5 py-12">
      <header className="grid gap-3">
        <p className="brand">TripDeck</p>
        <h1 className="text-4xl font-extrabold tracking-tight break-words sm:text-5xl">Add your photos to {deck.title}</h1>
      </header>
      <form onSubmit={join} className="envelope grid gap-3 p-6">
        <label htmlFor="name" className="font-semibold">Your name</label>
        <input id="name" className="field text-lg" autoComplete="given-name" maxLength={40} required value={name} onChange={(e) => setName(e.target.value)} />
        <p className="text-muted">It is shown next to the photos and videos you add.</p>
        <button className="btn btn-primary justify-self-start" disabled={busy}>{busy ? 'Joining…' : 'Join trip'}</button>
        {error && <p role="alert" className="text-red">{error}</p>}
      </form>
    </main>
  );
}
