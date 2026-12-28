import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { forgetTrip, rememberTrip } from '../../lib/my-trips';
import { importMedia, type Failure, type Progress } from '../../modules/ingest/upload';
import { buildSlides, dayName } from '../../shared/slides';
import type { ImportTarget, Trip } from '../../shared/types';
import { Message } from '../Message';
import { DaySection } from './DaySection';
import { FamilyPanel, LivePanel } from './panels';
import { DropZone } from './UploadControls';

export interface EditorActions {
  trip: Trip;
  busy: boolean; // an upload is running
  upload: (files: File[], target: ImportTarget) => void;
  /** Sends a change, then reloads the trip. Resolves false (and shows why) if it failed. */
  change: (method: string, path: string, json?: unknown) => Promise<boolean>;
}

export function Editor({ slug, editKey }: { slug: string; editKey: string }) {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [failed, setFailed] = useState<Failure[]>([]);

  const load = useCallback(async () => {
    try {
      const next = await api<Trip>(`/api/trips/${slug}`, { slug });
      rememberTrip({ slug, title: next.title, editKey, role: next.role });
      document.title = `${next.title} · TripDeck`;
      setTrip(next);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [slug, editKey]);

  useEffect(() => {
    void load();
    // Pick up what the family added while this page was in the background.
    const refresh = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [load]);

  // Leaving now would drop the files that are still waiting.
  useEffect(() => {
    if (!progress) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [progress]);

  if (!trip) return error ? <Message title="This trip did not open">{error}</Message> : <p className="p-6">Opening trip…</p>;

  const upload = async (files: File[], target: ImportTarget) => {
    if (!files.length || progress) return;
    setError('');
    setFailed([]);
    setProgress({ done: 0, total: files.length, detail: '' });
    try {
      setFailed(await importMedia(slug, files, target, setProgress));
    } catch (e) {
      setError((e as Error).message);
    }
    await load(); // show the new photos before the progress bar goes away
    setProgress(null);
  };

  const change = async (method: string, path: string, json?: unknown) => {
    setError('');
    try {
      await api(`/api/trips/${slug}${path}`, { slug, method, json });
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
    await load();
    return true;
  };

  const removeTrip = async () => {
    if (!confirm('Delete this trip with everyone\u2019s photos and videos? This cannot be undone.')) return;
    try {
      await api(`/api/trips/${slug}`, { slug, method: 'DELETE' });
      forgetTrip(slug);
      location.href = '/';
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const actions: EditorActions = { trip, busy: !!progress, upload, change };
  const owner = trip.role === 'owner';
  const media = trip.days.flatMap((d) => d.stops.flatMap((s) => s.photos));
  const videos = media.filter((m) => m.kind === 'video').length;
  const dated = trip.days.filter((d) => d.date);
  const summary = [
    count(dated.length, 'day'),
    count(media.length - videos, 'photo'),
    ...(videos ? [count(videos, 'video')] : []),
  ].join(', ');

  return (
    <main className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-8 px-5 pt-8 pb-32">
      <header className="grid gap-2">
        <a href="/" className="brand justify-self-start">TripDeck</a>
        <h1 className="text-4xl font-extrabold tracking-tight break-words sm:text-5xl">{trip.title}</h1>
        {trip.days.length > 0 && <p className="text-muted" data-testid="summary">{summary}</p>}
        {!owner && <p>You are adding as <strong>{trip.memberName}</strong>. You can change anything you added.</p>}
      </header>

      <DropZone busy={!!progress} hasMedia={media.length > 0} onFiles={(files) => upload(files, {})} />

      {owner && <FamilyPanel {...actions} />}
      {buildSlides(trip).length > 0 &&
        (owner ? (
          <LivePanel slug={slug} editKey={editKey} />
        ) : (
          <a className="btn btn-primary justify-self-start" href={`/r/${slug}`}>Follow the live show</a>
        ))}

      {dated.length > 1 && (
        <nav aria-label="Days" className="flex flex-wrap gap-2">
          {dated.map((day) => (
            <a key={day.date} className="btn day-link" href={`#day-${day.date}`}>{dayName(day)}</a>
          ))}
        </nav>
      )}
      {trip.days.map((day) => (
        <DaySection key={day.date ?? 'unsorted'} day={day} {...actions} />
      ))}
      {owner && <AddDay change={change} />}

      {owner && (
        <footer className="border-t border-line pt-5">
          <button className="btn btn-quiet text-red" onClick={removeTrip}>Delete trip</button>
        </footer>
      )}

      {(progress || error || failed.length > 0) && (
        <div className="status-bar">
          <div className="mx-auto grid max-w-5xl gap-2">
            {progress && (
              <div role="status" className="grid gap-1">
                <p className="font-bold">{progress.done} of {progress.total} added. Keep this page open.</p>
                <progress className="w-full" value={progress.done} max={progress.total} />
                <p className="min-h-6 truncate text-sm">{progress.detail}</p>
              </div>
            )}
            {(error || failed.length > 0) && (
              <div className="flex items-start justify-between gap-4">
                <div role="alert" className="max-h-40 overflow-y-auto">
                  {error && <p>{error}</p>}
                  {failed.map((f, i) => <p key={i}><strong>{f.name}</strong> was not added. {f.reason}</p>)}
                </div>
                <button className="btn btn-outline shrink-0" onClick={() => { setError(''); setFailed([]); }}>Dismiss</button>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

function AddDay({ change }: Pick<EditorActions, 'change'>) {
  const [date, setDate] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await change('PUT', `/days/${date}`, {})) setDate('');
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 border-t-4 border-ink pt-5">
      <label className="grid gap-1 font-medium">
        Add a day without photos
        <input type="date" className="field" required value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <button className="btn btn-primary">Add day</button>
    </form>
  );
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
