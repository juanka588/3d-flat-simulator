import type { ElectricalKind, Scene } from '../schema';
import { ELECTRICAL_PLATE } from '../schema';
import { MeshBuilder } from './builder';
import type { MeshData } from './types';
import { electricalFace } from './electrical-face';
import { emitQuad, frameDir, framePoint, wallFrame } from './walls';
import { BUILTIN_MATERIALS } from './types';

/**
 * Material of the dark details (pin holes, screen, button). It is the item material `builtin:furniture-dark`, NOT a fittings material:
 * the details are merged into the ITEMS mesh (`withElectricalDetails`), which already draws that group in any furnished flat, so they
 * add no draw call (a new material group in the fittings mesh costs one call per pass: +8 on Charme).
 */
export const ELECTRICAL_DARK_MATERIAL = 'builtin:furniture-dark';

/** The dark details of every plate as a mesh of their own, to be merged into the items mesh. */
export function buildElectricalDetails(scene: Scene): MeshData {
  const b = new MeshBuilder();
  addElectrical(b, scene, 'details');
  return b.build();
}

/** How far a plate stands proud of the wall face, in metres. */
export const ELECTRICAL_PROUD = 0.01;
/** Depth of the socket cups below the plate front, diameter of a cup (45 mm), rocker size and how far a rocker stands proud of the plate. */
const CUP_DEPTH = 0.006;
const CUP_RADIUS = 0.0225;
const ROCKER = 0.045;
const ROCKER_PROUD = 0.004;
/** Sides of the cup polygon (8 reads as round at plate size and keeps a socket near 50 triangles). */
const CUP_SIDES = 8;
/** Dark details are lifted this much off their surface, so they never fight it in the depth buffer. */
const LIFT = 0.0004;

type V3 = [number, number, number];
interface Cell {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
  /** A cup in the middle of the cell. */
  cup?: boolean;
  /** A raised rocker in the middle of the cell. */
  rocker?: boolean;
}

/** The cells a plate is divided in (a cell has at most one cup, so its front face can be cut around it), centred on (0, 0). */
function cellsOf(kind: ElectricalKind, w: number, h: number): Cell[] {
  const [x0, x1, y0, y1] = [-w / 2, w / 2, -h / 2, h / 2];
  switch (kind) {
    case 'socket':
      return [{ s0: x0, s1: x1, y0, y1, cup: true }];
    case 'double-socket':
      return [{ s0: x0, s1: 0, y0, y1, cup: true }, { s0: 0, s1: x1, y0, y1, cup: true }];
    case 'switch':
      return [{ s0: x0, s1: x1, y0, y1, rocker: true }];
    case 'switch-socket':
      return [{ s0: x0, s1: x1, y0: 0, y1, rocker: true }, { s0: x0, s1: x1, y0, y1: 0, cup: true }];
    case 'intercom':
      return [{ s0: x0, s1: x1, y0, y1 }];
  }
}

/**
 * Adds one plate per electrical point to `b` (the fittings builder). The plate is a white box on the face of the wall
 * that looks into the point's room, centred at `offset` along the wall and `height` above the floor, `ELECTRICAL_PROUD`
 * proud, with a little French-style detail:
 * - socket / double socket: a round 45 mm cup recessed into the plate (the front face is cut around it, 8 sides), with two
 *   pin holes and the earth pin in the dark material;
 * - switch: a raised square rocker; switch-socket: the rocker above a cup on one tall plate;
 * - intercom: a dark screen and a round dark button.
 * `part` 'plates' (default, the fittings mesh) adds the white plates, cups and rockers; 'details' adds the dark pin holes, earth pin,
 * screen and button (`ELECTRICAL_DARK_MATERIAL`, merged into the items mesh). A few tens of triangles per plate.
 * Points with an unknown wall or a room that does not border the wall (`electricalFace`) are skipped (validation reports them).
 */
export function addElectrical(b: MeshBuilder, scene: Scene, part: 'plates' | 'details' = 'plates'): void {
  if (!scene.electrical?.length) return; // hand-built scenes in tests may lack the field
  const walls = new Map(scene.walls.map((w) => [w.id, w]));
  const white = BUILTIN_MATERIALS.frameWhite;
  const dark = ELECTRICAL_DARK_MATERIAL;
  const uv = (): [number, number][] => [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const point of scene.electrical) {
    const wall = walls.get(point.wallId);
    if (!wall) continue;
    const face = electricalFace(scene, point);
    if (!face.ok) continue;
    const f = wallFrame(wall);
    if (!(f.length > 0)) continue;
    const sign = face.side === 'left' ? 1 : -1;
    const { w, h } = ELECTRICAL_PLATE[point.kind];
    const owner = { kind: 'electrical' as const, entityId: point.id };
    /** Point of the plate at (s, y) relative to its centre and `d` across the wall (positive = towards the room). */
    const at = (s: number, y: number, d: number): V3 => framePoint(f, point.offset + s, sign * (f.half + d), point.height + y);
    const out = frameDir(f, 0, sign);
    const quad = (c: [V3, V3, V3, V3], normal: V3, material: string) => {
      if ((material === dark) === (part === 'details')) emitQuad(b, c, normal, uv(), material, owner);
    };
    const tri = (a: V3, c: V3, e: V3, normal: V3, material: string) => quad([a, c, e, e], normal, material);
    // the plate's depth coordinate `d` is measured from the wall face; the front is at ELECTRICAL_PROUD
    const front = ELECTRICAL_PROUD;

    // Edges of the plate (back face is against the wall).
    const [x0, x1, y0, y1] = [-w / 2, w / 2, -h / 2, h / 2];
    quad([at(x0, y0, 0), at(x1, y0, 0), at(x1, y0, front), at(x0, y0, front)], [0, -1, 0], white);
    quad([at(x0, y1, 0), at(x1, y1, 0), at(x1, y1, front), at(x0, y1, front)], [0, 1, 0], white);
    quad([at(x0, y0, 0), at(x0, y0, front), at(x0, y1, front), at(x0, y1, 0)], frameDir(f, -1, 0), white);
    quad([at(x1, y0, 0), at(x1, y0, front), at(x1, y1, front), at(x1, y1, 0)], frameDir(f, 1, 0), white);

    for (const cell of cellsOf(point.kind, w, h)) {
      const cs = (cell.s0 + cell.s1) / 2;
      const cy = (cell.y0 + cell.y1) / 2;
      if (!cell.cup) {
        quad([at(cell.s0, cell.y0, front), at(cell.s1, cell.y0, front), at(cell.s1, cell.y1, front), at(cell.s0, cell.y1, front)], out, white);
        if (cell.rocker) {
          const [r0, r1, q0, q1, top] = [cs - ROCKER / 2, cs + ROCKER / 2, cy - ROCKER / 2, cy + ROCKER / 2, front + ROCKER_PROUD];
          quad([at(r0, q0, top), at(r1, q0, top), at(r1, q1, top), at(r0, q1, top)], out, white);
          quad([at(r0, q0, front), at(r1, q0, front), at(r1, q0, top), at(r0, q0, top)], [0, -1, 0], white);
          quad([at(r0, q1, front), at(r1, q1, front), at(r1, q1, top), at(r0, q1, top)], [0, 1, 0], white);
          quad([at(r0, q0, front), at(r0, q0, top), at(r0, q1, top), at(r0, q1, front)], frameDir(f, -1, 0), white);
          quad([at(r1, q0, front), at(r1, q0, top), at(r1, q1, top), at(r1, q1, front)], frameDir(f, 1, 0), white);
        }
        continue;
      }
      // A cup: front face cut around an 8-sided hole by spokes, then the cup wall and floor, then the dark pins.
      const floor = front - CUP_DEPTH;
      const ring = (k: number) => {
        const a = ((k % CUP_SIDES) + 0.5) * ((2 * Math.PI) / CUP_SIDES);
        return { a, s: cs + CUP_RADIUS * Math.cos(a), y: cy + CUP_RADIUS * Math.sin(a) };
      };
      const corners = [[cell.s1, cell.y1], [cell.s0, cell.y1], [cell.s0, cell.y0], [cell.s1, cell.y0]].map(([s, y]) => ({ s: s!, y: y!, a: (Math.atan2(y! - cy, s! - cs) + 2 * Math.PI) % (2 * Math.PI) }));
      const edgePoint = (a: number): [number, number] => {
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const t = Math.min(dx > 1e-9 ? (cell.s1 - cs) / dx : dx < -1e-9 ? (cell.s0 - cs) / dx : Infinity, dy > 1e-9 ? (cell.y1 - cy) / dy : dy < -1e-9 ? (cell.y0 - cy) / dy : Infinity);
        return [cs + t * dx, cy + t * dy];
      };
      for (let k = 0; k < CUP_SIDES; k++) {
        const a = ring(k);
        const c = ring(k + 1);
        const aa = a.a;
        const ca = k + 1 === CUP_SIDES ? c.a + 2 * Math.PI : c.a;
        const pa = edgePoint(aa);
        const pc = edgePoint(ca);
        const poly: [number, number][] = [[a.s, a.y], [c.s, c.y], pc];
        for (const k2 of corners) {
          const rel = (((k2.a - aa) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          if (rel > 1e-9 && rel < ca - aa - 1e-9) poly.push([k2.s, k2.y]);
        }
        poly.push(pa);
        // fan from the first ring vertex
        for (let i = 1; i + 1 < poly.length; i++) {
          const [p0, p1, p2] = [poly[0]!, poly[i]!, poly[i + 1]!];
          tri(at(p0[0], p0[1], front), at(p1[0], p1[1], front), at(p2[0], p2[1], front), out, white);
        }
        // cup wall (faces the cup axis) and floor
        const mid = (aa + ca) / 2;
        quad([at(a.s, a.y, front), at(c.s, c.y, front), at(c.s, c.y, floor), at(a.s, a.y, floor)], frameDir(f, -Math.cos(mid), 0, -Math.sin(mid)), white);
        tri(at(cs, cy, floor), at(a.s, a.y, floor), at(c.s, c.y, floor), out, white);
      }
      // Two pin holes and the earth pin, dark, a hair above the cup floor.
      const dd = floor + LIFT;
      for (const [ps, py, pw, ph] of [[-0.0095, -0.004, 0.005, 0.005], [0.0095, -0.004, 0.005, 0.005], [0, 0.0165, 0.004, 0.006]] as const) {
        quad([at(cs + ps - pw / 2, cy + py - ph / 2, dd), at(cs + ps + pw / 2, cy + py - ph / 2, dd), at(cs + ps + pw / 2, cy + py + ph / 2, dd), at(cs + ps - pw / 2, cy + py + ph / 2, dd)], out, dark);
      }
    }

    if (point.kind === 'intercom') {
      const dd = front + LIFT;
      // dark screen (70 x 50 mm) above a round dark button (22 mm)
      quad([at(-0.035, 0.01, dd), at(0.035, 0.01, dd), at(0.035, 0.06, dd), at(-0.035, 0.06, dd)], out, dark);
      for (let k = 0; k < 8; k++) {
        const [a, c] = [(k * Math.PI) / 4, ((k + 1) * Math.PI) / 4];
        tri(at(0, -0.045, dd), at(0.011 * Math.cos(a), -0.045 + 0.011 * Math.sin(a), dd), at(0.011 * Math.cos(c), -0.045 + 0.011 * Math.sin(c), dd), out, dark);
      }
    }
  }
}

/** Material id of the marker overlay (the viewer draws it unlit; it is not a scene material). */
export const ELECTRICAL_MARKER_MATERIAL = 'builtin:electrical-marker';
/** The marker ring stands out this far from the wall face (a hair in front of the plates), is this wide, and leaves this margin around the plate. */
const MARKER_D = ELECTRICAL_PROUD + 0.002;
const MARKER_WIDTH = 0.03;
const MARKER_MARGIN = 0.07;

/**
 * A bright square outline around every plate (4 quads, 8 triangles each), all in ONE mesh with one material group, for the
 * interactive viewer only: the viewer draws it unlit as an overlay the user can switch off, and never in renders for the assistant.
 * Same placement rules as `addElectrical`.
 */
export function buildElectricalMarkers(scene: Scene): MeshData {
  const b = new MeshBuilder();
  const walls = new Map(scene.walls.map((w) => [w.id, w]));
  for (const point of scene.electrical ?? []) {
    const wall = walls.get(point.wallId);
    const face = wall ? electricalFace(scene, point) : undefined;
    if (!wall || !face?.ok) continue;
    const f = wallFrame(wall);
    if (!(f.length > 0)) continue;
    const sign = face.side === 'left' ? 1 : -1;
    const { w, h } = ELECTRICAL_PLATE[point.kind];
    const at = (s: number, y: number): [number, number, number] => framePoint(f, point.offset + s, sign * (f.half + MARKER_D), point.height + y);
    const out = frameDir(f, 0, sign);
    const owner = { kind: 'electrical' as const, entityId: point.id };
    const [ox, oy, ix, iy] = [w / 2 + MARKER_MARGIN, h / 2 + MARKER_MARGIN, w / 2 + MARKER_MARGIN - MARKER_WIDTH, h / 2 + MARKER_MARGIN - MARKER_WIDTH];
    const uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const q = (a: [number, number], c: [number, number], e: [number, number], g: [number, number]) => emitQuad(b, [at(...a), at(...c), at(...e), at(...g)], out, uv, ELECTRICAL_MARKER_MATERIAL, owner);
    q([-ox, -oy], [ox, -oy], [ox, -iy], [-ox, -iy]);
    q([-ox, iy], [ox, iy], [ox, oy], [-ox, oy]);
    q([-ox, -iy], [-ix, -iy], [-ix, iy], [-ox, iy]);
    q([ix, -iy], [ox, -iy], [ox, iy], [ix, iy]);
  }
  return b.build();
}
