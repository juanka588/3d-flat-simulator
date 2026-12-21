import { lightLumens, lumensPatchFor } from '../lighting/lamps';
import type { Light, Scene } from '../schema';
import type { LampOverride } from '../view';
import type { LiveElectrical, LiveItem, LiveLight, LiveRoom, LiveState } from './schema';

/**
 * What a live state asks the renderer to draw on top of the scene, for ids the scene has. Never written into the Scene.
 * Lights are not here (they change the photometry: see `liveLampOverrides` / the derived scene).
 */
export interface LiveOverlay {
  rooms: Record<string, LiveRoom>;
  items: Record<string, LiveItem>;
  /** 0 (closed) to 1 (wide open); a boolean state becomes 0 or 1. */
  openings: Record<string, number>;
  electrical: Record<string, LiveElectrical>;
  /** Colours of lights that asked for one (kelvin and brightness are already in the lamp values). */
  lightColours: Record<string, [number, number, number]>;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The lamp values one light takes from its live state (lumens is a TOTAL, as in a view override). */
function lampValues(light: Light, live: LiveLight): LampOverride {
  const out: LampOverride = { on: live.on };
  if (live.kelvin !== undefined) out.kelvin = clamp(live.kelvin, 1000, 12000);
  if (live.brightness !== undefined) out.lumens = lightLumens(light) * clamp(live.brightness, 0, 1);
  return out;
}

/**
 * Per-lamp overrides (the `LightingView.lamps` shape) for the lights of `scene` that `live` drives. Lets a renderer keep the
 * Scene object itself, so geometry caches keyed on it stay valid while a light changes.
 */
export function liveLampOverrides(scene: Pick<Scene, 'lights'>, live: LiveState): Record<string, LampOverride> {
  const out: Record<string, LampOverride> = {};
  const states = live.lights;
  if (!states) return out;
  for (const light of scene.lights) {
    const s = states[light.id];
    if (s) out[light.id] = lampValues(light, s);
  }
  return out;
}

/** The light with its live values written into its own fields (a grid: per fixture). */
function lit(light: Light, live: LiveLight): Light {
  const v = lampValues(light, live);
  const next = { ...light, on: v.on ?? light.on } as Light;
  if (v.kelvin !== undefined) next.kelvin = v.kelvin;
  if (v.lumens !== undefined) Object.assign(next, lumensPatchFor(light, v.lumens));
  return next;
}

/**
 * Pure: the scene as it looks under `live`, plus the overlay for everything that is not a light.
 * - bound lights take `on`, `kelvin`, and lumens scaled by `brightness` (a grid scales its per-fixture figure); the photometry
 *   itself stays in the viewer's pipeline;
 * - nothing else of the Scene changes and every other part is shared with the input, so the same walls/rooms/items objects
 *   (and anything cached on them) are reused. With no light to change the very same Scene object comes back.
 * Ids the scene does not have are skipped. The Scene format is untouched.
 */
export function applyLiveState(scene: Scene, live: LiveState): { scene: Scene; overlay: LiveOverlay } {
  const states = live.lights ?? {};
  let changed = false;
  const lights = scene.lights.map((light) => {
    const s = states[light.id];
    if (!s) return light;
    const next = lit(light, s);
    if (JSON.stringify(next) === JSON.stringify(light)) return light;
    changed = true;
    return next;
  });

  const overlay: LiveOverlay = { rooms: {}, items: {}, openings: {}, electrical: {}, lightColours: {} };
  const known = (list: readonly { id: string }[]) => new Set(list.map((e) => e.id));
  const rooms = known(scene.rooms);
  const items = known(scene.items);
  const openings = known(scene.openings);
  const electrical = known(scene.electrical);
  const lightIds = known(scene.lights);
  for (const [id, v] of Object.entries(live.rooms ?? {})) {
    if (!rooms.has(id)) continue;
    const zoneIds = new Set(scene.rooms.find((r) => r.id === id)?.floorZones?.map((z) => z.id));
    const zones = Object.fromEntries(Object.entries(v.zones ?? {}).filter(([z]) => zoneIds.has(z)));
    const own: LiveRoom = { ...v };
    delete own.zones;
    overlay.rooms[id] = Object.keys(zones).length > 0 ? { ...own, zones } : own;
  }
  for (const [id, v] of Object.entries(live.items ?? {})) if (items.has(id)) overlay.items[id] = v;
  for (const [id, v] of Object.entries(live.openings ?? {})) if (openings.has(id)) overlay.openings[id] = typeof v.open === 'boolean' ? (v.open ? 1 : 0) : v.open;
  for (const [id, v] of Object.entries(live.electrical ?? {})) if (electrical.has(id)) overlay.electrical[id] = v;
  for (const [id, v] of Object.entries(states)) if (lightIds.has(id) && v.rgb) overlay.lightColours[id] = v.rgb;

  return { scene: changed ? { ...scene, lights } : scene, overlay };
}
