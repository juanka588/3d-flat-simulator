import { frontOf, itemDims, pointInPolygon, rightOf, roomArea, wallLeftNormal, wallLength } from '@flat/scene';
import type { Opening, Scene, Vec2 } from '@flat/scene';
import { wallFootprints } from './structural-footprints';

/**
 * Plan measures for the top view (pure geometry, no three.js): the area label of every room and, for the window, door or item
 * under the pointer (or selected), dimension lines to the surrounding wall faces. Plan coordinates: `[x, y]` in metres, y down
 * (world X / Z).
 */

/** One dimension line on the plan, from `a` to `b`, with its text (`0.85 m`). */
export interface PlanDimension {
  a: Vec2;
  b: Vec2;
  label: string;
  /** `size`: the object's own width; `gap`: from the object to a wall face; `depth`: across the room in front of an opening. */
  kind: 'size' | 'gap' | 'depth';
}

export interface PlanMeasureSet {
  /** What is measured. */
  target: { kind: 'opening' | 'item'; id: string };
  dimensions: PlanDimension[];
  /** A short description placed at `at` (`Window 1.20 × 1.35 m · sill 0.90 m`). */
  info: { at: Vec2; text: string };
  /** Outline of the measured object on the plan (item footprint, opening span on the wall). */
  outline: Vec2[];
}

export interface RoomAreaLabel {
  roomId: string;
  name: string;
  /** Polygon area in m² (the figure shown in the properties panel). */
  area: number;
  /** A point well inside the room for the label. */
  anchor: Vec2;
}

/** Longest distance a measure ray looks for a wall (m); beyond it nothing is drawn. */
export const MEASURE_REACH_M = 12;
/** How far beyond the wall faces the pointer still picks an opening (m). */
const OPENING_PICK_MARGIN_M = 0.08;
/** Dimension lines of an opening run this far into the room, parallel to the wall face (m). */
const OPENING_DIM_INSET_M = 0.14;

export const formatMetres = (v: number): string => `${v.toFixed(2)} m`;
export const formatArea = (v: number): string => `${v.toFixed(2)} m²`;

const add = (p: Vec2, d: Vec2, s: number): Vec2 => [p[0] + d[0] * s, p[1] + d[1] * s];
const dot = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1];
const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];

function distanceToEdges(p: Vec2, polygon: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const ab = sub(b, a);
    const len2 = dot(ab, ab);
    const t = len2 < 1e-12 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t));
  }
  return best;
}

/**
 * A label point inside the polygon: the vertex average when it is comfortably inside (convex and near-convex rooms), else the
 * sampled point farthest from the outline (an L-shaped hall, whose centroid can fall outside or hug a corner).
 */
export function labelAnchor(polygon: readonly Vec2[]): Vec2 {
  const n = polygon.length;
  const mean: Vec2 = [polygon.reduce((s, p) => s + p[0], 0) / n, polygon.reduce((s, p) => s + p[1], 0) / n];
  const xs = polygon.map((p) => p[0]);
  const ys = polygon.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX;
  const h = Math.max(...ys) - minY;
  const comfortable = 0.3 * Math.min(w, h);
  if (pointInPolygon(mean, polygon) && distanceToEdges(mean, polygon) >= comfortable) return mean;
  const steps = 24;
  let best: Vec2 = mean;
  let bestD = pointInPolygon(mean, polygon) ? distanceToEdges(mean, polygon) : -1;
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const p: Vec2 = [minX + (w * i) / steps, minY + (h * j) / steps];
      if (!pointInPolygon(p, polygon)) continue;
      const d = distanceToEdges(p, polygon);
      if (d > bestD + 1e-9) {
        bestD = d;
        best = p;
      }
    }
  }
  return best;
}

/** Area label of every room (skipping degenerate polygons). */
export function roomAreaLabels(scene: Pick<Scene, 'rooms'>): RoomAreaLabel[] {
  return scene.rooms
    .filter((r) => r.polygon.length >= 3)
    .map((r) => ({ roomId: r.id, name: r.name, area: roomArea(r), anchor: labelAnchor(r.polygon) }));
}

/** Every wall face on the plan as segments (the four sides of each wall rectangle). */
export function wallFaceSegments(scene: Pick<Scene, 'walls' | 'rooms'>): [Vec2, Vec2][] {
  const out: [Vec2, Vec2][] = [];
  for (const f of wallFootprints(scene)) {
    for (let i = 0; i < 4; i++) out.push([f.corners[i]!, f.corners[(i + 1) % 4]!]);
  }
  return out;
}

/** Distance along `dir` (unit) from `origin` to the first wall face, or null when none is within `reach`. */
export function castToWalls(segments: readonly [Vec2, Vec2][], origin: Vec2, dir: Vec2, reach = MEASURE_REACH_M): number | null {
  let best = Infinity;
  for (const [a, b] of segments) {
    const e = sub(b, a);
    const denom = dir[0] * e[1] - dir[1] * e[0];
    if (Math.abs(denom) < 1e-12) continue; // parallel: a face running alongside is not "in front"
    const ao = sub(a, origin);
    const t = (ao[0] * e[1] - ao[1] * e[0]) / denom;
    const u = (ao[0] * dir[1] - ao[1] * dir[0]) / denom;
    if (t > 1e-4 && u >= -1e-9 && u <= 1 + 1e-9 && t < best) best = t;
  }
  return best <= reach ? best : null;
}

function insideAnyWall(scene: Pick<Scene, 'walls' | 'rooms'>, p: Vec2): boolean {
  return wallFootprints(scene).some((f) => pointInPolygon(p, f.corners, 1e-6));
}

/** Wall axes of an opening: start point, unit direction, left normal, half thickness. */
function openingFrame(scene: Pick<Scene, 'walls'>, opening: Opening) {
  const wall = scene.walls.find((w) => w.id === opening.wallId);
  if (!wall || wallLength(wall) < 1e-9) return null;
  const len = wallLength(wall);
  const dir: Vec2 = [(wall.end[0] - wall.start[0]) / len, (wall.end[1] - wall.start[1]) / len];
  return { wall, dir, normal: wallLeftNormal(wall), half: wall.thickness / 2 };
}

/**
 * What the pointer is over on the plan: an opening (within its wall band, a little beyond the faces), else the smallest item
 * whose footprint contains the point (a lamp on a table wins over the table, the sofa over the rug). Null over empty floor.
 */
export function measureTargetAt(scene: Pick<Scene, 'walls' | 'openings' | 'items'>, p: Vec2): PlanMeasureSet['target'] | null {
  let opening: { id: string; across: number } | null = null;
  for (const o of scene.openings) {
    const f = openingFrame(scene, o);
    if (!f) continue;
    const rel = sub(p, f.wall.start);
    const along = dot(rel, f.dir);
    const across = Math.abs(dot(rel, f.normal));
    if (Math.abs(along - o.offset) <= o.width / 2 && across <= f.half + OPENING_PICK_MARGIN_M && (!opening || across < opening.across)) opening = { id: o.id, across };
  }
  if (opening) return { kind: 'opening', id: opening.id };
  let item: { id: string; area: number } | null = null;
  for (const it of scene.items) {
    const d = itemDims(it);
    const rel = sub(p, it.position);
    const x = dot(rel, rightOf(it.rotation));
    const z = dot(rel, frontOf(it.rotation));
    const area = d.w * d.d;
    if (Math.abs(x) <= d.w / 2 && Math.abs(z) <= d.d / 2 && (!item || area < item.area)) item = { id: it.id, area };
  }
  return item ? { kind: 'item', id: item.id } : null;
}

const OPENING_NAMES: Record<Opening['type'], string> = { window: 'Window', door: 'Door', passage: 'Passage' };

/**
 * An opening: on each wall side that faces a room, its width, the distance from each jamb to the next wall face along the wall,
 * and the depth of the room in front of its centre (to the opposite wall).
 */
export function openingMeasures(scene: Pick<Scene, 'walls' | 'rooms' | 'openings'>, openingId: string): PlanMeasureSet | null {
  const o = scene.openings.find((x) => x.id === openingId);
  if (!o) return null;
  const f = openingFrame(scene, o);
  if (!f) return null;
  const segments = wallFaceSegments(scene);
  const along = (a: number, side: number, off: number): Vec2 => add(add(f.wall.start, f.dir, a), f.normal, side * (f.half + off));
  const a0 = o.offset - o.width / 2;
  const a1 = o.offset + o.width / 2;
  const dimensions: PlanDimension[] = [];
  let infoAt: Vec2 | null = null;
  const sides = [1, -1].filter((s) => scene.rooms.some((r) => pointInPolygon(along(o.offset, s, 0.05), r.polygon)));
  for (const s of sides) {
    const n: Vec2 = [f.normal[0] * s, f.normal[1] * s];
    // the rays run 2 mm off the face, the drawn lines a little further into the room
    const before = castToWalls(segments, along(a0, s, 0.002), [-f.dir[0], -f.dir[1]]);
    const after = castToWalls(segments, along(a1, s, 0.002), f.dir);
    dimensions.push({ a: along(a0, s, OPENING_DIM_INSET_M), b: along(a1, s, OPENING_DIM_INSET_M), label: formatMetres(o.width), kind: 'size' });
    if (before !== null) dimensions.push({ a: along(a0 - before, s, OPENING_DIM_INSET_M), b: along(a0, s, OPENING_DIM_INSET_M), label: formatMetres(before), kind: 'gap' });
    if (after !== null) dimensions.push({ a: along(a1, s, OPENING_DIM_INSET_M), b: along(a1 + after, s, OPENING_DIM_INSET_M), label: formatMetres(after), kind: 'gap' });
    const depth = castToWalls(segments, along(o.offset, s, 0.002), n);
    if (depth !== null) dimensions.push({ a: along(o.offset, s, 0), b: add(along(o.offset, s, 0), n, depth), label: formatMetres(depth), kind: 'depth' });
    infoAt ??= along(o.offset, s, 0.42);
  }
  const size = `${formatMetres(o.width).replace(' m', '')} × ${formatMetres(o.height)}`;
  const text = o.type === 'window' || o.sill > 0 ? `${OPENING_NAMES[o.type]} ${size} · sill ${formatMetres(o.sill)}` : `${OPENING_NAMES[o.type]} ${size}`;
  return {
    target: { kind: 'opening', id: o.id },
    dimensions,
    info: { at: infoAt ?? along(o.offset, 1, 0.42), text },
    outline: [along(a0, 1, 0), along(a1, 1, 0), along(a1, -1, 0), along(a0, -1, 0)],
  };
}

/** An item: its footprint size and the clear distance from the middle of each side of its footprint to the wall face in front of it. */
export function itemMeasures(scene: Pick<Scene, 'walls' | 'rooms' | 'items'>, itemId: string): PlanMeasureSet | null {
  const it = scene.items.find((x) => x.id === itemId);
  if (!it) return null;
  const d = itemDims(it);
  const front = frontOf(it.rotation);
  const right = rightOf(it.rotation);
  const segments = wallFaceSegments(scene);
  const dimensions: PlanDimension[] = [];
  const sides: [Vec2, number][] = [
    [front, d.d / 2],
    [[-front[0], -front[1]], d.d / 2],
    [right, d.w / 2],
    [[-right[0], -right[1]], d.w / 2],
  ];
  for (const [dir, half] of sides) {
    const from = add(it.position, dir, half);
    if (insideAnyWall(scene, from)) continue; // the side is against (or in) a wall: nothing to measure
    const t = castToWalls(segments, from, dir);
    if (t !== null) dimensions.push({ a: from, b: add(from, dir, t), label: formatMetres(t), kind: 'gap' });
  }
  const corner = (x: number, z: number): Vec2 => add(add(it.position, right, x), front, z);
  const outline = [corner(-d.w / 2, -d.d / 2), corner(d.w / 2, -d.d / 2), corner(d.w / 2, d.d / 2), corner(-d.w / 2, d.d / 2)];
  const name = it.product?.name ?? it.assetId.replace(/^[a-z]+:/i, '');
  return {
    target: { kind: 'item', id: it.id },
    dimensions,
    info: { at: it.position, text: `${name} · ${d.w.toFixed(2)} × ${d.d.toFixed(2)} m` },
    outline,
  };
}

/** The measures of a target (null when it no longer exists). */
export function measuresFor(scene: Pick<Scene, 'walls' | 'rooms' | 'openings' | 'items'>, target: PlanMeasureSet['target']): PlanMeasureSet | null {
  return target.kind === 'opening' ? openingMeasures(scene, target.id) : itemMeasures(scene, target.id);
}
