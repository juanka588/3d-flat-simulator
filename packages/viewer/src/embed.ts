import { DEFAULT_LIGHTING, Site, SiteContext, applyPreset, fitOrbit, footprintOf, frontOf, itemDims, openingFrame, parseScene, roomOverviewPose, sunAt, topPose, walkPoseInRoom, wallLength } from '@flat/scene';
import type { Box3, CameraPose, LightingView, Scene } from '@flat/scene';
import type { Selection, ViewMode } from './view-types';
import { zoneSelectionId } from './selection';

/**
 * Pure helpers behind `<flat-viewer>` (`@flat/viewer/element`): scene parsing, the lighting presets, the event detail of a pick and
 * the camera pose `flyTo` aims at. They live here, outside `element/`, because the element may depend on the viewer only and these
 * need `@flat/scene`; no DOM, no React, so they run (and are tested) in node.
 */

export type { CameraPose, Scene } from '@flat/scene';
export type { Site, SiteContext } from '@flat/scene';
export type { LiveState } from '@flat/scene/live';

/** Parses a scene from a JSON string or an already-parsed object; the error is one readable line. */
export function readScene(input: unknown): { ok: true; scene: Scene } | { ok: false; error: string } {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch (e) {
      return { ok: false, error: `the scene is not valid JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  const parsed = parseScene(value);
  if (parsed.ok) return { ok: true, scene: parsed.scene };
  return { ok: false, error: `the scene file is not a valid flat scene: ${parsed.errors.slice(0, 3).join('; ')}` };
}

// ---- lighting ---------------------------------------------------------------------------------------

export type LightingPreset = 'day' | 'evening' | 'night';
/**
 * A preset; `'auto'` (live: now at the flat's site and time zone, lamps on after sunset); or a date, a time and whether the lamps are on
 * (no `time`: 12:00 with lamps off, 20:00 with lamps on). `live: true` makes the object form follow the clock for the parts it leaves out
 * (`{ live: true, lampsOn: true }`: now, lamps always on), which is what `'auto'` is.
 */
export type LightingSpec = LightingPreset | 'auto' | { date?: string; time?: string; lampsOn?: boolean; live?: boolean };

const isPreset = (v: unknown): v is LightingPreset => v === 'day' || v === 'evening' || v === 'night';

/** Whether the lighting follows the clock (`'auto'`, or the object form with `live: true`). */
export function isLiveLighting(spec: LightingSpec): boolean {
  return spec === 'auto' || (typeof spec === 'object' && spec.live === true);
}

/** Reads the `lighting` attribute: a preset name, `auto`, or a JSON object of a `LightingSpec`. Anything else is `undefined`. */
export function parseLightingAttribute(text: string | null): LightingSpec | undefined {
  if (text === null) return undefined;
  const t = text.trim();
  if (isPreset(t) || t === 'auto') return t;
  if (!t.startsWith('{')) return undefined;
  try {
    const v: unknown = JSON.parse(t);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as LightingSpec) : undefined;
  } catch {
    return undefined;
  }
}

/** Local `YYYY-MM-DD` and `HH:mm` of an instant in an IANA time zone (UTC for one the runtime does not know). */
export function localDateTime(instant: Date, timeZone: string): { date: string; time: string } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant);
  } catch {
    return localDateTime(instant, 'UTC');
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour') === '24' ? '00' : get('hour')}:${get('minute')}` };
}

/** Below this sun altitude (nautical twilight over) the sky no longer changes: a live night keeps one lighting instead of rebaking every minute. */
const DEEP_NIGHT_DEG = -12;

export interface ResolveOptions {
  /** The instant a live lighting (`'auto'`) is for. Default: now. */
  now?: Date;
  /** A site context (neighbouring buildings) is loaded: they are drawn, and shade the flat. */
  hasContext?: boolean;
}

/**
 * The lighting view for a spec: `day` (noon, sun, lamps off), `evening` (20:00 on the winter solstice, every lamp on, so rooms
 * without a window are lit by their lamps), `night` (23:00, no sun, every lamp on) or `auto` (the sun of the flat's real location
 * and time zone now, every lamp on once the sun has set). Lamps of the scene's `liveState` are applied on top by the viewer, so a
 * bound light still follows its entity. The context (neighbours) is shown when `options.hasContext`.
 */
export function resolveLighting(scene: Scene, spec: LightingSpec = 'day', options: ResolveOptions = {}): LightingView {
  const base: LightingView = { ...DEFAULT_LIGHTING, showContext: options.hasContext === true };
  if (isPreset(spec)) return applyPreset(base, spec, scene.site, scene.lights);
  const live = isLiveLighting(spec);
  const o = spec === 'auto' ? {} : spec;
  let date = typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : undefined;
  let time = typeof o.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(o.time) ? o.time : undefined;
  let lampsOn = o.lampsOn;
  if (live) {
    const now = localDateTime(options.now ?? new Date(), scene.site.timezone);
    date ??= now.date;
    time ??= now.time;
    if (lampsOn === undefined) {
      try {
        const sun = sunAt(scene.site, date, time);
        lampsOn = !sun.isUp;
        // Deep night: the same lighting all night, so the clock tick finds nothing to change (no probe rebake every minute).
        if (sun.altitudeDeg < DEEP_NIGHT_DEG && sunAt(scene.site, date, '00:00').altitudeDeg < DEEP_NIGHT_DEG) time = '00:00';
      } catch {
        lampsOn = false;
      }
    }
  }
  const lit = applyPreset(base, lampsOn === true ? 'evening' : 'day', scene.site, scene.lights);
  return { ...lit, date: date ?? lit.date, time: time ?? lit.time };
}

/** Milliseconds from `now` to the start of the next minute (plus a little), when a live lighting is looked at again. */
export function msToNextMinute(now: number = Date.now()): number {
  return 60_000 - (now % 60_000) + 50;
}

/** Sun altitude (degrees) at the site for a view, or null when it cannot be told (bad date, unknown zone). For readouts and tests. */
export function sunAltitudeOf(scene: Scene, lighting: LightingView): number | null {
  try {
    return sunAt(scene.site, lighting.date, lighting.time).altitudeDeg;
  } catch {
    return null;
  }
}

/** A `site` property value, validated: the parsed Site, or why not. */
export function readSite(input: unknown): { ok: true; site: Site } | { ok: false; error: string } {
  const r = Site.safeParse(input);
  return r.success ? { ok: true, site: r.data } : { ok: false, error: `the site is not valid: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'site'}: ${i.message}`).join('; ')}` };
}

/** A `context` property value (an object or a JSON string), validated. */
export function readContext(input: unknown): { ok: true; context: SiteContext } | { ok: false; error: string } {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch (e) {
      return { ok: false, error: `the site context is not valid JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  const r = SiteContext.safeParse(value);
  return r.success ? { ok: true, context: r.data } : { ok: false, error: `the site context is not valid: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'context'}: ${i.message}`).join('; ')}` };
}

/**
 * Whether a drawn frame used the requested lighting. The canvas copies the lighting object to lay the lamps of a `liveState` on top,
 * so identity is not enough: a live state that arrives while the viewer starts must not keep `flat-ready` from firing. Equal when
 * every field but `lamps` is equal.
 */
export function sameLightingBase(drawn: LightingView, wanted: LightingView): boolean {
  if (drawn === wanted) return true;
  const a = drawn as unknown as Record<string, unknown>;
  const b = wanted as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.delete('lamps');
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

// ---- pick event ---------------------------------------------------------------------------------------

/** What `flat-select` carries (and `selection` accepts as `id`). `kind` `room` is a floor click; `zone` a floor zone (`id` = `zone:<room>/<zone>`). */
export interface FlatSelectDetail {
  kind: 'room' | 'zone' | 'wall' | 'opening' | 'item' | 'ceiling' | 'electrical' | 'context';
  id: string;
  roomId?: string;
  zoneId?: string;
  /** Walls only: the clicked face. */
  face?: string;
}

export function selectDetail(selection: Selection | null): FlatSelectDetail | null {
  if (!selection) return null;
  if (selection.kind === 'floor') {
    return selection.zoneId
      ? { kind: 'zone', id: zoneSelectionId(selection.entityId, selection.zoneId), roomId: selection.entityId, zoneId: selection.zoneId }
      : { kind: 'room', id: selection.entityId, roomId: selection.entityId };
  }
  return {
    kind: selection.kind,
    id: selection.entityId,
    ...(selection.roomId ? { roomId: selection.roomId } : {}),
    ...(selection.face ? { face: selection.face } : {}),
  };
}

// ---- flyTo ---------------------------------------------------------------------------------------

/** The scene entity `flyTo` aims at: its room (if known) and a world box (X = plan x, Y = up, Z = plan y). */
interface Focus {
  kind: 'room' | 'item' | 'light' | 'opening' | 'wall';
  roomId?: string;
  /** Plan direction (unit) from which the thing is best seen: the front of an item, the room side of an opening. */
  facing?: readonly [number, number];
  box: Box3;
}

const boxOfPlan = (pts: readonly (readonly [number, number])[], y0: number, y1: number): Box3 => ({
  min: [Math.min(...pts.map((p) => p[0])), y0, Math.min(...pts.map((p) => p[1]))],
  max: [Math.max(...pts.map((p) => p[0])), y1, Math.max(...pts.map((p) => p[1]))],
});

function roomAt(scene: Scene, x: number, y: number): string | undefined {
  // Even-odd test: enough to name the room of a point.
  for (const r of scene.rooms) {
    let inside = false;
    const p = r.polygon;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i]!;
      const [xj, yj] = p[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return r.id;
  }
  return undefined;
}

/** Id forms `flyTo` and `selection` take: a room, item, light, opening or wall id, or `zone:<room>/<zone>` (its room). */
function focusOf(scene: Scene, id: string): Focus | null {
  const zone = id.match(/^zone:([^/]+)\//);
  const wanted = zone ? zone[1]! : id;
  const room = scene.rooms.find((r) => r.id === wanted);
  if (room) return { kind: 'room', roomId: room.id, box: boxOfPlan(room.polygon, 0, 2.5) };
  const item = scene.items.find((i) => i.id === id);
  if (item) {
    const d = itemDims(item);
    const el = item.elevation ?? 0;
    const roomId = item.roomId ?? roomAt(scene, item.position[0], item.position[1]);
    return { kind: 'item', ...(roomId ? { roomId } : {}), facing: frontOf(item.rotation), box: boxOfPlan(footprintOf(item.position, item.rotation, d), el, el + d.h) };
  }
  const light = scene.lights.find((l) => l.id === id);
  if (light) {
    const roomId = light.roomId ?? roomAt(scene, light.position[0], light.position[1]);
    return { kind: 'light', ...(roomId ? { roomId } : {}), box: boxOfPlan([light.position], Math.max(0, light.elevation - 0.5), light.elevation + 0.1) };
  }
  const opening = scene.openings.find((o) => o.id === id);
  if (opening) {
    const frame = openingFrame(scene, opening);
    if (!frame) return null;
    const half = opening.width / 2;
    const a: [number, number] = [frame.centre[0] - frame.dir[0] * half, frame.centre[1] - frame.dir[1] * half];
    const b: [number, number] = [frame.centre[0] + frame.dir[0] * half, frame.centre[1] + frame.dir[1] * half];
    const roomId = frame.leftRoom?.id ?? frame.rightRoom?.id;
    return { kind: 'opening', ...(roomId ? { roomId } : {}), facing: [-frame.dir[1], frame.dir[0]], box: boxOfPlan([a, b], opening.sill, opening.sill + opening.height) };
  }
  const wall = scene.walls.find((w) => w.id === id);
  if (wall && wallLength(wall) > 0) return { kind: 'wall', box: boxOfPlan([wall.start, wall.end], 0, wall.height) };
  return null;
}

/** Smallest framed footprint (metres): a lamp or a socket would otherwise be framed from a few centimetres. */
const MIN_FRAME_M = 2.4;

function paddedBox(box: Box3): Box3 {
  const grow = (lo: number, hi: number): [number, number] => {
    const missing = Math.max(0, MIN_FRAME_M - (hi - lo));
    return [lo - missing / 2, hi + missing / 2];
  };
  const [x0, x1] = grow(box.min[0], box.max[0]);
  const [z0, z1] = grow(box.min[2], box.max[2]);
  return { min: [x0, box.min[1], z0], max: [x1, Math.max(box.max[1], 1.2), z1] };
}

/**
 * The camera pose that frames `id` in `mode`, or null for an id the scene does not have.
 * - orbit: a room is framed like the room overview preset; anything else from the south-east, 45 degrees up, with the thing and a
 *   little of its surroundings in view;
 * - top: the plan, centred on the thing (a room fills the view);
 * - walk: the eye stands in the thing's room (looking at an opening when it is one); an entity outside every room gives null.
 */
export function flyToPose(scene: Scene, id: string, mode: ViewMode, aspect = 4 / 3): CameraPose | null {
  const focus = focusOf(scene, id);
  if (!focus) return null;
  const a = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 4 / 3;
  if (mode === 'walk') {
    if (!focus.roomId) return null;
    return walkPoseInRoom(scene, focus.roomId, focus.kind === 'opening' ? { facing: { openingId: id } } : undefined);
  }
  if (mode === 'top') {
    if (focus.kind === 'room') return topPose(scene, { roomId: focus.roomId!, aspect: a });
    const b = paddedBox(focus.box);
    const w = b.max[0] - b.min[0];
    const h = b.max[2] - b.min[2];
    return { mode: 'top', center: [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2], halfHeight: Math.min(200, Math.max(h / 2, w / 2 / a) * 1.1), rotationDeg: 0 };
  }
  if (focus.kind === 'room') return roomOverviewPose(scene, focus.roomId!, { aspect: a });
  const box = paddedBox(focus.box);
  return inRoomOrbit(scene, focus, box, a) ?? fitOrbit(box, { azimuthDeg: 135, elevationDeg: 45, fovDeg: 50, aspect: a, margin: 0.1 });
}

// ---- orbit framing inside the room ----------------------------------------------------------------

/** Gap (metres) kept between the camera and the wall behind it. */
const WALL_GAP_M = 0.35;
/** A viewing side is good when the camera can stand at least this far (plan) from the thing before the wall behind it. */
const GOOD_REACH_M = 1.6;
const ORBIT_ELEVATIONS = [28, 38, 48, 58, 68, 78];

/** Distance along `dir` from `from` to the first edge of `poly` (Infinity when the ray never leaves it). */
export function rayExit(poly: readonly (readonly [number, number])[], from: readonly [number, number], dir: readonly [number, number]): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!;
    const ex = poly[i]![0] - ax;
    const ey = poly[i]![1] - ay;
    const den = dir[0] * ey - dir[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - from[0]) * ey - (ay - from[1]) * ex) / den;
    const u = ((ax - from[0]) * dir[1] - (ay - from[1]) * dir[0]) / den;
    if (t > 1e-6 && u >= 0 && u <= 1 && t < best) best = t;
  }
  return best;
}

/**
 * Orbit pose for a thing inside a room: the camera stands INSIDE that room on the side the thing faces (an item's front, the room side
 * of an opening, else towards the middle of the room), looking at it from about 28 degrees up. The walls are opaque, so a camera that
 * ends up outside the flat or behind a wall only shows the back of that wall; when the room is too small for that distance the
 * camera climbs (steeper elevation, shorter plan distance) instead of leaving the room. Null when the thing has no room.
 */
function inRoomOrbit(scene: Scene, focus: Focus, box: Box3, aspect: number): CameraPose | null {
  const room = focus.roomId ? scene.rooms.find((r) => r.id === focus.roomId) : undefined;
  if (!room) return null;
  const c: [number, number] = [(box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2];
  const mid: [number, number] = [room.polygon.reduce((s, p) => s + p[0], 0) / room.polygon.length, room.polygon.reduce((s, p) => s + p[1], 0) / room.polygon.length];
  const towardMid: [number, number] = [mid[0] - c[0], mid[1] - c[1]];
  const len = Math.hypot(towardMid[0], towardMid[1]);
  const candidates: [number, number][] = [];
  if (focus.facing) {
    // An opening's normal has no sign: take the side of the room.
    const flip = focus.kind === 'opening' && focus.facing[0] * towardMid[0] + focus.facing[1] * towardMid[1] < 0 ? -1 : 1;
    candidates.push([flip * focus.facing[0], flip * focus.facing[1]]);
  }
  if (len > 0.3) candidates.push([towardMid[0] / len, towardMid[1] / len]);
  if (candidates.length === 0) candidates.push([Math.SQRT1_2, Math.SQRT1_2]);
  // The first side with room to stand; otherwise the one with the most.
  let dir = candidates[0]!;
  let reach = rayExit(room.polygon, c, dir);
  for (const d of candidates) {
    const r = rayExit(room.polygon, c, d);
    if (r >= GOOD_REACH_M) { dir = d; reach = r; break; }
    if (r > reach) { dir = d; reach = r; }
  }
  const allowed = Math.max(0.3, reach - WALL_GAP_M);
  const azimuthDeg = (Math.atan2(dir[0], -dir[1]) * 180) / Math.PI;
  let pose = fitOrbit(box, { azimuthDeg, elevationDeg: ORBIT_ELEVATIONS[0]!, fovDeg: 50, aspect, margin: 0.1 });
  for (const el of ORBIT_ELEVATIONS) {
    pose = fitOrbit(box, { azimuthDeg, elevationDeg: el, fovDeg: 50, aspect, margin: 0.1 });
    if (pose.distance * Math.cos((el * Math.PI) / 180) <= allowed) break;
  }
  return pose;
}
