import { describe, expect, it } from 'vitest';
import charme from '../fixtures/charme-3205.flat.json';
import { parseScene } from './parse';
import { paintAreas } from './paint';
import type { Scene } from './schema';

function parse(input: unknown): Scene {
  const r = parseScene(input);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.scene;
}

const wall = (id: string, start: [number, number], end: [number, number]) => ({ id, start, end, thickness: 0.2, height: 2.5 });

/** A 4 x 3 m room drawn on the inner faces of 20 cm walls, 2.5 m high: a 1.2 x 1.35 m window (sill 0.9) and a 0.8 x 2.04 m door. */
function box(extra: Record<string, unknown> = {}): Scene {
  return parse({
    version: 1,
    name: 'box',
    site: { northAngle: 0, latitude: 48.85, longitude: 2.35 },
    walls: [wall('n', [-0.1, -0.1], [4.1, -0.1]), wall('e', [4.1, -0.1], [4.1, 3.1]), wall('s', [4.1, 3.1], [-0.1, 3.1]), wall('w', [-0.1, 3.1], [-0.1, -0.1])],
    rooms: [{ id: 'r', name: 'Room', type: 'living', polygon: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
    openings: [
      { id: 'win', wallId: 'n', type: 'window', offset: 2.1, width: 1.2, height: 1.35, sill: 0.9 },
      { id: 'door', wallId: 's', type: 'door', offset: 1, width: 0.8, height: 2.04 },
    ],
    ...extra,
  });
}

describe('paintAreas', () => {
  it('counts the walls floor to ceiling along the outline, less the openings, and the ceiling', () => {
    const p = paintAreas(box());
    const [room] = p.rooms;
    expect(room!.wallLength).toBeCloseTo(14);
    expect(room!.height).toBe(2.5);
    expect(room!.openings).toBeCloseTo(1.2 * 1.35 + 0.8 * 2.04);
    expect(room!.paintedWalls).toBeCloseTo(14 * 2.5 - 1.62 - 1.632);
    expect(room!.ceiling).toBeCloseTo(12);
    expect(p.total).toBeCloseTo(room!.paintedWalls + 12);
  });

  it('counts a tiled face apart and skips a wood ceiling', () => {
    const p = paintAreas(
      box({
        materials: [{ id: 'tiles', name: 'Tiles', kind: 'texture', textureUrl: 'lib:white-tiles', color: '#ffffff' }, { id: 'wood', name: 'Wood', kind: 'texture', textureUrl: 'lib:oak-parquet', color: '#a07040' }],
        walls: [{ ...wall('n', [-0.1, -0.1], [4.1, -0.1]), finish: { right: 'tiles' } }, wall('e', [4.1, -0.1], [4.1, 3.1]), wall('s', [4.1, 3.1], [-0.1, 3.1]), wall('w', [-0.1, 3.1], [-0.1, -0.1])],
        rooms: [{ id: 'r', name: 'Room', type: 'living', polygon: [[0, 0], [4, 0], [4, 3], [0, 3]], ceilingMaterial: 'wood' }],
      }),
    );
    const [room] = p.rooms;
    // the north wall's room side (its right, walking west to east with y down) is tiled: 4 m x 2.5 m less the window
    expect(room!.otherWalls).toBeCloseTo(10 - 1.62);
    expect(room!.paintedWalls).toBeCloseTo(10 * 2.5 - 1.632);
    expect(room!.ceilingPainted).toBe(false);
    expect(p.ceilings).toBe(0);
  });

  it('gives the Charme flat plausible figures and leaves the balcony out', () => {
    const scene = parse(charme);
    const p = paintAreas(scene);
    const balconies = scene.rooms.filter((r) => r.type === 'balcony').map((r) => r.id);
    expect(p.rooms.some((r) => balconies.includes(r.roomId))).toBe(false);
    expect(p.rooms.length).toBe(scene.rooms.length - balconies.length);
    // ceilings = the indoor floor area; walls of a ~74 m² flat at 2.5 m: between 1.5 and 3 times the floor area
    const indoor = p.rooms.reduce((s, r) => s + r.ceiling, 0);
    expect(p.ceilings).toBeCloseTo(indoor, 1);
    expect(p.paintedWalls + p.otherWalls).toBeGreaterThan(1.5 * indoor);
    expect(p.paintedWalls + p.otherWalls).toBeLessThan(3 * indoor);
    for (const r of p.rooms) {
      expect(r.paintedWalls + r.otherWalls).toBeGreaterThan(0);
      expect(r.openings).toBeLessThan(r.wallLength * r.height);
    }
    console.info(JSON.stringify({ ...p, rooms: p.rooms.map((r) => `${r.name}: walls ${r.paintedWalls}+${r.otherWalls}, ceiling ${r.ceiling}, openings ${r.openings}, len ${r.wallLength}`) }, null, 1));
  });
});
