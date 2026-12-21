import { describe, expect, it } from 'vitest';
import { CameraPose, parseScene } from '@flat/scene';
import charme from '@flat/scene/fixtures/charme-3205.flat.json';
import { flyToPose, parseLightingAttribute, readScene, resolveLighting, selectDetail } from './embed';

const scene = (() => {
  const r = parseScene(charme);
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.scene;
})();

describe('readScene', () => {
  it('accepts an object and a JSON string, and says what is wrong otherwise', () => {
    expect(readScene(charme).ok).toBe(true);
    expect(readScene(JSON.stringify(charme)).ok).toBe(true);
    const bad = readScene('{ nope');
    expect(bad.ok).toBe(false);
    const wrong = readScene({ version: 1 });
    expect(wrong.ok === false && wrong.error).toMatch(/not a valid flat scene/);
  });
});

describe('resolveLighting', () => {
  it('maps the presets to the view lighting: lamps on in the evening and at night', () => {
    const day = resolveLighting(scene, 'day');
    const evening = resolveLighting(scene, 'evening');
    const night = resolveLighting(scene, 'night');
    expect(day.time).toBe('12:00');
    expect(Object.values(day.lamps).every((l) => l.on === false)).toBe(true);
    expect(evening.time).toBe('20:00');
    expect(scene.lights.every((l) => evening.lamps[l.id]?.on === true)).toBe(true);
    expect(night.sunEnabled).toBe(false);
    expect(scene.lights.every((l) => night.lamps[l.id]?.on === true)).toBe(true);
  });
  it('takes a date and lampsOn', () => {
    const l = resolveLighting(scene, { date: '2027-03-01', lampsOn: true });
    expect(l.date).toBe('2027-03-01');
    expect(l.time).toBe('20:00');
    expect(scene.lights.every((x) => l.lamps[x.id]?.on === true)).toBe(true);
    expect(resolveLighting(scene, { date: '2027-03-01', time: '09:30' }).time).toBe('09:30');
    expect(resolveLighting(scene, { date: 'garbage' }).date).toBe('2026-06-21');
  });
  it('reads the attribute', () => {
    expect(parseLightingAttribute('evening')).toBe('evening');
    expect(parseLightingAttribute(' {"lampsOn":true} ')).toEqual({ lampsOn: true });
    expect(parseLightingAttribute('dusk')).toBeUndefined();
    expect(parseLightingAttribute('{bad')).toBeUndefined();
    expect(parseLightingAttribute(null)).toBeUndefined();
  });
});

describe('selectDetail', () => {
  it('maps a floor click to room or zone', () => {
    expect(selectDetail(null)).toBeNull();
    expect(selectDetail({ kind: 'floor', entityId: 'sejour' })).toEqual({ kind: 'room', id: 'sejour', roomId: 'sejour' });
    expect(selectDetail({ kind: 'floor', entityId: 'sejour', zoneId: 'cuisine' })).toEqual({ kind: 'zone', id: 'zone:sejour/cuisine', roomId: 'sejour', zoneId: 'cuisine' });
    expect(selectDetail({ kind: 'item', entityId: 'tv-sejour' })).toEqual({ kind: 'item', id: 'tv-sejour' });
  });
});

describe('flyToPose', () => {
  it('frames rooms, items, lights and openings in every view with a valid pose', () => {
    const ids = [scene.rooms[0]!.id, 'tv-sejour', scene.lights[0]!.id, scene.openings[0]!.id, scene.walls[0]!.id];
    for (const id of ids) {
      for (const mode of ['orbit', 'top'] as const) {
        const pose = flyToPose(scene, id, mode);
        expect(pose, `${id} ${mode}`).not.toBeNull();
        expect(CameraPose.safeParse(pose).success, `${id} ${mode}`).toBe(true);
        expect(pose!.mode).toBe(mode);
      }
    }
    expect(flyToPose(scene, 'tv-sejour', 'walk')?.mode).toBe('walk');
  });
  it('returns null for an unknown id and differs per target', () => {
    expect(flyToPose(scene, 'nope', 'orbit')).toBeNull();
    const a = flyToPose(scene, 'tv-sejour', 'orbit');
    const b = flyToPose(scene, scene.rooms[0]!.id, 'orbit');
    expect(a).not.toEqual(b);
  });
});
