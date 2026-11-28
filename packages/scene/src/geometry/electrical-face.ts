import type { ElectricalPoint, Scene } from '../schema';
import { pointInPolygon } from '../validate';
import { roomWallSides, type WallSideName } from './room-sides';

/** How far a wall end may stick out of the room polygon and still count as inside it, in metres. */
const INSIDE_TOLERANCE = 0.1;

export type ElectricalFace =
  | { ok: true; side: WallSideName }
  | { ok: false; reason: 'no_wall' | 'no_room' | 'not_bordering' | 'side_not_bordering' | 'side_needed' };

/**
 * The wall face an electrical point is on. Normally the face of the wall that looks into `roomId` (a wall along an edge
 * of the room polygon). A partition standing INSIDE the room (a wardrobe side, a niche wall) borders the room on both
 * faces, so there the point must say which one with `side`. `side` is also checked against the wall's real faces.
 */
export function electricalFace(scene: Pick<Scene, 'walls' | 'rooms'>, point: Pick<ElectricalPoint, 'wallId' | 'roomId' | 'side'>): ElectricalFace {
  const wall = scene.walls.find((w) => w.id === point.wallId);
  if (!wall) return { ok: false, reason: 'no_wall' };
  const room = scene.rooms.find((r) => r.id === point.roomId);
  if (!room) return { ok: false, reason: 'no_room' };
  const sides = roomWallSides(scene, room.id).filter((s) => s.wallId === wall.id);
  if (sides.length > 0) {
    if (point.side === undefined) return { ok: true, side: sides[0]!.side };
    return sides.some((s) => s.side === point.side) ? { ok: true, side: point.side } : { ok: false, reason: 'side_not_bordering' };
  }
  const mid: [number, number] = [(wall.start[0] + wall.end[0]) / 2, (wall.start[1] + wall.end[1]) / 2];
  const inside = [wall.start, wall.end, mid].every((p) => pointInPolygon(p, room.polygon, INSIDE_TOLERANCE));
  if (!inside) return { ok: false, reason: 'not_bordering' };
  return point.side === undefined ? { ok: false, reason: 'side_needed' } : { ok: true, side: point.side };
}
