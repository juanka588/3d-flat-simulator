/**
 * Top-view measures: the name and area of every room, and dimension lines for the window, door or item under the pointer (its
 * width, the distance to the wall faces around it, the room depth in front of a window) or selected. On by default in the app
 * (the "Measures" toolbar button, remembered), off in `?test` pages, never in a canvas capture (the labels are DOM).
 * Screenshots go to the test output folder.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { flat, rendered } from './helpers';

test.describe.configure({ timeout: 120_000 });

const KEY = 'flat.showMeasures';
const roomLabels = (page: Page) => page.getByTestId('plan-room-label');
const dimLabels = (page: Page) => page.getByTestId('plan-dim-label');
const info = (page: Page) => page.getByTestId('plan-dim-info');

async function openTop(page: Page, url = '/') {
  await page.goto(url);
  await page.evaluate(() => window.__flat!.ready);
  await rendered(page);
  await flat(page, (f) => f.setView({ mode: 'top' }));
  await rendered(page);
}

/** Screen point of the plan point `[x, y]` (drawn at wall-top height, where the overlay sits). */
const screenOf = (page: Page, p: [number, number]) => page.evaluate((q) => window.__flat!.project([q[0], 2.7, q[1]]), p);

/** Plan point at the middle of the first window whose middle shows on the canvas, clear of the side panels. */
async function windowCentre(page: Page): Promise<{ id: string; at: [number, number] }> {
  const candidates = await flat(page, (f) =>
    f
      .getScene()
      .openings.filter((o) => o.type === 'window')
      .map((o) => {
        const w = f.getScene().walls.find((x) => x.id === o.wallId)!;
        const len = Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]);
        const at: [number, number] = [w.start[0] + ((w.end[0] - w.start[0]) * o.offset) / len, w.start[1] + ((w.end[1] - w.start[1]) * o.offset) / len];
        return { id: o.id, at };
      }),
  );
  const box = (await page.locator('canvas').boundingBox())!;
  for (const c of candidates) {
    const s = await screenOf(page, c.at);
    if (s.x > box.x + 40 && s.x < box.x + box.width - 300 && s.y > box.y + 40 && s.y < box.y + box.height - 40) return c;
  }
  throw new Error('no window on screen');
}

test('the top view labels every room with its area; hovering a window shows its width, the gaps to the walls and the room depth', async ({ page }) => {
  await openTop(page);
  const scene = await flat(page, (f) => f.getScene());
  await expect(roomLabels(page)).toHaveCount(scene.rooms.length);
  await expect(roomLabels(page).first()).toContainText('m²');
  await expect(page.getByTestId('show-measures')).toHaveAttribute('aria-pressed', 'true');
  // the labels let the pointer through to the plan
  expect(await roomLabels(page).first().evaluate((el) => getComputedStyle(el.parentElement!).pointerEvents)).toBe('none');

  const win = await windowCentre(page);
  const s = await screenOf(page, win.at);
  await page.mouse.move(s.x, s.y);
  await expect(info(page)).toContainText('Window');
  await expect(info(page)).toHaveAttribute('data-target', win.id);
  await expect(page.locator('[data-testid="plan-dim-label"][data-kind="size"]').first()).toContainText(' m');
  expect(await page.locator('[data-testid="plan-dim-label"][data-kind="gap"]').count()).toBeGreaterThanOrEqual(1);
  expect(await page.locator('[data-testid="plan-dim-label"][data-kind="depth"]').count()).toBeGreaterThanOrEqual(1);
  expect(await flat(page, (f) => f.stats().meshes)).toContain('plan-measure-lines');
  await page.screenshot({ path: test.info().outputPath('top-window-hover.png') });

  // off the window: the dimensions go, the room labels stay
  await page.mouse.move(5, 5);
  await expect(info(page)).toHaveCount(0);
  await expect(roomLabels(page)).toHaveCount(scene.rooms.length);
});

test('a hovered or selected item is measured to the walls around it', async ({ page }) => {
  await openTop(page);
  const item = await flat(page, (f) => {
    const sc = f.getScene();
    // a floor item of a decent size, so the pointer can land on it
    const it = sc.items.find((i) => (i.dims?.w ?? 0) > 0.6 && (i.dims?.d ?? 0) > 0.4 && i.elevation === 0);
    return it ? { id: it.id, at: it.position } : null;
  });
  test.skip(!item, 'no floor item in the default flat');
  expect(await flat(page, (f) => f.select(null))).toBe(true);
  const s = await screenOf(page, item!.at);
  await page.mouse.move(s.x, s.y);
  await expect(info(page)).toHaveAttribute('data-target', item!.id);
  expect(await dimLabels(page).count()).toBeGreaterThanOrEqual(1);
  await page.screenshot({ path: test.info().outputPath('top-item-hover.png') });

  // pointer away, the item selected: its measures stay up
  await page.mouse.move(5, 5);
  await expect(info(page)).toHaveCount(0);
  await page.evaluate((id) => window.__flat!.select(id), item!.id);
  await rendered(page);
  await expect(info(page)).toHaveAttribute('data-target', item!.id);
});

test('the "Measures" button switches them off and on, remembered across reloads; a ?test page never shows them', async ({ page }) => {
  await openTop(page);
  const button = page.getByTestId('show-measures');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(roomLabels(page)).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('0');
  await page.reload();
  await page.evaluate(() => window.__flat!.ready);
  await flat(page, (f) => f.setView({ mode: 'top' }));
  await expect(page.getByTestId('show-measures')).toHaveAttribute('aria-pressed', 'false');
  await expect(roomLabels(page)).toHaveCount(0);
  await page.getByTestId('show-measures').click();
  await expect(roomLabels(page).first()).toBeVisible();

  // the render path for the assistant: off whatever the saved preference, and switching it on never writes the preference
  await page.evaluate((k) => localStorage.setItem(k, '1'), KEY);
  await openTop(page, '/?test&w=900&h=600&dpr=1');
  await expect(roomLabels(page)).toHaveCount(0);
  await flat(page, (f) => f.setComfort({ showMeasures: true }));
  await expect(roomLabels(page).first()).toBeVisible();
  await flat(page, (f) => f.setComfort({ showMeasures: false }));
  await expect(roomLabels(page)).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('1');
});

test('the top view lists the wall and ceiling areas to paint, per room on demand, and hides them with the measures', async ({ page }) => {
  await openTop(page);
  const card = page.getByTestId('paint-summary');
  await expect(card).toBeVisible();
  const value = async (id: string) => Number((await page.getByTestId(id).textContent())!.replace(' m²', ''));
  const walls = await value('paint-walls');
  const ceilings = await value('paint-ceilings');
  expect(walls).toBeGreaterThan(0);
  expect(ceilings).toBeGreaterThan(0);
  expect(await value('paint-total')).toBeCloseTo(walls + ceilings, 1);
  await card.getByText('Per room').click();
  const scene = await flat(page, (f) => f.getScene());
  await expect(card.locator('tbody tr')).toHaveCount(scene.rooms.filter((r) => r.type !== 'balcony').length);
  await card.screenshot({ path: test.info().outputPath('paint-summary.png') });
  await page.getByTestId('show-measures').click();
  await expect(card).toHaveCount(0);
});
