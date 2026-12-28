import { readFileSync } from 'node:fs';
import { decode } from 'heifer-js';
import { describe, expect, it } from 'vitest';
import { clusterPhotos, haversineMeters, planImport, type StopSpan } from '../src/modules/ingest/cluster';
import { isHeic, readCaptureInfo, withExifr } from '../src/modules/ingest/exif';
import { looksLikeVideo, readVideoInfo, videoCaptureInfo } from '../src/modules/ingest/video';
import { buildSlides } from '../src/shared/slides';
import type { Deck, ImportItem } from '../src/shared/types';

const load = (name: string) => new Uint8Array(readFileSync(`test/fixtures/${name}`)).buffer as ArrayBuffer;
const at = (id: string, takenAt: string | null, lat: number | null = null, lng: number | null = null): ImportItem => ({ id, takenAt, lat, lng });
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
    const { clusters, undated } = clusterPhotos([
      at('far', '2026-07-14T10:20:00', 38.72, -9.13),
      at('nogps', '2026-07-14T10:10:00'),
      at('here', '2026-07-14T10:00:00', 38.712, -9.13),
      at('undated', null),
    ]);
    expect(clusters.map((c) => c.photos.map((p) => p.id))).toEqual([['here', 'nogps'], ['far']]);
    expect(undated.map((p) => p.id)).toEqual(['undated']);
  });

  const dinner: StopSpan = {
    id: 'dinner', date: '2026-07-14', startsAt: '2026-07-14T19:00:00', endsAt: '2026-07-14T19:10:00', lat: 38.712, lng: -9.13,
  };

  it('adds photos to a stop that matches in time and place, and makes new stops otherwise', () => {
    const { changed, stopOf } = planImport(
      [dinner],
      [at('same', '2026-07-14T19:30:00', 38.712, -9.13), at('elsewhere', '2026-07-14T19:30:00', 38.8, -9.13), at('undated', null)],
      ids(),
    );
    expect(stopOf).toEqual({ same: 'dinner', elsewhere: 'new1', undated: 'new2' });
    expect(changed.find((s) => s.id === 'dinner')!.endsAt).toBe('2026-07-14T19:30:00');
    expect(changed.find((s) => s.id === 'new2')!.date).toBeNull();
  });

  it('puts everything on the chosen day, and still sorts photos that belong there', () => {
    const { changed, stopOf } = planImport(
      [dinner],
      [at('undated', null), at('wrongclock', '2020-01-01T00:00:00'), at('right', '2026-07-14T19:20:00')],
      ids(),
      '2026-07-14',
    );
    expect(stopOf.right).toBe('dinner');
    expect(stopOf.undated).toBe(stopOf.wrongclock);
    expect(changed.every((s) => s.date === '2026-07-14')).toBe(true);
  });
});

describe('video', () => {
  const info = (name: string) => readVideoInfo(new Blob([load(name)]));

  it('reads local time and place from iPhone clips', async () => {
    for (const [name, takenAt, lat] of [
      ['11-belem-dinner-iphone.mov', '2026-07-14T20:25:00', 38.6916],
      ['12-sintra-iphone-hevc.mov', '2026-07-15T09:10:00', 38.7876],
    ] as const) {
      const result = await info(name);
      expect(result.takenAt).toBe(takenAt);
      expect(result.lat).toBeCloseTo(lat, 3);
    }
  });

  it('turns Android UTC into local time where the clip was shot', async () => {
    // Tokyo is UTC+9, so 21:00 UTC on the 16th is 06:00 on the 17th there.
    expect((await info('13-android.mp4')).takenAt).toBe('2026-07-17T06:00:00');
  });

  it('ignores an unset camera clock', () => {
    expect(videoCaptureInfo({ creationTime: new Date('1904-01-01T00:00:00Z') }).takenAt).toBeNull();
  });

  it('tells videos from HEIC photos by content', () => {
    const head = (name: string) => new Uint8Array(load(name)).subarray(0, 16);
    expect(looksLikeVideo(head('11-belem-dinner-iphone.mov'), '')).toBe(true);
    expect(looksLikeVideo(head('13-android.mp4'), 'image/jpeg')).toBe(true);
    expect(looksLikeVideo(head('02-alfama.heic'), '')).toBe(false);
    expect(looksLikeVideo(head('01-alfama.jpg'), '')).toBe(false);
  });
});

it('builds slides: a card per day, media in order, written moments, nothing for blanks', () => {
  const stop = (id: string, title: string, photos: string[]) => ({
    id, title, locationName: '', storyText: '', startsAt: null,
    photos: photos.map((p) => ({ id: p, kind: 'photo' as const, hasPoster: false, takenAt: null, addedBy: null })),
  });
  const day = (date: string | null, stops: ReturnType<typeof stop>[]) => ({ date, number: 1, title: '', note: '', stops });
  const deck: Deck = {
    slug: '', title: '',
    days: [day('2026-07-14', [stop('a', '', ['p1', 'p2']), stop('b', 'Written', []), stop('c', '', [])]), day('2026-07-15', []), day(null, [stop('u', '', ['p3'])])],
  };
  expect(buildSlides(deck).map((s) => s.id)).toEqual(['day:2026-07-14', 'p1', 'p2', 'b', 'p3']);
});
