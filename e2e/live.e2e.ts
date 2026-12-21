import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import '../apps/web/src/live-demo/hook-types';

// `/?live=demo` (apps/web/src/live-demo): the viewer with fake live states. The state layer must never rebuild the shell.

const ready = async (page: Page, query = '') => {
  await page.goto(`/?live=demo&animate=0${query}`);
  await page.waitForFunction(() => window.__flatLive?.ready() === true);
  await expect(page.locator('canvas')).toBeVisible();
};
const setT = async (page: Page, t: number) => {
  await page.evaluate((v) => window.__flatLive!.setT(v), t);
  await expect(page.getByTestId('live-clock')).toContainText(`t = ${t.toFixed(1)}`);
  // let the demo commit its new state to a frame
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
};
const shot = (page: Page) => page.locator('canvas').screenshot();

test('the demo draws room labels, item badges and an opening label from the live state', async ({ page }) => {
  await ready(page, '&t=0');
  await expect(page.getByTestId('live-room-label').first()).toBeVisible();
  await expect(page.locator('[data-testid="live-badge"][data-item="tv-sejour"]')).toHaveText('TV on');
  // the kitchen zone of the open-plan room has its own label next to the room's
  await expect(page.locator('[data-testid="live-room-label"][data-room="sejour"][data-zone="cuisine"]')).toBeVisible();
  await expect(page.locator('[data-testid="live-badge"][data-item="sdb-washing-machine-ll"]')).toBeVisible();
  // the demo owns no document: no test hook of the app, no scene store
  expect(await page.evaluate(() => window.__flat === undefined)).toBe(true);
});

test('a state change is visible and rebuilds no shell geometry', async ({ page }) => {
  await ready(page, '&t=0');
  const builds = await page.evaluate(() => window.__flatLive!.shellBuilds());
  expect(builds).toBe(1);
  const first = await shot(page);
  // lamps switch (phase changes every 6 s), rooms change temperature, the TV goes to standby, the washing machine starts
  for (const t of [6, 12, 18, 30, 0]) await setT(page, t);
  await setT(page, 12);
  const second = await shot(page);
  expect(Buffer.compare(first, second)).not.toBe(0);
  await expect(page.locator('[data-testid="live-badge"][data-item="tv-sejour"]')).toHaveText('standby');
  expect(await page.evaluate(() => window.__flatLive!.shellBuilds())).toBe(builds);
});

test('top view shows the room tint and labels too, and a click highlights what it hits', async ({ page }) => {
  await ready(page, '&view=top&t=3');
  await expect(page.getByTestId('live-room-label').first()).toBeVisible();
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => window.__flatLive!.highlighted().length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__flatLive!.shellBuilds())).toBe(1);
});
