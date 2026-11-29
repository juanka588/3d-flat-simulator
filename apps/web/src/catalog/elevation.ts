import { DEFAULT_CEILING_HEIGHT, itemCoalesceKey, itemDims, itemMountOf } from '@flat/scene';
import type { Item, Scene } from '@flat/scene';
import { useSceneStore } from '../state/sceneStore';
import { flashNotice } from './catalogStore';
import { itemName } from './format';
import { ceilingAt, fullGhostCheck } from './ghost';
import type { GhostPose, GhostVerdict } from './ghost';

/** Height steps (m) of PageUp / PageDown and of the panel buttons: 5 cm, Shift 1 cm, Alt / Option 25 cm. */
export const ELEVATION_STEP = { normal: 0.05, fine: 0.01, coarse: 0.25 } as const;

/** Step for the modifier keys held with a key press or a click. */
export const elevationStep = (mods: { shiftKey?: boolean; altKey?: boolean }): number => (mods.altKey ? ELEVATION_STEP.coarse : mods.shiftKey ? ELEVATION_STEP.fine : ELEVATION_STEP.normal);

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Whether an item has an elevation to edit: a wall or ceiling mount (a floor item stands on the floor). */
export const hasElevation = (item: Item): boolean => itemMountOf(item) !== 'floor';

/** Highest elevation of the item bottom: the ceiling of the room it is in, less its height (an open balcony: the usual ceiling). Never below 0. */
export function maxElevation(scene: Scene, item: Pick<Item, 'position'> & Parameters<typeof itemDims>[0]): number {
  const ceiling = ceilingAt(scene, item.position);
  return Math.max(0, round4((Number.isFinite(ceiling) ? ceiling : DEFAULT_CEILING_HEIGHT) - itemDims(item).h));
}

/** `value` clamped to the range 0 .. `max` (metres), at 0.1 mm. */
export const clampElevation = (value: number, max: number): number => round4(Math.max(0, Math.min(Math.max(0, max), value)));

/** The full ghost check of the item with its bottom at `elevation`. */
export function elevationVerdict(scene: Scene, item: Item, elevation: number): GhostVerdict {
  const pose: GhostPose = { position: item.position, rotation: item.rotation, elevation };
  return fullGhostCheck(scene, { id: item.id, dims: itemDims(item), mount: itemMountOf(item) }, pose, { assetId: item.assetId });
}

/**
 * Sets the elevation of `item` to `target` (clamped to 0 .. ceiling less its height), through the same full check as a
 * drag and `item.move`. Refused with the red message when blocked, nothing changes. `coalesce` merges a burst of
 * presses into one undo step (like the arrow nudges). Returns whether the item moved.
 */
export function applyElevation(scene: Scene, item: Item, target: number, opts: { coalesce: boolean } = { coalesce: true }): boolean {
  if (item.locked) {
    flashNotice(`${itemName(item)} is locked: unlock it to change it.`);
    return false;
  }
  const max = maxElevation(scene, item);
  const next = clampElevation(target, max);
  if (next === item.elevation) {
    if (target !== item.elevation) flashNotice(`${itemName(item)} is already at the ${target > item.elevation ? `top (${Math.round(max * 100)} cm, under the ceiling)` : 'bottom (0 cm)'}.`);
    return false;
  }
  const verdict = elevationVerdict(scene, item, next);
  if (!verdict.valid) {
    flashNotice(`Can't ${next > item.elevation ? 'raise' : 'lower'} ${itemName(item)}: ${verdict.message}`);
    return false;
  }
  const result = useSceneStore.getState().dispatch(
    { type: 'item.move', id: item.id, position: item.position, elevation: next },
    { ...(opts.coalesce ? { coalesceKey: itemCoalesceKey(item.id) } : {}), label: `${next > item.elevation ? 'Raise' : 'Lower'} ${itemName(item)}` },
  );
  if (!result.ok) {
    flashNotice(`Can't do that: ${result.errors[0]?.message ?? 'refused'}`);
    return false;
  }
  return true;
}
