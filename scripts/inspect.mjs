// Drives the real app in real browsers: uploads the fixtures, runs a two-device live room, takes
// screenshots, and fails on any console error. Usage: node scripts/inspect.mjs (after a test build)
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const PORT = 4319;
const BASE = `http://localhost:${PORT}`;
const STATE = '.test-state';
const SHOTS = 'screenshots';
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const CUE = 'Tell them about the crazy waiter!';

// Playwright is preinstalled in cloud sessions; elsewhere: npm i -g playwright && playwright install chromium
const { chromium } = createRequire(import.meta.url)('playwright');
rmSync(STATE, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });
const migrate = spawnSync('npm', ['run', '-s', 'db:local', '--', '--persist-to', STATE], { encoding: 'utf8' });
assert.equal(migrate.status, 0, migrate.stderr);

let log = '';
let server = await startServer();

let browser;
const problems = [];
try {
  browser = await chromium.launch();
  const device = async (name, options) => {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('console', (m) => m.type() === 'error' && problems.push(`${name}: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    page.on('dialog', (d) => d.accept());
    return page;
  };
  const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
  const step = (text) => console.log(`  ok  ${text}`);

  const fixture = (name) => `test/fixtures/${name}`;
  const uploadTo = async (page, input, files) => {
    const bar = page.locator('progress');
    await Promise.all([bar.waitFor(), input.setInputFiles(files)]);
    await bar.waitFor({ state: 'detached', timeout: 60_000 });
  };
  const linkIn = (page, part) => page.locator(`[data-qr*="${part}"]`).getAttribute('data-qr');
  const slideId = (page) => page.getByTestId('viewer').getAttribute('data-id');

  // 1. Create a trip and upload photos and videos through the real file input.
  const laptop = await device('laptop', { viewport: DESKTOP });
  await laptop.goto(BASE);
  await shot(laptop, 'home-desktop');
  await laptop.getByLabel('Name your trip').fill('Lisbon, summer 2026');
  await laptop.getByLabel('Password').fill('wrong');
  const createTrip = laptop.getByRole('button', { name: 'Create trip' });
  await createTrip.click();
  await laptop.getByText('That password is not right.').waitFor();
  assert.equal((await fetch(`${BASE}/api/trips`, { method: 'POST', body: '{"title":"x"}' })).status, 403);
  problems.length = 0; // the browser logs the refused request
  await laptop.getByLabel('Password').fill('tripdeck');
  await createTrip.click();
  step('starting a trip needs the password');
  const files = readdirSync('test/fixtures').filter((f) => !f.startsWith('13')).map(fixture);
  await uploadTo(laptop, laptop.locator('.drop input'), files);
  await laptop.getByTestId('summary').waitFor({ timeout: 90_000 });
  assert.equal(await laptop.getByTestId('summary').textContent(), '2 days, 10 photos, 2 videos');
  const days = laptop.getByTestId('day');
  assert.deepEqual(await days.locator('h2').allTextContents(), ['Day 1', 'Day 2', 'Unsorted']);
  await laptop.getByText('Tuesday, July 14').waitFor();
  const perMoment = await laptop.getByTestId('moment').evaluateAll((els) => els.map((el) => el.querySelectorAll('[data-testid=media]').length));
  assert.deepEqual(perMoment, [3, 2, 3, 3, 1]);
  step('10 photos and 2 videos uploaded and sorted into dated days');

  // 2. What was stored is small, right way up, and carries no metadata.
  const slug = new URL(laptop.url()).pathname.split('/')[2];
  const publicDeck = async () => (await fetch(`${BASE}/api/rooms/${slug}`)).json();
  const mediaIn = (deck) => deck.days.flatMap((d) => d.stops.flatMap((s) => s.photos));
  const deck = await publicDeck();
  const stored = mediaIn(deck);
  for (const { id, kind } of stored) {
    const response = await fetch(`${BASE}/${kind === 'video' ? 'video' : 'img'}/${id}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(response.headers.get('content-type'), kind === 'video' ? 'video/mp4' : 'image/webp');
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
    assert.ok(bytes.length <= (kind === 'video' ? 2_000_000 : 250_000), `${kind} is ${bytes.length} bytes`);
    for (const leak of ['EXIF', 'Exif', 'ISO6709', '+38.', 'com.apple'])
      assert.ok(!bytes.includes(leak), `${kind} still contains ${leak}`);
  }
  const portrait = await laptop.evaluate(async (id) => {
    const bitmap = await createImageBitmap(await (await fetch(`/img/${id}`)).blob());
    return [bitmap.width, bitmap.height];
  }, deck.days[0].stops[1].photos[1].id);
  assert.deepEqual(portrait, [1200, 1600]);
  const [clip, hevc] = stored.filter((m) => m.kind === 'video');
  assert.equal(clip.hasPoster, true);
  const range = await fetch(`${BASE}/video/${clip.id}`, { headers: { Range: 'bytes=0-1' } });
  assert.equal(range.status, 206);
  assert.match(range.headers.get('content-range'), /^bytes 0-1\/\d+$/);
  assert.equal((await range.arrayBuffer()).byteLength, 2);
  const clipSize = await laptop.evaluate(async (id) => {
    const video = Object.assign(document.createElement('video'), { src: `/video/${id}` });
    await new Promise((resolve, reject) => Object.assign(video, { onloadedmetadata: resolve, onerror: reject }));
    return [video.videoWidth, video.videoHeight, Math.round(video.duration)];
  }, clip.id);
  assert.deepEqual(clipSize, [1280, 720, 4]);
  step('files are compressed and stripped of location; 1080p clip became 720p MP4');

  // 3. Fill in a day and a moment.
  const saved = (scope) => scope.getByText('Saved', { exact: true }).waitFor();
  await days.first().getByLabel('Name this day').fill('Tarts and trams');
  await days.first().getByLabel('About this day').fill('We walked 14 km and regretted the hills.');
  await days.first().getByLabel('About this day').blur();
  await saved(days.first());
  const first = laptop.getByTestId('moment').first();
  await first.getByText('Edit words').click();
  await first.getByLabel('Name', { exact: true }).fill('Breakfast in Alfama');
  await first.getByLabel('Place').fill('Lisbon, Portugal');
  await first.getByLabel('Caption everyone sees').fill('Six custard tarts between four people. No regrets.');
  await first.getByLabel('Private cue').fill(CUE);
  await first.getByLabel('Private cue').blur();
  await saved(first);

  // 4. Add a day by hand, write a moment on it, and move the undated photo there.
  await laptop.getByLabel('Add a day without photos').fill('2026-07-17');
  await laptop.getByRole('button', { name: 'Add day' }).click();
  const day4 = laptop.locator('#day-2026-07-17');
  await day4.getByRole('heading', { name: 'Day 4' }).waitFor();
  await day4.getByRole('button', { name: 'Write a moment' }).click();
  await day4.getByLabel('Name', { exact: true }).fill('The flight home');
  await day4.getByLabel('Caption everyone sees').fill('Nobody spoke for three hours.');
  await day4.getByLabel('Caption everyone sees').blur();
  await saved(day4);
  await laptop.getByTestId('day').last().getByLabel('Move photo 1').selectOption('date=2026-07-17');
  await day4.getByTestId('media').waitFor();
  assert.equal(await days.count(), 3, 'empty Unsorted section should disappear');
  // An Android clip from another date still goes where it was put.
  await uploadTo(laptop, day4.locator('label', { hasText: 'Add to Day 4' }).locator('input'), fixture('13-android.mp4'));
  assert.equal(await day4.getByTestId('media').count(), 2);
  step('days and moments can be added, named, and filled by hand');

  // 5. Mom joins from the family QR code and adds a photo.
  const invite = await linkIn(laptop, '/join/');
  const mom = await device('mom', PHONE);
  await mom.goto(invite);
  await mom.getByLabel('Your name').fill('Mom');
  await shot(mom, 'join-mobile');
  await mom.getByRole('button', { name: 'Join trip' }).click();
  await mom.getByText('You are adding as Mom').waitFor();
  await uploadTo(mom, mom.locator('.drop input'), fixture('01-alfama.jpg'));
  const momsFirst = mom.getByTestId('moment').first();
  assert.equal(await momsFirst.getByTestId('media').count(), 4, 'same time and place joins the same moment');
  assert.equal(await mom.getByRole('button', { name: /^Delete (photo|video)/ }).count(), 1, 'only her own photo can be deleted');
  assert.equal(await mom.getByRole('button', { name: 'Delete trip' }).count(), 0);
  const momKey = await mom.evaluate(() => JSON.parse(localStorage.getItem('tripdeck:trips'))[0].editKey);
  const as = (key, path, method = 'GET', body) =>
    fetch(`${BASE}/api/trips/${slug}${path}`, { method, headers: { Authorization: `Bearer ${key}` }, body: body && JSON.stringify(body) });
  const momView = await (await as(momKey, '')).text();
  assert.ok(!momView.includes('waiter') && !momView.includes(new URL(invite).hash.slice(8)), 'members can see private data');
  assert.equal((await as(momKey, `/photos/${clip.id}`, 'DELETE')).status, 403);
  assert.equal((await as(momKey, `/stops/${deck.days[0].stops[0].id}`, 'PATCH', { title: 'x' })).status, 403);
  assert.equal((await as(momKey, '', 'DELETE')).status, 403);
  assert.equal((await as(momKey, '/days/2026-07-14', 'PUT', { title: 'x' })).status, 403);
  await laptop.reload();
  await laptop.getByLabel('People who joined').getByText('Mom, 1 added').waitFor();
  step('a family member joined by QR, added a photo, and cannot touch anything else');

  // Relatives uploading the same moment at the same instant share one stop.
  const at = (id) => ({ items: [{ id, takenAt: '2026-07-20T12:00:00', lat: null, lng: null }] });
  const plans = await Promise.all(
    ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc'].map(async (id) => Object.values((await (await as(momKey, '/import', 'POST', at(id))).json()).stopOf)[0]),
  );
  assert.equal(new Set(plans).size, 1);
  step('simultaneous uploads do not create duplicate moments');

  await laptop.evaluate(() => scrollTo(0, 0));
  await laptop.screenshot({ path: `${SHOTS}/editor-desktop.png`, fullPage: true });
  await mom.screenshot({ path: `${SHOTS}/member-mobile.png`, fullPage: true });

  // 6. Phone becomes the remote and a viewer joins, both by the links inside the real QR codes.
  const remoteUrl = await linkIn(laptop, '/remote#key=');
  const screen = await device('screen', { viewport: DESKTOP });
  await screen.goto(`${BASE}/r/${slug}/screen`);
  const viewerUrl = await linkIn(screen, '/r/');
  assert.ok(!viewerUrl.includes('key'), 'viewer QR leaks the key');
  const remote = await device('remote', PHONE);
  await remote.goto(remoteUrl);
  const viewer = await device('viewer', PHONE);
  await viewer.goto(viewerUrl);
  await remote.getByText('2 watching').waitFor(); // viewer + big screen
  assert.ok(!remote.url().includes('key='), 'key stays in the address bar');
  const onSlide = (page, n) => page.locator(`[data-testid=viewer][data-slide="${n}"]`).waitFor({ timeout: 3000 });
  const next = () => remote.getByRole('button', { name: /^Next/ }).click();
  const nextTo = async (n) => {
    await next();
    await onSlide(viewer, n);
    await onSlide(screen, n);
  };
  await onSlide(viewer, 0);
  for (const text of ['Day 1', 'Tuesday, July 14', 'Tarts and trams']) await viewer.getByTestId('card').getByText(text).waitFor();
  await shot(viewer, 'viewer-day-mobile');
  await shot(screen, 'screen-day-desktop');
  await shot(remote, 'remote-day-mobile');
  step('the show opens on the Day 1 card');

  const started = performance.now();
  await next();
  await onSlide(viewer, 1);
  const latency = Math.round(performance.now() - started);
  await onSlide(screen, 1);
  assert.equal(await viewer.getByTestId('day-label').textContent(), 'Day 1 · Tue, Jul 14');
  assert.equal(await remote.getByTestId('cue').textContent(), CUE);
  for (const page of [viewer, screen]) await photoLoaded(page);
  await shot(remote, 'remote-mobile');
  await shot(viewer, 'viewer-mobile');
  await shot(screen, 'screen-desktop');
  step(`remote moved viewer and big screen together (${latency} ms including the click)`);

  await swipe(remote, -160);
  await onSlide(viewer, 2);
  await swipe(remote, 160);
  await onSlide(viewer, 1);
  step('swiping the remote goes forward and back');

  await viewer.getByRole('button', { name: 'Funny' }).click();
  await remote.getByTestId('floating-reaction').waitFor();
  await screen.getByTestId('floating-reaction').waitFor();
  await remote.getByText('😂 1').waitFor();
  step('viewer reaction floated on the remote and big screen');

  // 7. A video plays in step everywhere, and the remote controls it.
  const slides = [];
  for (const day of (await publicDeck()).days) slides.push(`day:${day.date}`, ...day.stops.flatMap((s) => (s.photos.length ? s.photos.map((p) => p.id) : [s.id])));
  const clipAt = slides.indexOf(clip.id);
  for (let n = 2; n <= clipAt; n++) await nextTo(n);
  const time = (page) => page.locator('main video').evaluate((v) => ({ at: v.currentTime, paused: v.paused, muted: v.muted }));
  await until(async () => (await time(viewer)).at > 0.8, 'video to play', 8000);
  const [a, b, c] = await Promise.all([viewer, screen, remote].map(time));
  assert.ok(Math.abs(a.at - b.at) < 1 && Math.abs(a.at - c.at) < 1, `videos drifted: ${a.at}, ${b.at}, ${c.at}`);
  assert.equal(a.muted, true, 'viewer phones start silent');
  await remote.getByRole('button', { name: 'Pause video' }).click();
  await until(async () => (await time(viewer)).paused && (await time(screen)).paused, 'pause to reach everyone', 3000);
  await photoLoaded(viewer);
  await shot(viewer, 'viewer-video-mobile');
  await shot(screen, 'screen-video-desktop');
  await shot(remote, 'remote-video-mobile');
  await remote.getByRole('button', { name: 'Start over' }).click();
  await until(async () => { const t = await time(viewer); return !t.paused && t.at < 1.5; }, 'restart', 3000);
  step('video plays in step on all screens; pause and start over work from the remote');

  // 8. Mom adds a photo from earlier in the trip mid-show. Nobody's slide may change.
  await uploadTo(mom, mom.locator('.drop input'), fixture('02-alfama.heic'));
  await onSlide(viewer, clipAt + 1); // same slide, one place later
  for (const page of [viewer, screen]) assert.equal(await slideId(page), clip.id);
  step('a photo added mid-show does not move anyone');

  // 9. A late joiner lands on the live slide; leaving drops the count.
  const late = await device('late', PHONE);
  await late.goto(viewerUrl);
  await onSlide(late, clipAt + 1);
  await remote.getByText('3 watching').waitFor();
  await late.close();
  await remote.getByText('2 watching').waitFor();
  step('late joiner landed on the live slide');

  // 10. Everyone loses the connection mid-show, then recovers without a refresh.
  const before = problems.length;
  await stopServer();
  await viewer.getByText('Reconnecting…').waitFor();
  server = await startServer();
  await remote.getByText('2 watching').waitFor({ timeout: 15_000 });
  assert.equal(await slideId(viewer), clip.id);
  await nextTo(clipAt + 2);
  problems.length = before; // failed reconnect attempts log errors by design
  step('all devices reconnected on the same slide after an outage');

  // 11. A clip this browser cannot decode is kept, and says so instead of showing a blank.
  const hevcAt = slides.indexOf(hevc.id) + 1;
  for (let n = clipAt + 3; n <= hevcAt; n++) await nextTo(n);
  await viewer.getByText('This device cannot play this video').waitFor();
  await shot(viewer, 'viewer-unplayable-mobile');
  while (await remote.getByRole('button', { name: /^Next/ }).isEnabled().catch(() => false)) {
    const from = await slideId(viewer);
    await next();
    await until(async () => (await slideId(viewer)) !== from, 'next slide', 3000);
    if (await viewer.getByText('Nobody spoke for three hours.').isVisible()) await shot(viewer, 'viewer-written-mobile');
  }
  step('unplayable video explained; reached the last slide');

  // 12. Viewers can neither read private data nor drive.
  const publicText = await (await fetch(`${BASE}/api/rooms/${slug}`)).text();
  assert.ok(!publicText.includes('waiter') && !/presenterCue|"lat"|"lng"|inviteKey|"mine"/.test(publicText), 'private data is public');
  assert.equal((await fetch(`${BASE}/api/trips/${slug}`)).status, 403);
  const position = await remote.getByTestId('position').textContent();
  await viewer.evaluate(async (path) => {
    const ws = new WebSocket(`${location.origin.replace('http', 'ws')}${path}`, ['tripdeck']);
    await new Promise((resolve) => (ws.onopen = resolve));
    ws.send(JSON.stringify({ type: 'goto', id: 'day:2026-07-14' }));
    ws.send(JSON.stringify({ type: 'playback', playing: false }));
    await new Promise((resolve) => setTimeout(resolve, 300));
    ws.close();
  }, `/api/rooms/${slug}/ws`);
  assert.equal(await remote.getByTestId('position').textContent(), position);
  step('viewers cannot read private data or move slides');

  // 13. Phone layouts and the join sheet. Nothing may scroll sideways.
  await remote.getByText('Join code').click();
  await shot(remote, 'remote-join-mobile');
  await remote.getByText('Close', { exact: true }).click();
  const phone = await device('phone', PHONE);
  await phone.goto(BASE);
  await shot(phone, 'home-mobile');
  await phone.goto(remoteUrl.replace('/remote', ''));
  await phone.getByTestId('summary').waitFor();
  await phone.screenshot({ path: `${SHOTS}/editor-mobile.png`, fullPage: true });
  for (const [name, page] of Object.entries({ laptop, screen, remote, viewer, phone, mom })) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 0, `${name} scrolls sideways by ${overflow}px`);
  }

  // 14. Removing Mom cuts her access but keeps her photos; replacing the link kills the old one.
  await laptop.reload();
  await laptop.getByRole('button', { name: 'Remove', exact: true }).click();
  await laptop.getByLabel('People who joined').waitFor({ state: 'detached' });
  assert.equal((await as(momKey, '')).status, 403);
  assert.equal(mediaIn(await publicDeck()).filter((m) => m.addedBy === 'Mom').length, 2);
  await laptop.getByRole('button', { name: 'Replace link' }).click();
  await until(async () => (await linkIn(laptop, '/join/')) !== invite, 'new family link', 3000);
  const oldInvite = { invite: new URL(invite).hash.slice(8), name: 'X' };
  assert.equal((await fetch(`${BASE}/api/trips/${slug}/join`, { method: 'POST', body: JSON.stringify(oldInvite) })).status, 403);
  step('removing a person and replacing the family link both cut access');

  const guess = () => fetch(`${BASE}/api/trips`, { method: 'POST', body: '{"title":"x","password":"guess"}' }).then((r) => r.status);
  assert.ok((await Promise.all(Array.from({ length: 25 }, guess))).includes(429), 'password guessing is not limited');
  step('password guessing is rate limited');

  // 15. A junk file is reported, and deleting the trip removes the stored files.
  await phone.locator('.drop input').setInputFiles({ name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') });
  await phone.getByText('notes.jpg').waitFor();
  await shot(phone, 'upload-error-mobile');
  await laptop.getByRole('button', { name: 'Delete trip' }).click();
  await laptop.waitForURL(`${BASE}/`);
  assert.equal((await fetch(`${BASE}/img/${stored[0].id}`)).status, 404);
  assert.equal((await fetch(`${BASE}/video/${clip.id}`)).status, 404);
  assert.equal((await fetch(`${BASE}/img/${clip.id}`)).status, 404);
  step('bad files are reported; deleting a trip deletes its files');

  // Viewers still open on the deleted trip get a 404 by design; anything else is a bug.
  const real = problems.filter((p) => !/status of 404/.test(p));
  assert.deepEqual(real, [], 'console errors');
  step('no console errors');
} catch (error) {
  console.error(error, '\nBrowser console:', problems, '\nServer log:', log.slice(-3000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stopServer();
}

async function startServer() {
  const child = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
    env: { ...process.env, TRIPDECK_STATE: STATE },
    detached: true, // so the whole process group can be stopped
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  await until(() => fetch(BASE).then((r) => r.ok, () => false), 'server start', 20_000);
  return child;
}

async function stopServer() {
  const closed = new Promise((resolve) => server.once('close', resolve));
  process.kill(-server.pid);
  await closed;
}

async function photoLoaded(page) {
  await page.waitForFunction(() => ((el) => el?.complete || el?.readyState >= 2)(document.querySelector('.viewer-photo')));
}

async function swipe(page, dx) {
  const box = await page.locator('[data-testid=remote] img').boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
}

async function until(check, what, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await check()) return;
  throw new Error(`Timed out waiting for ${what}`);
}
