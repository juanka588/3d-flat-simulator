import { buildItems } from '@flat/assets';
import { buildShell } from '@flat/scene';
import type { Scene, ShellMeshes } from '@flat/scene';

const cache = new WeakMap<Scene, ShellMeshes>();
let builds = 0;

/** How many shells `shellFor` has built in this page (tests: a light, room or item state change must not raise it). */
export function shellBuildCount(): number {
  return builds;
}

/** `buildShell` memoised per Scene object (stable across re-renders and StrictMode double renders). */
export function shellFor(scene: Scene): ShellMeshes {
  let shell = cache.get(scene);
  if (!shell) {
    builds++;
    shell = buildShell(scene, { items: buildItems });
    cache.set(scene, shell);
  }
  return shell;
}

/** Reuses the shell built for `from` for `to` (same walls/rooms/openings, different site). */
export function adoptShell(from: Scene, to: Scene): void {
  const shell = cache.get(from);
  if (shell) cache.set(to, shell);
}
