import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import charmeJson from '../../fixtures/charme-3205.flat.json';
import { lightLumens } from '../lighting/lamps';
import { Scene } from '../schema';
import * as live from './index';
import { Bindings, LiveState, applyLiveState, liveLampOverrides, validateBindings, validateLiveState } from './index';

const scene = Scene.parse(charmeJson);
const light = scene.lights[0]!;

describe('@flat/scene/live exports', () => {
  it('exposes the same runtime names', () => {
    expect(Object.keys(live).sort()).toMatchSnapshot();
  });
});

describe('schemas', () => {
  it('accepts a full state and rejects out-of-range values and unknown keys', () => {
    expect(LiveState.safeParse({ lights: { a: { on: true, brightness: 0.4, kelvin: 2700, rgb: [255, 0, 0] } }, rooms: { r: { temperature: 21, alerts: ['x'] } }, items: { i: { badge: 'ON', tone: 'warn' } }, openings: { o: { open: 0.5 } } }).success).toBe(true);
    expect(LiveState.safeParse({ lights: { a: { on: true, brightness: 1.5 } } }).success).toBe(false);
    expect(LiveState.safeParse({ lights: { a: { on: true, extra: 1 } } }).success).toBe(false);
    expect(LiveState.safeParse({ items: { i: { tone: 'loud' } } }).success).toBe(false);
  });
  it('parses a bindings file', () => {
    expect(Bindings.safeParse({ version: 1, links: [{ source: 'light.example_ceiling', target: { kind: 'light', id: 'l-sejour' }, role: 'switch' }] }).success).toBe(true);
    expect(Bindings.safeParse({ version: 2, links: [] }).success).toBe(false);
  });
});

describe('validateBindings', () => {
  const link = (kind: string, id: string, role: string, source = 's') => ({ source, target: { kind, id }, role });
  it('is clean for valid links', () => {
    const b = Bindings.parse({ version: 1, links: [link('light', 'l-sejour', 'switch'), link('room', 'sejour', 'temperature'), link('item', 'tv-sejour', 'state'), link('opening', 'door-entry', 'contact')] });
    expect(validateBindings(scene, b)).toEqual([]);
  });
  it('lets a room target carry a floor zone, checked against the room', () => {
    const ok = Bindings.parse({ version: 1, links: [{ source: 'a', target: { kind: 'room', id: 'sejour' }, role: 'temperature' }, { source: 'b', target: { kind: 'room', id: 'sejour', zone: 'cuisine' }, role: 'temperature' }] });
    expect(validateBindings(scene, ok)).toEqual([]); // the room and its zone are different slots
    const bad = Bindings.parse({ version: 1, links: [{ source: 'a', target: { kind: 'room', id: 'sejour', zone: 'nope' }, role: 'temperature' }, { source: 'b', target: { kind: 'light', id: 'l-sejour', zone: 'cuisine' }, role: 'switch' }, { source: 'c', target: { kind: 'room', id: 'sejour', zone: 'cuisine' }, role: 'humidity' }, { source: 'd', target: { kind: 'room', id: 'sejour', zone: 'cuisine' }, role: 'humidity' }] });
    expect(validateBindings(scene, bad).map((i) => [i.code, i.path])).toEqual([
      ['unknown-id', 'links[0].target.zone'],
      ['bad-target', 'links[1].target.zone'],
      ['duplicate', 'links[3]'],
    ]);
  });
  it('reports unknown ids, role mismatches and duplicates', () => {
    const b = Bindings.parse({ version: 1, links: [link('light', 'nope', 'switch'), link('light', 'l-sejour', 'temperature'), link('light', 'l-ch1', 'switch', 'a'), link('light', 'l-ch1', 'switch', 'b')] });
    expect(validateBindings(scene, b).map((i) => [i.code, i.path])).toEqual([
      ['unknown-id', 'links[0].target.id'],
      ['role-mismatch', 'links[1].role'],
      ['duplicate', 'links[3]'],
    ]);
  });
});

describe('validateLiveState', () => {
  it('reports ids the scene does not have', () => {
    const issues = validateLiveState(scene, { lights: { 'l-sejour': { on: true }, ghost: { on: true } }, rooms: { sejour: {}, nowhere: {} } });
    expect(issues.map((i) => i.path)).toEqual(['lights.ghost', 'rooms.nowhere']);
  });
});

describe('zones in the live state', () => {
  it('validates and filters zone ids', () => {
    const state = LiveState.parse({ rooms: { sejour: { temperature: 20, zones: { cuisine: { temperature: 25 }, nope: { temperature: 1 } } } } });
    expect(validateLiveState(scene, state).map((i) => i.path)).toEqual(['rooms.sejour.zones.nope']);
    const { overlay } = applyLiveState(scene, state);
    expect(overlay.rooms.sejour).toEqual({ temperature: 20, zones: { cuisine: { temperature: 25 } } });
    expect(LiveState.safeParse({ rooms: { sejour: { zones: { cuisine: { zones: {} } } } } }).success).toBe(false);
  });
});

describe('applyLiveState', () => {
  it('returns the same Scene object when no light changes', () => {
    const out = applyLiveState(scene, { rooms: { sejour: { temperature: 20 } }, items: { 'tv-sejour': { badge: 'ON' } } });
    expect(out.scene).toBe(scene);
    expect(out.overlay.rooms.sejour).toEqual({ temperature: 20 });
  });
  it('shares everything but the lights and leaves the input untouched', () => {
    const before = JSON.stringify(scene);
    const out = applyLiveState(scene, { lights: { [light.id]: { on: false, kelvin: 4000 } } });
    expect(out.scene).not.toBe(scene);
    expect(out.scene.walls).toBe(scene.walls);
    expect(out.scene.rooms).toBe(scene.rooms);
    expect(out.scene.items).toBe(scene.items);
    expect(out.scene.lights[0]).toMatchObject({ on: false, kelvin: 4000 });
    expect(out.scene.lights[1]).toBe(scene.lights[1]);
    expect(JSON.stringify(scene)).toBe(before);
    expect(out.scene.version).toBe(scene.version);
  });
  it('scales lumens by brightness, also for a grid, and the result still parses', () => {
    const out = applyLiveState(scene, { lights: { [light.id]: { on: true, brightness: 0.25 } } });
    expect(lightLumens(out.scene.lights[0]!)).toBeCloseTo(lightLumens(light) * 0.25);
    expect(Scene.safeParse(out.scene).success).toBe(true);
    const grid = { ...scene, lights: [{ id: 'g', type: 'grid', position: [1, 1], elevation: 2.5, kelvin: 2700, on: true, rows: 2, cols: 3, width: 1, depth: 1, lumensEach: 400, angle: 100 }] } as unknown as Scene;
    const g = applyLiveState(grid, { lights: { g: { on: true, brightness: 0.5 } } });
    expect(lightLumens(g.scene.lights[0]!)).toBeCloseTo(1200);
  });
  it('skips unknown ids and maps boolean openings to 0/1', () => {
    const out = applyLiveState(scene, { lights: { ghost: { on: true } }, openings: { 'door-entry': { open: true }, 'door-wc': { open: 0.3 }, ghost: { open: true } }, rooms: { ghost: {} } });
    expect(out.scene).toBe(scene);
    expect(out.overlay.openings).toEqual({ 'door-entry': 1, 'door-wc': 0.3 });
    expect(out.overlay.rooms).toEqual({});
  });
  it('liveLampOverrides agree with the derived scene', () => {
    const state = { lights: { [light.id]: { on: true, brightness: 0.5, kelvin: 3000 } } };
    const o = liveLampOverrides(scene, state)[light.id]!;
    expect(o).toEqual({ on: true, kelvin: 3000, lumens: lightLumens(light) * 0.5 });
  });
  it('property: brightness never makes a light brighter than its scene value, and the scene stays valid', () => {
    const ids = scene.lights.map((l) => l.id);
    fc.assert(
      fc.property(
        fc.dictionary(fc.constantFrom(...ids, 'ghost'), fc.record({ on: fc.boolean(), brightness: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: undefined }), kelvin: fc.option(fc.integer({ min: 1000, max: 12000 }), { nil: undefined }) }, { requiredKeys: ['on'] })),
        (lights) => {
          const state = LiveState.parse({ lights });
          const out = applyLiveState(scene, state);
          out.scene.lights.forEach((l, i) => expect(lightLumens(l)).toBeLessThanOrEqual(lightLumens(scene.lights[i]!) + 1e-9));
          expect(Scene.safeParse(out.scene).success).toBe(true);
        },
      ),
      { numRuns: 40 },
    );
  });
});
