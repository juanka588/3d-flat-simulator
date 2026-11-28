/**
 * Plan check: the Charme flat with its two original plan incoherences (the 11.5 cm slot beside the Chambre 2 placard, the TE
 * cupboard inside the SDB with butt joints) shows warnings with proposed fixes; hovering one flags its walls in red; "Apply fix"
 * runs the repair as one undoable batch; "Apply all safe fixes" clears the joint advisories. The scene is asserted through
 * `window.__flat.getScene()`, never through pixels.
 *
 * Screenshot (always written): e2e-plan-check.png.
 */
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Scene } from '../packages/scene/src/index';
import { charmeFlat, loadScene, openApp, rendered } from './helpers';

const getScene = (page: Page): Promise<Scene> => page.evaluate(() => window.__flat!.getScene());

interface Raw {
  walls: { id: string; start: [number, number]; end: [number, number] }[];
  rooms: { id: string; polygon: [number, number][] }[];
  items: { id: string }[];
}

/** Charme as it was before the two hand fixes. */
function brokenCharme(): unknown {
  const s = structuredClone(charmeFlat) as unknown as Raw;
  s.items = s.items.filter((i) => i.id !== 'placard-ch2');
  const wall = (id: string) => s.walls.find((w) => w.id === id)!;
  s.walls = s.walls.filter((w) => w.id !== 'w-placard-ch2-west'); // the solid filler west of the wardrobe came with the fix
  (s as unknown as { electrical?: unknown[] }).electrical = []; // the moved walls would carry the surveyed sockets off their faces
  wall('w-ch2-south-west').end = [4.485, 4.6]; // the 11.5 cm slot to w-sejour-entree
  wall('w-sejour-entree').start = [4.635, 4.635];
  wall('w-te-west').start = [6.336, 6.1];
  wall('w-te-south').end = [6.967, 6.367];
  s.rooms.find((r) => r.id === 'entree')!.polygon = [[4.433, 4.025], [5.843, 4.025], [5.843, 4.635], [8.68, 4.635], [8.68, 6.03], [4.67, 6.03], [4.67, 4.635], [4.433, 4.635]];
  s.rooms.find((r) => r.id === 'sdb')!.polygon = [[4.67, 6.1], [6.967, 6.1], [6.967, 7.68], [6.618, 7.68], [6.618, 8.28], [3.979, 8.28], [3.979, 6.58], [4.67, 6.58]];
  return s;
}

test.describe('plan check (desktop)', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop layout');

  test('warnings with fixes, red highlight on hover, one undo step per fix', async ({ page }) => {
    test.slow();
    await openApp(page);
    expect(await loadScene(page, brokenCharme())).toBe(true);
    await rendered(page);

    const panel = page.getByTestId('warnings');
    const gap = panel.locator('li[data-code="wall-gap"]');
    const recess = panel.locator('li[data-code="room-includes-foreign-recess"]');
    await expect(gap).toHaveCount(1);
    await expect(recess).toHaveCount(1);
    await expect(page.getByTestId('plan-badge')).toBeVisible();
    await expect(gap).toContainText('11.5 cm');
    await expect(gap.getByTestId('plan-fix')).toBeVisible();

    // Hovering a warning flags its walls in red in the view.
    await gap.hover();
    await rendered(page);
    expect((await page.evaluate(() => window.__flat!.stats().meshes)).filter((n) => n === 'plan-highlight').length).toBeGreaterThan(0);
    // The recess finding flags the two rooms involved, which shows well from above.
    await page.evaluate(() => window.__flat!.setView({ mode: 'top' }));
    await recess.hover();
    await rendered(page);
    await page.screenshot({ path: test.info().outputPath('e2e-plan-check.png') });
    await page.mouse.move(900, 600);
    await rendered(page);
    expect((await page.evaluate(() => window.__flat!.stats().meshes)).filter((n) => n === 'plan-highlight')).toEqual([]);

    // Apply the gap fix: both walls meet at the corner, the warning is gone, undo brings the slot back.
    const before = await getScene(page);
    await gap.getByTestId('plan-fix').click();
    await expect(gap).toHaveCount(0);
    const after = await getScene(page);
    expect(after.walls.find((w) => w.id === 'w-ch2-south-west')!.end).toEqual([4.635, 4.6]);
    expect(after.walls.find((w) => w.id === 'w-sejour-entree')!.start).toEqual([4.635, 4.6]);
    // One undo step for the whole repair of two walls.
    expect((await page.evaluate(() => window.__flat!.history())).entries).toHaveLength(1);
    expect((await page.evaluate(() => window.__flat!.undo())).ok).toBe(true);
    await expect(gap).toHaveCount(1);
    expect(await getScene(page)).toEqual(before);

    // The recess moves from the SDB to the Entrée in one step.
    await recess.getByTestId('plan-fix').click();
    await expect(recess).toHaveCount(0);
    const moved = await getScene(page);
    const fixture = (id: string) => (charmeFlat as unknown as Raw).rooms.find((r) => r.id === id)!.polygon;
    expect(moved.rooms.find((r) => r.id === 'sdb')!.polygon).toEqual(fixture('sdb')); // exactly the surveyed outlines
    expect(moved.rooms.find((r) => r.id === 'entree')!.polygon).toEqual(fixture('entree'));

    // All safe fixes together: the joint advisories go; with no placard and no filler the wardrobe pocket stays open.
    const all = page.getByTestId('plan-fix-all');
    await expect(all).toBeVisible();
    await all.click();
    await expect(page.getByTestId('plan-advisories')).toHaveCount(0);
    await expect(all).toHaveCount(0);
    // The slot is not a safe fix here: with no placard and no filler nothing lies behind the stub, so it reads as exterior
    // (structural) and a 15 cm move needs a click of its own.
    const slot = panel.locator('li[data-code="wall-gap"]');
    await expect(slot).toHaveCount(1);
    await slot.getByTestId('plan-fix').click();
    await expect(panel.locator('li[data-code="wall-gap"]')).toHaveCount(0);
    await expect(panel.locator('li')).toHaveCount(3);
    await expect(panel.locator('li[data-code="room-edge-unwalled"]')).toHaveCount(2);
    await expect(panel.locator('li[data-code="opening-near-junction"]')).toHaveCount(1); // door-ch1 against the placard side wall (its jamb)
  });

  test('the Charme fixture lists only its documented warning (badge 1: door-ch1 at the placard jamb) and the joint advisories apart', async ({ page }) => {
    await openApp(page);
    expect(await loadScene(page, charmeFlat)).toBe(true);
    await expect(page.getByTestId('warnings').locator(':scope > ul > li')).toHaveCount(1);
    await expect(page.getByTestId('plan-badge')).toContainText('1');
    expect(await page.getByTestId('plan-advisories').locator('li').count()).toBeGreaterThan(0);
  });
});
