import { describe, expect, it } from 'vitest';
import type { Scene } from '@flat/scene';
import { castToWalls, itemMeasures, labelAnchor, measureTargetAt, openingMeasures, roomAreaLabels, wallFaceSegments } from './plan-measures';

const wall = (id: string, start: [number, number], end: [number, number], thickness = 0.2) => ({ id, start, end, thickness, height: 2.6, finish: {} });

/** A 4 x 3 m room on wall centrelines (inner faces 0.1 m in): a 1.2 m window on the north wall, 0.9 m from its west inner corner. */
function box(): Scene {
  return {
    walls: [wall('n', [0, 0], [4, 0]), wall('e', [4, 0], [4, 3]), wall('s', [4, 3], [0, 3]), wall('w', [0, 3], [0, 0])],
    rooms: [{ id: 'r', name: 'Séjour', type: 'living', polygon: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
    // centre at 0.1 (inner face of the west wall) + 0.9 + 0.6
    openings: [{ id: 'win', wallId: 'n', type: 'window', offset: 1.6, width: 1.2, height: 1.35, sill: 0.9 }],
    items: [{ id: 'sofa', assetId: 'param:sofa', position: [2, 2], elevation: 0, rotation: 0, dims: { w: 2, d: 0.9, h: 0.8 } }],
  } as unknown as Scene;
}

const byLabel = (m: { dimensions: { kind: string; label: string }[] }, kind: string) => m.dimensions.filter((d) => d.kind === kind).map((d) => d.label).sort();

describe('room area labels', () => {
  it('gives each room its polygon area and a point inside it', () => {
    const [label] = roomAreaLabels(box());
    expect(label).toMatchObject({ roomId: 'r', name: 'Séjour', area: 12 });
    expect(label!.anchor[0]).toBeCloseTo(2);
    expect(label!.anchor[1]).toBeCloseTo(1.5);
  });

  it('keeps the label of an L-shaped room inside the room, away from the inner corner', () => {
    const l: [number, number][] = [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]];
    const [x, y] = labelAnchor(l);
    const inside = (x >= 0 && x <= 4 && y >= 0 && y <= 1) || (x >= 0 && x <= 1 && y >= 0 && y <= 4);
    expect(inside).toBe(true);
  });
});

describe('castToWalls', () => {
  it('finds the nearest wall face ahead and ignores faces running alongside', () => {
    const segs = wallFaceSegments(box());
    expect(castToWalls(segs, [2, 1.5], [1, 0])).toBeCloseTo(1.9); // to the inner face of the east wall at x = 3.9
    expect(castToWalls(segs, [2, 0.102], [-1, 0])).toBeCloseTo(1.9);
    expect(castToWalls(segs, [10, 10], [1, 0])).toBeNull();
  });
});

describe('measureTargetAt', () => {
  it('picks the opening within its wall band, the item under the pointer, nothing over bare floor', () => {
    const s = box();
    expect(measureTargetAt(s, [1.6, 0.05])).toEqual({ kind: 'opening', id: 'win' });
    expect(measureTargetAt(s, [1.6, 0.17])).toEqual({ kind: 'opening', id: 'win' }); // just beyond the face
    expect(measureTargetAt(s, [3.5, 0])).toBeNull(); // on the wall, past the window
    expect(measureTargetAt(s, [2.5, 2.1])).toEqual({ kind: 'item', id: 'sofa' });
    expect(measureTargetAt(s, [2, 1])).toBeNull();
  });

  it('prefers the smaller item where two overlap (the lamp on the table)', () => {
    const s = box();
    s.items.push({ id: 'lamp', assetId: 'param:lamp', position: [2.2, 2], elevation: 0.8, rotation: 0, dims: { w: 0.3, d: 0.3, h: 0.5 } } as never);
    expect(measureTargetAt(s, [2.2, 2])).toEqual({ kind: 'item', id: 'lamp' });
  });
});

describe('openingMeasures', () => {
  it('measures the window width, each jamb to the next wall face and the room depth in front of it, on the room side only', () => {
    const m = openingMeasures(box(), 'win')!;
    expect(byLabel(m, 'size')).toEqual(['1.20 m']);
    // west jamb at x = 1.0 -> inner face of the west wall at 0.1; east jamb at 2.2 -> 3.9
    expect(byLabel(m, 'gap')).toEqual(['0.90 m', '1.70 m']);
    // inner face of the north wall (y = 0.1) to the inner face of the south wall (y = 2.9)
    expect(byLabel(m, 'depth')).toEqual(['2.80 m']);
    expect(m.info.text).toBe('Window 1.20 × 1.35 m · sill 0.90 m');
    expect(m.info.at[1]).toBeGreaterThan(0.1); // inside the room, not outside the facade
  });

  it('measures both sides of an interior wall', () => {
    const s = box();
    s.walls.push(wall('mid', [2.5, 0], [2.5, 3], 0.1) as never);
    s.rooms = [
      { id: 'a', name: 'A', type: 'living', polygon: [[0, 0], [2.5, 0], [2.5, 3], [0, 3]] },
      { id: 'b', name: 'B', type: 'bedroom', polygon: [[2.5, 0], [4, 0], [4, 3], [2.5, 3]] },
    ] as never;
    s.openings = [{ id: 'd', wallId: 'mid', type: 'door', offset: 1.5, width: 0.8, height: 2.04, sill: 0 }] as never;
    const m = openingMeasures(s, 'd')!;
    expect(byLabel(m, 'size')).toEqual(['0.80 m', '0.80 m']);
    expect(byLabel(m, 'gap')).toEqual(['1.00 m', '1.00 m', '1.00 m', '1.00 m']); // 1.1..1.9 along the wall, faces at 0.1 and 2.9
    expect(m.info.text).toBe('Door 0.80 × 2.04 m');
  });

  it('returns null for an unknown opening', () => {
    expect(openingMeasures(box(), 'nope')).toBeNull();
  });
});

describe('itemMeasures', () => {
  it('measures the clear distance from each side of the footprint to the wall in front of it', () => {
    const m = itemMeasures(box(), 'sofa')!;
    // x: 1..3 (faces 0.1 / 3.9), y: 1.55..2.45 (faces 0.1 / 2.9)
    expect(byLabel(m, 'gap')).toEqual(['0.45 m', '0.90 m', '0.90 m', '1.45 m']);
    expect(m.info.text).toBe('sofa · 2.00 × 0.90 m');
    expect(m.outline).toHaveLength(4);
  });

  it('follows the item rotation and skips a side pushed against a wall', () => {
    const s = box();
    // turned to face east, its back against the west wall face (x = 0.1): footprint x 0.1..1.0, y 1..3 -> clipped by the south face
    s.items = [{ id: 'bed', assetId: 'param:bed', position: [0.55, 1.5], elevation: 0, rotation: 90, dims: { w: 1.6, d: 0.9, h: 0.5 } }] as never;
    const m = itemMeasures(s, 'bed')!;
    const labels = byLabel(m, 'gap');
    expect(labels).toContain('2.90 m'); // front (east) face x = 1.0 -> 3.9
    expect(labels).toEqual(['0.60 m', '0.60 m', '2.90 m']); // north 0.7 -> 0.1, south 2.3 -> 2.9; the back is on the wall face
  });
});
