import { decodePreview } from 'heifer-js';
import type { CaptureInfo, Media } from '../../shared/types';
import { isHeic, readCaptureInfo } from './exif';
import { convertVideo, looksLikeVideo, readVideoInfo } from './video';

const MAX_EDGE = 1600;
const TARGET_BYTES = 250_000;

export type Job = { task: 'inspect' | 'convert'; file: File };
export type JobMessage =
  | { type: 'inspected'; kind: Media['kind']; info: CaptureInfo }
  | { type: 'progress'; fraction: number }
  | { type: 'converted'; blob: Blob; poster: Blob | null }
  | { type: 'failed'; reason: string };

const post = (message: JobMessage) => self.postMessage(message);

self.onmessage = async ({ data: { task, file } }: MessageEvent<Job>) => {
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const video = looksLikeVideo(head, file.type);
    if (task === 'inspect') {
      const info = video ? await readVideoInfo(file) : await readCaptureInfo(await file.arrayBuffer());
      post({ type: 'inspected', kind: video ? 'video' : 'photo', info });
    } else if (video) {
      const result = await convertVideo(file, compress, (fraction) => post({ type: 'progress', fraction }));
      post({ type: 'converted', ...result });
    } else {
      post({ type: 'converted', blob: await compress(await decodeImage(file)), poster: null });
    }
  } catch (error) {
    // Messages written for people end in a full stop; library errors are replaced.
    const message = error instanceof Error ? error.message : '';
    post({ type: 'failed', reason: /^This .*\.$/.test(message) ? message : 'This file could not be read as a photo or video.' });
  }
};

/** Safari decodes HEIC natively; everywhere else falls through to the WASM decoder. */
async function decodeImage(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (error) {
    const bytes = await file.arrayBuffer();
    if (!isHeic(bytes)) throw error;
    const image = await decodePreview(new Uint8Array(bytes), { maxWidth: MAX_EDGE, maxHeight: MAX_EDGE });
    return createImageBitmap(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height));
  }
}

async function compress(image: ImageBitmap | OffscreenCanvas): Promise<Blob> {
  let smallest: Blob | undefined;
  for (const [edge, quality] of [[MAX_EDGE, 0.8], [MAX_EDGE, 0.65], [MAX_EDGE, 0.5], [1200, 0.5], [900, 0.45]]) {
    const scale = Math.min(1, edge / Math.max(image.width, image.height));
    const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    smallest = await canvas.convertToBlob({ type: 'image/webp', quality });
    // Safari cannot encode WebP and silently returns a huge PNG instead.
    if (smallest.type !== 'image/webp') smallest = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    if (smallest.size <= TARGET_BYTES) break;
  }
  if (image instanceof ImageBitmap) image.close();
  return smallest!;
}
