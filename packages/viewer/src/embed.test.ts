import { describe, expect, it } from 'vitest';
import { CameraPose, frontOf, parseScene } from '@flat/scene';
import charme from '@flat/scene/fixtures/charme-3205.flat.json';
import { flyToPose, isLiveLighting, localDateTime, msToNextMinute, parseLightingAttribute, rayExit, readContext, readScene, readSite, resolveLighting, sameLightingBase, selectDetail } from './embed';
import context from '@flat/scene/fixtures/charme-3205.context.json';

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

describe('flyToPose orbit framing inside the room', () => {
  const eye = (p: { target: [number, number, number]; azimuthDeg: number; elevationDeg: number; distance: number }) => {
    const az = (p.azimuthDeg * Math.PI) / 180;
    const el = (p.elevationDeg * Math.PI) / 180;
    return [p.target[0] + p.distance * Math.sin(az) * Math.cos(el), p.target[1] + p.distance * Math.sin(el), p.target[2] - p.distance * Math.cos(az) * Math.cos(el)] as const;
  };
  const inside = (poly: readonly (readonly [number, number])[], x: number, y: number) => {
    let r = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]!;
      const [xj, yj] = poly[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r;
    }
    return r;
  };

  it('rayExit finds the first edge along a direction', () => {
    const sq: [number, number][] = [[0, 0], [4, 0], [4, 3], [0, 3]];
    expect(rayExit(sq, [1, 1], [1, 0])).toBeCloseTo(3);
    expect(rayExit(sq, [1, 1], [0, -1])).toBeCloseTo(1);
    expect(rayExit(sq, [1, 1], [-1, 0])).toBeCloseTo(1);
  });

  it('puts the camera inside the item room, in front of the item, for every floor item that has a room', () => {
    let checked = 0;
    for (const item of scene.items) {
      const roomId = item.roomId;
      const room = scene.rooms.find((r) => r.id === roomId);
      if (!room) continue;
      const pose = flyToPose(scene, item.id, 'orbit', 1.6);
      if (!pose || pose.mode !== 'orbit') continue;
      const [ex, ey, ez] = eye(pose);
      // Reachable sides only: items that face a wall within the gap fall back to the room side.
      expect(ey, item.id).toBeGreaterThan(0);
      const front = frontOf(item.rotation);
      const clear = rayExit(room.polygon, item.position, front);
      if (clear > 2.2) {
        expect(inside(room.polygon, ex, ez), `${item.id} camera in ${room.id}`).toBe(true);
        const toCam = [ex - item.position[0], ez - item.position[1]] as const;
        expect(toCam[0] * front[0] + toCam[1] * front[1], `${item.id} camera in front`).toBeGreaterThan(0);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('climbs instead of leaving a small room, and a room id still uses the overview preset', () => {
    const wc = scene.rooms.reduce((a, b) => (area(a.polygon) < area(b.polygon) ? a : b));
    const light = scene.lights.find((l) => (l.roomId ?? '') === wc.id);
    if (light) {
      const p = flyToPose(scene, light.id, 'orbit', 1.6);
      expect(p?.mode).toBe('orbit');
      if (p?.mode === 'orbit') expect(p.elevationDeg).toBeGreaterThanOrEqual(28);
    }
    const r = flyToPose(scene, scene.rooms[0]!.id, 'orbit');
    expect(r).toMatchObject({ azimuthDeg: 135, elevationDeg: 45 });
  });
});

function area(poly: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j]![0] * poly[i]![1] - poly[i]![0] * poly[j]![1];
  return Math.abs(a / 2);
}

describe('sameLightingBase', () => {
  it('ignores the lamps a live state lays over the lighting, not the preset itself', () => {
    const day = resolveLighting(scene, 'day');
    const evening = resolveLighting(scene, 'evening');
    expect(sameLightingBase(day, day)).toBe(true);
    expect(sameLightingBase({ ...day, lamps: { ...day.lamps, 'l-live': { on: true } } as never }, day)).toBe(true);
    expect(sameLightingBase(day, evening)).toBe(false);
  });
});

describe('live lighting (auto)', () => {
  const lampsOn = (l: ReturnType<typeof resolveLighting>) => scene.lights.every((x) => l.lamps[x.id]?.on === true);
  const lampsOff = (l: ReturnType<typeof resolveLighting>) => scene.lights.every((x) => l.lamps[x.id]?.on === false);

  it('is the clock of the site: local date and time in its zone, not the machine\'s', () => {
    // 2026-07-01 10:30 UTC is 12:30 in Paris (CEST)
    const noon = resolveLighting(scene, 'auto', { now: new Date('2026-07-01T10:30:00Z') });
    expect(scene.site.timezone).toBe('Europe/Paris');
    expect(noon.date).toBe('2026-07-01');
    expect(noon.time).toBe('12:30');
    expect(noon.sunEnabled).toBe(true);
    expect(lampsOff(noon)).toBe(true);
    // 22:30 UTC on 31 Dec is already 1 Jan, 23:30 in Paris
    expect(localDateTime(new Date('2026-12-31T22:30:00Z'), 'Europe/Paris')).toEqual({ date: '2026-12-31', time: '23:30' });
    expect(localDateTime(new Date('2026-12-31T23:30:00Z'), 'Europe/Paris')).toEqual({ date: '2027-01-01', time: '00:30' });
    expect(localDateTime(new Date('2026-12-31T23:30:00Z'), 'Not/AZone')).toEqual({ date: '2026-12-31', time: '23:30' });
  });

  it('switches the lamps on after sunset and off by day, unless lampsOn is given', () => {
    const dusk = resolveLighting(scene, 'auto', { now: new Date('2026-12-21T16:45:00Z') }); // 17:45 in Paris, after the winter sunset
    expect(dusk.time).toBe('17:45');
    expect(lampsOn(dusk)).toBe(true);
    expect(dusk.sunEnabled).toBe(true); // the sky is still twilight: the sun is below the horizon, not switched off
    const winterNoon = resolveLighting(scene, 'auto', { now: new Date('2026-12-21T11:00:00Z') });
    expect(lampsOff(winterNoon)).toBe(true);
    const forcedOn = resolveLighting(scene, { live: true, lampsOn: true }, { now: new Date('2026-07-01T10:30:00Z') });
    expect(forcedOn.time).toBe('12:30');
    expect(lampsOn(forcedOn)).toBe(true);
    const forcedOff = resolveLighting(scene, { live: true, lampsOn: false }, { now: new Date('2026-12-21T16:45:00Z') });
    expect(lampsOff(forcedOff)).toBe(true);
  });

  it('keeps one lighting through the deep night, so the clock tick redraws nothing', () => {
    const a = resolveLighting(scene, 'auto', { now: new Date('2026-12-21T21:10:00Z') }); // 22:10
    const b = resolveLighting(scene, 'auto', { now: new Date('2026-12-21T21:11:00Z') });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const day1 = resolveLighting(scene, 'auto', { now: new Date('2026-12-21T11:00:00Z') });
    const day2 = resolveLighting(scene, 'auto', { now: new Date('2026-12-21T11:01:00Z') });
    expect(JSON.stringify(day1)).not.toBe(JSON.stringify(day2));
  });

  it('uses the site override: the same instant is dusk in Paris and morning in Los Angeles', () => {
    const now = new Date('2026-12-21T16:45:00Z');
    const la = readSite({ latitude: 34.05, longitude: -118.24, northAngle: 0, timezone: 'America/Los_Angeles' });
    expect(la.ok).toBe(true);
    if (!la.ok) return;
    const paris = resolveLighting(scene, 'auto', { now });
    const noonLa = resolveLighting({ ...scene, site: la.site }, 'auto', { now });
    expect(paris.time).toBe('17:45');
    expect(lampsOn(paris)).toBe(true);
    expect(noonLa.time).toBe('08:45');
    expect(lampsOff(noonLa)).toBe(true);
  });

  it('shows the context only when there is one, and knows what is live', () => {
    expect(resolveLighting(scene, 'day').showContext).toBe(false);
    expect(resolveLighting(scene, 'day', { hasContext: true }).showContext).toBe(true);
    expect(resolveLighting(scene, 'auto', { hasContext: true }).showContext).toBe(true);
    expect(isLiveLighting('auto')).toBe(true);
    expect(isLiveLighting({ live: true })).toBe(true);
    expect(isLiveLighting('night')).toBe(false);
    expect(isLiveLighting({ date: '2026-01-01' })).toBe(false);
    expect(parseLightingAttribute('auto')).toBe('auto');
    expect(parseLightingAttribute('{"live":true,"lampsOn":true}')).toEqual({ live: true, lampsOn: true });
  });

  it('looks again at the start of the next minute', () => {
    expect(msToNextMinute(60_000 * 10 + 15_000)).toBe(45_050);
    expect(msToNextMinute(60_000 * 10)).toBe(60_050);
  });
});

describe('site and context inputs', () => {
  it('validates the site override with the Site schema', () => {
    expect(readSite({ latitude: 48.85, longitude: 2.35, timezone: 'Europe/Paris' }).ok).toBe(true);
    const bad = readSite({ latitude: 120, longitude: 2.35 });
    expect(bad.ok === false && bad.error).toMatch(/latitude/);
    expect(readSite({ latitude: 1, longitude: 1, timezone: 'Mars/Base' }).ok).toBe(false);
  });
  it('validates the context, as an object or as JSON text', () => {
    expect(readContext(context).ok).toBe(true);
    expect(readContext(JSON.stringify(context)).ok).toBe(true);
    expect(readContext('{ nope').ok).toBe(false);
    const wrong = readContext({ version: 1 });
    expect(wrong.ok === false && wrong.error).toMatch(/site context is not valid/);
  });
});
