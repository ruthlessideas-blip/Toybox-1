import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, canEncodeVideo, Conversion, Input, Mp4OutputFormat, Output, Quality,
  type MetadataTags,
} from 'mediabunny';
import { MAX_VIDEO_BYTES, type CaptureInfo } from '../../shared/types';

const MAX_EDGE = 1280;
const BITRATE = 2_500_000;
const LIGHT_ENOUGH = 4_000_000;

/** By content first, because phones and chat apps often mislabel files. */
export function looksLikeVideo(head: Uint8Array, type: string): boolean {
  const ascii = String.fromCharCode(...head.subarray(4, 12));
  if (ascii.startsWith('ftyp')) return !/^(hei|hev|mif1|msf1|avif|avis)/.test(ascii.slice(4));
  const webm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  return webm || type.startsWith('video/');
}

export async function readVideoInfo(file: Blob): Promise<CaptureInfo> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    return videoCaptureInfo(await input.getMetadataTags());
  } finally {
    input.dispose();
  }
}

export function videoCaptureInfo(tags: MetadataTags): CaptureInfo {
  const raw = tags.raw ?? {};
  const { lat, lng } = parseIso6709(raw['com.apple.quicktime.location.ISO6709'] ?? raw['©xyz']);

  // iPhones store local time with its offset, so the wall clock can be used as written.
  const apple = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)/.exec(asText(raw['com.apple.quicktime.creationdate']));
  if (apple) return { takenAt: `${apple[1]}T${apple[2]}`, lat, lng };

  // Android stores UTC only. Files with an unset clock say 1904 or 1970.
  const utc = tags.creationTime ?? tags.date;
  if (!utc || utc.getUTCFullYear() < 1990) return { takenAt: null, lat, lng };
  return { takenAt: new Date(utc.getTime() - guessOffsetMinutes(utc, lng) * 60_000).toISOString().slice(0, 19), lat, lng };
}

/** Same sign as getTimezoneOffset(). Uses this device's zone unless the video was clearly shot elsewhere. */
function guessOffsetMinutes(utc: Date, lng: number | null): number {
  const device = utc.getTimezoneOffset();
  if (lng === null) return device;
  const solar = -Math.round(lng / 15) * 60;
  return Math.abs(device - solar) <= 180 ? device : solar;
}

function asText(value: unknown): string {
  return value instanceof Uint8Array ? new TextDecoder().decode(value) : typeof value === 'string' ? value : '';
}

/** e.g. "+38.7120-009.1300+010.000/" */
function parseIso6709(value: unknown): { lat: number | null; lng: number | null } {
  const m = /([+-]\d{2}\.\d+)([+-]\d{3}\.\d+)/.exec(asText(value));
  const [lat, lng] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
  return lat === 0 && lng === 0 ? { lat: null, lng: null } : { lat, lng };
}

export interface ConvertedVideo {
  blob: Blob;
  poster: Blob | null;
}

/**
 * Shrinks a clip to 720p H.264, which every phone and TV can play. When this browser cannot decode
 * the clip, it is repackaged unchanged. Both ways drop the original's location and other metadata.
 */
export async function convertVideo(
  file: Blob,
  toImage: (canvas: OffscreenCanvas) => Promise<Blob>,
  onProgress: (fraction: number) => void,
): Promise<ConvertedVideo> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('This file has no video in it.');
    const [width, height, decodable, codec, duration] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.canDecode(), track.getCodec(), input.computeDuration(),
    ]);

    const light = codec === 'avc' && Math.max(width, height) <= MAX_EDGE && (file.size * 8) / duration <= LIGHT_ENOUGH;
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2); // H.264 needs even sides
    const size = { width: even(width), height: even(height) };
    const encode = !light && decodable && (await canEncodeVideo('avc', size));
    const expected = encode ? (BITRATE / 8) * duration : file.size;
    if (expected > MAX_VIDEO_BYTES) throw new Error(tooLong(encode));

    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target }),
      tracks: 'primary',
      video: encode
        ? { ...size, fit: 'fill', codec: 'avc', quality: new Quality({ bitrate: BITRATE }), allowTransformationMetadata: false }
        : {},
      tags: { creationTime: null },
      showWarnings: false,
    });
    if (!conversion.utilizedTracks.includes(track)) throw new Error('This video format is not supported.');
    conversion.onProgress = onProgress;
    await conversion.execute();
    if (!target.buffer) throw new Error('The video could not be converted.');
    if (target.buffer.byteLength > MAX_VIDEO_BYTES) throw new Error(tooLong(encode));

    let poster: Blob | null = null;
    if (decodable) {
      const sink = new CanvasSink(track, { ...size, fit: 'fill' });
      const start = await track.getFirstTimestamp();
      // A little way in: first frames are often black or blurred.
      const frame = await sink.getCanvas(start + Math.min(0.5, duration / 2));
      if (frame) poster = await toImage(frame.canvas as OffscreenCanvas);
    }
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), poster };
  } finally {
    input.dispose();
  }
}

const tooLong = (converted: boolean) =>
  converted
    ? 'This video is too long. Trim it to under 5 minutes and try again.'
    : 'This video is too large for this browser to handle. Try adding it from an iPhone, or trim it first.';
