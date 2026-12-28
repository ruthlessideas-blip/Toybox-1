import { readFileSync } from 'node:fs';
import { decode } from 'heifer-js';
import { describe, expect, it } from 'vitest';
import { clusterPhotos, haversineMeters, planImport, type PhotoMeta } from '../src/modules/ingest/cluster';
import { isHeic, readCaptureInfo, withExifr } from '../src/modules/ingest/exif';
import type { Stop } from '../src/shared/types';

const load = (name: string) => new Uint8Array(readFileSync(`test/fixtures/${name}`)).buffer as ArrayBuffer;
const at = (id: string, takenAt: string | null, lat: number | null = null, lng: number | null = null): PhotoMeta => ({ id, takenAt, lat, lng });
const ids = () => {
  let n = 0;
  return () => `new${++n}`;
};

describe('EXIF', () => {
  it('reads local time and GPS from a JPEG', async () => {
    const info = await readCaptureInfo(load('01-alfama.jpg'));
    expect(info.takenAt).toBe('2026-07-14T09:05:00');
    expect(info.lat).toBeCloseTo(38.712, 3);
    expect(info.lng).toBeCloseTo(-9.13, 3);
  });

  it('recovers iOS 26 style HEIC metadata that exifr misses', async () => {
    const bytes = load('03-alfama-ios26.heic');
    expect(new DataView(bytes).getUint32(0)).toBe(52);
    expect(isHeic(bytes)).toBe(true);
    expect((await withExifr(bytes)).lat).toBeNull(); // the bug itself
    const info = await readCaptureInfo(bytes);
    expect(info.takenAt).toBe('2026-07-14T10:02:00');
    expect(info.lat).toBeCloseTo(38.712, 3);
    expect(info.lng).toBeCloseTo(-9.13, 3);
  });

  it('decodes that HEIC to pixels', async () => {
    const image = await decode(new Uint8Array(load('03-alfama-ios26.heic')));
    expect([image.width, image.height]).toEqual([2016, 1512]);
  });

  it('returns nulls for a stripped photo and for junk', async () => {
    const none = { takenAt: null, lat: null, lng: null };
    expect(await readCaptureInfo(load('10-texted-stripped.jpg'))).toEqual(none);
    expect(await readCaptureInfo(new Uint8Array([1, 2, 3]).buffer)).toEqual(none);
  });
});

describe('clustering', () => {
  it('measures distance', () => {
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111_195, -1);
  });

  it('splits only after more than 90 minutes', () => {
    const run = (time: string) => clusterPhotos([at('a', '2026-07-14T10:00:00'), at('b', time)]).clusters.length;
    expect(run('2026-07-14T11:30:00')).toBe(1);
    expect(run('2026-07-14T11:30:01')).toBe(2);
  });

  it('splits on a move over 500 m, and lets photos without GPS join by time', () => {
    const { clusters, unsorted } = clusterPhotos([
      at('far', '2026-07-14T10:20:00', 38.72, -9.13),
      at('nogps', '2026-07-14T10:10:00'),
      at('here', '2026-07-14T10:00:00', 38.712, -9.13),
      at('undated', null),
    ]);
    expect(clusters.map((c) => c.photos.map((p) => p.id))).toEqual([['here', 'nogps'], ['far']]);
    expect(unsorted.map((p) => p.id)).toEqual(['undated']);
  });

  it('numbers days by calendar date and puts undated photos last', () => {
    const { stops } = planImport([], [at('u', null), at('d3', '2026-07-16T01:00:00'), at('d1', '2026-07-14T23:00:00')], ids());
    expect(stops.map((s) => s.dayNumber)).toEqual([1, 3, null]);
  });

  it('adds a later batch to the matching stop, and slots earlier photos in front', () => {
    const existing: Stop = {
      id: 'old', dayNumber: 1, title: 'Dinner', locationName: '', storyText: '', presenterCue: '', lat: 38.712, lng: -9.13,
      photos: [{ id: 'p', caption: '', takenAt: '2026-07-14T19:00:00' }],
    };
    const { stops, stopOf } = planImport(
      [existing],
      [at('same', '2026-07-14T19:30:00', 38.712, -9.13), at('before', '2026-07-13T09:00:00')],
      ids(),
    );
    expect(stopOf.get('same')).toBe('old');
    expect(stops.map((s) => [s.id, s.dayNumber])).toEqual([['new1', 1], ['old', 2]]);
  });
});
