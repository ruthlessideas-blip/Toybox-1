import { decodePreview } from 'heifer-js';
import { isHeic, readCaptureInfo, type CaptureInfo } from './exif';

const MAX_EDGE = 1600;
const TARGET_BYTES = 250_000;

export type IngestResult = { ok: true; info: CaptureInfo; blob: Blob } | { ok: false; error: string };

self.onmessage = async (event: MessageEvent<File>) => {
  let result: IngestResult;
  try {
    const bytes = await event.data.arrayBuffer();
    const info = await readCaptureInfo(bytes); // before re-encoding, which drops all metadata
    result = { ok: true, info, blob: await compress(await decodeImage(event.data, bytes)) };
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(result);
};

/** Safari decodes HEIC natively; everywhere else falls through to the WASM decoder. */
async function decodeImage(file: File, bytes: ArrayBuffer): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (error) {
    if (!isHeic(bytes)) throw error;
    const image = await decodePreview(new Uint8Array(bytes), { maxWidth: MAX_EDGE, maxHeight: MAX_EDGE });
    const pixels = new Uint8ClampedArray(image.data);
    return createImageBitmap(new ImageData(pixels, image.width, image.height));
  }
}

async function compress(bitmap: ImageBitmap): Promise<Blob> {
  let smallest: Blob | undefined;
  for (const [edge, quality] of [[MAX_EDGE, 0.8], [MAX_EDGE, 0.65], [MAX_EDGE, 0.5], [1200, 0.5], [900, 0.45]]) {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    smallest = await canvas.convertToBlob({ type: 'image/webp', quality });
    // Safari cannot encode WebP and silently returns a huge PNG instead.
    if (smallest.type !== 'image/webp') smallest = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    if (smallest.size <= TARGET_BYTES) break;
  }
  bitmap.close();
  return smallest!;
}
