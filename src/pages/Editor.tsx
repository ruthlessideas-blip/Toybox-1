import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { api } from '../lib/api';
import { forgetTrip, rememberTrip } from '../lib/my-trips';
import { importPhotos, type Progress } from '../modules/ingest/upload';
import { CopyButton, QrCode } from '../modules/live-room/parts';
import { stopHeading, type Deck, type Stop } from '../shared/types';
import { Message } from './Message';

export function Editor({ slug, editKey }: { slug: string; editKey: string }) {
  const [deck, setDeck] = useState<Deck<Stop> | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [failed, setFailed] = useState<{ name: string; reason: string }[]>([]);
  const [dragging, setDragging] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await api<Deck<Stop>>(`/api/trips/${slug}`, { slug });
      rememberTrip({ slug, title: next.title, editKey });
      document.title = `${next.title} · TripDeck`;
      setDeck(next);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [slug, editKey]);
  useEffect(() => void load(), [load]);

  const add = async (files: File[]) => {
    if (!files.length || progress) return;
    setError('');
    setFailed([]);
    try {
      setFailed(await importPhotos(slug, files, setProgress));
    } catch (e) {
      setError((e as Error).message);
    }
    setProgress(null);
    await load();
  };

  const removePhoto = async (id: string) => {
    if (!confirm('Delete this photo from the trip?')) return;
    await api(`/api/trips/${slug}/photos/${id}`, { slug, method: 'DELETE' }).catch((e: Error) => setError(e.message));
    await load();
  };

  const removeTrip = async () => {
    if (!confirm('Delete this trip and all its photos? This cannot be undone.')) return;
    try {
      await api(`/api/trips/${slug}`, { slug, method: 'DELETE' });
      forgetTrip(slug);
      location.href = '/';
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!deck) return error ? <Message title="This trip did not open">{error}</Message> : <p className="p-6">Opening trip…</p>;
  const stops = deck.stops.filter((s) => s.photos.length);
  const photoCount = stops.reduce((n, s) => n + s.photos.length, 0);

  return (
    <main className="mx-auto grid max-w-5xl gap-8 px-5 py-8">
      <header className="grid gap-2">
        <a href="/" className="brand justify-self-start">TripDeck</a>
        <h1 className="text-4xl font-extrabold tracking-tight break-words sm:text-5xl">{deck.title}</h1>
        {photoCount > 0 && (
          <p className="text-muted" data-testid="summary">
            {count(photoCount, 'photo')} in {count(stops.length, 'stop')}
          </p>
        )}
      </header>

      <label
        className={`envelope drop grid cursor-pointer gap-1 p-6 ${dragging ? 'is-over' : ''}`}
        onDragOver={(e: DragEvent) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e: DragEvent) => {
          e.preventDefault();
          setDragging(false);
          void add([...e.dataTransfer.files]);
        }}
      >
        <input
          type="file"
          multiple
          accept="image/*,.heic,.heif"
          className="sr-only"
          disabled={!!progress}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void add(files);
          }}
        />
        {progress ? (
          <span role="status" className="grid gap-2">
            <span className="font-semibold">
              {progress.phase === 'reading' ? 'Reading' : 'Uploading'} {progress.done} of {progress.total}
            </span>
            <progress className="w-full" value={progress.done} max={progress.total} />
          </span>
        ) : (
          <>
            <span className="text-xl font-bold">{photoCount ? 'Add more photos' : 'Add your trip photos'}</span>
            <span className="text-muted">
              They are sorted into stops by time and place. Location tags are removed from the photos; each stop's position is saved where only you can see it.
            </span>
          </>
        )}
      </label>

      {error && <p role="alert" className="text-red">{error}</p>}
      {failed.length > 0 && (
        <div role="alert" className="text-red">
          <p className="font-semibold">{count(failed.length, 'photo')} could not be added:</p>
          <ul className="list-inside list-disc">
            {failed.map((f, i) => (
              <li key={i}>{f.name}: {f.reason}</li>
            ))}
          </ul>
        </div>
      )}

      {photoCount > 0 && <GoLive slug={slug} editKey={editKey} />}

      <ol className="grid gap-10">
        {stops.map((stop) => (
          <li key={stop.id} data-testid="stop" className="grid gap-4 border-t border-line pt-5">
            <h2 className="text-2xl font-bold">{stopHeading(deck.stops, stop)}</h2>
            {stop.dayNumber === null && (
              <p className="text-muted">These photos have no date, so they could not be placed. They show at the end.</p>
            )}
            <ul className="flex gap-3 overflow-x-auto pb-2">
              {stop.photos.map((photo, i) => (
                <li key={photo.id} className="relative shrink-0">
                  <img src={`/img/${photo.id}`} alt={`Photo ${i + 1}`} loading="lazy" className="h-40 w-auto rounded-sm bg-line object-cover" />
                  <button className="photo-delete" aria-label={`Delete photo ${i + 1}`} onClick={() => removePhoto(photo.id)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <StopForm slug={slug} stop={stop} onSaved={load} />
          </li>
        ))}
      </ol>

      <footer className="border-t border-line pt-5">
        <button className="btn btn-quiet text-red" onClick={removeTrip}>Delete trip</button>
      </footer>
    </main>
  );
}

function GoLive({ slug, editKey }: { slug: string; editKey: string }) {
  const remote = `${location.origin}/t/${slug}/remote#key=${editKey}`;
  return (
    <section className="grid items-center gap-6 bg-navy p-6 text-white sm:grid-cols-[1fr_auto]" aria-labelledby="live">
      <div className="grid gap-4">
        <h2 id="live" className="text-2xl font-bold">Present it live</h2>
        <ol className="grid list-inside list-decimal gap-1 text-white/85">
          <li>Open the big screen on your laptop or TV. Family scans the code there.</li>
          <li>Scan this code with your phone to use it as the remote.</li>
        </ol>
        <div className="flex flex-wrap gap-3">
          <a className="btn btn-light" href={`/r/${slug}/screen`} target="_blank" rel="noreferrer">Open big screen</a>
          <a className="btn btn-outline" href={`/t/${slug}/remote`}>Use this device as remote</a>
          <CopyButton value={`${location.origin}/r/${slug}`}>Copy viewer link</CopyButton>
        </div>
      </div>
      <figure className="grid justify-items-center gap-2">
        <div className="w-36"><QrCode value={remote} label="QR code that turns your phone into the remote" /></div>
        <figcaption className="max-w-44 text-center text-sm text-white/85">
          Your remote. Keep it private: it can edit the trip.
        </figcaption>
      </figure>
    </section>
  );
}

function StopForm({ slug, stop, onSaved }: { slug: string; stop: Stop; onSaved: () => void }) {
  const pick = (s: Stop) => ({
    title: s.title,
    locationName: s.locationName,
    storyText: s.storyText,
    presenterCue: s.presenterCue,
  });
  const [values, setValues] = useState(() => pick(stop));
  const [status, setStatus] = useState('');
  const saved = useRef(JSON.stringify(pick(stop)));

  const save = async () => {
    const next = JSON.stringify(values);
    if (next === saved.current) return;
    setStatus('Saving…');
    try {
      await api(`/api/trips/${slug}/stops/${stop.id}`, { slug, method: 'PATCH', json: values });
      saved.current = next;
      setStatus('Saved');
      onSaved();
    } catch (e) {
      setStatus(`Not saved. ${(e as Error).message}`);
    }
  };
  const bind = (name: keyof typeof values) => ({
    value: values[name],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValues({ ...values, [name]: e.target.value });
      setStatus('');
    },
    onBlur: save,
  });

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 font-medium">
        Stop name
        <input className="field" maxLength={120} placeholder="Dinner in Alfama" {...bind('title')} />
      </label>
      <label className="grid gap-1 font-medium">
        Place
        <input className="field" maxLength={120} placeholder="Lisbon, Portugal" {...bind('locationName')} />
      </label>
      <label className="grid gap-1 font-medium">
        Caption everyone sees
        <textarea className="field" rows={3} maxLength={2000} {...bind('storyText')} />
      </label>
      <label className="grid gap-1 font-medium">
        Private cue, only on your remote
        <textarea className="field cue-field" rows={3} maxLength={1000} placeholder="Tell them about the waiter" {...bind('presenterCue')} />
      </label>
      <p role="status" className="min-h-6 text-sm text-muted sm:col-span-2">{status}</p>
    </div>
  );
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
