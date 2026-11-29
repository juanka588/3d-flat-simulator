import { z } from 'zod';
import type { Generator, MeshData } from '@flat/scene';
import { ITEM_MATERIALS } from '../materials/item-materials';
import { Kit, boxAnchors, metres } from './kit';

/** Plumbing: runs of PVC pipe along a wall (drain, supply), with elbows, sleeves and an optional chrome stop valve. Item frame as in `kit.ts` (the wall is at the back, -z). */

/** Sides of a pipe: 8, so a pipe along an axis has its extremes exactly on the axes. */
const SIDES = 8;

/** One step of a path: a direction as seen from the front and a length in centimetres, e.g. `d25` or `r107.5`. */
const STEP = /^[udlr]\d{1,3}(\.\d{1,2})?$/;
/** The shortest step of a path (cm) and the straight run (m) that gets a sleeve. */
const MIN_STEP_CM = 2;
const SLEEVE_RUN = 0.35;

const pipeRunParams = z.strictObject({
  path: z
    .string()
    .max(64)
    .default('r60')
    .describe(
      'The pipe as steps from its first end, space separated: a direction (u up, d down, l left, r right, seen from the front) and a length in centimetres, e.g. "d25 r10 d18 r107.5" (down 25 cm, right 10, down 18, right 107.5). Steps of 2 to 400 cm, at most 12, never straight back on the previous one. Defaults to "r60", a 0.6 m horizontal run.',
    ),
  diameter: metres('Outer diameter of the pipe: 0.04 a drain, 0.016 a water supply.', 0.04, 0.008, 0.16),
  valve: z.enum(['none', 'start', 'end']).default('none').describe('A chrome angle stop valve on the open end of the path, "start" (first end) or "end" (last end). Defaults to "none".'),
  sleeves: z.boolean().default(true).describe('A slightly wider sleeve (coupling) in the middle of every long straight run. Defaults to true.'),
});
type PipeRunParams = z.infer<typeof pipeRunParams>;

/** The centre line of a path string as [x, y] points in metres from its first end (x right, y up), or undefined when it is not a valid path. */
export function parsePipePath(path: string): [number, number][] | undefined {
  const steps = path.trim().split(/\s+/);
  if (steps.length < 1 || steps.length > 12 || !steps.every((s) => STEP.test(s))) return undefined;
  const pts: [number, number][] = [[0, 0]];
  let prev = '';
  for (const s of steps) {
    const cm = Number(s.slice(1));
    const dir = s[0]!;
    if (cm < MIN_STEP_CM || cm > 400 || prev + dir === 'ud' || prev + dir === 'du' || prev + dir === 'lr' || prev + dir === 'rl') return undefined;
    const [x, y] = pts[pts.length - 1]!;
    const m = cm / 100;
    pts.push([dir === 'r' ? x + m : dir === 'l' ? x - m : x, dir === 'u' ? y + m : dir === 'd' ? y - m : y]);
    prev = dir;
  }
  return pts;
}

/** Builds the pipe with every path point shifted by `(ox, oy, oz)`; the pipe lies in the plane z = `oz`. */
function build(p: PipeRunParams, ox: number, oy: number, oz: number): MeshData {
  const kit = new Kit();
  const r = p.diameter / 2;
  const mat = ITEM_MATERIALS.whiteMatte; // PVC: one matte material, the same as the wall tiles' backing, so a pipe run adds no draw call
  const pts = (parsePipePath(p.path) ?? []).map(([x, y]) => [x + ox, y + oy] as const);
  const n = pts.length;
  for (let i = 0; i + 1 < n; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[i + 1]!;
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    // the ends at an elbow run on by one radius, so the two pipes close the corner; the free ends are plain
    const a: [number, number, number] = [ax - (i > 0 ? ux * r : 0), ay - (i > 0 ? uy * r : 0), oz];
    const b: [number, number, number] = [bx + (i + 2 < n ? ux * r : 0), by + (i + 2 < n ? uy * r : 0), oz];
    kit.tube(mat, a, b, r, SIDES);
    if (p.sleeves && len >= SLEEVE_RUN) {
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      kit.tube(mat, [mx - ux * 0.02, my - uy * 0.02, oz], [mx + ux * 0.02, my + uy * 0.02, oz], r * 1.25, SIDES);
    }
  }
  const first = pts[0]!;
  const second = pts[1]!;
  const last = pts[n - 1]!;
  const prev = pts[n - 2]!;
  const dir = (from: readonly [number, number], to: readonly [number, number]) => {
    const l = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return [(to[0] - from[0]) / l, (to[1] - from[1]) / l] as const;
  };
  const d0 = dir(second, first); // outwards at the start
  const d1 = dir(prev, last); // outwards at the end
  // an upright free end (a standpipe) is closed with a disc, so it is not a hollow tube
  if (p.valve !== 'start' && d0[1] > 0.5) kit.prism(mat, first[0], first[1] - 0.002, oz, r, r, first[1], SIDES);
  if (p.valve !== 'end' && d1[1] > 0.5) kit.prism(mat, last[0], last[1] - 0.002, oz, r, r, last[1], SIDES);
  if (p.valve !== 'none') {
    // a chrome angle valve: a body on the end of the pipe, 4 cm long, and a flat handle across it
    const [end, d] = p.valve === 'start' ? [first, d0] : [last, d1];
    const vr = Math.max(r * 1.6, 0.013);
    const tip: [number, number, number] = [end[0] + d[0] * 0.045, end[1] + d[1] * 0.045, oz];
    kit.tube(ITEM_MATERIALS.metal, [end[0], end[1], oz], tip, vr, SIDES);
    kit.tube(ITEM_MATERIALS.metal, [end[0] + d[0] * 0.03, end[1] + d[1] * 0.03, oz - vr * 1.4], [end[0] + d[0] * 0.03, end[1] + d[1] * 0.03, oz + vr * 1.4], vr * 0.45, SIDES);
  }
  return kit.build();
}

function bounds(m: MeshData): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, m.positions[i + a]!);
      max[a] = Math.max(max[a]!, m.positions[i + a]!);
    }
  }
  return { min, max };
}

/** Item box of a pipe run: the extent of its mesh (exported for the plan scripts: `cx` and `y0` locate the box on the path). Item frame: x along the path, y up from the lowest point, z centred (the pipe's own plane). */
export function pipeExtent(p: PipeRunParams) {
  const { min, max } = bounds(build(p, 0, 0, 0));
  return { w: max[0] - min[0], h: max[1] - min[1], d: max[2] - min[2], cx: (min[0] + max[0]) / 2, y0: min[1] };
}

export const pipeRun: Generator<PipeRunParams> = {
  id: 'pipeRun',
  label: 'PVC pipe run on a wall (drain or supply): steps, elbows, sleeves, optional chrome valve (mount "wall")',
  category: 'other',
  params: pipeRunParams.refine((p) => parsePipePath(p.path) !== undefined, { message: 'path: steps like "d25 r10" (u/d/l/r and 2 to 400 cm, at most 12, none straight back on the previous one)', path: ['path'] }),
  describeParams: (p) => {
    const e = pipeExtent(p);
    const mm = (v: number) => Math.round(v * 1e4) / 1e4; // 0.1 mm: the same numbers a plan file can state exactly
    const [w, d, h] = [mm(e.w), mm(e.d), mm(e.h)];
    return { dims: { w, d, h }, anchors: boxAnchors(w, d, h), clearance: { front: 0, back: 0 } };
  },
  generate(p) {
    const e = pipeExtent(p);
    return build(p, -e.cx, -e.y0, 0);
  },
};
