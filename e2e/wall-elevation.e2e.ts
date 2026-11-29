/**
 * Height of wall-mounted items (a 35 cm cube on a wall, like an IKEA EKET): PageUp / PageDown and Shift+Up / Down on the
 * keyboard, the up / down buttons and the "Height above floor (cm)" field of the item properties, and the orange arrow handle
 * dragged in the orbit view. Every change is a checked `item.move`: clamped to the ceiling, refused with the red notice when it
 * would hit the radiator or another item, one undo step per burst, and ignored while typing in a field.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { orbitPose } from '../packages/scene/src/index';
import type { Scene } from '../packages/scene/src/index';
import { flat } from './helpers';
import { openConnected, startServer } from './server';
import type { RunningServer } from './server';

test.describe.configure({ timeout: 120_000 });

let server: RunningServer;
test.beforeAll(async () => {
  server = await startServer({ providers: 'mock' });
});
test.afterAll(async () => {
  await server?.stop();
});

const CUBE = {
  id: 'cube',
  assetId: 'param:kitchenWall',
  position: [7.6, 0.2],
  elevation: 1.4,
  rotation: 0,
  roomId: 'ch1',
  mount: 'wall',
  dims: { w: 0.35, d: 0.35, h: 0.35 },
  mesh: { kind: 'parametric', generator: 'kitchenWall', params: { w: 0.35, d: 0.35, h: 0.35, doors: 1 } },
};

const elevation = (page: Page) => flat(page, (f) => f.getScene().items.find((i) => i.id === 'cube')!.elevation);
const entries = (page: Page) => flat(page, (f) => f.history().entries.length);

/** Takes the focus off whatever field or button has it, so the item keys and Ctrl+Z reach the page. */
const leaveFocus = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/** Presses Undo until the cube is at `value` (button clicks within a burst may or may not merge into one entry). */
async function undoTo(page: Page, value: number): Promise<void> {
  for (let i = 0; i < 4 && Math.abs((await elevation(page)) - value) > 5e-4; i++) {
    const was = await elevation(page);
    await leaveFocus(page);
    await page.keyboard.press('Control+z');
    await expect.poll(() => elevation(page)).not.toBe(was); // one undo at a time: wait for it to show
  }
  expect(await elevation(page)).toBeCloseTo(value, 3);
}

async function placeCube(page: Page): Promise<void> {
  await openConnected(page, server);
  // the scene server keeps the flat between the specs of this file: start without a cube of an earlier one
  await flat(page, async (f) => {
    if (f.getScene().items.some((i) => i.id === 'cube')) await f.applyCommand({ type: 'item.remove', id: 'cube' });
  });
  const res = await page.evaluate((item) => window.__flat!.applyCommand({ type: 'item.place', item } as never), CUBE);
  expect(res.ok).toBe(true);
  await flat(page, (f) => f.select('cube'));
  await expect(page.getByTestId('elevation-control')).toBeVisible();
}

test('PageUp / PageDown and Shift+Up / Down raise and lower a wall item; one undo step per burst', async ({ page }) => {
  await placeCube(page);
  const h0 = await entries(page);
  await leaveFocus(page);
  await page.keyboard.press('PageUp');
  await expect.poll(() => elevation(page)).toBeCloseTo(1.45, 3);
  await page.keyboard.press('Shift+PageUp');
  await expect.poll(() => elevation(page)).toBeCloseTo(1.46, 3);
  await page.keyboard.press('Alt+PageUp');
  await expect.poll(() => elevation(page)).toBeCloseTo(1.71, 3);
  await page.keyboard.press('Shift+ArrowUp'); // a wall item: up 5 cm, not a nudge in the plan
  await expect.poll(() => elevation(page)).toBeCloseTo(1.76, 3);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('PageDown');
  await expect.poll(() => elevation(page)).toBeCloseTo(1.66, 3);
  expect(await flat(page, (f) => f.getScene().items.find((i) => i.id === 'cube')!.position)).toEqual([7.6, 0.2]);
  await expect(page.getByTestId('item-properties')).toContainText('wall at 1.66 m');
  // the whole burst is one history entry
  expect(await entries(page)).toBe(h0 + 1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => elevation(page)).toBeCloseTo(1.4, 3);
});

test('the buttons and the field change the height, clamp it, refuse blocked spots and undo', async ({ page }) => {
  await placeCube(page);
  const control = page.getByTestId('elevation-control');
  const field = control.getByTestId('elevation-field');
  await expect(field).toHaveValue('140');
  await expect(control.getByTestId('elevation-hint')).toContainText('PageUp/PageDown');

  const h0 = await entries(page);
  await control.getByTestId('elevation-up').click();
  await expect.poll(() => elevation(page)).toBeCloseTo(1.45, 3);
  await expect(field).toHaveValue('145');
  await control.getByTestId('elevation-up').click({ modifiers: ['Alt'] });
  await expect.poll(() => elevation(page)).toBeCloseTo(1.7, 3);
  await control.getByTestId('elevation-down').click({ modifiers: ['Shift'] });
  await expect.poll(() => elevation(page)).toBeCloseTo(1.69, 3);
  await undoTo(page, 1.4); // the clicks of a burst are one history entry, the others separate ones
  expect(await entries(page)).toBe(h0);

  // the field: a typed height, Enter commits, one entry
  await field.fill('180');
  await field.press('Enter');
  await expect.poll(() => elevation(page)).toBeCloseTo(1.8, 3);
  await expect.poll(() => entries(page)).toBe(h0 + 1);
  // above the ceiling: clamped to ceiling (2.5 m) minus the item height (35 cm)
  await field.fill('400');
  await field.press('Enter');
  await expect.poll(() => elevation(page)).toBeCloseTo(2.15, 3);
  await expect(field).toHaveValue('215');
  await expect(control.getByTestId('elevation-up')).toBeDisabled();
  // all the way down would sink it into the radiator under the window wall: refused, red notice, nothing changes
  const before = await entries(page);
  await field.fill('0');
  await field.press('Enter');
  await expect(page.getByTestId('placement-notice')).toContainText(/Can't lower/);
  expect(await elevation(page)).toBeCloseTo(2.15, 3);
  expect(await entries(page)).toBe(before);
  await expect(field).toHaveValue('215');

  // item keys leave the field alone: PageUp in the field does not move the item
  await field.focus();
  await page.keyboard.press('PageDown');
  await page.keyboard.press('Shift+ArrowDown');
  expect(await elevation(page)).toBeCloseTo(2.15, 3);

  // undo steps back through the typed heights
  await undoTo(page, 1.8);
  await undoTo(page, 1.4);
});

test('at the ceiling a key press says so; a locked item cannot be raised', async ({ page }) => {
  await placeCube(page);
  await page.getByTestId('elevation-field').fill('215');
  await page.getByTestId('elevation-field').press('Enter');
  await expect.poll(() => elevation(page)).toBeCloseTo(2.15, 3);
  await leaveFocus(page);
  await page.keyboard.press('PageUp');
  await expect(page.getByTestId('placement-notice')).toContainText(/already at the top/);
  expect(await elevation(page)).toBeCloseTo(2.15, 3);
  // the fixture's own wall units are locked: the panel has no height control and the key is refused
  await flat(page, (f) => f.select('kitchen-wall-est-1'));
  await expect(page.getByTestId('elevation-control')).toHaveCount(0);
  await leaveFocus(page);
  await page.keyboard.press('PageUp');
  await expect(page.getByTestId('placement-notice')).toContainText(/locked/);
  expect(await flat(page, (f) => f.getScene().items.find((i) => i.id === 'kitchen-wall-est-1')!.elevation)).toBeCloseTo(1.462, 3);
});

test('the orange arrow handle drags a wall item up and down in the orbit view (one undo step)', async ({ page }) => {
  await placeCube(page);
  const scene = (await flat(page, (f) => f.getScene())) as Scene;
  await page.evaluate((pose) => window.__flat!.setCamera(pose), orbitPose(scene, { roomId: 'ch1', azimuthDeg: 180, elevationDeg: 25, aspect: 1.6 }));
  await flat(page, (f) => f.whenRendered());
  const h0 = await entries(page);
  const at = (y: number) => page.evaluate((p) => window.__flat!.project(p), [7.6, y, 0.2] as [number, number, number]);
  const up = await at(1.4 + 0.35 + 0.25); // the up arrow, 25 cm above the top of the item
  await page.mouse.move(up.x, up.y);
  await page.mouse.down();
  expect((await flat(page, (f) => f.placement())).drag).toMatchObject({ kind: 'elevate' });
  const to = await at(1.4 + 0.35 + 0.25 + 0.2);
  await page.mouse.move(to.x, to.y, { steps: 8 });
  expect((await flat(page, (f) => f.placement())).drag).toMatchObject({ kind: 'elevate', itemId: 'cube' });
  await page.mouse.up();
  await expect.poll(() => elevation(page)).toBeGreaterThan(1.55);
  expect(await elevation(page)).toBeLessThan(1.65);
  await expect.poll(() => entries(page)).toBe(h0 + 1);
  await undoTo(page, 1.4);

  // the arrow below the item lowers it
  const down = await at(1.4 - 0.22);
  const lower = await at(1.4 - 0.22 - 0.2);
  await page.mouse.move(down.x, down.y);
  await page.mouse.down();
  await page.mouse.move(lower.x, lower.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => elevation(page)).toBeLessThan(1.3);
  expect(await elevation(page)).toBeGreaterThan(1.15);
});
