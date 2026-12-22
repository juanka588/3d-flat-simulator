/* global Buffer, console, document, KeyboardEvent, process, setTimeout, window */
// `pnpm smoke:consumer` (P12): proves the packed libraries work outside the workspace.
//   1. build + pack the libraries (skip with --skip-pack to reuse .tmp/packs);
//   2. check-no-retailer on the three tarballs;
//   3. npm-install the tarballs into a throw-away app under .tmp/consumer-smoke/app (peer versions taken from the viewer's package.json);
//   4. type-check it against the shipped .d.ts, `vite build` it, check-no-retailer on its dist;
//   5. serve the build and load it in headless Chromium (software WebGL): canvas drawn (non-blank pixels), no console error,
//      no failed request. Screenshot: .tmp/consumer-smoke/charme.png.
//   6. the same build has a page that is not React at all (`element.html`, P14): `<flat-viewer lighting="evening">` from
//      `@flat/viewer/element`. It must render, light the windowless rooms (WC, SDB) by their lamps, fire `flat-select` on a click on
//      an item, move the camera on `flyTo`, leave the page's keys alone (and keep its own from the page's shortcuts) and show a readable error for a bad scene; and the
//      Home-Assistant-style card (`ha-card.html`) must drive the lamps from a mocked `hass.states`.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { preview } from 'vite';
import { buildLibrary } from '../../libs/build.mjs';
import { LIBRARIES, packDir, readPackage, root } from '../../libs/lib.mjs';
import { packLibraries } from '../../libs/pack.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const work = resolve(root, process.env.FLAT_SMOKE_DIR ?? '.tmp/consumer-smoke');
const app = join(work, 'app');
const publicDir = join(root, 'apps/web/public');
/** Mean luminance (0-255) the middle of a lit room must reach: a black room is near 0, a lamp-lit one is far above. */
const MIN_ROOM_LUMINANCE = 40;
const SOFTWARE_GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited with ${r.status}`);
};
const step = (msg) => console.log(`\n[smoke:consumer] ${msg}`);

/** Non-blank test on the screenshot: not one flat colour, many distinct colours, and a good share of pixels away from the corner colour. */
export async function pixelStats(png) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const colours = new Set();
  const bg = [data[0], data[1], data[2]];
  let differing = 0;
  const total = info.width * info.height;
  for (let i = 0; i < data.length; i += 3) {
    colours.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3));
    if (Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 24) differing += 1;
  }
  return { distinctColours: colours.size, differingShare: differing / total, width: info.width, height: info.height };
}

/** Mean and 95th-percentile luminance (0-255) of the middle `share` of a PNG: how lit a room looks, whatever its colours. */
export async function centreLuminance(png, share = 0.5) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const x0 = Math.floor((info.width * (1 - share)) / 2);
  const y0 = Math.floor((info.height * (1 - share)) / 2);
  const values = [];
  for (let y = y0; y < info.height - y0; y++) {
    for (let x = x0; x < info.width - x0; x++) {
      const i = (y * info.width + x) * 3;
      values.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }
  }
  values.sort((a, b) => a - b);
  return { mean: values.reduce((a, b) => a + b, 0) / values.length, p95: values[Math.floor(values.length * 0.95)] };
}

/** The custom-element checks (see the header). `page` is a fresh page; problems are pushed into `problems`. */
async function elementChecks(browser, base, work, problems) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`element page: console error: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`element page: page error: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`element page: request failed: ${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`element page: HTTP ${r.status()}: ${r.url()}`);
  });
  const shot = () => page.screenshot();
  const settle = (ms = 2500) => page.waitForTimeout(ms);
  const check = (ok, msg) => {
    if (!ok) problems.push(`element: ${msg}`);
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  };

  await page.goto(`${base}element.html`);
  await page.waitForFunction(() => window.__element?.events.some((e) => e.type === 'flat-ready'), undefined, { timeout: 120_000 });
  const tag = await page.evaluate(() => ({ tag: window.__element.el.localName, shadow: !!window.__element.el.shadowRoot, canvas: !!window.__element.el.shadowRoot.querySelector('canvas'), react: 'React' in window }));
  check(tag.tag === 'flat-viewer' && tag.shadow && tag.canvas && !tag.react, `the element renders a canvas in its shadow root and the page has no React global (${JSON.stringify(tag)})`);

  // 1. renders: the picture stops being the clear colour (software GL compiles for a few seconds first).
  let png;
  let stats;
  const deadline = Date.now() + 90_000;
  do {
    await settle(1500);
    png = await shot();
    stats = await pixelStats(png);
  } while ((stats.distinctColours < 200 || stats.differingShare < 0.05) && Date.now() < deadline);
  writeFileSync(join(work, 'element-evening.png'), png);
  // An evening picture is dark: its corner colour is near black, so the share of pixels off it is lower than by day.
  check(stats.distinctColours >= 200 && stats.differingShare >= 0.05, `evening orbit renders (${stats.distinctColours} colours, ${(stats.differingShare * 100).toFixed(1)}% off the corner colour)`);

  // 2. the windowless rooms are lit by their lamps in the evening: the top view of each is not black.
  for (const room of ['wc', 'sdb']) {
    await page.evaluate((id) => {
      const el = window.__element.el;
      el.setView('top');
      el.flyTo(id);
    }, room);
    let lum;
    const until = Date.now() + 60_000;
    do {
      await settle(1500);
      png = await shot();
      lum = await centreLuminance(png);
    } while (lum.mean < MIN_ROOM_LUMINANCE && Date.now() < until);
    writeFileSync(join(work, `element-${room}.png`), png);
    check(lum.mean >= MIN_ROOM_LUMINANCE, `${room} is not black in the evening (mean luminance ${lum.mean.toFixed(0)}, p95 ${lum.p95.toFixed(0)}, needs ${MIN_ROOM_LUMINANCE})`);
  }

  // 3. a click on an item fires flat-select (the wardrobe of Chambre 1, centred in the top view).
  await page.evaluate(() => {
    const el = window.__element.el;
    el.setView('top');
    el.flyTo('placard-ch1');
  });
  await settle(3000);
  const box = await page.locator('flat-viewer').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(() => window.__element.events.some((e) => e.type === 'flat-select'), undefined, { timeout: 15_000 }).catch(() => undefined);
  const picked = await page.evaluate(() => ({ events: window.__element.events.filter((e) => e.type === 'flat-select').map((e) => e.detail), selection: window.__element.el.selection }));
  check(picked.events.some((d) => d?.kind === 'item' && d.id === 'placard-ch1') && picked.selection === 'placard-ch1', `a click on the wardrobe fires flat-select (${JSON.stringify(picked.events.at(-1))})`);

  // 4. flyTo moves the camera.
  await page.evaluate(() => window.__element.el.setView('orbit'));
  await settle(3000);
  const cam0 = await page.evaluate(() => window.__element.el.cameraState());
  const found = await page.evaluate(() => window.__element.el.flyTo('tv-sejour'));
  let cam1;
  const flyDeadline = Date.now() + 20_000;
  do {
    await settle(500);
    cam1 = await page.evaluate(() => window.__element.el.cameraState());
  } while (JSON.stringify(cam1) === JSON.stringify(cam0) && Date.now() < flyDeadline);
  const moved = cam0 && cam1 ? Math.hypot(...cam1.position.map((v, i) => v - cam0.position[i])) : 0;
  check(found && moved > 0.5, `flyTo('tv-sejour') moves the orbit camera (${moved.toFixed(1)} m, target ${JSON.stringify(cam1?.target?.map((v) => +v.toFixed(2)))})`);
  await settle(2500);
  writeFileSync(join(work, 'element-flyto-tv.png'), await shot());
  check(!(await page.evaluate(() => window.__element.el.flyTo('no-such-id'))), 'flyTo of an unknown id returns false');

  // 5. keys: the page's own keys are not taken, the element's are (only when it is the target).
  const keys = await page.evaluate(() => {
    const press = (target) => {
      const e = new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', bubbles: true, cancelable: true, composed: true });
      target.dispatchEvent(e);
      target.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'd', bubbles: true, composed: true }));
      return e.defaultPrevented;
    };
    // What a host page with global shortcuts (Home Assistant: e, c, a, m, /) hears.
    let pageHeard = 0;
    const listener = () => pageHeard++;
    document.addEventListener('keydown', listener);
    const input = document.body.appendChild(document.createElement('input'));
    const out = { body: press(document.body), input: press(input), element: press(window.__element.el) };
    const heardFromBody = pageHeard;
    pageHeard = 0;
    for (const key of ['e', 'c', 'a', 'm', '/']) window.__element.el.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === '/' ? 'Slash' : `Key${key.toUpperCase()}`, bubbles: true, composed: true }));
    out.shortcutsReachedPage = pageHeard;
    out.pageHeardUnfocused = heardFromBody;
    document.removeEventListener('keydown', listener);
    input.remove();
    return out;
  });
  check(!keys.body && !keys.input && keys.element, `camera keys are taken only when aimed at the element (${JSON.stringify(keys)})`);
  check(keys.shortcutsReachedPage === 0 && keys.pageHeardUnfocused >= 1, `keys aimed at the element do not reach the page's shortcuts, other keys do (${JSON.stringify(keys)})`);

  // 5b. the real-world lighting and the site: auto, a site override and a context are accepted without an error.
  const errorsBefore = await page.evaluate(() => window.__element.events.filter((e) => e.type === 'flat-error').length);
  await page.evaluate(() => {
    const el = window.__element.el;
    el.site = { latitude: 48.78, longitude: 2.3, northAngle: 355.5, timezone: 'Europe/Paris' };
    el.lighting = 'auto';
    el.context = { version: 1, source: 'smoke', origin: { latitude: 48.78, longitude: 2.3 }, northAngle: 355.5, buildings: [] };
  });
  await page.waitForTimeout(500);
  const props = await page.evaluate(() => ({ errors: window.__element.events.filter((e) => e.type === 'flat-error').length, lighting: window.__element.el.lighting, site: window.__element.el.site?.timezone, context: window.__element.el.context?.source }));
  check(props.errors === errorsBefore && props.lighting === 'auto' && props.site === 'Europe/Paris' && props.context === 'smoke', `lighting auto, site and context are accepted (${JSON.stringify(props)})`);
  // 5c. lamp fixtures: the attribute and the property take show / small / hidden (anything else is `show`) without an error.
  const fixtures = await page.evaluate(() => {
    const el = window.__element.el;
    const seen = [];
    for (const v of ['small', 'hidden', 'bogus', 'show']) {
      el.setAttribute('lamp-fixtures', v);
      seen.push(el.lampFixtures);
    }
    el.lampFixtures = 'small';
    seen.push(el.getAttribute('lamp-fixtures') === 'show' ? el.lampFixtures : 'attr-changed');
    el.lampFixtures = 'show';
    return { seen, errors: window.__element.events.filter((e) => e.type === 'flat-error').length };
  });
  await page.waitForTimeout(300);
  check(JSON.stringify(fixtures.seen) === JSON.stringify(['small', 'hidden', 'show', 'show', 'small']) && fixtures.errors === errorsBefore, `lamp-fixtures attribute and property (${JSON.stringify(fixtures)})`);
  await page.evaluate(() => {
    window.__element.el.lighting = 'evening';
    window.__element.el.context = null;
    window.__element.el.site = null;
  });

  // 6. a bad scene gives a readable error state and a flat-error event.
  await page.route('**/bad-scene.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"version":1,"name":"x"}' }));
  const bad = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const el = document.createElement('flat-viewer');
        el.id = 'bad-scene';
        el.addEventListener('flat-error', (e) => setTimeout(() => resolve({ detail: e.detail, text: el.shadowRoot.querySelector('.note.error')?.textContent ?? null }), 300), { once: true });
        el.setAttribute('scene-url', '/bad-scene.json');
        el.style.height = '200px';
        document.body.appendChild(el);
        setTimeout(() => resolve({ detail: null, text: null }), 20_000);
      }),
  );
  check(bad.detail?.source === 'scene' && /not a valid flat scene/.test(bad.text ?? ''), `a bad scene-url gives flat-error and a readable message (${JSON.stringify(bad.text)?.slice(0, 120)})`);
  await page.evaluate(() => document.getElementById('bad-scene').remove());
  await page.close();

  // 7. the Home-Assistant-style card: a mocked hass.states drives the lamps.
  const card = await browser.newPage({ viewport: { width: 700, height: 600 } });
  card.on('console', (m) => {
    if (m.type() === 'error') problems.push(`ha-card page: console error: ${m.text()}`);
  });
  card.on('pageerror', (e) => problems.push(`ha-card page: page error: ${e.message}`));
  await card.goto(`${base}ha-card.html`);
  const viewerOf = '(window.__card.shadowRoot.querySelector("flat-viewer"))';
  await card.waitForFunction(`${viewerOf}?.cameraState?.() != null`, undefined, { timeout: 120_000 });
  await card.waitForTimeout(6000);
  const onShot = await card.screenshot();
  writeFileSync(join(work, 'ha-card.png'), onShot);
  const live0 = await card.evaluate(`JSON.stringify(${viewerOf}.liveState)`);
  await card.evaluate(() => {
    window.__card.hass = { states: { 'light.example_ceiling': { state: 'off' }, 'light.example_kitchen': { state: 'off' }, 'sensor.example_living_temperature': { state: '27' }, 'media_player.example_tv': { state: 'off' }, 'binary_sensor.example_front_door': { state: 'on' } } };
  });
  await card.waitForTimeout(6000);
  const offShot = await card.screenshot();
  writeFileSync(join(work, 'ha-card-off.png'), offShot);
  const live1 = await card.evaluate(`JSON.stringify(${viewerOf}.liveState)`);
  check(JSON.parse(live0).lights['l-sejour'].on === true && JSON.parse(live1).lights['l-sejour'].on === false, 'the card maps hass.states to liveState (light on, then off)');
  check(Buffer.compare(onShot, offShot) !== 0, 'switching the lights off in the mocked hass changes the picture');
  await card.close();
}

async function main() {
  const skipPack = process.argv.includes('--skip-pack');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });

  let tarballs;
  if (skipPack) {
    tarballs = LIBRARIES.map((n) => join(packDir(), `flat-${n}-${readPackage(n).json.version}.tgz`));
    for (const t of tarballs) if (!existsSync(t)) throw new Error(`${t} missing: run pnpm pack:libs (or drop --skip-pack)`);
  } else {
    step('build + pack the libraries');
    for (const n of LIBRARIES) await buildLibrary(n);
    tarballs = packLibraries();
  }

  step('check-no-retailer on the tarballs');
  run(process.execPath, [join(root, 'scripts/ci/check-no-retailer.mjs'), ...tarballs.flatMap((t) => ['--tarball', t])]);

  step('install the tarballs into a consumer app outside the workspace');
  mkdirSync(app, { recursive: true });
  cpSync(here, app, { recursive: true, filter: (p) => !/run\.mjs$|README\.md$/.test(p) });
  const viewer = readPackage('viewer').json;
  const web = JSON.parse(readFileSync(join(root, 'apps/web/package.json'), 'utf8'));
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const file = (n) => `file:${tarballs.find((t) => t.includes(`flat-${n}-`))}`;
  const peers = viewer.peerDependencies;
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify(
      {
        name: 'flat-consumer-smoke',
        private: true,
        type: 'module',
        dependencies: {
          '@flat/scene': file('scene'),
          '@flat/assets': file('assets'),
          '@flat/viewer': file('viewer'),
          ...peers,
          // Tooling goes in `dependencies` too: pnpm sets npm_config_* variables that make a nested `npm install` skip dev dependencies.
          '@vitejs/plugin-react': web.devDependencies['@vitejs/plugin-react'],
          vite: web.devDependencies.vite,
          typescript: rootPkg.devDependencies.typescript,
          '@types/react': web.devDependencies['@types/react'],
          '@types/react-dom': web.devDependencies['@types/react-dom'],
          '@types/three': web.devDependencies['@types/three'],
        },
        // The sibling @flat/* dependencies are exact versions that exist only as these tarballs.
        overrides: { '@flat/scene': file('scene'), '@flat/assets': file('assets') },
      },
      null,
      2,
    ),
  );
  run('npm', ['install', '--no-audit', '--no-fund', '--prefer-offline', '--loglevel=error'], { cwd: app });

  step('type-check the consumer against the shipped declarations');
  run(process.execPath, [join(app, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'], { cwd: app });

  step('vite build (assets from apps/web/public: CC0 / HD library only)');
  const env = { ...process.env, ASSETS_PUBLIC: publicDir };
  run(process.execPath, [join(app, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: app, env });
  run(process.execPath, [join(root, 'scripts/ci/check-no-retailer.mjs'), '--dir', join(app, 'dist')]);

  step('load it in headless Chromium (software WebGL)');
  const server = await preview({ root: app, configFile: join(app, 'vite.config.js'), logLevel: 'warn', preview: { host: '127.0.0.1', port: 0, strictPort: false } });
  const url = server.resolvedUrls.local[0];
  const browser = await chromium.launch({ args: SOFTWARE_GL });
  const problems = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
    });
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} (${r.failure()?.errorText})`));
    page.on('response', (r) => {
      if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
    });
    await page.goto(url);
    await page.waitForFunction(() => (window.__smoke?.frames ?? 0) >= 2, undefined, { timeout: 120_000 });
    await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 30_000 });
    // Software GL compiles the shaders for a few seconds: wait until the picture stops being the clear colour.
    let stats;
    let png;
    const deadline = Date.now() + 90_000;
    do {
      await page.waitForTimeout(1500);
      png = await page.screenshot();
      stats = await pixelStats(png);
    } while ((stats.distinctColours < 200 || stats.differingShare < 0.15) && Date.now() < deadline);
    writeFileSync(join(work, 'charme.png'), png);
    const info = await page.evaluate(() => window.__smoke);
    console.log(`scene "${info?.scene}", ${info?.frames} frames, ${stats.distinctColours} colours, ${(stats.differingShare * 100).toFixed(1)}% of pixels off the corner colour`);
    if (!info?.scene?.includes('Charme')) problems.push(`unexpected scene ${info?.scene}`);
    if (stats.distinctColours < 200 || stats.differingShare < 0.15) problems.push(`canvas looks blank (${JSON.stringify(stats)})`);
    if ((await page.locator('canvas').count()) < 1) problems.push('no canvas');
    await page.close();
    step('the same build, a page without React: <flat-viewer> (lighting evening), and a Home-Assistant-style card');
    await elementChecks(browser, url, work, problems);
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }
  if (problems.length > 0) {
    console.error(problems.map((p) => `  ${p}`).join('\n'));
    throw new Error(`consumer smoke failed (${problems.length} problem(s)); screenshot ${join(work, 'charme.png')}`);
  }
  console.log(`\n[smoke:consumer] OK, screenshot ${join(work, 'charme.png')}`);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
