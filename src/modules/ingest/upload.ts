import { nanoid } from 'nanoid';
import { api } from '../../lib/api';
import type { Deck, Stop } from '../../shared/types';
import { planImport } from './cluster';
import type { CaptureInfo } from './exif';
import type { IngestResult } from './ingest.worker';

export interface Progress {
  phase: 'reading' | 'uploading';
  done: number;
  total: number;
}

interface Ready {
  id: string;
  file: File;
  info: CaptureInfo;
  blob: Blob;
}

/** Reads, compresses, groups and uploads photos. Returns the files that could not be added. */
export async function importPhotos(
  slug: string,
  files: File[],
  onProgress: (progress: Progress) => void,
): Promise<{ name: string; reason: string }[]> {
  const failed: { name: string; reason: string }[] = [];
  const ready: Ready[] = [];
  let done = 0;

  // Two decoders at a time: full-size phone photos are memory-hungry.
  const queue = [...files];
  onProgress({ phase: 'reading', done, total: files.length });
  await Promise.all(
    Array.from({ length: Math.min(2, files.length) }, async () => {
      const worker = new Worker(new URL('./ingest.worker.ts', import.meta.url), { type: 'module' });
      for (let file = queue.shift(); file; file = queue.shift()) {
        const result = await runWorker(worker, file);
        if (result.ok) ready.push({ id: nanoid(16), file, info: result.info, blob: result.blob });
        else failed.push({ name: file.name, reason: 'This file could not be read as a photo.' });
        onProgress({ phase: 'reading', done: ++done, total: files.length });
      }
      worker.terminate();
    }),
  );
  if (!ready.length) return failed;
  ready.sort((a, b) => files.indexOf(a.file) - files.indexOf(b.file));

  // Plan against the saved trip, not a possibly stale screen.
  const deck = await api<Deck<Stop>>(`/api/trips/${slug}`, { slug });
  const { stops, stopOf } = planImport(deck.stops, ready.map((p) => ({ id: p.id, ...p.info })), () => nanoid(16));
  await api(`/api/trips/${slug}/stops`, { slug, method: 'PUT', json: { stops } });

  done = 0;
  onProgress({ phase: 'uploading', done, total: ready.length });
  const uploads = ready.map((photo, order) => ({ photo, order }));
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let next = uploads.shift(); next; next = uploads.shift()) {
        const { photo, order } = next;
        const query = new URLSearchParams({ stop: stopOf.get(photo.id)!, order: String(order) });
        if (photo.info.takenAt) query.set('takenAt', photo.info.takenAt);
        const send = () => api(`/api/trips/${slug}/photos/${photo.id}?${query}`, { slug, method: 'PUT', body: photo.blob });
        try {
          await send().catch(send); // one retry for a phone network blip
        } catch (error) {
          failed.push({ name: photo.file.name, reason: (error as Error).message });
        }
        onProgress({ phase: 'uploading', done: ++done, total: ready.length });
      }
    }),
  );
  return failed;
}

function runWorker(worker: Worker, file: File): Promise<IngestResult> {
  return new Promise((resolve) => {
    worker.onmessage = (event: MessageEvent<IngestResult>) => resolve(event.data);
    worker.onerror = (event) => resolve({ ok: false, error: event.message });
    worker.postMessage(file);
  });
}
