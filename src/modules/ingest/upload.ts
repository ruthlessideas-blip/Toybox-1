import { nanoid } from 'nanoid';
import { api } from '../../lib/api';
import { MAX_IMPORT_FILES, type CaptureInfo, type ImportTarget, type Media } from '../../shared/types';
import type { Job, JobMessage } from './ingest.worker';

export interface Progress {
  done: number;
  total: number;
  detail: string;
}

export interface Failure {
  name: string;
  reason: string;
}

interface Item {
  id: string;
  file: File;
  kind: Media['kind'];
  info: CaptureInfo;
}

/**
 * Reads every file's time and place, asks the server where each belongs, then converts and uploads
 * them one by one. Anything already uploaded is safe if the page closes halfway.
 */
export async function importMedia(
  slug: string,
  files: File[],
  target: ImportTarget,
  onProgress: (progress: Progress) => void,
): Promise<Failure[]> {
  if (files.length > MAX_IMPORT_FILES) throw new Error(`Add up to ${MAX_IMPORT_FILES} files at a time.`);
  const failed: Failure[] = [];
  const found = new Map<File, Item>();
  const workers = [0, 1].map(() => new Worker(new URL('./ingest.worker.ts', import.meta.url), { type: 'module' }));
  const total = files.length;
  let done = 0;
  const report = (detail: string) => onProgress({ done, total, detail });

  try {
    report('Reading dates and places');
    await eachWith(workers, files, async (worker, file) => {
      const result = await run(worker, { task: 'inspect', file });
      if (result.type === 'inspected') found.set(file, { id: nanoid(16), file, kind: result.kind, info: result.info });
      else if (result.type === 'failed') failed.push({ name: file.name, reason: result.reason });
    });
    const items = files.flatMap((file) => found.get(file) ?? []);
    done = total - items.length;
    if (!items.length) return failed;

    const { stopOf } = await api<{ stopOf: Record<string, string> }>(`/api/trips/${slug}/import`, {
      slug,
      method: 'POST',
      json: { ...target, items: items.map(({ id, info }) => ({ id, ...info })) },
    });

    const upload = async (worker: Worker, item: Item) => {
      const { id, file, kind, info } = item;
      report(`Preparing ${file.name}`);
      const result = await run(worker, { task: 'convert', file }, (fraction) =>
        report(`Preparing ${file.name}, ${Math.round(fraction * 100)}%`),
      );
      if (result.type === 'converted') {
        report(`Uploading ${file.name}`);
        const query = new URLSearchParams({ stop: stopOf[id], order: String(items.indexOf(item)), kind });
        if (info.takenAt) query.set('takenAt', info.takenAt);
        const put = (path: string, body: Blob) => {
          const send = () => api(`/api/trips/${slug}/photos/${id}${path}`, { slug, method: 'PUT', body });
          return send().catch(send); // one retry for a phone network blip
        };
        try {
          await put(`?${query}`, result.blob);
          // The video is already safe, so a missing cover image is not worth reporting.
          if (result.poster) await put('/poster', result.poster).catch(() => {});
        } catch (error) {
          failed.push({ name: file.name, reason: (error as Error).message });
        }
      } else if (result.type === 'failed') {
        failed.push({ name: file.name, reason: result.reason });
      }
      done++;
      report('');
    };
    await eachWith(workers, items.filter((i) => i.kind === 'photo'), upload);
    // One video at a time: phones run out of memory converting two.
    await eachWith(workers.slice(0, 1), items.filter((i) => i.kind === 'video'), upload);
    return failed;
  } finally {
    for (const worker of workers) worker.terminate();
  }
}

async function eachWith<T>(workers: Worker[], list: T[], action: (worker: Worker, item: T) => Promise<void>): Promise<void> {
  const queue = [...list];
  await Promise.all(
    workers.map(async (worker) => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await action(worker, item);
    }),
  );
}

function run(worker: Worker, job: Job, onProgress?: (fraction: number) => void): Promise<JobMessage> {
  return new Promise((resolve) => {
    worker.onmessage = ({ data }: MessageEvent<JobMessage>) => {
      if (data.type === 'progress') onProgress?.(data.fraction);
      else resolve(data);
    };
    worker.onerror = () => resolve({ type: 'failed', reason: 'This file could not be processed in this browser.' });
    worker.postMessage(job);
  });
}
