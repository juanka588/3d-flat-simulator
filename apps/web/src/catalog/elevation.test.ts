import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Item } from '@flat/scene';
import { useSceneStore } from '../state/sceneStore';
import { useCatalogStore } from './catalogStore';
import { applyElevation, clampElevation, elevationStep, hasElevation, maxElevation } from './elevation';
import { keyVerdict, poseAfterKey } from './key-check';
import { commandForKey, elevatedBy, itemKeyAction, itemKeyActionFor } from './place';

const charme = readFileSync(new URL('../../../../packages/scene/fixtures/charme-3205.flat.json', import.meta.url), 'utf8');
const key = (k: string, mods: { shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {}) =>
  itemKeyAction({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });

/** A 35 cm EKET-like cube on the north wall of Chambre 1 (ceiling 2.5 m). */
const cube = (x: number, elevation: number, y = 0.2): Record<string, unknown> => ({
  id: 'cube',
  assetId: 'param:kitchenWall',
  position: [x, y],
  elevation,
  rotation: 0,
  roomId: 'ch1',
  mount: 'wall',
  dims: { w: 0.35, d: 0.35, h: 0.35 },
  mesh: { kind: 'parametric', generator: 'kitchenWall', params: { w: 0.35, d: 0.35, h: 0.35, doors: 1 } },
});
const find = (): Item => useSceneStore.getState().scene!.items.find((i) => i.id === 'cube')!;
const entries = () => useSceneStore.getState().history.past.length;

beforeEach(() => {
  const store = useSceneStore.getState();
  store.loadText(charme, 'charme');
  const r = store.dispatch({ type: 'item.place', item: cube(7.6, 1.4) } as never, { label: 'Place cube' });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  useCatalogStore.getState().setNotice(null);
});

describe('PageUp / PageDown key mapping', () => {
  it('raises and lowers 5 cm, Shift 1 cm, Alt 25 cm', () => {
    expect(key('PageUp')).toEqual({ kind: 'elevate', delta: 0.05 });
    expect(key('PageDown')).toEqual({ kind: 'elevate', delta: -0.05 });
    expect(key('PageUp', { shiftKey: true })).toEqual({ kind: 'elevate', delta: 0.01 });
    expect(key('PageDown', { altKey: true })).toEqual({ kind: 'elevate', delta: -0.25 });
  });
  it('ignores Ctrl / Cmd combinations and keeps Alt off the other keys', () => {
    expect(key('PageUp', { ctrlKey: true })).toBeNull();
    expect(key('PageDown', { metaKey: true })).toBeNull();
    expect(key('ArrowUp', { altKey: true })).toBeNull();
    expect(elevationStep({})).toBe(0.05);
    expect(elevationStep({ shiftKey: true })).toBe(0.01);
    expect(elevationStep({ altKey: true })).toBe(0.25);
  });
});

describe('Shift + ArrowUp / ArrowDown on a wall item', () => {
  const ev = (k: string, mods: { shiftKey?: boolean; altKey?: boolean } = {}) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });
  it('raise and lower 5 cm instead of nudging in the plan', () => {
    expect(itemKeyActionFor(ev('ArrowUp', { shiftKey: true }), { mount: 'wall' })).toEqual({ kind: 'elevate', delta: 0.05 });
    expect(itemKeyActionFor(ev('ArrowDown', { shiftKey: true }), { mount: 'wall' })).toEqual({ kind: 'elevate', delta: -0.05 });
  });
  it('leave the plan nudges of floor and ceiling items, and the plain arrows of wall items, alone', () => {
    expect(itemKeyActionFor(ev('ArrowDown', { shiftKey: true }), { mount: 'floor' })).toEqual({ kind: 'nudge', dx: 0, dy: 0.05 });
    expect(itemKeyActionFor(ev('ArrowUp', { shiftKey: true }), { mount: 'ceiling' })).toEqual({ kind: 'nudge', dx: 0, dy: -0.05 });
    expect(itemKeyActionFor(ev('ArrowUp'), { mount: 'wall' })).toEqual({ kind: 'nudge', dx: 0, dy: -0.01 });
    expect(itemKeyActionFor(ev('ArrowLeft', { shiftKey: true }), { mount: 'wall' })).toEqual({ kind: 'nudge', dx: -0.05, dy: 0 });
  });
  it('keep the walker moving in the walk view; PageUp / PageDown still act on any mount', () => {
    expect(itemKeyActionFor(ev('ArrowUp', { shiftKey: true }), { mount: 'wall' }, { walk: true })).toMatchObject({ kind: 'nudge' });
    expect(itemKeyActionFor(ev('PageUp'), { mount: 'wall' }, { walk: true })).toEqual({ kind: 'elevate', delta: 0.05 });
    expect(itemKeyActionFor(ev('PageDown', { altKey: true }), { mount: 'ceiling' })).toEqual({ kind: 'elevate', delta: -0.25 });
  });
});

describe('elevation clamping', () => {
  it('clamps to 0 and ceiling minus height', () => {
    expect(elevatedBy(1.4, 0.05, 2.15)).toBe(1.45);
    expect(elevatedBy(2.14, 0.05, 2.15)).toBe(2.15);
    expect(elevatedBy(0.02, -0.05, 2.15)).toBe(0);
    expect(elevatedBy(1, 0.1, Infinity)).toBe(1.1);
    expect(clampElevation(9, 2.15)).toBe(2.15);
    expect(clampElevation(-1, 2.15)).toBe(0);
    expect(clampElevation(1, -3)).toBe(0);
  });
  it('knows the room ceiling and the item height', () => {
    const scene = useSceneStore.getState().scene!;
    expect(maxElevation(scene, find())).toBeCloseTo(2.15, 3);
    expect(hasElevation(find())).toBe(true);
    expect(hasElevation(scene.items.find((i) => i.id === 'placard-ch1')!)).toBe(false);
  });
  it('builds the clamped item.move for a key, none when nothing changes', () => {
    const item = find();
    expect(commandForKey(item, { kind: 'elevate', delta: 0.05 }, 2.15)).toEqual({ cmd: { type: 'item.move', id: 'cube', position: [7.6, 0.2], elevation: 1.45 }, coalesce: true });
    expect(commandForKey({ ...item, elevation: 2.15 }, { kind: 'elevate', delta: 0.25 }, 2.15)).toBeNull();
    expect(commandForKey({ ...item, elevation: 0 }, { kind: 'elevate', delta: -0.05 }, 2.15)).toBeNull();
  });
});

describe('validation of an elevation change', () => {
  it('the pose after a key keeps the plan position and rotation', () => {
    expect(poseAfterKey(find(), { kind: 'elevate', delta: 0.25 }, 2.15)).toEqual({ position: [7.6, 0.2], rotation: 0, elevation: 1.65 });
  });
  it('accepts a raise in free wall space', () => {
    const scene = useSceneStore.getState().scene!;
    expect(keyVerdict(scene, find(), { kind: 'elevate', delta: 0.05 })!.message).toBeUndefined();
  });
  it('applies it as one undo step per burst and undoes back', () => {
    const before = entries();
    for (let i = 0; i < 3; i++) expect(applyElevation(useSceneStore.getState().scene!, find(), find().elevation + 0.05)).toBe(true);
    expect(find().elevation).toBeCloseTo(1.55, 4);
    expect(entries()).toBe(before + 1);
    useSceneStore.getState().undo();
    expect(find().elevation).toBeCloseTo(1.4, 4);
  });
  it('clamps at the ceiling, never above, and says so', () => {
    expect(applyElevation(useSceneStore.getState().scene!, find(), 9, { coalesce: false })).toBe(true);
    expect(find().elevation).toBeCloseTo(2.15, 3);
    expect(applyElevation(useSceneStore.getState().scene!, find(), find().elevation + 0.05)).toBe(false);
    expect(useCatalogStore.getState().notice).toMatch(/already at the top/);
    // all the way down the cube would sit in the radiator under it: refused by the same check, nothing changes
    expect(applyElevation(useSceneStore.getState().scene!, find(), -4, { coalesce: false })).toBe(false);
    expect(useCatalogStore.getState().notice).toMatch(/^Can't lower .*overlaps/);
    expect(find().elevation).toBeCloseTo(2.15, 3);
  });
  it('refuses a locked item', () => {
    const scene = useSceneStore.getState().scene!;
    expect(applyElevation(scene, { ...find(), locked: true }, 1.5)).toBe(false);
    expect(find().elevation).toBe(1.4);
    expect(useCatalogStore.getState().notice).toMatch(/locked/);
  });
  it('refuses a raise that collides with another wall item, with the message, and changes nothing', () => {
    const store = useSceneStore.getState();
    const r = store.dispatch({ type: 'item.place', item: { ...cube(7.6, 1.9), id: 'above' } } as never, { label: 'Place above' });
    expect(r.ok).toBe(true);
    const before = entries();
    expect(applyElevation(useSceneStore.getState().scene!, find(), 1.7, { coalesce: false })).toBe(false);
    expect(find().elevation).toBe(1.4);
    expect(entries()).toBe(before);
    expect(useCatalogStore.getState().notice).toMatch(/^Can't raise/);
  });
});
