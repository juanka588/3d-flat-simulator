import { describe, expect, it } from 'vitest';
import type { MeshData } from '@flat/scene';
import { ITEM_MATERIALS } from '../materials/item-materials';
import { island } from './cabinets';

/** The island concept options: open shelf and wine-rack bays, and the swivel / extendable top (a "table-island"). */

const dimsOf = (raw: Record<string, unknown>) => island.describeParams(island.params.parse(raw)).dims;
const meshOf = (raw: Record<string, unknown>) => island.generate(island.params.parse(raw));
const materials = (m: MeshData) => new Set(m.groups.map((g) => g.materialId));

function bbox(m: MeshData) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, m.positions[i + a]!);
      max[a] = Math.max(max[a]!, m.positions[i + a]!);
    }
  }
  return { min, max };
}

const concept = { w: 1.3, d: 0.6, doors: 2, shelfBays: 1, wineBays: 1, topLength: 1.6, topWidth: 0.55 };

describe('island concept options', () => {
  it('options off leave the plain island as it was: same dims, no bottles', () => {
    expect(dimsOf({})).toEqual({ w: 1.26, d: 0.77, h: 0.9 });
    expect(materials(meshOf({})).has(ITEM_MATERIALS.glassSmoked)).toBe(false);
  });

  it('a wine bay brings bottles; shelf and wine bays stay inside the body box', () => {
    expect(materials(meshOf({ wineBays: 1 })).has(ITEM_MATERIALS.glassSmoked)).toBe(true);
    const raw = { shelfBays: 2, wineBays: 1 };
    expect(dimsOf(raw)).toEqual({ w: 1.26, d: 0.77, h: 0.9 });
    const { min, max } = bbox(meshOf(raw));
    expect(max[0]! - min[0]!).toBeCloseTo(1.26, 3);
    expect(max[1]).toBeCloseTo(0.9, 3);
  });

  it('keeps room for the doors when the island is short', () => {
    const m = meshOf({ w: 0.6, shelfBays: 3, wineBays: 1 });
    expect(bbox(m).max[0]! - bbox(m).min[0]!).toBeCloseTo(0.6, 3);
  });

  it('the swivel top goes from aligned (closed) to square to the island (a dining table); the box follows, centred, 0.9 m high', () => {
    const closed = dimsOf({ ...concept, topAngle: 0 });
    const open = dimsOf({ ...concept, topAngle: 90 });
    // closed: the 1.6 m top lies along the island (0.02 m behind its pivot post) and overhangs the far end
    expect(closed.w).toBeCloseTo(1.62, 3);
    expect(closed.d).toBeCloseTo(0.6, 3);
    // open: it points out of the stool side; the island box is 1.3 wide, the top reaches 1.6 - 0.275 m past the pivot axis
    expect(open.w).toBeCloseTo(1.3, 3);
    expect(open.d).toBeGreaterThan(open.w);
    for (const angle of [0, 30, 60, 90]) {
      const raw = { ...concept, topAngle: angle };
      const d = dimsOf(raw);
      const { min, max } = bbox(meshOf(raw));
      expect(d.h).toBe(0.9);
      expect(max[1]).toBeCloseTo(0.9, 3);
      expect(min[0]).toBeCloseTo(-d.w / 2, 3);
      expect(max[0]).toBeCloseTo(d.w / 2, 3);
      expect(min[2]).toBeCloseTo(-d.d / 2, 3);
      expect(max[2]).toBeCloseTo(d.d / 2, 3);
    }
  });

  it('is deterministic and the angle changes the geometry', () => {
    const hashOf = (m: MeshData) => Array.from(m.positions, (v) => v.toFixed(5)).join(',');
    expect(hashOf(meshOf({ ...concept, topAngle: 90 }))).toBe(hashOf(meshOf({ ...concept, topAngle: 90 })));
    expect(hashOf(meshOf({ ...concept, topAngle: 90 }))).not.toBe(hashOf(meshOf({ ...concept, topAngle: 0 })));
  });

  it('rejects an angle outside 0-90 and unknown options', () => {
    expect(island.params.safeParse({ topAngle: 91 }).success).toBe(false);
    expect(island.params.safeParse({ topAngle: -1 }).success).toBe(false);
    expect(island.params.safeParse({ rotation: 90 }).success).toBe(false);
  });
});

describe('island lateral worktop overhang', () => {
  const kitchen = { w: 1.8, d: 0.9, overhang: 0.3, sideOverhang: 0.6, drawers: 2, drawerLayout: 'row', doors: 0 };
  const boxes = (m: MeshData) => bbox(m);

  it('keeps the worktop as the outer box, whatever the overhang', () => {
    for (const at of ['left', 'right']) {
      expect(dimsOf({ ...kitchen, sideOverhangAt: at })).toEqual({ w: 1.8, d: 0.9, h: 0.9 });
      const { min, max } = boxes(meshOf({ ...kitchen, sideOverhangAt: at }));
      expect(max[0]! - min[0]!).toBeCloseTo(1.8, 3);
      expect(max[2]! - min[2]!).toBeCloseTo(0.9, 3);
      expect(max[1]).toBeCloseTo(0.9, 3);
    }
  });

  it('shortens the cabinet body by the overhang at the chosen end and stops it at 0.4 m', () => {
    const bodyX = (raw: Record<string, unknown>) => {
      // the dark plinth is exactly the body length
      const m = meshOf(raw);
      const g = m.groups.filter((gr) => gr.materialId === ITEM_MATERIALS.dark);
      let lo = Infinity;
      let hi = -Infinity;
      for (const gr of g) {
        for (let i = gr.start; i < gr.start + gr.count; i++) {
          const x = m.positions[m.indices[i]! * 3]!;
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
      return [lo, hi];
    };
    const [l0] = bodyX({ ...kitchen, sideOverhangAt: 'left', sideSupport: 'none' });
    expect(l0).toBeCloseTo(-0.9 + 0.6, 2);
    const [, r1] = bodyX({ ...kitchen, sideOverhangAt: 'right', sideSupport: 'none' });
    expect(r1).toBeCloseTo(0.9 - 0.6, 2);
    const [c0, c1] = bodyX({ w: 1, sideOverhang: 1.2, sideSupport: 'none', drawers: 0, doors: 1 });
    expect(c1! - c0!).toBeGreaterThanOrEqual(0.4 - 0.01);
  });

  it('a leg or panel appears only for overhangs above 0.5 m', () => {
    const tri = (raw: Record<string, unknown>) => meshOf(raw).indices.length;
    const base = tri({ ...kitchen, sideSupport: 'none' });
    expect(tri({ ...kitchen, sideSupport: 'leg' })).toBeGreaterThan(base);
    expect(tri({ ...kitchen, sideSupport: 'panel' })).toBeGreaterThan(base);
    expect(tri({ ...kitchen, sideOverhang: 0.4, sideSupport: 'leg' })).toBe(tri({ ...kitchen, sideOverhang: 0.4, sideSupport: 'none' }));
  });

  it('two row drawers add fronts side by side; stacked is the default', () => {
    expect(island.params.parse({}).drawerLayout).toBe('stacked');
    expect(island.params.parse({}).sideOverhang).toBe(0);
    expect(island.params.parse({}).sideOverhangAt).toBe('left');
    expect(meshOf({ ...kitchen }).indices.length).not.toBe(meshOf({ ...kitchen, drawerLayout: 'stacked' }).indices.length);
  });

  it('bays and the swivel top still work with the overhang at either end', () => {
    for (const at of ['left', 'right']) {
      const raw = { w: 1.8, d: 0.9, sideOverhang: 0.6, sideOverhangAt: at, shelfBays: 1, wineBays: 1, topLength: 1.4 };
      const d = dimsOf(raw);
      const { min, max } = boxes(meshOf(raw));
      expect(max[0]! - min[0]!).toBeCloseTo(d.w, 3);
    }
  });

  it('rejects out-of-range or unknown values', () => {
    expect(island.params.safeParse({ sideOverhang: 1.3 }).success).toBe(false);
    expect(island.params.safeParse({ sideOverhangAt: 'front' }).success).toBe(false);
    expect(island.params.safeParse({ sideSupport: 'wall' }).success).toBe(false);
    expect(island.params.safeParse({ drawerLayout: 'grid' }).success).toBe(false);
  });
});

describe('island METOD / MAXIMERA style (two 60 cm units, two high drawers each, beige framed fronts)', () => {
  const user = {
    w: 1.8, d: 0.9, h: 0.918, overhang: 0.3, sideOverhang: 0.6, sideOverhangAt: 'left', drawers: 2, drawerLayout: 'row', drawerRows: 2,
    plinthHeight: 0.08, worktopThickness: 0.038, frontFinish: 'beige', frontStyle: 'frame', finish: 'white',
  };
  it('keeps the outer box and uses beige fronts on a white carcass', () => {
    expect(dimsOf(user)).toEqual({ w: 1.8, d: 0.9, h: 0.918 });
    const m = meshOf(user);
    expect(bbox(m).max[1]).toBeCloseTo(0.918, 3);
    expect(materials(m).has(ITEM_MATERIALS.beige)).toBe(true);
    expect(materials(m).has(ITEM_MATERIALS.white)).toBe(true);
    expect(materials(m).size).toBeLessThanOrEqual(6);
  });
  it('frame fronts and handles are switchable; omitted frontFinish keeps the carcass finish', () => {
    const tris = (raw: Record<string, unknown>) => meshOf(raw).indices.length;
    expect(tris(user)).toBeGreaterThan(tris({ ...user, frontStyle: 'flat' }));
    expect(tris({ ...user, handles: false })).toBeLessThan(tris(user));
    expect(materials(meshOf({ ...user, frontFinish: undefined })).has(ITEM_MATERIALS.beige)).toBe(false);
  });
  it('worktopFinish oak changes the top material', () => {
    expect(materials(meshOf({ ...user, worktopFinish: 'oak' })).has(ITEM_MATERIALS.oak)).toBe(true);
    expect(island.params.safeParse({ frontFinish: 'pink' }).success).toBe(false);
  });
});
