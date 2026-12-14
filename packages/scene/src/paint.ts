import { edgeCoverage, roomCeilingHeight } from './geometry/floors';
import { ceilingMaterial, wallFaceMaterial } from './geometry/materials';
import { polygonArea } from './measure';
import type { Room, Scene, Vec2, Wall } from './schema';
import { wallLeftNormal, wallLength } from './schema';
import { roomStats } from './stats';
import { pointInPolygon } from './validate';

/**
 * Surfaces to paint, per room and for the whole flat: the inside faces of the walls (from floor to ceiling, openings taken out)
 * and the ceilings. Balconies are outdoors and left out.
 *
 * Measured on the room outline: a polygon on the inner wall faces (as in the Charme fixture) gives net figures; one drawn on
 * wall centrelines overstates them by about half a wall thickness per side. Only the stretches of the outline backed by a wall
 * count (an open-plan boundary between two rooms has no face). A door or a passage is taken out of both rooms it joins; a
 * window or a door is cut at the ceiling. Skirting boards and reveals are ignored.
 *
 * A face whose finish is a `texture` material (tiles, wallpaper, wood panelling) is counted apart in `otherWalls`: it is not
 * painted. Every other finish (a `paint` material, a builtin or an unknown id) counts as paint.
 */
export interface RoomPaintArea {
  roomId: string;
  name: string;
  /** Floor-to-ceiling height used (m). */
  height: number;
  /** Length of the outline backed by walls (m). */
  wallLength: number;
  /** Doors, windows and passages taken out of the walls (m²). */
  openings: number;
  /** Net wall area with a paint finish (m²). */
  paintedWalls: number;
  /** Net wall area with another finish: tiles, wallpaper, panelling (m²). */
  otherWalls: number;
  /** Ceiling area (m²): the room outline. */
  ceiling: number;
  /** Whether the ceiling has a paint finish (a `texture` ceiling, such as wood, is not painted). */
  ceilingPainted: boolean;
}

export interface PaintAreas {
  rooms: RoomPaintArea[];
  /** Net wall area to paint, all rooms (m²). */
  paintedWalls: number;
  /** Net wall area with another finish (m²). */
  otherWalls: number;
  /** Ceiling area to paint (m²). */
  ceilings: number;
  /** Walls + ceilings to paint (m²). */
  total: number;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

function isPainted(scene: Pick<Scene, 'materials'>, materialId: string): boolean {
  return scene.materials.find((m) => m.id === materialId)?.kind !== 'texture';
}

/** Which side of `wall` faces the room whose outline edge runs from `a` to `b`. */
function sideFacing(wall: Wall, a: Vec2, b: Vec2): 'left' | 'right' {
  const n = wallLeftNormal(wall);
  const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return (mid[0] - wall.start[0]) * n[0] + (mid[1] - wall.start[1]) * n[1] >= 0 ? 'left' : 'right';
}

/** Wall stretches of one edge, each assigned once (two walls meeting at a corner both reach it): `[wall, length]`. */
function edgeStretches(walls: readonly Wall[], a: Vec2, b: Vec2): [Wall, number][] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 1e-9) return [];
  const ux = (b[0] - a[0]) / length;
  const uy = (b[1] - a[1]) / length;
  const intervals = edgeCoverage(walls, a, b)
    .walls.map((wall): [Wall, number, number] => {
      const s0 = (wall.start[0] - a[0]) * ux + (wall.start[1] - a[1]) * uy;
      const s1 = (wall.end[0] - a[0]) * ux + (wall.end[1] - a[1]) * uy;
      return [wall, Math.max(0, Math.min(s0, s1) - wall.thickness / 2), Math.min(length, Math.max(s0, s1) + wall.thickness / 2)];
    })
    .sort((x, y) => x[1] - y[1]);
  const out: [Wall, number][] = [];
  let cursor = 0;
  for (const [wall, lo, hi] of intervals) {
    const from = Math.max(lo, cursor);
    if (hi > from) out.push([wall, hi - from]);
    cursor = Math.max(cursor, hi);
  }
  return out;
}

function roomPaintArea(scene: Scene, room: Room): RoomPaintArea {
  const height = roomCeilingHeight(scene, room);
  let wallLen = 0;
  let painted = 0;
  let other = 0;
  const n = room.polygon.length;
  for (let i = 0; i < n; i++) {
    const a = room.polygon[i]!;
    const b = room.polygon[(i + 1) % n]!;
    for (const [wall, len] of edgeStretches(scene.walls, a, b)) {
      wallLen += len;
      const area = len * height;
      if (isPainted(scene, wallFaceMaterial(scene, wall, sideFacing(wall, a, b), room.id))) painted += area;
      else other += area;
    }
  }
  let openings = 0;
  for (const o of roomStats(scene, room.id)?.openings ?? []) {
    const wall = scene.walls.find((w) => w.id === o.wallId)!;
    const cut = o.width * Math.max(0, Math.min(o.height, height - o.sill));
    if (cut <= 0) continue;
    openings += cut;
    // the face the opening is cut from: the side of the wall the room lies on
    const len = wallLength(wall);
    const centre: Vec2 = [wall.start[0] + ((wall.end[0] - wall.start[0]) * o.offset) / len, wall.start[1] + ((wall.end[1] - wall.start[1]) * o.offset) / len];
    const nrm = wallLeftNormal(wall);
    const probe: Vec2 = [centre[0] + nrm[0] * (wall.thickness / 2 + 0.05), centre[1] + nrm[1] * (wall.thickness / 2 + 0.05)];
    const side = pointInPolygon(probe, room.polygon) ? 'left' : 'right';
    if (isPainted(scene, wallFaceMaterial(scene, wall, side, room.id))) painted -= cut;
    else other -= cut;
  }
  return {
    roomId: room.id,
    name: room.name,
    height,
    wallLength: round2(wallLen),
    openings: round2(openings),
    paintedWalls: round2(Math.max(0, painted)),
    otherWalls: round2(Math.max(0, other)),
    ceiling: round2(polygonArea(room.polygon)),
    ceilingPainted: isPainted(scene, ceilingMaterial(scene, room)),
  };
}

/** Wall and ceiling areas to paint, per room (balconies left out) and in total; see `RoomPaintArea`. */
export function paintAreas(scene: Scene): PaintAreas {
  const rooms = scene.rooms.filter((r) => r.type !== 'balcony' && r.polygon.length >= 3).map((r) => roomPaintArea(scene, r));
  const sum = (f: (r: RoomPaintArea) => number) => round2(rooms.reduce((s, r) => s + f(r), 0));
  const paintedWalls = sum((r) => r.paintedWalls);
  const ceilings = sum((r) => (r.ceilingPainted ? r.ceiling : 0));
  return { rooms, paintedWalls, otherWalls: sum((r) => r.otherWalls), ceilings, total: round2(paintedWalls + ceilings) };
}
