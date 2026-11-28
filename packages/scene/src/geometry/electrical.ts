import type { Scene } from '../schema';
import { ELECTRICAL_PLATE } from '../schema';
import type { MeshBuilder } from './builder';
import { electricalFace } from './electrical-face';
import { emitQuad, frameDir, framePoint, wallFrame } from './walls';
import { BUILTIN_MATERIALS } from './types';

/** How far a plate stands proud of the wall face, in metres. */
export const ELECTRICAL_PROUD = 0.01;

/**
 * Adds one thin white plate per electrical point to `b` (the fittings builder, so every plate shares the white frame
 * material group: no extra draw call). The plate sits on the face of the wall that looks into the point's room, centred
 * at `offset` along the wall and `height` above the floor, `ELECTRICAL_PROUD` proud: five quads (front, four edges).
 * Points with an unknown wall or a room that does not border the wall (`electricalFace`) are skipped (validation reports them).
 */
export function addElectrical(b: MeshBuilder, scene: Scene): void {
  if (!scene.electrical?.length) return; // hand-built scenes in tests may lack the field
  const walls = new Map(scene.walls.map((w) => [w.id, w]));
  for (const point of scene.electrical) {
    const wall = walls.get(point.wallId);
    if (!wall) continue;
    const face = electricalFace(scene, point);
    if (!face.ok) continue;
    const side = face.side;
    const f = wallFrame(wall);
    if (!(f.length > 0)) continue;
    const sign = side === 'left' ? 1 : -1;
    const { w, h } = ELECTRICAL_PLATE[point.kind];
    const s0 = point.offset - w / 2;
    const s1 = point.offset + w / 2;
    const y0 = point.height - h / 2;
    const y1 = point.height + h / 2;
    const dFace = sign * f.half;
    const dFront = sign * (f.half + ELECTRICAL_PROUD);
    const p = (s: number, d: number, y: number) => framePoint(f, s, d, y);
    const owner = { kind: 'electrical' as const, entityId: point.id };
    const uv = (): [number, number][] => [[0, 0], [1, 0], [1, 1], [0, 1]];
    const mat = BUILTIN_MATERIALS.frameWhite;
    // Front, facing into the room.
    emitQuad(b, [p(s0, dFront, y0), p(s1, dFront, y0), p(s1, dFront, y1), p(s0, dFront, y1)], frameDir(f, 0, sign), uv(), mat, owner);
    // Edges: bottom, top, start end, finish end.
    emitQuad(b, [p(s0, dFace, y0), p(s1, dFace, y0), p(s1, dFront, y0), p(s0, dFront, y0)], [0, -1, 0], uv(), mat, owner);
    emitQuad(b, [p(s0, dFace, y1), p(s1, dFace, y1), p(s1, dFront, y1), p(s0, dFront, y1)], [0, 1, 0], uv(), mat, owner);
    emitQuad(b, [p(s0, dFace, y0), p(s0, dFront, y0), p(s0, dFront, y1), p(s0, dFace, y1)], frameDir(f, -1, 0), uv(), mat, owner);
    emitQuad(b, [p(s1, dFace, y0), p(s1, dFront, y0), p(s1, dFront, y1), p(s1, dFace, y1)], frameDir(f, 1, 0), uv(), mat, owner);
  }
}
