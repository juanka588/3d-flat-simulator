/**
 * The marker outline of the electrical plates (sockets, switches, door phone): one unlit overlay mesh, off by default in the
 * app and in `?test` pages (the render service for the assistant, the specs), switched by the "Sockets" toolbar button, remembered.
 * It costs one draw call when on and nothing when off. Screenshots go to the test output folder.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { flat, rendered, savePng } from './helpers';

const MARKERS = 'electrical-markers';
const KEY = 'flat.showElectrical';

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.evaluate(() => window.__flat!.ready);
  await rendered(page);
}
const meshes = (page: Page) => flat(page, (f) => f.stats().meshes);
const calls = async (page: Page) => {
  await rendered(page);
  return flat(page, (f) => f.stats().calls);
};

test('the app hides the outline by default; the "Sockets" toolbar button switches it on and off, remembered across reloads', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, '/');
  const button = page.getByTestId('show-electrical');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(await meshes(page)).not.toContain(MARKERS);

  await button.click();
  await rendered(page);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(await meshes(page)).toContain(MARKERS);
  await savePng(page, test.info().outputPath('orbit-markers-on.png'));
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('1');
  await page.reload();
  await page.evaluate(() => window.__flat!.ready);
  await rendered(page);
  await expect(page.getByTestId('show-electrical')).toHaveAttribute('aria-pressed', 'true');
  expect(await meshes(page)).toContain(MARKERS);

  await page.getByTestId('show-electrical').click();
  await rendered(page);
  await expect(page.getByTestId('show-electrical')).toHaveAttribute('aria-pressed', 'false');
  expect(await meshes(page)).not.toContain(MARKERS);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('0');
});

test('a ?test page (the render path for the assistant) has no overlay by default, whatever the saved preference, and the render call keeps it off', async ({ page }) => {
  await page.addInitScript((k) => localStorage.setItem(k, '1'), KEY); // the user's own tab preference is on
  await open(page, '/?test&w=900&h=600&dpr=1');
  expect(await meshes(page)).not.toContain(MARKERS);
  // what the render script does before every capture
  await flat(page, (f) => f.setComfort({ showElectrical: true }));
  expect(await meshes(page)).toContain(MARKERS);
  await flat(page, (f) => f.setComfort({ translucentDoors: false, buildingMode: 'ghost', showElectrical: false }));
  expect(await meshes(page)).not.toContain(MARKERS);
  // a test page never writes the preference: the user's profile is not touched
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('1');
});

test('the overlay costs at most one draw call, none when off, and the segmentation passes never see it', async ({ page }) => {
  await open(page, '/?test&w=900&h=600&dpr=1');
  const off = await calls(page);
  await flat(page, (f) => f.setComfort({ showElectrical: true }));
  const on = await calls(page);
  expect(on - off).toBeLessThanOrEqual(1);
  expect(on - off).toBeGreaterThanOrEqual(1);
  const passes = await flat(page, (f) => f.passes({ kinds: ['instances'] }));
  expect(JSON.stringify(passes)).not.toContain(MARKERS);
  await flat(page, (f) => f.setComfort({ showElectrical: false }));
  expect(await calls(page)).toBe(off);
});

test('close up: the socket plates with its cup, a switch rocker and the outline (screenshots)', async ({ page }) => {
  await open(page, '/?test&w=900&h=600&dpr=1');
  await flat(page, (f) => f.setComfort({ showElectrical: true, translucentDoors: false }));
    await flat(page, (f) => f.setCamera({ mode: 'orbit', target: [0.02, 0.45, 5.5], azimuthDeg: 70, elevationDeg: 15, distance: 0.9, fovDeg: 50 }));
  await rendered(page);
  await savePng(page, test.info().outputPath('close-socket-markers-on.png'));
  await flat(page, (f) => f.setComfort({ showElectrical: false }));
  await savePng(page, test.info().outputPath('close-socket-markers-off.png'));
});
