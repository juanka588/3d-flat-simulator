import { describe, expect, it } from 'vitest';
import charme from '../fixtures/charme-3205.flat.json';
import { describeRoom } from './describe';
import { ELECTRICAL_DARK_MATERIAL, ELECTRICAL_MARKER_MATERIAL, buildElectricalDetails, buildElectricalMarkers } from './geometry/electrical';
import { mergeMeshData } from './geometry/merge';
import { buildShell, withElectricalDetails } from './geometry/shell';
import { MeshBuilder } from './geometry/builder';
import { buildFittings } from './geometry/fittings';
import { bounds, triangles } from './geometry/testUtil';
import { BUILTIN_MATERIALS } from './geometry/types';
import { parseScene } from './parse';
import { Scene, type SceneInput } from './schema';
import { serializeScene } from './serialize';
import { validateScene } from './validate';
import { DEFAULT_LIGHTING } from './view';

/** A 6 x 4 m room drawn on the inner faces of four 0.2 m walls (centrelines on x = -0.1 / 6.1, y = -0.1 / 4.1). */
const walls = [
  { id: 'wn', start: [-0.1, -0.1], end: [6.1, -0.1], thickness: 0.2, height: 2.5 },
  { id: 'we', start: [6.1, -0.1], end: [6.1, 4.1], thickness: 0.2, height: 2.5 },
  { id: 'ws', start: [6.1, 4.1], end: [-0.1, 4.1], thickness: 0.2, height: 2.5 },
  { id: 'ww', start: [-0.1, 4.1], end: [-0.1, -0.1], thickness: 0.2, height: 2.5 },
] as const;
const rooms = [{ id: 'r1', name: 'Room', type: 'living', polygon: [[0, 0], [6, 0], [6, 4], [0, 4]] }];
const base = (extra: Record<string, unknown> = {}): SceneInput =>
  ({ version: 1, name: 't', site: { latitude: 48.8, longitude: 2.3 }, walls, rooms, ...extra }) as unknown as SceneInput;
const point = (over: Record<string, unknown> = {}) => ({ id: 'e1', kind: 'socket', wallId: 'wn', roomId: 'r1', offset: 2, height: 0.3, ...over });
const errors = (input: SceneInput) => {
  const r = Scene.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};
const scene = (electrical: unknown[], extra: Record<string, unknown> = {}) => {
  const r = parseScene(base({ electrical, ...extra }));
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.scene;
};

describe('electrical points: schema and validation', () => {
  it('accepts a good point and every kind', () => {
    const s = scene(['socket', 'double-socket', 'switch', 'intercom', 'switch-socket'].map((kind, i) => point({ id: `e${i}`, kind, offset: 1 + i })));
    expect(s.electrical).toHaveLength(5);
  });

  it('loads scenes without the field unchanged (default [], serialisation omits it)', () => {
    const r = parseScene(base());
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.scene.electrical).toEqual([]);
    expect(serializeScene(r.scene)).not.toContain('electrical');
    expect(serializeScene(scene([point()]))).toContain('"electrical"');
    const again = parseScene(JSON.parse(serializeScene(scene([point()]))));
    expect(again.ok && again.scene.electrical).toHaveLength(1);
  });

  it('rejects unknown keys and kinds', () => {
    expect(errors(base({ electrical: [point({ extra: 1 })] })).length).toBeGreaterThan(0);
    expect(errors(base({ electrical: [point({ kind: 'lamp' })] })).length).toBeGreaterThan(0);
  });

  it('reports an unknown wall and an unknown room', () => {
    expect(errors(base({ electrical: [point({ wallId: 'nope' })] }))).toEqual(['electrical.0.wallId: unknown wall "nope"']);
    expect(errors(base({ electrical: [point({ roomId: 'nope' })] }))).toEqual(['electrical.0.roomId: unknown room "nope"']);
  });

  it('reports an offset outside the wall and a height outside the wall', () => {
    expect(errors(base({ electrical: [point({ offset: 7 })] }))[0]).toMatch(/^electrical\.0\.offset: .*outside wall "wn"/);
    expect(errors(base({ electrical: [point({ offset: -0.5 })] }))[0]).toMatch(/offset/);
    expect(errors(base({ electrical: [point({ height: 2.6 })] }))[0]).toMatch(/^electrical\.0\.height/);
    expect(errors(base({ electrical: [point({ height: -0.1 })] }))[0]).toMatch(/height/);
  });

  it('reports duplicate ids, also against other entities', () => {
    expect(errors(base({ electrical: [point(), point({ offset: 3 })] }))[0]).toMatch(/duplicate id "e1"/);
    expect(errors(base({ electrical: [point({ id: 'wn' })] }))[0]).toMatch(/duplicate id "wn" \(already used in walls\)/);
  });

  it('reports a wall that does not border the room', () => {
    const two = [...rooms, { id: 'r2', name: 'Far', type: 'living', polygon: [[10, 0], [14, 0], [14, 4], [10, 4]] }];
    expect(errors(base({ rooms: two, electrical: [point({ roomId: 'r2' })] }))).toEqual(['electrical.0.roomId: wall "wn" does not border room "r2"']);
  });

  it('accepts a partition inside the room only with the face it carries the point on', () => {
    const partition = { id: 'wp', start: [3, 1], end: [3, 2], thickness: 0.07, height: 2.5 };
    const ok = (extra: Record<string, unknown>) => errors(base({ walls: [...walls, partition], electrical: [point({ wallId: 'wp', offset: 0.5, ...extra })] }));
    expect(ok({})).toEqual(['electrical.0.side: wall "wp" stands inside room "r1" and has two faces in it: say which with side "left" or "right"']);
    expect(ok({ side: 'left' })).toEqual([]);
    expect(ok({ side: 'right' })).toEqual([]);
    // a wall along the room edge only has one face in the room
    expect(errors(base({ electrical: [point({ side: 'left' })] }))).toEqual(['electrical.0.side: the left face of wall "wn" does not look into room "r1"']);
    expect(errors(base({ electrical: [point({ side: 'right' })] }))).toEqual([]);
  });

  it('warns (does not fail) when a point falls inside a door or window span', () => {
    const openings = [
      { id: 'd1', wallId: 'wn', type: 'door', offset: 1, width: 0.9, height: 2.1 },
      { id: 'w1', wallId: 'wn', type: 'window', offset: 4, width: 1.2, height: 1.2, sill: 0.9 },
    ];
    const s = scene([point({ id: 'in-door', offset: 1.2, height: 1.1 }), point({ id: 'in-window', offset: 4, height: 1.1, kind: 'switch' }), point({ id: 'beside', offset: 2.5 }), point({ id: 'under-window', offset: 4, height: 0.3 })], { openings });
    const w = validateScene(s).warnings.filter((x) => x.code === 'electrical-in-opening');
    expect(w.map((x) => x.entityIds)).toEqual([['in-door', 'd1'], ['in-window', 'w1']]);
    expect(w[0]!.path).toBe('electrical[0]');
  });
});

describe('electrical points: mesh', () => {
  const s = scene([
    point({ id: 'n-socket', offset: 2, height: 0.3 }),
    point({ id: 'n-double', kind: 'double-socket', offset: 3.5, height: 0.3 }),
    point({ id: 'e-switch', kind: 'switch', wallId: 'we', offset: 1, height: 1.1 }),
    point({ id: 'w-intercom', kind: 'intercom', wallId: 'ww', offset: 1, height: 1.35 }),
    point({ id: 'n-ss', kind: 'switch-socket', offset: 5, height: 1.05 }),
    point({ id: 'p-left', kind: 'switch', wallId: 'wp', offset: 0.5, height: 1.1, side: 'left' }),
    point({ id: 'p-right', kind: 'switch', wallId: 'wp', offset: 0.5, height: 1.1, side: 'right' }),
  ], { walls: [...walls, { id: 'wp', start: [3, 1], end: [3, 2], thickness: 0.07, height: 2.5 }] });
  const { fittings } = buildFittings(s);
  const plates = (id: string) => triangles(fittings, (o) => o.kind === 'electrical' && o.entityId === id);

  it('draws every point in the ONE fittings mesh with the white plate material; the dark details are a separate mesh of the dark item material', () => {
    const owners = new Set(fittings.owners.filter((o) => o.kind === 'electrical').map((o) => o.entityId));
    expect(owners).toEqual(new Set(['n-socket', 'n-double', 'e-switch', 'w-intercom', 'n-ss', 'p-left', 'p-right']));
    expect(fittings.groups.map((g) => g.materialId)).toEqual([BUILTIN_MATERIALS.frameWhite]);
    expect(buildElectricalDetails(s).groups.map((g) => g.materialId)).toEqual([ELECTRICAL_DARK_MATERIAL]);
    expect(buildFittings(scene([])).fittings.indices.length).toBe(0);
  });

  it('keeps a plate to tens of triangles, with dark details only where the kind has them', () => {
    const count = (id: string, material?: string) => triangles(fittings, (o) => o.kind === 'electrical' && o.entityId === id).length - (material ? 0 : 0);
    for (const [id, max] of [['n-socket', 70], ['n-double', 130], ['e-switch', 30], ['n-ss', 90], ['w-intercom', 30]] as const) {
      expect(count(id), id).toBeGreaterThanOrEqual(10);
      expect(count(id), id).toBeLessThanOrEqual(max);
    }
    const details = buildElectricalDetails(s);
    const dark = (id: string) => details.owners.filter((o) => o.entityId === id).reduce((n, o) => n + o.count, 0);
    expect(dark('n-socket')).toBe(6); // two pin holes and the earth pin, 2 triangles each
    expect(dark('n-double')).toBe(12);
    expect(dark('n-ss')).toBe(6);
    expect(dark('w-intercom')).toBe(10); // screen (2) and the round button (8)
    expect(dark('e-switch')).toBe(0);
  });

  it('recesses the cup of a socket and raises the rocker of a switch, never leaving the wall face behind the plate', () => {
    const z = (id: string) => plates(id).filter((t) => t.n[2]! > 0.99).map((t) => +t.p[0][2]!.toFixed(4));
    // north wall: the wall face is at z = 0, the plate front at 0.01
    expect(new Set(z('n-socket'))).toEqual(new Set([0.01, 0.004])); // plate front and cup floor (6 mm deep); the dark pins are in the details mesh
    expect(Math.max(...plates('n-socket').flatMap((t) => t.p.map((p) => p[2]!)))).toBeLessThanOrEqual(0.01 + 1e-6);
    expect(Math.min(...plates('n-socket').flatMap((t) => t.p.map((p) => p[2]!)))).toBeGreaterThanOrEqual(-1e-6);
    expect(Math.max(...plates('n-ss').flatMap((t) => t.p.map((p) => p[2]!)))).toBeCloseTo(0.014, 5); // the rocker stands 4 mm proud of the plate
    // the cup is round: its wall faces the cup axis in every direction
    const cupWall = plates('n-socket').filter((t) => Math.abs(t.n[2]!) < 0.01 && t.p.some((p) => Math.abs(p[2]! - 0.004) < 1e-6) && t.p.some((p) => Math.abs(p[2]! - 0.01) < 1e-6));
    const wallNormals = new Set(cupWall.map((t) => `${t.n[0]!.toFixed(2)},${t.n[1]!.toFixed(2)}`)).size;
    expect(cupWall).toHaveLength(16);
    expect(wallNormals).toBe(8);
  });

  it('puts each plate 1 cm proud on the room-facing face, facing into the room, with the right size', () => {
    // north wall (centreline starts at x = -0.1, so offset 2 is x = 1.9): face at y = 0, plate front at y = 0.01, normal +z (into the room)
    const n = plates('n-socket');
    const b = bounds(n);
    expect([b.min[0], b.max[0]]).toEqual([expect.closeTo(1.86, 5), expect.closeTo(1.94, 5)]);
    expect([b.min[1], b.max[1]]).toEqual([expect.closeTo(0.26, 5), expect.closeTo(0.34, 5)]);
    expect([b.min[2], b.max[2]]).toEqual([expect.closeTo(0, 5), expect.closeTo(0.01, 5)]);
    // the front face is the plate minus the 8-sided cup hole (area 2 sqrt 2 r^2)
    const frontArea = n.filter((t) => t.n[2]! > 0.99 && Math.abs(t.p[0][2]! - 0.01) < 1e-6).reduce((sum, t) => sum + t.area, 0);
    expect(frontArea).toBeCloseTo(0.08 * 0.08 - 2 * Math.SQRT2 * 0.0225 ** 2, 6);
    // double socket 0.15 wide
    const bd = bounds(plates('n-double'));
    expect(bd.max[0]! - bd.min[0]!).toBeCloseTo(0.15, 5);
    expect(plates('n-double').filter((t) => t.n[2]! > 0.99 && Math.abs(t.p[0][2]! - 0.004) < 1e-6)).toHaveLength(16); // two cup floors
    // east wall (walks +z, left normal points to +x outside): the room face is its right side, x = 6, plate front at x = 5.99
    const be = bounds(plates('e-switch'));
    expect([be.min[0], be.max[0]]).toEqual([expect.closeTo(5.986, 5), expect.closeTo(6, 5)]); // plate 1 cm + rocker 4 mm
    expect([be.min[2], be.max[2]]).toEqual([expect.closeTo(0.86, 5), expect.closeTo(0.94, 5)]);
    // west wall intercom 0.12 x 0.18, front at x = 0.01
    const bw = bounds(plates('w-intercom'));
    expect([bw.min[0], bw.max[0]]).toEqual([expect.closeTo(0, 5), expect.closeTo(0.01, 5)]);
    expect([bw.min[1], bw.max[1]]).toEqual([expect.closeTo(1.26, 5), expect.closeTo(1.44, 5)]);
    expect([bw.min[2], bw.max[2]]).toEqual([expect.closeTo(3.04, 5), expect.closeTo(3.16, 5)]);
    // switch-socket: one plate 0.08 wide x 0.15 high
    const bs = bounds(plates('n-ss'));
    expect(bs.max[0]! - bs.min[0]!).toBeCloseTo(0.08, 5);
    expect(bs.max[1]! - bs.min[1]!).toBeCloseTo(0.15, 5);
    // partition at x = 3 walking +z: its left normal is +x, so the left face (x = 3.035) looks +x and the right face (x = 2.965) looks -x
    const pl = bounds(plates('p-left'));
    expect([pl.min[0], pl.max[0]]).toEqual([expect.closeTo(3.035, 5), expect.closeTo(3.049, 5)]);
    const pr = bounds(plates('p-right'));
    expect([pr.min[0], pr.max[0]]).toEqual([expect.closeTo(2.951, 5), expect.closeTo(2.965, 5)]);
    expect(plates('e-switch').filter((t) => t.n[0]! < -0.99).length).toBeGreaterThanOrEqual(2);
  });
});

describe('electrical points: describe_room', () => {
  const s = scene([
    point({ id: 'a', offset: 2 }),
    point({ id: 'b', offset: 1, kind: 'switch', height: 1.1 }),
    point({ id: 'c', kind: 'double-socket', wallId: 'we', offset: 1.2 }),
  ]);
  const d = describeRoom(s, 'r1', DEFAULT_LIGHTING)!;

  it('says counts, then points per wall with offset@height', () => {
    expect(d.electrical).toBe('1 socket, 1 double socket, 1 switch: wn north: switch 1@1.1, socket 2@0.3; we east: double 1.2@0.3');
  });

  it('names the face of a partition and counts switch+sockets', () => {
    const p = scene([point({ id: 'a', kind: 'switch-socket', wallId: 'wp', offset: 0.5, height: 1.05, side: 'left' }), point({ id: 'b', kind: 'switch-socket', wallId: 'wp', offset: 0.5, height: 1.05, side: 'right' })], { walls: [...walls, { id: 'wp', start: [3, 1], end: [3, 2], thickness: 0.07, height: 2.5 }] });
    expect(describeRoom(p, 'r1', DEFAULT_LIGHTING)!.electrical).toBe('2 switch+sockets: wp west: sw+sock 0.5@1.05; wp east: sw+sock 0.5@1.05');
  });

  it('leaves the field out for a room without points', () => {
    expect('electrical' in describeRoom(scene([]), 'r1', DEFAULT_LIGHTING)!).toBe(false);
  });
});

describe('Charme 3205 electrical points', () => {
  const r = parseScene(charme);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  const c = r.scene;
  const perRoom = (id: string) => c.electrical.filter((p) => p.roomId === id);

  it('has the surveyed points per room', () => {
    expect(c.electrical).toHaveLength(25);
    expect(Object.fromEntries(c.rooms.map((x) => [x.id, perRoom(x.id).length]).filter(([, n]) => n))).toEqual({ alcove: 3, sejour: 8, ch2: 3, ch1: 3, wc: 1, entree: 4, sdb: 3 });
    expect(c.electrical.filter((p) => p.kind === 'intercom').map((p) => p.id)).toEqual(['intercom-entree-1']);
  });

  it('has the five switch+socket plates, one per photographed pair, plus the wardrobe-partition and door-frame points', () => {
    expect(c.electrical.filter((p) => p.kind === 'switch-socket').map((p) => `${p.id}@${p.height}`).sort()).toEqual(['ss-ch1-1@1.05', 'ss-entree-1@1.05', 'ss-sdb-1@1.05', 'ss-sejour-2@1.05', 'ss-sejour-3@1.05', 'ss-wc-1@1.05']);
    expect(c.electrical.find((p) => p.id === 'ss-ch1-1')).toMatchObject({ wallId: 'w-placard-ch1-west', roomId: 'ch1', offset: 0.13, height: 1.05, side: 'left' });
    expect(c.electrical.find((p) => p.id === 'sw-entree-4')).toMatchObject({ kind: 'switch', wallId: 'w-ch1-south', roomId: 'entree', offset: 0.975, height: 1.1 });
    expect(c.electrical.find((p) => p.id === 'sw-ch2-1')).toMatchObject({ kind: 'switch', wallId: 'w-placard-ch2-east', roomId: 'ch2', offset: 0.47, height: 1.1 });
  });

  it('uses one height per kind (NF C 15-100) with three documented exceptions', () => {
    const usual = { socket: 0.3, 'double-socket': 0.3, switch: 1.1, intercom: 1.4, 'switch-socket': 1.05 };
    const odd = c.electrical.filter((p) => p.height !== usual[p.kind]).map((p) => `${p.id}@${p.height}`);
    expect(odd).toEqual(['sock-sdb-2@1.1', 'sock-sdb-3@0.5']);
  });

  it('every point is valid (the file parses) and none hangs in a door or window', () => {
    expect(validateScene(c).warnings.filter((w) => w.code === 'electrical-in-opening')).toEqual([]);
  });

  it('the séjour description lists its points', () => {
    const d = describeRoom(c, 'sejour', DEFAULT_LIGHTING)!;
    expect(d.electrical).toMatch(/^4 sockets, 1 double socket, 1 switch, 2 switch\+sockets: /);
  });
});

describe('electrical points: dark details merged into the items mesh', () => {
  const s = scene([point({ id: 'a' }), point({ id: 'b', kind: 'intercom', offset: 4, height: 1.4 })]);
  const items = () => {
    const b = new MeshBuilder();
    b.quad([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], 'builtin:furniture-white', { kind: 'item', entityId: 'chair' });
    b.quad([[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]], ELECTRICAL_DARK_MATERIAL, { kind: 'item', entityId: 'tv' });
    return b.build();
  };

  it('adds no material group when the items mesh already has the dark one, and keeps every triangle with its owner', () => {
    const base = items();
    const merged = withElectricalDetails(base, s);
    expect(merged.groups.map((g) => g.materialId)).toEqual(base.groups.map((g) => g.materialId));
    const added = buildElectricalDetails(s).indices.length / 3;
    expect(merged.indices.length / 3).toBe(base.indices.length / 3 + added);
    expect(merged.owners.reduce((n, o) => n + o.count, 0)).toBe(merged.indices.length / 3);
    expect(merged.owners.filter((o) => o.kind === 'electrical').map((o) => o.entityId).sort()).toEqual(['a', 'b']);
    expect(merged.owners.find((o) => o.entityId === 'chair')!.count).toBe(2);
    // sorted, contiguous, covering
    let next = 0;
    for (const o of merged.owners) {
      expect(o.start).toBe(next);
      next += o.count;
    }
    for (const g of merged.groups) expect(g.count % 3).toBe(0);
    expect(Math.max(...merged.indices)).toBeLessThan(merged.positions.length / 3);
  });

  it('is what buildShell does, and leaves the items mesh alone without points', () => {
    expect(buildShell(s, { items }).items.groups.map((g) => g.materialId).sort()).toEqual(['builtin:furniture-white', ELECTRICAL_DARK_MATERIAL].sort());
    const none = scene([]);
    const base = items();
    expect(withElectricalDetails(base, none)).toBe(base);
    expect(mergeMeshData(base, buildElectricalDetails(none))).toBe(base);
  });
});

describe('electrical points: marker overlay mesh', () => {
  const s = scene([point({ id: 'a' }), point({ id: 'b', kind: 'intercom', offset: 4, height: 1.4 }), point({ id: 'c', kind: 'double-socket', wallId: 'we', offset: 1 })]);

  it('is one mesh, one unlit material group, 4 quads (8 triangles) around each plate', () => {
    const m = buildElectricalMarkers(s);
    expect(m.groups).toEqual([{ start: 0, count: 24 * 3, materialId: ELECTRICAL_MARKER_MATERIAL }]);
    expect(new Set(m.owners.map((o) => o.entityId))).toEqual(new Set(['a', 'b', 'c']));
    expect(buildElectricalMarkers(scene([])).indices.length).toBe(0);
  });

  it('floats 2 mm in front of the plates, on the room-facing face, around the plate', () => {
    const m = buildElectricalMarkers(s);
    const a = triangles(m, (o) => o.entityId === 'a');
    const b = bounds(a);
    expect([b.min[2], b.max[2]]).toEqual([expect.closeTo(0.012, 5), expect.closeTo(0.012, 5)]);
    expect([b.min[0], b.max[0]]).toEqual([expect.closeTo(1.9 - 0.11, 5), expect.closeTo(1.9 + 0.11, 5)]); // 8 cm plate + 7 cm margin each side
    for (const t of a) expect(t.n[2]).toBeGreaterThan(0.99);
  });

  it('is not part of the fittings mesh (no marker material in it)', () => {
    expect(buildFittings(s).fittings.groups.some((g) => g.materialId === ELECTRICAL_MARKER_MATERIAL)).toBe(false);
  });
});
