import { describe, expect, it } from 'vitest';
import charme from '@flat/scene/fixtures/charme-3205.flat.json';
import { analyzeWalkways, billOfMaterials, buildShell, DEFAULT_LIGHTING, describeRoom, footprintOf, frontOf, GENERATORS, itemDims, layoutContext, openingZones, ownerAt, parseScene, penetration, pointInPolygon, validateLayout, wallLength } from '@flat/scene';
import { buildItems } from './meshes/build-items';
import { ITEM_MATERIALS } from './materials/item-materials';
import type { Item, Scene, Vec2 } from '@flat/scene';
import './register';

/**
 * The fixed fixtures of the Charme 3205 scene (the flat's own kitchen, bathtub, WC, electrical panel and the closet of
 * Chambre 2), transcribed from page 6 of the plan. All are locked existing furniture with no product (EUR 0).
 */
const parsed = parseScene(charme);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const scene: Scene = parsed.scene;
const item = (id: string): Item => scene.items.find((i) => i.id === id)!;
const wall = (id: string) => scene.walls.find((w) => w.id === id)!;
const rect = (id: string) => {
  const it = item(id);
  const pts = footprintOf(it.position, it.rotation, itemDims(it));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), pts };
};
const wallRect = (id: string): Vec2[] => {
  const w = wall(id);
  const len = wallLength(w);
  const [dx, dy] = [(w.end[0] - w.start[0]) / len, (w.end[1] - w.start[1]) / len];
  const [nx, ny] = [-dy * (w.thickness / 2), dx * (w.thickness / 2)];
  return [[w.start[0] + nx, w.start[1] + ny], [w.end[0] + nx, w.end[1] + ny], [w.end[0] - nx, w.end[1] - ny], [w.start[0] - nx, w.start[1] - ny]];
};
const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThan(tol);

const FIXTURE_ITEMS: Record<string, { generator: string; room: string }> = {
  'placard-ch2': { generator: 'wardrobe', room: 'entree' },
  'kitchen-cooktop-cui': { generator: 'cooktop', room: 'sejour' },
  'kitchen-sink-tri': { generator: 'washbasin', room: 'sejour' },
  'kitchen-dishwasher': { generator: 'kitchenBase', room: 'sejour' },
  'kitchen-fridge-f': { generator: 'fridge', room: 'sejour' },
  'kitchen-wall-est-1': { generator: 'kitchenWall', room: 'sejour' },
  'kitchen-wall-est-2': { generator: 'kitchenWall', room: 'sejour' },
  'sdb-bathtub': { generator: 'bathtub', room: 'sdb' },
  'sdb-vanity-basin': { generator: 'washbasin', room: 'sdb' },
  'sdb-washing-machine-ll': { generator: 'washingMachine', room: 'sdb' },
  'wc-shelf-unit': { generator: 'bookshelf', room: 'wc' },
  'kitchen-niche-shelf': { generator: 'bookshelf', room: 'sejour' },
  'sdb-bath-screen': { generator: 'bathScreen', room: 'sdb' },
  'wc-toilet': { generator: 'toilet', room: 'wc' },
  'te-electrical-panel': { generator: 'wardrobe', room: 'entree' },
  'kitchen-oven-column': { generator: 'ovenColumn', room: 'sejour' },
  'kitchen-larder-column': { generator: 'ovenColumn', room: 'sejour' },
  'kitchen-end-panel': { generator: 'kitchenBase', room: 'sejour' },
  'kitchen-wall-niche': { generator: 'kitchenWall', room: 'sejour' },
  'sdb-vanity-mirror': { generator: 'mirror', room: 'sdb' },
  'sdb-wm-worktop': { generator: 'wallFitting', room: 'sdb' },
  'sdb-wm-bracket-west': { generator: 'wallFitting', room: 'sdb' },
  'sdb-wm-bracket-east': { generator: 'wallFitting', room: 'sdb' },
  'sdb-pipe-drain': { generator: 'pipeRun', room: 'sdb' },
  'sdb-pipe-supply': { generator: 'pipeRun', room: 'sdb' },
  'sdb-tiles-back': { generator: 'wallTiles', room: 'sdb' },
  'sdb-tiles-end-north': { generator: 'wallTiles', room: 'sdb' },
  'sdb-tiles-end-south': { generator: 'wallTiles', room: 'sdb' },
  'sejour-ceiling-lamp': { generator: 'pendant', room: 'sejour' },
  'heat-ch1-north': { generator: 'radiator', room: 'ch1' },
  'heat-alcove-north': { generator: 'radiator', room: 'alcove' },
  'heat-ch2-east': { generator: 'radiator', room: 'ch2' },
  'heat-sejour-east': { generator: 'radiator', room: 'sejour' },
  'heat-sdb-towel': { generator: 'radiator', room: 'sdb' },
  'sdb-towel-shelves': { generator: 'kitchenWall', room: 'sdb' },
};

describe('fixed fixtures: locked, existing, exact', () => {
  it.each(Object.entries(FIXTURE_ITEMS))('%s is locked existing furniture on its generator at the generator dims', (id, { generator, room }) => {
    const it = item(id);
    expect(it).toMatchObject({ locked: true, roomId: room, assetId: `param:${generator}`, mesh: { kind: 'parametric', generator } });
    expect(it.product).toBeUndefined();
    expect(it.productRef).toBeUndefined();
    const g = GENERATORS.get(generator)!;
    const exact = g.describeParams(g.params.parse((it.mesh as { params: unknown }).params)).dims;
    expect(it.dims).toEqual(exact);
  });

  it('they all cost EUR 0 as existing furniture', () => {
    const bom = billOfMaterials(scene);
    for (const id of Object.keys(FIXTURE_ITEMS)) expect(bom.lines.find((l) => l.itemId === id), id).toMatchObject({ locked: true, existing: true, amount: 0 });
    expect(bom.totalEur).toBe(0);
  });

  it('none overlaps a wall or another fixture, except the closet of Chambre 2 touching its walls', () => {
    const ids = Object.keys(FIXTURE_ITEMS);
    for (const id of ids) {
      const it = item(id);
      if (it.mount === 'wall') continue; // hung above the floor run / on a wall face: checked below
      for (const w of scene.walls) expect(penetration(rect(id).pts, wallRect(w.id)), `${id} vs ${w.id}`).toBeLessThan(1e-3);
      for (const other of ids) if (other !== id && item(other).mount !== 'wall') expect(penetration(rect(id).pts, rect(other).pts), `${id} vs ${other}`).toBeLessThan(1e-3);
    }
  });

  it('validateLayout is ok for every room, and every room keeps a walkway of at least 0.8 m (0.9 m with the entry)', () => {
    const report = validateLayout(scene);
    expect(report.violations).toEqual([]);
    expect(report.ok).toBe(true);
    const ctx = layoutContext(scene);
    for (const room of scene.rooms) {
      expect(validateLayout(scene, { roomId: room.id }).ok, room.id).toBe(true);
      const a = analyzeWalkways(ctx, ctx.rooms.get(room.id)!);
      if (a.minWidthM !== undefined) expect(a.minWidthM, room.id).toBeGreaterThanOrEqual(0.8);
      expect(a.violation, room.id).toBeUndefined();
    }
  });
});

/** The built placard-ch2 mesh: per material, the vertex bounds and the distinct rounded heights of its vertices. */
function placardMesh() {
  const shell = buildShell(scene, { items: buildItems }).items;
  const matOf = (t: number) => shell.groups.find((g) => t * 3 >= g.start && t * 3 < g.start + g.count)!.materialId;
  const byMaterial = new Map<string, { min: number[]; max: number[]; ys: Set<number> }>();
  for (let t = 0; t < shell.indices.length / 3; t++) {
    if (ownerAt(shell.owners, t)?.entityId !== 'placard-ch2') continue;
    const e = byMaterial.get(matOf(t)) ?? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], ys: new Set<number>() };
    byMaterial.set(matOf(t), e);
    for (let k = 0; k < 3; k++) {
      for (let a = 0; a < 3; a++) {
        const c = shell.positions[shell.indices[t * 3 + k]! * 3 + a]!;
        e.min[a] = Math.min(e.min[a]!, c);
        e.max[a] = Math.max(e.max[a]!, c);
      }
      e.ys.add(Math.round(shell.positions[shell.indices[t * 3 + k]! * 3 + 1]! * 1000));
    }
  }
  const all = [...byMaterial.values()];
  const max = [0, 1, 2].map((a) => Math.max(...all.map((e) => e.max[a]!)));
  const alu = byMaterial.get(ITEM_MATERIALS.aluminium)!;
  return { max, byMaterial, doorMinX: alu.min[0]!, doorMaxX: alu.max[0]! };
}

describe('placard of Chambre 2: a closet in the wall, doors onto the Entrée', () => {
  const doorFrom = () => wall('w-ch2-south').start[0] + scene.openings.find((x) => x.id === 'door-ch2')!.offset - 0.4;

  it('is a sliding wardrobe whose doors face south (+y) onto the Entrée, listed as hall storage and not as bedroom storage', () => {
    const it = item('placard-ch2');
    expect(it).toMatchObject({ roomId: 'entree', rotation: 0, mount: 'floor', mesh: { params: { doorType: 'sliding', h: 2.5 } } }); // floor to ceiling: no slot above the doors
    expect(frontOf(it.rotation)).toEqual([0, 1]);
    const light = { ...DEFAULT_LIGHTING, date: '2026-12-21' };
    expect(describeRoom(scene, 'entree', light)!.items.map((i) => i.id)).toContain('placard-ch2');
    expect(describeRoom(scene, 'ch2', light)!.items.map((i) => i.id)).not.toContain('placard-ch2');
  });

  it('fills the niche between the séjour wall and the door jamb: back wall behind, east side wall, front on the hall face', () => {
    const r = rect('placard-ch2');
    const back = wall('w-placard-ch2-back');
    const east = wall('w-placard-ch2-east');
    const stub = wall('w-ch2-south-west');
    const filler = wall('w-placard-ch2-west');
    // the footprint is the cavity: no gap to the three walls (back, west filler, east side), stopping at the stub's back face
    near(r.minY, back.start[1] + back.thickness / 2);
    near(r.minX, filler.start[0] + filler.thickness / 2); // 4.433: the 36 cm filler wall between the séjour wall and the closet
    near(r.maxX, east.start[0] - east.thickness / 2);
    near(r.maxY, stub.start[1] - stub.thickness / 2);
    // the doors stand on the hall face of the south wall, spanning the hall-facing opening: from the séjour wall's east face
    // (the stub now runs into w-sejour-entree) to w-ch2-south
    const hallFace = wall('w-ch2-south').start[1] + wall('w-ch2-south').thickness / 2;
    const sejourEntree = wall('w-sejour-entree');
    near(sejourEntree.start[1], stub.start[1]); // the séjour wall starts on the south wall axis, where the stub ends
    near(stub.end[0], sejourEntree.start[0]); // the stub meets the séjour wall: no slot between them
    const doorSpan = [sejourEntree.start[0] + sejourEntree.thickness / 2, wall('w-ch2-south').start[0]] as const;
    const m = placardMesh();
    near(m.max[2]!, hallFace, 2e-3);
    near(m.doorMinX, doorSpan[0], 2e-3);
    near(m.doorMaxX, doorSpan[1], 2e-3);
    expect(r.maxX - r.minX).toBeGreaterThan(doorSpan[1] - doorSpan[0]); // wider than the doors (1.41 m against 1.173 m): the shelves reach the hidden part behind the jamb
    // the surveyed closet is a pocket of the Entrée polygon (x 4.433-5.843, y 4.025-4.635): all of it is inside the Entrée, and
    // it reaches Chambre 2's south edge (4.565, the stub's back face) without entering Chambre 2 (whose placard-side part ends at y 3.955)
    const ch2 = scene.rooms.find((x) => x.id === 'ch2')!.polygon;
    const entree = scene.rooms.find((x) => x.id === 'entree')!.polygon;
    for (const p of r.pts) expect(pointInPolygon(p, entree, 1e-6)).toBe(true);
    for (const p of r.pts) expect(pointInPolygon(p, ch2, 1e-9) && p[1] > 3.955 + 1e-9).toBe(false);
    near(Math.max(...ch2.map((q) => q[1])), r.maxY);
    near(hallFace - r.maxY, stub.thickness); // the hall face (the doors) is only the 7 cm wall thickness further
  });

  it('placard of Chambre 1: its west side is the wall w-placard-ch1-west, flush with the door jamb, and it touches it, the column and w-ch1-south without overlap', () => {
    const side = wall('w-placard-ch1-west');
    const south = wall('w-ch1-south');
    const column = wall('w-ch1-column');
    const door = scene.openings.find((o) => o.id === 'door-ch1')!;
    const r = rect('placard-ch1');
    // the side wall runs from the south wall's axis north to the closet back, and closes the cupboard from the door side
    near(side.start[0], side.end[0]);
    near(side.start[1], south.start[1]);
    expect(side.end[1]).toBeLessThan(side.start[1]);
    expect(side.thickness).toBeCloseTo(0.07, 9);
    // flush with the door's jamb: the wall's east face is x 7.82, the door spans x 6.95-7.75 -> the wall's west face (7.75) is the jamb
    const to = south.start[0] + door.offset + door.width / 2;
    near(side.start[0] - side.thickness / 2, to);
    near(side.start[0] + side.thickness / 2, r.minX); // and its east face is the cupboard's west side
    // the cupboard fills the niche: west side wall, column to the east, the south wall behind, the room to the north
    near(r.minX, side.start[0] + side.thickness / 2);
    near(r.maxX, column.start[0] - column.thickness / 2);
    near(r.maxY, south.start[1] - south.thickness / 2);
    near(r.minY, side.end[1]); // the side wall is as deep as the closet: it ends at the closet back
    expect(r.maxX).toBeGreaterThan(r.minX + 1.65); // surveyed niche 1.68 m (RoomPlan opening 1.63 m to the column)
    for (const w of scene.walls) expect(penetration(r.pts, wallRect(w.id)), w.id).toBeLessThan(1e-3);
    const mesh = item('placard-ch1').mesh;
    expect(mesh?.kind === 'parametric' && mesh.params.w).toBeCloseTo(r.maxX - r.minX, 6); // dims and mesh params agree
  });

  it('touches its walls without overlapping them, in the built mesh too', () => {
    const r = rect('placard-ch2');
    for (const id of ['w-ch2-south-west', 'w-placard-ch2-back', 'w-placard-ch2-east', 'w-placard-ch2-west', 'w-ch2-south', 'w-sejour-entree', 'w-sejour-ch2']) {
      expect(penetration(r.pts, wallRect(id)), id).toBeLessThan(1e-3);
    }
    const shell = buildShell(scene, { items: buildItems }).items;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let t = 0; t < shell.indices.length / 3; t++) {
      if (ownerAt(shell.owners, t)?.entityId !== 'placard-ch2') continue;
      for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
        const c = shell.positions[shell.indices[t * 3 + k]! * 3 + a]!;
        min[a] = Math.min(min[a]!, c);
        max[a] = Math.max(max[a]!, c);
      }
    }
    near(min[0]!, r.minX, 2e-3);
    near(max[0]!, r.maxX, 2e-3);
    near(min[2]!, r.minY, 2e-3);
    near(max[2]!, wall('w-ch2-south').start[1] + wall('w-ch2-south').thickness / 2, 2e-3); // doors on the hall face
    expect(max[1]!).toBeLessThanOrEqual(wall('w-placard-ch2-back').height + 1e-6); // up to the ceiling, never through it
  });

  it('has no carcass: no back, side or top panel, only doors in tracks and shelves spanning wall to wall', () => {
    const r = rect('placard-ch2');
    const { byMaterial } = placardMesh();
    const white = byMaterial.get(ITEM_MATERIALS.white)!;
    const alu = byMaterial.get(ITEM_MATERIALS.aluminium)!;
    // the white parts are the shelves: wall to wall in x, against the back wall, none higher than the top shelf (a back
    // or side panel would reach the ceiling), at least four boards (two faces each)
    near(white.min[0]!, r.minX, 1e-3);
    near(white.max[0]!, r.maxX, 1e-3);
    near(white.min[2]!, r.minY, 1e-3);
    expect(white.max[1]!).toBeLessThanOrEqual(2.05);
    expect(white.ys.size).toBeGreaterThanOrEqual(8);
    // the doors and their tracks go floor to ceiling
    near(alu.min[1]!, 0, 1e-3);
    near(alu.max[1]!, 2.5, 1e-3);
    // nothing else is white or aluminium: the grey door panels are the only other material
    expect([...byMaterial.keys()].filter((m) => m !== ITEM_MATERIALS.white && m !== ITEM_MATERIALS.aluminium)).toHaveLength(1);
  });

  it('keeps door-ch2 at its surveyed place (world centre x = 6.41) with its swing, clear of the closet', () => {
    const w = wall('w-ch2-south');
    const o = scene.openings.find((x) => x.id === 'door-ch2')!;
    near(w.start[0] + o.offset, 6.41);
    expect(o).toMatchObject({ width: 0.8, hinge: 'end', swing: 'left', wallId: 'w-ch2-south' });
    expect(w.end).toEqual([6.875, 4.6]);
    // the hinge is on the far side: the leaf (0.8 m) cannot reach the closet, and the doorway span starts at its east jamb
    const hinge = w.start[0] + o.offset + o.width / 2;
    expect(hinge - rect('placard-ch2').maxX).toBeGreaterThan(o.width);
    expect(rect('placard-ch2').maxX).toBeLessThanOrEqual(doorFrom() + 1e-9);
    const zones = openingZones(scene).filter((z) => z.openingId === 'door-ch2');
    for (const z of zones) expect(penetration(rect('placard-ch2').pts, z.polygon), z.kind).toBeLessThan(1e-3);
  });

  it('the filler wall closes the séjour wall: it ends at the closet back, the back wall continues it, and the stub starts inside the filler', () => {
    const stub = wall('w-ch2-south-west');
    const filler = wall('w-placard-ch2-west');
    expect(wall('w-placard-ch2-back').start).toEqual(wall('w-sejour-ch2').end); // the back wall continues the séjour/Chambre 2 wall's end (4.105, 3.99)
    expect(stub.start[0]).toBeGreaterThan(filler.start[0] - filler.thickness / 2); // the stub's west end is buried in the filler wall
    expect(stub.start[0]).toBeLessThan(filler.start[0] + filler.thickness / 2);
    expect(scene.openings.filter((o) => o.wallId.startsWith('w-placard-ch2') || o.wallId === 'w-ch2-south-west')).toEqual([]);
  });
});

describe('kitchen (CUISINE), transcribed from the plan', () => {
  it('lines up along the south wall, east to west: fridge, sink base, integrated dishwasher, induction hob over its drawers, pull-out, black end panel, oven column, larder column, none overlapping', () => {
    const order = ['kitchen-sink-tri', 'kitchen-dishwasher', 'kitchen-cooktop-cui', 'kitchen-base-west', 'kitchen-end-panel', 'kitchen-oven-column', 'kitchen-larder-column'];
    const rs = order.map(rect);
    expect(rect('kitchen-fridge-f').minX).toBeGreaterThan(rs[0]!.maxX); // the fridge stands east of the run (left when facing the wall)
    for (let i = 0; i < rs.length - 1; i++) near(rs[i]!.minX, rs[i + 1]!.maxX); // each ends exactly where the next begins, no gap and no overlap
    near(rs[6]!.minX, 0); // the larder reaches the west wall (balcony side)
    for (const r of rs) near(r.maxY, 8.28);
    // the survey holds 3.145 m between the west wall and the column; the two tall columns take 1.2 m
    expect(rs[0]!.maxX - rs[4]!.minX).toBeCloseTo(1.945, 9); // sink + dishwasher + hob + pull-out + end panel: the run the survey can hold (Ixina bases 150 + 3 x 600)
    // the base run is a worktop at 0.9; the wall run (units + niche) sits above, ending at the same x as the end panel
    const wall1 = rect('kitchen-wall-niche');
    expect(wall1.minX).toBeGreaterThanOrEqual(rect('kitchen-end-panel').minX); // the wall run starts at the column's east face (the open unit hangs over the pull-out)
    near(rect('kitchen-wall-est-1').minX, wall1.maxX);
    near(rect('kitchen-wall-est-2').maxX, rs[0]!.maxX);
    expect(item('kitchen-wall-niche').mesh).toMatchObject({ params: { niches: 4, finish: 'dark' } });
    near(item('kitchen-wall-niche').elevation + item('kitchen-wall-niche').dims!.h, 2.062);
    expect(item('kitchen-cooktop-cui').mesh).toMatchObject({ params: { style: 'induction' } });
    expect(item('kitchen-larder-column').mesh).toMatchObject({ params: { kind: 'larder' } });
    for (let a = 0; a < order.length; a++) for (let b = a + 1; b < order.length; b++) expect(penetration(rs[a]!.pts, rs[b]!.pts), `${order[a]} vs ${order[b]}`).toBeLessThan(1e-3);
    expect(penetration(rs[0]!.pts, wallRect('w-kitchen-column'))).toBeLessThan(1e-3);
  });

  it('is one run along the south wall: cooktop CUI, then the dishwasher and the sink base up to the 76 cm column by the niche wall (user: the dishwasher is west of the sink)', () => {
    const run = ['kitchen-cooktop-cui', 'kitchen-dishwasher', 'kitchen-sink-tri'].map(rect);
    for (const r of run) {
      near(r.maxY, 8.28); // against the inner face of the south wall
      near(r.maxY - r.minY, 0.63); // RoomPlan base run 0.63 deep
    }
    near(run[0]!.maxX, run[1]!.minX);
    near(run[1]!.maxX, run[2]!.minX);
    near(run[0]!.maxX - run[0]!.minX, 0.6);
    near(run[1]!.maxX - run[1]!.minX, 0.6); // TGV60 façade
    expect(item('kitchen-dishwasher').mesh).toMatchObject({ params: { doors: 1, drawers: 0, worktop: true } });
    const column = wallRect('w-kitchen-column');
    near(run[2]!.maxX, Math.min(...column.map((p) => p[0]))); // the sink ends at the column (76.4 x 64 cm, surveyed)
    expect(wall('w-kitchen-column').structural).toBe(true);
    near(run[2]!.maxX - run[2]!.minX, 0.595, 1e-3); // SP60 sink base
    for (const id of ['kitchen-cooktop-cui', 'kitchen-dishwasher', 'kitchen-sink-tri']) expect(item(id).dims!.h).toBeGreaterThanOrEqual(0.9); // one continuous worktop level (the sink's dims also count its mixer tap)
    for (const id of ['kitchen-cooktop-cui', 'kitchen-dishwasher', 'kitchen-sink-tri']) expect(frontOf(item(id).rotation)[1]).toBeCloseTo(-1, 9); // fronts face north into the room
  });

  it('has the fridge F in the recess under the new partition, against the east (niche) wall, door opening west', () => {
    const top = wall('w-fridge-top');
    expect(top.start).toEqual(wall('w-niche-west').start);
    expect(top.end[0]).toBeCloseTo(3.236, 9);
    expect(top).toMatchObject({ thickness: 0.07, height: 2.5 });
    const f = rect('kitchen-fridge-f');
    near(f.minY - (top.start[1] + top.thickness / 2), 0.005); // 5 mm below the partition: the 66 cm fridge and the open shelf share the 1 m niche
    expect(rect('kitchen-niche-shelf').minY - f.maxY).toBeGreaterThanOrEqual(0); // the shelf against the column, behind the fridge
    near(f.maxX, 3.909); // against the east wall
    expect(f.minX).toBeGreaterThanOrEqual(3.236 - 1e-9);
    expect(frontOf(item('kitchen-fridge-f').rotation)[0]).toBeCloseTo(-1, 9);
    expect(penetration(f.pts, wallRect('w-fridge-top'))).toBeLessThan(1e-3);
    // the recess is open on its west side and below the fridge: nothing else stands in front of the door
    const swept: Vec2[] = [[f.minX - 0.65, f.minY], [f.minX, f.minY], [f.minX, f.maxY], [f.minX - 0.65, f.maxY]];
    for (const id of Object.keys(FIXTURE_ITEMS)) if (id !== 'kitchen-fridge-f' && item(id).mount !== 'wall') expect(penetration(swept, rect(id).pts), id).toBeLessThan(1e-3);
  });

  it('hangs two wall units over the sink so that the top of the kit is 2.062 m, above the worktop', () => {
    for (const id of ['kitchen-wall-est-1', 'kitchen-wall-est-2']) {
      const it = item(id);
      expect(it).toMatchObject({ mount: 'wall', elevation: 1.462 });
      expect(it.elevation).toBeGreaterThanOrEqual(0.9 + 0.5);
      near(it.elevation + it.dims!.h, 2.062); // floor to the top of the wall units: 43.8 cm below the 2.5 m ceiling (laser-measured)
      near(rect(id).maxY, 8.28);
      expect(it.elevation + it.dims!.h).toBeLessThan(wall('w-south').height);
    }
  });
});

describe('bathroom and WC, transcribed from the plan', () => {
  it('puts the bathtub in the niche, long side against the niche wall, taps at the north end', () => {
    const t = rect('sdb-bathtub');
    near(t.minX, wall('w-niche-west').start[0] + wall('w-niche-west').thickness / 2); // 3.979
    near(t.maxX - t.minX, 0.71);
    near(t.maxY, 8.28);
    expect(t.maxY - t.minY).toBeGreaterThan(1.55);
    expect(t.minY).toBeGreaterThanOrEqual(wall('w-niche-north').start[1] + wall('w-niche-north').thickness / 2 - 1e-9); // 6.582
    expect(frontOf(item('sdb-bathtub').rotation)[0]).toBeCloseTo(1, 9); // long side faces east, into the room
    // taps at the north end: local +x is north at rotation 90
    expect(item('sdb-bathtub').mesh).toMatchObject({ params: { tapEnd: 'right' } });
  });

  it('has the washbasin vanity beside the tub against the south wall facing north, and the LL washing-machine slot at the east wall', () => {
    const v = rect('sdb-vanity-basin');
    near(v.minX - rect('sdb-bathtub').maxX, 0.026); // 2.6 cm between the tub's open side and the vanity (surveyed)
    near(v.maxY, 8.19); // 9 cm off the south wall: the drain and supply pipes run behind it
    expect(frontOf(item('sdb-vanity-basin').rotation)[1]).toBeCloseTo(-1, 9);
    const ll = rect('sdb-washing-machine-ll');
    near(wall('w-sdb-east').start[0] - wall('w-sdb-east').thickness / 2 - ll.maxX, 0.058); // surveyed: 5.8 cm off the east wall's inner face (6.618)
    near(8.28 - ll.maxY, 0); // and flush with the south wall
    near(ll.maxX - ll.minX, 0.5); // 0.5 deep: its front edge is the east side of the standpipe (x 6.06), 0.6 wide between the column and the south wall
    near(ll.maxY - ll.minY, 0.6);
    // the slot is reserved: it is a locked placeholder so the designer cannot put furniture there
    expect(item('sdb-washing-machine-ll').locked).toBe(true);
  });

  it('the vanity stands on legs with its top at 0.82, the oak-effect mirror panel is flush with its east edge, the white worktop runs on from there to the east wall on two brackets', () => {
    const v = rect('sdb-vanity-basin');
    const m = rect('sdb-vanity-mirror');
    const wt = rect('sdb-wm-worktop');
    expect(item('sdb-vanity-basin').mesh).toMatchObject({ params: { kind: 'vanity', basin: 'integrated', shape: 'rect', finish: 'light-oak', legs: true } });
    near(item('sdb-vanity-basin').dims!.h - 0.1, 0.82); // the top surface: the overall height counts the mixer, 10 cm above it
    near(8.28 - v.minY - 0.46, 0.09); // it stands 9 cm off the wall: the plumbing runs behind it
    near(m.maxX, v.maxX); // photos 0091 / 0146: the panel starts where the vanity ends
    near(m.maxY, 8.28);
    near(item('sdb-vanity-mirror').elevation, 0.82); // down to the vanity top
    expect(item('sdb-vanity-mirror').elevation + item('sdb-vanity-mirror').dims!.h).toBeCloseTo(1.9, 6);
    expect(item('sdb-vanity-mirror').mesh).toMatchObject({ params: { finish: 'light-oak', rail: 0.16 } });
    // worktop: 0.56 deep against the south wall, from the vanity's east edge to the inner face of the east wall, top at 0.85, clear of the column (7.68)
    near(wt.minX, v.maxX);
    near(wt.maxX, wall('w-sdb-east').start[0] - wall('w-sdb-east').thickness / 2);
    near(wt.maxY, 8.28);
    near(wt.maxY - wt.minY, 0.56);
    expect(wt.minY).toBeGreaterThan(wall('w-sdb-column').end[1]);
    near(item('sdb-wm-worktop').elevation + item('sdb-wm-worktop').dims!.h, 0.85);
    // two L brackets under it, 7 cm in from each end, their tops at the underside of the slab; the machine slot fits under the slab
    for (const [id, x] of [['sdb-wm-bracket-west', wt.minX + 0.07], ['sdb-wm-bracket-east', wt.maxX - 0.07 + 0.02]] as const) {
      const b = rect(id);
      expect(Math.abs((b.minX + b.maxX) / 2 - x), id).toBeLessThan(0.025);
      near(b.maxY, 8.28);
      near(item(id).elevation + item(id).dims!.h, item('sdb-wm-worktop').elevation);
    }
    expect(item('sdb-washing-machine-ll').dims!.h).toBeLessThanOrEqual(item('sdb-wm-worktop').elevation + 0.01);
  });

  it('the beige PVC pipes hug the south wall behind the vanity: the drain from the machine standpipe to the basin trap, the supply in front of it with its valve at the bay', () => {
    const drain = rect('sdb-pipe-drain');
    const supply = rect('sdb-pipe-supply');
    near(drain.maxY, 8.28); // against the wall face
    near(supply.maxY, drain.minY); // the supply stands right in front of the drain
    for (const id of ['sdb-pipe-drain', 'sdb-pipe-supply']) {
      const it = item(id);
      expect(it.mount, id).toBe('wall');
      expect(it.elevation + it.dims!.h, id).toBeLessThanOrEqual(item('sdb-wm-bracket-west').elevation); // all under the worktop brackets
      expect(rect(id).maxX, id).toBeLessThanOrEqual(rect('sdb-washing-machine-ll').minX + 1e-6); // and clear of the machine slot
      expect(rect(id).minX, id).toBeGreaterThan(rect('sdb-vanity-basin').minX); // they run under the vanity
    }
    expect(drain.minX).toBeLessThan(rect('sdb-vanity-basin').maxX);
  });

  it('puts the toilet against the east wall of the WC with at least 0.55 m free in front of it (surveyed: 0.59 m)', () => {
    const t = rect('wc-toilet');
    near(t.maxX, 10.05);
    expect(frontOf(item('wc-toilet').rotation)[0]).toBeCloseTo(-1, 9);
    const wcWest = 8.75;
    expect(t.minX - wcWest).toBeGreaterThanOrEqual(0.55); // RoomPlan toilet 0.71 deep in a 1.30 m WC
    // the door-wc swing does not reach the toilet or its front strip
    const strip: Vec2[] = [[t.minX - 0.55, t.minY], [t.minX, t.minY], [t.minX, t.maxY], [t.minX - 0.55, t.maxY]];
    expect(penetration(t.pts, wallRect('w-ch1-south'))).toBeLessThan(1e-3);
    for (const z of openingZones(scene).filter((x) => x.openingId === 'door-wc')) expect(penetration(t.pts, z.polygon), z.kind).toBeLessThan(1e-3);
    expect(penetration(strip, wallRect('w-wc-west'))).toBeLessThan(1e-3);
  });

  it('recesses the electrical panel TE (a hall-facing cupboard) in the north-east corner of the SDB, front onto the Entrée', () => {
    const it = item('te-electrical-panel');
    expect(it).toMatchObject({ roomId: 'entree', mount: 'floor', locked: true, rotation: 180, mesh: { params: { doors: 2, doorType: 'hinged', h: 2.5 } } }); // full height: the wall gap above it is closed
    expect(frontOf(it.rotation)[1]).toBeCloseTo(-1, 9); // front faces -y, onto the Entrée
    const r = rect('te-electrical-panel');
    const west = wall('w-te-west');
    const south = wall('w-te-south');
    const east = wall('w-sdb-east-upper');
    const north = wall('w-sdb-north');
    // w-sdb-north stops at the cupboard's west wall (its end is w-te-west's start), w-te-south runs east to the upper east wall
    near(north.end[0], west.start[0]);
    near(south.end[0], east.start[0]);
    expect(scene.walls.find((w) => w.id === 'w-sdb-north-east')).toBeUndefined(); // the 7 cm stub no longer exists
    near(r.maxY - r.minY, 0.302);
    near(r.minY, north.start[1] - north.thickness / 2); // front flush with the hall face of w-sdb-north
    // snug inside the recess: against the west and south walls, and against the east wall's inner face
    near(r.minX, west.start[0] + west.thickness / 2);
    near(r.maxY, south.start[1] - south.thickness / 2);
    near(r.maxX, east.start[0] - east.thickness / 2);
    for (const id of ['w-te-west', 'w-te-south', 'w-sdb-east-upper']) expect(penetration(r.pts, wallRect(id)), id).toBeLessThan(1e-3);
    // the cupboard sits between the recess walls, east of the SDB door span (5.466 to 6.266) and clear of its swing and the entry's
    const sdbDoor = scene.openings.find((o) => o.id === 'door-sdb')!;
    expect(r.minX).toBeGreaterThan(north.start[0] + sdbDoor.offset + sdbDoor.width / 2);
    for (const z of openingZones(scene).filter((x) => x.openingId === 'door-sdb' || x.openingId === 'door-entry')) expect(penetration(r.pts, z.polygon), `${z.openingId} ${z.kind}`).toBeLessThan(1e-3);
    // 0.6 m of clear floor in front of it, in the Entrée
    const ctx = layoutContext(scene);
    const front: Vec2[] = [[r.minX, r.minY - 0.6], [r.maxX, r.minY - 0.6], [r.maxX, r.minY], [r.minX, r.minY]];
    for (const b of ctx.boxes) if (b.id !== it.id && b.mount !== 'wall') expect(penetration(front, b.footprint), b.id).toBeLessThan(1e-3);
  });
});

describe('structural columns: kitchen, Chambre 1 and SDB', () => {
  /** Axis-aligned bounds of a wall rectangle. */
  const box = (id: string) => {
    const pts = wallRect(id);
    return { minX: Math.min(...pts.map((p) => p[0])), maxX: Math.max(...pts.map((p) => p[0])), minY: Math.min(...pts.map((p) => p[1])), maxY: Math.max(...pts.map((p) => p[1])), pts };
  };

  it.each([
    ['w-kitchen-column', 3.145, 3.909, 7.64, 8.28],
    ['w-ch1-column', 9.5, 10.05, 3.897, 4.6],
    ['w-sdb-column', 6.316, 6.967, 6.867, 7.68],
  ])('%s is a structural wall rectangle at x %f-%f, y %f-%f', (id, x0, x1, y0, y1) => {
    expect(wall(id).structural).toBe(true);
    const b = box(id);
    near(b.minX, x0);
    near(b.maxX, x1);
    near(b.minY, y0);
    near(b.maxY, y1);
  });

  it('the kitchen column fills the box between the sink and the bathroom niche wall; the third wall unit is gone', () => {
    const b = box('w-kitchen-column');
    near(b.maxX - b.minX, 0.764);
    near(b.maxY - b.minY, 0.64);
    near(b.minX, rect('kitchen-sink-tri').maxX); // flush against the sink
    near(b.maxX, wall('w-niche-west').start[0] - wall('w-niche-west').thickness / 2); // and against the niche wall's face (3.909)
    expect(scene.items.find((i) => i.id === 'kitchen-wall-est-3')).toBeUndefined();
    for (const id of ['kitchen-cooktop-cui', 'kitchen-sink-tri']) expect(penetration(rect(id).pts, b.pts), id).toBeLessThan(1e-3);
  });

  it('the Chambre 1 column is flush with the placard and with the outer east wall', () => {
    const b = box('w-ch1-column');
    near(b.minX, rect('placard-ch1').maxX); // fills the gap between the placard and the east wall
    near(b.maxX, wall('w-east').start[0] - wall('w-east').thickness / 2);
    near(b.maxY, wall('w-ch1-south').start[1]); // runs down to the axis of w-ch1-south (4.6), past the Chambre 1 polygon's south edge (4.565)
    near(b.maxX - b.minX, 0.55);
    expect(penetration(rect('placard-ch1').pts, b.pts)).toBeLessThan(1e-3);
  });

  it('the SDB column stands against the east wall, flush with the LL washing machine', () => {
    const b = box('w-sdb-column');
    near(b.maxX, wall('w-sdb-east-upper').start[0] - wall('w-sdb-east-upper').thickness / 2); // against the inner face of w-sdb-east-upper (6.967)
    const ll = rect('sdb-washing-machine-ll');
    near(b.maxY, wall('w-sdb-east').start[1]); // its south face is where the lower east wall starts (7.68)
    near(ll.minY - b.maxY, 0, 1e-6); // the 60 cm bay: the washing machine is flush between the column (7.68) and the south wall (8.28)
    expect(penetration(ll.pts, b.pts)).toBeLessThan(1e-3);
    // and it leaves the TE recess walls alone
    for (const id of ['w-te-west', 'w-te-south']) expect(penetration(box(id).pts, b.pts), id).toBeLessThan(1e-3);
  });
});

describe('radiators (chauffage), from the home video and the user\'s wall list', () => {
  /** Seen from inside the room, facing the wall: `left` is the direction of the left end of the wall run, `limit` the coordinate of that end on the axis of `left`. */
  const RADIATORS = [
    { id: 'heat-ch1-north', wall: 'w-north', room: 'ch1', kind: 'panel', front: [0, 1], left: [-1, 0], limit: 6.91, gap: 0.32, window: 'win-ch1' },
    { id: 'heat-alcove-north', wall: 'w-north', room: 'alcove', kind: 'panel', front: [0, 1], left: [-1, 0], limit: 0, window: 'win-alcove' },
    { id: 'heat-ch2-east', wall: 'w-ch2-ch1', room: 'ch2', kind: 'panel', front: [-1, 0], left: [0, -1], limit: 0, window: 'win-ch2' },
    { id: 'heat-sejour-east', wall: 'w-sejour-ch2', room: 'sejour', kind: 'panel', front: [-1, 0], left: [0, -1], limit: 2.27 },
  ] as const;

  it.each(RADIATORS)('$id is a locked wall-mounted $kind radiator on $wall, room side, 15 cm off the floor', (r) => {
    const it = item(r.id);
    expect(it).toMatchObject({ locked: true, mount: 'wall', roomId: r.room, mesh: { kind: 'parametric', generator: 'radiator', params: { kind: r.kind } } });
    expect(it.product).toBeUndefined();
    expect(it.elevation).toBeGreaterThanOrEqual(0.15);
    expect(it.elevation).toBeLessThanOrEqual(0.3);
    const f = frontOf(it.rotation);
    near(f[0], r.front[0]);
    near(f[1], r.front[1]);
    // the back touches the wall face on the room side
    const w = wall(r.wall);
    const len = wallLength(w);
    const dir: Vec2 = [(w.end[0] - w.start[0]) / len, (w.end[1] - w.start[1]) / len];
    const faceDist = Math.abs((it.position[0] - w.start[0]) * dir[1] - (it.position[1] - w.start[1]) * dir[0]) - itemDims(it).d / 2;
    near(faceDist, w.thickness / 2, 0.003);
    // within the left end of the wall run, as seen from the room
    const pts = rect(r.id).pts;
    // the extreme of the radiator along `left` is at most 0.2 m from the end of the run
    const extreme = Math.max(...pts.map((p) => p[0] * r.left[0] + p[1] * r.left[1]));
    const limit = r.limit * (r.left[0] + r.left[1]);
    if ('gap' in r) near(limit - extreme, r.gap, 1e-6); // surveyed: the Chambre 1 radiator is 32 cm from the left end of its wall run
    else expect(limit - extreme, r.id).toBeLessThanOrEqual(0.2 + 1e-9);
    expect(limit - extreme, r.id).toBeGreaterThanOrEqual(-1e-9);
  });

  it('the SDB shelf niche (east wall, between the TE partition and the column) holds the 1.1 m towel radiator facing south and open shelves above', () => {
    const te = wall('w-te-south');
    const col = wallRect('w-sdb-column');
    const teFace = te.start[1] + te.thickness / 2; // south face of the TE partition
    const colFace = Math.min(...col.map((p) => p[1])); // north face of the column
    const east = wall('w-sdb-east-upper').start[0] - wall('w-sdb-east-upper').thickness / 2; // inner face of the upper east wall (6.967)
    near(colFace - teFace, 0.465, 1e-6); // measured width of the niche
    expect(scene.items.find((i) => i.id === 'heat-sdb-towel-2')).toBeUndefined(); // the photos show towel bars, no second radiator
    const a = rect('heat-sdb-towel');
    expect(item('heat-sdb-towel')).toMatchObject({ mount: 'wall', roomId: 'sdb', elevation: 0.25, dims: { h: 1.1 } });
    expect(a.maxX).toBeLessThanOrEqual(east + 1e-9);
    near(a.minY, teFace, 1e-6); // back on the south face of the TE partition, facing south
    near(frontOf(item('heat-sdb-towel').rotation)[1], 1);
    expect(a.minX).toBeGreaterThanOrEqual(Math.min(...col.map((p) => p[0])) - 1e-9);
    expect(colFace - a.maxY).toBeGreaterThan(0.25); // a clear 38 cm between the radiator and the column
    // the shelves hang over the niche, above the radiator, on the east wall
    const sh = rect('sdb-towel-shelves');
    near(sh.maxX, east);
    expect(sh.minY).toBeGreaterThanOrEqual(teFace - 1e-9);
    expect(sh.maxY).toBeLessThanOrEqual(colFace + 1e-9);
    expect(item('sdb-towel-shelves').elevation).toBeGreaterThanOrEqual(0.25 + 1.1);
    expect(item('sdb-towel-shelves').mesh).toMatchObject({ params: { niches: 2, finish: 'white' } }); // three boards (1.4 / 1.75 / 2.1), photos
    expect(validateLayout(scene, { roomId: 'sdb' }).violations.filter((v) => v.entityIds.some((e) => e.startsWith('heat-sdb-towel') || e === 'sdb-towel-shelves'))).toEqual([]);
  });

  it('stands clear of every window next to it and of every door swing, and inside its room', () => {
    for (const r of RADIATORS) {
      const rep = validateLayout(scene, { roomId: r.room });
      expect(rep.violations.filter((v) => v.entityIds.includes(r.id)), r.id).toEqual([]);
    }
    const win = (id: string) => scene.openings.find((o) => o.id === id)!;
    for (const r of RADIATORS) {
      if (!('window' in r)) continue;
      const o = win(r.window);
      const w = wall(o.wallId);
      const len = wallLength(w);
      const dir: Vec2 = [(w.end[0] - w.start[0]) / len, (w.end[1] - w.start[1]) / len];
      const c: Vec2 = [w.start[0] + dir[0] * o.offset, w.start[1] + dir[1] * o.offset];
      const wx0 = c[0] - o.width / 2;
      const wx1 = c[0] + o.width / 2;
      const pts = rect(r.id).pts;
      const rx0 = Math.min(...pts.map((p) => p[0]));
      const rx1 = Math.max(...pts.map((p) => p[0]));
      if (r.wall === 'w-north') expect(rx1 <= wx0 + 1e-9 || rx0 >= wx1 - 1e-9, r.id).toBe(true);
      else expect(rx0).toBeGreaterThan(wx1 - 1e-9); // the ch2 window ends before the radiator wall
    }
  });

  it('the ch2 radiator is next to the window, the others sit in the left corner of their wall', () => {
    const o = scene.openings.find((x) => x.id === 'win-ch2')!;
    const w = wall(o.wallId);
    const winEast = w.start[0] + o.offset + o.width / 2;
    const r = rect('heat-ch2-east');
    expect(r.minX - winEast).toBeLessThan(0.3); // radiator back is just past the window's east jamb
    expect(r.minY).toBeLessThan(0.3);
  });

  it('keeps 15 cm free in front: furniture there is refused by validate_layout, a rug is not, and a shelf above is fine', () => {
    const base: Scene = JSON.parse(JSON.stringify(scene));
    const r = item('heat-ch1-north');
    const add = (extra: Partial<Item> & { id: string }): Scene => {
      const it: Item = { assetId: 'param:sideboard', position: [r.position[0], r.position[1] + 0.05 + 0.1 + 0.2], elevation: 0, rotation: 0, roomId: 'ch1', mount: 'floor', dims: { w: 0.8, d: 0.4, h: 0.5 }, mesh: { kind: 'parametric', generator: 'sideboard', params: { w: 0.8, d: 0.4, h: 0.5 } }, ...extra } as Item;
      return { ...base, items: [...base.items, it] };
    };
    // d 0.4 centred 0.35 off the wall face reaches 0.15 from the radiator front (wall face y = 0, radiator front at y = 0.1): inside the zone by 0.05
    const blocked = add({ id: 'sideboard-in-front', position: [r.position[0], 0.1 + 0.2 + 0.0 - 0.05] });
    expect(validateLayout(blocked, { roomId: 'ch1' }).violations.some((v) => v.entityIds.includes('heat-ch1-north') && v.entityIds.includes('sideboard-in-front'))).toBe(true);
    const clear = add({ id: 'sideboard-clear', position: [r.position[0], 0.1 + 0.15 + 0.2 + 0.01] });
    expect(validateLayout(clear, { roomId: 'ch1' }).violations.filter((v) => v.entityIds.includes('sideboard-clear'))).toEqual([]);
    const above = add({ id: 'shelf-above', mount: 'wall', elevation: 1.2, dims: { w: 0.8, d: 0.25, h: 0.3 }, position: [r.position[0], 0.125], mesh: { kind: 'parametric', generator: 'sideboard', params: { w: 0.8, d: 0.25, h: 0.3 } } });
    expect(validateLayout(above, { roomId: 'ch1' }).violations.filter((v) => v.entityIds.includes('shelf-above'))).toEqual([]);
  });

  it('radiators cost EUR 0 (existing furniture) and are not purchasable', () => {
    const bom = billOfMaterials(scene);
    for (const r of RADIATORS) expect(bom.lines.find((l) => l.itemId === r.id), r.id).toMatchObject({ locked: true, existing: true, amount: 0 });
  });
});
