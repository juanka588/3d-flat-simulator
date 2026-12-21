/**
 * `<flat-viewer>` in a bare page (apps/web/element-host.html, the dev server only), as a Home Assistant panel uses it:
 *  - lighting: night and evening differ from day (dark outside, lamp-lit rooms bright), also when asked for AFTER the first frame;
 *    `auto` follows the clock of the flat's site (lamps on after sunset) and a `site` override moves the sun;
 *  - context: neighbouring buildings are drawn when a context is given;
 *  - keyboard: a focused viewer keeps its keys from the page, an unfocused one neither handles nor swallows anything;
 *  - hover: a pickable entity under the mouse emits `flat-hover` and gets the pointer cursor; no hover on touch.
 */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { charmeFlat } from './helpers';

test.describe.configure({ timeout: 150_000 });

const context = JSON.parse(readFileSync('packages/scene/fixtures/charme-3205.context.json', 'utf8')) as unknown;

interface Host {
  el: HTMLElement & Record<string, unknown>;
  keys: { document: string[]; window: string[] };
}
declare global {
  interface Window {
    __host?: Host;
    __events?: { name: string; detail: unknown }[];
  }
}

async function open(page: Page, props: Record<string, unknown>): Promise<void> {
  await page.goto('/element-host.html');
  await page.evaluate(async (p) => {
    const el = window.__host!.el;
    window.__events = [];
    for (const name of ['flat-ready', 'flat-hover', 'flat-select', 'flat-error', 'flat-view']) el.addEventListener(name, (e) => window.__events!.push({ name, detail: (e as CustomEvent).detail }));
    for (const [k, v] of Object.entries(p)) el[k] = v;
    await new Promise<void>((resolve) => {
      if (window.__events!.some((e) => e.name === 'flat-ready')) resolve();
      el.addEventListener('flat-ready', () => resolve(), { once: true });
    });
  }, props);
}

const events = (page: Page, name: string) => page.evaluate((n) => window.__events!.filter((e) => e.name === n).map((e) => e.detail), name);

interface Luma {
  mean: number;
  /** Luma of the top-left corner (outside the flat: the sky / background). */
  corner: number;
  /** 99th percentile: the brightest lit surfaces. */
  p99: number;
}

async function luma(page: Page): Promise<Luma> {
  const png = await page.locator('#stage').screenshot();
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const px = Array.from(data);
  let corner = 0;
  for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) corner += px[y * info.width + x]!;
  const sorted = [...px].sort((a, b) => a - b);
  return { mean: px.reduce((a, b) => a + b, 0) / px.length / 255, corner: corner / 900 / 255, p99: sorted[Math.floor(sorted.length * 0.99)]! / 255 };
}

/** The luma once the picture has stopped changing (probes, exposure and shadows settle after `flat-ready`). */
async function settled(page: Page): Promise<Luma> {
  let prev = await luma(page);
  for (let i = 0; i < 14; i++) {
    await page.waitForTimeout(700);
    const next = await luma(page);
    if (Math.abs(next.mean - prev.mean) < 0.004 && Math.abs(next.p99 - prev.p99) < 0.01) return next;
    prev = next;
  }
  return prev;
}

test.describe('lighting', () => {
  test('night and evening differ from day: dark outside, the lamp-lit rooms bright', async ({ page }) => {
    const out: Record<string, Luma> = {};
    for (const lighting of ['day', 'evening', 'night'] as const) {
      await open(page, { lighting, scene: charmeFlat });
      out[lighting] = await settled(page);
    }
    const { day, evening, night } = out as Record<'day' | 'evening' | 'night', Luma>;
    expect(day.corner).toBeGreaterThan(0.35); // the pale sky behind the flat
    expect(night.corner).toBeLessThan(0.1);
    expect(evening.corner).toBeLessThan(0.15);
    expect(night.mean).toBeLessThan(day.mean * 0.6);
    expect(evening.mean).toBeLessThan(day.mean * 0.7);
    // The lamps light the rooms: something in the dark picture is clearly bright.
    expect(night.p99).toBeGreaterThan(0.25);
    expect(evening.p99).toBeGreaterThan(0.25);
  });

  test('a lighting asked for after the first frame is applied (it used to be swallowed)', async ({ page }) => {
    await open(page, { scene: charmeFlat, lighting: 'day' });
    const day = await settled(page);
    await page.evaluate(() => {
      window.__host!.el['lighting'] = 'night';
    });
    await page.waitForTimeout(1500);
    const night = await settled(page);
    expect(night.corner).toBeLessThan(0.1);
    expect(night.mean).toBeLessThan(day.mean * 0.6);
    await page.evaluate(() => {
      window.__host!.el['lighting'] = 'day';
    });
    await page.waitForTimeout(1500);
    expect((await settled(page)).corner).toBeGreaterThan(0.35);
  });

  test('auto follows the clock at the flat (lamps on after sunset), and the site property moves the sun', async ({ page }) => {
    // 12:00 in Paris on the winter solstice (11:00Z): sun up, lamps off
    await page.clock.install({ time: new Date('2026-12-21T11:00:00Z') });
    await open(page, { scene: charmeFlat, lighting: 'auto' });
    const noon = await settled(page);
    expect(noon.corner).toBeGreaterThan(0.35);

    // The same instant for a flat in Sydney (22:00 in summer, after sunset): the site override moves the sun and the lamps
    await page.evaluate(() => {
      window.__host!.el['site'] = { latitude: -33.87, longitude: 151.21, northAngle: 0, timezone: 'Australia/Sydney' };
    });
    await page.waitForTimeout(1500);
    const sydney = await settled(page);
    expect(sydney.corner).toBeLessThan(0.1);
    expect(sydney.p99).toBeGreaterThan(0.25);
    await page.evaluate(() => {
      window.__host!.el['site'] = null;
    });
    await page.waitForTimeout(1500);
    expect((await settled(page)).corner).toBeGreaterThan(0.35);
    // Paris at 23:00Z is 00:00 the next day: night
    await page.clock.fastForward('12:00:00');
    await page.waitForTimeout(2500);
    const night = await settled(page);
    expect(night.corner).toBeLessThan(0.1);
    expect(night.mean).toBeLessThan(noon.mean * 0.6);
    expect(night.p99).toBeGreaterThan(0.25);
  });
});

test.describe('site context', () => {
  test('neighbouring buildings are drawn when a context is given; a bad one is reported and ignored', async ({ page }) => {
    await open(page, { scene: charmeFlat, lighting: 'day' });
    const bare = await page.locator('#stage').screenshot();
    await page.evaluate((c) => {
      window.__host!.el['context'] = c;
    }, context);
    await page.waitForTimeout(2500);
    await settled(page);
    const withContext = await page.locator('#stage').screenshot();
    const a = await sharp(bare).raw().toBuffer();
    const b = await sharp(withContext).raw().toBuffer();
    let changed = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 30) changed++;
    expect(changed).toBeGreaterThan(300);

    await page.evaluate(() => {
      window.__host!.el['context'] = { version: 1, nope: true };
    });
    const errors = (await events(page, 'flat-error')) as { source: string }[];
    expect(errors.some((e) => e.source === 'context')).toBe(true);
    expect(await page.evaluate(() => window.__host!.el['context'])).toBeNull();
  });
});

test.describe('keyboard', () => {
  const position = (page: Page) => page.evaluate(() => (window.__host!.el as unknown as { cameraState(): { position: number[] } }).cameraState().position);
  const focused = (page: Page) => page.evaluate(() => document.activeElement === window.__host!.el);
  const pageKeys = (page: Page) => page.evaluate(() => ({ ...window.__host!.keys }));

  test('unfocused: the page gets every key and the camera does not move; focused: the page gets none of them', async ({ page }) => {
    await open(page, { scene: charmeFlat, lighting: 'day' });
    expect(await page.evaluate(() => window.__host!.el.getAttribute('tabindex') ?? window.__host!.el.tabIndex)).toBeTruthy();

    // Not focused (the page is): HA's shortcuts and the camera keys reach the page, the viewer ignores them.
    expect(await focused(page)).toBe(false);
    const before = await position(page);
    for (const k of ['e', 'c', 'a', 'm', '/']) await page.keyboard.press(k);
    await page.keyboard.down('ArrowLeft');
    await page.waitForTimeout(500);
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.down('w');
    await page.waitForTimeout(500);
    await page.keyboard.up('w');
    const unfocused = await pageKeys(page);
    expect(unfocused.document).toEqual(expect.arrayContaining(['e', 'c', 'a', 'm', '/', 'ArrowLeft', 'w']));
    expect(unfocused.window).toEqual(expect.arrayContaining(['e', 'c', 'a', 'm', '/', 'ArrowLeft', 'w']));
    expect(await position(page)).toEqual(before);

    // A click focuses it (and shows the ring): the page hears nothing, the camera moves.
    await page.locator('#stage').click({ position: { x: 480, y: 300 } });
    expect(await focused(page)).toBe(true);
    await page.evaluate(() => {
      window.__host!.keys.document.length = 0;
      window.__host!.keys.window.length = 0;
    });
    for (const k of ['e', 'c', 'a', 'm', '/', '?', '1', 'Shift+E']) await page.keyboard.press(k);
    await page.keyboard.down('ArrowLeft');
    await page.keyboard.down('d');
    await page.waitForTimeout(700);
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('d');
    const held = await pageKeys(page);
    // (a bare modifier is not a key of the viewer's: it may pass)
    expect(held.document.filter((k) => k !== 'Shift')).toEqual([]);
    expect(held.window.filter((k) => k !== 'Shift')).toEqual([]);
    const after = await position(page);
    expect(Math.hypot(after[0]! - before[0]!, after[1]! - before[1]!, after[2]! - before[2]!)).toBeGreaterThan(0.05);

    // Chords are not swallowed (the page's own Ctrl/Cmd shortcuts), Esc hands the focus back.
    await page.keyboard.press('Control+c');
    expect((await pageKeys(page)).document).toContain('c');
    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe(false);
    await page.keyboard.press('e');
    expect((await pageKeys(page)).document).toContain('e');
  });

  test('walk view: Esc leaves the walk first, the focus goes on the second Esc; the page hears neither', async ({ page }) => {
    await open(page, { scene: charmeFlat, lighting: 'day', view: 'walk' });
    await page.locator('#stage').click({ position: { x: 480, y: 300 } });
    expect(await focused(page)).toBe(true);
    await page.evaluate(() => {
      window.__host!.keys.document.length = 0;
      window.__host!.keys.window.length = 0;
    });
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__host!.el['view'])).toBe('orbit');
    expect(await focused(page)).toBe(true);
    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe(false);
    expect((await pageKeys(page)).document).toEqual([]);
  });
});

test.describe('hover', () => {
  test('a pickable entity under the mouse emits flat-hover and gets the pointer cursor; none on touch', async ({ page }) => {
    await open(page, { scene: charmeFlat, lighting: 'day', view: 'top' });
    await settled(page);
    const cursor = () => page.evaluate(() => window.__host!.el.shadowRoot!.querySelector('canvas')!.style.cursor);
    const box = (await page.locator('#stage').boundingBox())!;

    // Scan the plan for something pickable.
    let found: unknown = null;
    let at: [number, number] = [0, 0];
    for (let gy = 1; gy < 8 && !found; gy++) {
      for (let gx = 1; gx < 12 && !found; gx++) {
        at = [box.x + (gx * box.width) / 12, box.y + (gy * box.height) / 8];
        await page.mouse.move(at[0], at[1]);
        await page.waitForTimeout(90);
        const hovers = (await events(page, 'flat-hover')) as unknown[];
        found = hovers.filter(Boolean).at(-1) ?? null;
      }
    }
    expect(found).toMatchObject({ kind: expect.stringMatching(/^(room|zone|wall|opening|item)$/), id: expect.any(String) });
    expect(await cursor()).toBe('pointer');

    // Leaving the flat clears it.
    await page.mouse.move(box.x + 2, box.y + 2);
    await page.waitForTimeout(150);
    const all = (await events(page, 'flat-hover')) as unknown[];
    expect(all.at(-1)).toBeNull();
    expect(await cursor()).toBe('');

    // Never on touch: a synthetic touch pointer over the same spot changes nothing.
    const count = all.length;
    await page.evaluate(([x, y]) => {
      const canvas = window.__host!.el.shadowRoot!.querySelector('canvas')!;
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
    }, at);
    await page.waitForTimeout(150);
    expect(((await events(page, 'flat-hover')) as unknown[]).length).toBe(count);
  });
});
