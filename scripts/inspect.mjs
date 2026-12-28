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
    page.on('console', (m) => m.type() === 'error' && problems.push(`${name}: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    page.on('dialog', (d) => d.accept());
    return page;
  };
  const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
  const step = (text) => console.log(`  ok  ${text}`);

  // 1. Create a trip and upload every fixture through the real file input.
  const laptop = await device('laptop', { viewport: DESKTOP });
  await laptop.goto(BASE);
  await shot(laptop, 'home-desktop');
  await laptop.getByLabel('Name your trip').fill('Lisbon, summer 2026');
  await laptop.getByRole('button', { name: 'Create trip' }).click();
  const files = readdirSync('test/fixtures').map((f) => `test/fixtures/${f}`);
  await laptop.locator('input[type=file]').setInputFiles(files);
  await laptop.getByTestId('summary').waitFor({ timeout: 60_000 });
  assert.equal(await laptop.getByTestId('summary').textContent(), '10 photos in 5 stops');
  assert.deepEqual(await laptop.getByTestId('stop').getByRole('heading').allTextContents(), [
    'Day 1 · Stop 1', 'Day 1 · Stop 2', 'Day 1 · Stop 3', 'Day 2 · Stop 1', 'Unsorted photos',
  ]);
  const perStop = await laptop.getByTestId('stop').evaluateAll((els) => els.map((el) => el.querySelectorAll('img').length));
  assert.deepEqual(perStop, [3, 2, 2, 2, 1]);
  step('10 photos (4 HEIC) uploaded and grouped into the expected stops');

  // 2. What was stored is small WebP, right way up, with no metadata left.
  const slug = new URL(laptop.url()).pathname.split('/')[2];
  const deck = await (await fetch(`${BASE}/api/rooms/${slug}`)).json();
  const photos = deck.stops.flatMap((s) => s.photos);
  for (const { id } of photos) {
    const response = await fetch(`${BASE}/img/${id}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
    assert.ok(bytes.length <= 250_000, `photo is ${bytes.length} bytes`);
    assert.ok(!bytes.includes('EXIF') && !bytes.includes('Exif'), 'EXIF left in stored photo');
  }
  const portrait = await laptop.evaluate(async (id) => {
    const bitmap = await createImageBitmap(await (await fetch(`/img/${id}`)).blob());
    return [bitmap.width, bitmap.height];
  }, deck.stops[1].photos[1].id);
  assert.deepEqual(portrait, [1200, 1600]);
  step('stored photos are WebP under 250 KB, upright, EXIF stripped');

  // 3. Write a stop's text, including the private cue.
  const first = laptop.getByTestId('stop').first();
  await first.getByLabel('Stop name').fill('Breakfast in Alfama');
  await first.getByLabel('Place').fill('Lisbon, Portugal');
  await first.getByLabel('Caption everyone sees').fill('Six custard tarts between four people. No regrets.');
  await first.getByLabel('Private cue').fill(CUE);
  await first.getByLabel('Private cue').blur();
  await first.getByText('Saved', { exact: true }).waitFor();
  await laptop.evaluate(() => scrollTo(0, 0));
  await laptop.screenshot({ path: `${SHOTS}/editor-desktop.png`, fullPage: true });

  // 4. Phone becomes the remote and a viewer joins, both by the links inside the real QR codes.
  const remoteUrl = await laptop.locator('[data-qr*="/remote#key="]').getAttribute('data-qr');
  const screen = await device('screen', { viewport: DESKTOP });
  await screen.goto(`${BASE}/r/${slug}/screen`);
  const viewerUrl = await screen.locator('[data-qr]').getAttribute('data-qr');
  assert.ok(!viewerUrl.includes('key'), 'viewer QR leaks the key');
  const remote = await device('remote', PHONE);
  await remote.goto(remoteUrl);
  const viewer = await device('viewer', PHONE);
  await viewer.goto(viewerUrl);
  await remote.getByText('2 watching').waitFor(); // viewer + big screen
  assert.ok(!remote.url().includes('key='), 'key stays in the address bar');
  assert.equal(await remote.getByTestId('cue').textContent(), CUE);
  const onSlide = (page, n) => page.locator(`[data-testid=viewer][data-slide="${n}"]`).waitFor({ timeout: 3000 });
  await onSlide(viewer, 0);
  await photoLoaded(viewer);
  await photoLoaded(screen);
  await shot(remote, 'remote-mobile');
  await shot(viewer, 'viewer-mobile');
  await shot(screen, 'screen-desktop');

  // 5. Next on the remote moves the viewer and the big screen.
  const started = performance.now();
  await remote.getByRole('button', { name: /^Next/ }).click();
  await onSlide(viewer, 1);
  const latency = Math.round(performance.now() - started);
  await onSlide(screen, 1);
  assert.equal(await viewer.getByTestId('viewer').getAttribute('data-photo'), photos[1].id);
  step(`remote moved viewer and big screen to slide 2 (${latency} ms including the click)`);

  await swipe(remote, -160);
  await onSlide(viewer, 2);
  await swipe(remote, 160);
  await onSlide(viewer, 1);
  step('swiping the remote photo goes forward and back');

  // 6. A reaction reaches everyone.
  await viewer.getByRole('button', { name: 'Funny' }).click();
  await remote.getByTestId('floating-reaction').waitFor();
  await screen.getByTestId('floating-reaction').waitFor();
  await remote.getByText('😂 1').waitFor();
  await remote.waitForTimeout(500);
  await remote.screenshot({ path: `${SHOTS}/remote-reaction-mobile.png` });
  step('viewer reaction floated on the remote and big screen');

  // 7. A late joiner lands on the live slide.
  await remote.getByRole('button', { name: /^Next/ }).click();
  await remote.getByRole('button', { name: /^Next/ }).click();
  const late = await device('late', PHONE);
  await late.goto(viewerUrl);
  await onSlide(late, 3);
  step('late joiner landed on slide 4');

  await late.close();
  await remote.getByText('2 watching').waitFor();
  step('viewer count drops when someone leaves');

  // 8. Everyone loses the connection mid-show, then recovers without a refresh.
  const before = problems.length;
  await stopServer();
  await viewer.getByText('Reconnecting…').waitFor();
  server = await startServer();
  await remote.getByText('2 watching').waitFor({ timeout: 15_000 });
  await onSlide(viewer, 3);
  await remote.getByRole('button', { name: 'Back' }).click();
  await onSlide(viewer, 2);
  await remote.getByRole('button', { name: /^Next/ }).click();
  await onSlide(viewer, 3);
  problems.length = before; // failed reconnect attempts log errors by design
  step('all devices reconnected on the same slide after an outage');

  // 9. Viewers can neither read cues nor drive.
  const publicText = await (await fetch(`${BASE}/api/rooms/${slug}`)).text();
  assert.ok(!publicText.includes('waiter') && !/presenterCue|"lat"|"lng"/.test(publicText), 'private data is public');
  assert.equal((await fetch(`${BASE}/api/trips/${slug}`)).status, 403);
  await viewer.evaluate(async (path) => {
    const ws = new WebSocket(`${location.origin.replace('http', 'ws')}${path}`, ['tripdeck']);
    await new Promise((resolve) => (ws.onopen = resolve));
    ws.send(JSON.stringify({ type: 'goto', index: 0 }));
    await new Promise((resolve) => setTimeout(resolve, 300));
    ws.close();
  }, `/api/rooms/${slug}/ws`);
  assert.equal(await remote.getByTestId('position').textContent(), '4 / 10');
  step('viewers cannot read cues or move slides');

  // 10. Phone layouts, plus the join sheet. Nothing may scroll sideways.
  await remote.getByText('Join code').click();
  await shot(remote, 'remote-join-mobile');
  await remote.getByText('Close', { exact: true }).click();
  const phone = await device('phone', PHONE);
  await phone.goto(BASE);
  await shot(phone, 'home-mobile');
  await phone.goto(remoteUrl.replace('/remote', ''));
  await phone.getByTestId('summary').waitFor();
  await phone.screenshot({ path: `${SHOTS}/editor-mobile.png`, fullPage: true });
  for (const [name, page] of Object.entries({ laptop, screen, remote, viewer, phone })) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 0, `${name} scrolls sideways by ${overflow}px`);
  }

  // 11. A junk file is reported, and deleting the trip removes the stored photos.
  await phone.locator('input[type=file]').setInputFiles({ name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') });
  await phone.getByText('notes.jpg').waitFor();
  await laptop.getByRole('button', { name: 'Delete trip' }).click();
  await laptop.waitForURL(`${BASE}/`);
  assert.equal((await fetch(`${BASE}/img/${photos[0].id}`)).status, 404);
  step('bad files are reported; deleting a trip deletes its photos');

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
  await page.waitForFunction(() => document.querySelector('.viewer-photo')?.complete);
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
