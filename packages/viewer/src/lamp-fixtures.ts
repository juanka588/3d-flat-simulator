import type { LampSpec } from './lighting';

/**
 * How the lamp fixture meshes (`fixture:<id>` in `Lamps.tsx`: the bulb, the downlight disc, the ceiling panel) are drawn.
 * The light a lamp emits never depends on it.
 *  - `show`   (default) the fixtures as the app draws them;
 *  - `small`  scaled down: a close-up of a ceiling lamp then shows a small disc instead of a huge panel;
 *  - `hidden` no fixture mesh at all (the lamp still lights the room).
 */
export type LampFixtureMode = 'show' | 'small' | 'hidden';
export const LAMP_FIXTURE_MODES: readonly LampFixtureMode[] = ['show', 'small', 'hidden'];

/** `small`: every fixture dimension times this, but an area panel is also capped to `SMALL_PANEL_MAX_M` on its longer side. */
export const SMALL_FIXTURE_SCALE = 0.4;
export const SMALL_PANEL_MAX_M = 0.2;

/** A valid mode, or `fallback` for anything else (an attribute value, an untyped property). */
export function parseLampFixtures(value: unknown, fallback: LampFixtureMode = 'show'): LampFixtureMode {
  return typeof value === 'string' && (LAMP_FIXTURE_MODES as readonly string[]).includes(value) ? (value as LampFixtureMode) : fallback;
}

/**
 * Scale of one fixture mesh (x, y, z of its unit geometry), or null for no mesh. A bulb / disc is a fixed-size geometry (scale 1 = as drawn);
 * an area panel is a unit box, so its scale is its width and depth.
 */
export function fixtureScale(mode: LampFixtureMode, lamp: Pick<LampSpec, 'type' | 'width' | 'depth'>): [number, number, number] | null {
  if (mode === 'hidden') return null;
  if (lamp.type === 'area') {
    if (mode === 'show') return [lamp.width, 1, lamp.depth];
    const f = Math.min(SMALL_FIXTURE_SCALE, SMALL_PANEL_MAX_M / Math.max(lamp.width, lamp.depth, 1e-6));
    return [lamp.width * f, SMALL_FIXTURE_SCALE, lamp.depth * f];
  }
  return mode === 'show' ? [1, 1, 1] : [SMALL_FIXTURE_SCALE, SMALL_FIXTURE_SCALE, SMALL_FIXTURE_SCALE];
}

/** Scale of the downlight discs of a grid lamp, or null for none. */
export function gridFixtureScale(mode: LampFixtureMode): number | null {
  return mode === 'hidden' ? null : mode === 'small' ? SMALL_FIXTURE_SCALE : 1;
}
