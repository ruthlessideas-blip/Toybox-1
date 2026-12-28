import exifr from 'exifr';
import ExifReader from 'exifreader';

export interface CaptureInfo {
  takenAt: string | null;
  lat: number | null;
  lng: number | null;
}

/** Detects HEIC by content: phones often send it with a missing or wrong extension. */
export function isHeic(bytes: ArrayBuffer): boolean {
  const head = String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength)));
  return head.slice(4, 8) === 'ftyp' && /^(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(head.slice(8, 12));
}

/**
 * exifr is fast but rejects HEICs whose ftyp box is over 50 bytes (iPhone 17 / iOS 26),
 * so ExifReader fills in whatever is missing.
 */
export async function readCaptureInfo(bytes: ArrayBuffer): Promise<CaptureInfo> {
  const first = await withExifr(bytes);
  const complete = first.takenAt !== null && first.lat !== null;
  if (complete || !isHeic(bytes)) return first;
  const second = withExifReader(bytes);
  const gps = first.lat !== null ? first : second;
  return { takenAt: first.takenAt ?? second.takenAt, lat: gps.lat, lng: gps.lng };
}

export async function withExifr(bytes: ArrayBuffer): Promise<CaptureInfo> {
  try {
    // reviveValues off: a revived Date would shift the camera's local time into the viewer's zone.
    const tags = await exifr.parse(bytes, { reviveValues: false, gps: true });
    return info(tags?.DateTimeOriginal ?? tags?.CreateDate, tags?.latitude, tags?.longitude);
  } catch {
    return info();
  }
}

export function withExifReader(bytes: ArrayBuffer): CaptureInfo {
  try {
    const { exif, gps } = ExifReader.load(bytes, { expanded: true });
    const date = exif?.DateTimeOriginal ?? exif?.DateTimeDigitized;
    return info(date?.description, gps?.Latitude, gps?.Longitude);
  } catch {
    return info();
  }
}

function info(date?: unknown, lat?: unknown, lng?: unknown): CaptureInfo {
  const m = /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d:\d\d:\d\d)/.exec(String(date ?? ''));
  const takenAt = m && m[1] !== '0000' ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}` : null;
  const located = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  return { takenAt, lat: located ? (lat as number) : null, lng: located ? (lng as number) : null };
}
