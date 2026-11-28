import type { Scene } from '../schema';
import { emptyMesh } from './builder';
import { buildElectricalDetails } from './electrical';
import { buildFittings } from './fittings';
import { mergeMeshData } from './merge';
import { buildCeilings, buildFloors } from './floors';
import type { MeshData, ShellMeshes } from './types';
import { buildWalls } from './walls';

/**
 * Builds every static mesh of a flat. Pure and deterministic; safe to run in node.
 * `opts.items` builds the item meshes; it defaults to an empty mesh because the item builders live in @flat/assets
 * (step A4): callers that want items pass `buildItems` from there.
 */
export function buildShell(scene: Scene, opts: { items?: (s: Pick<Scene, 'items'>) => MeshData } = {}): ShellMeshes {
  return {
    walls: buildWalls(scene),
    floors: buildFloors(scene),
    ceilings: buildCeilings(scene),
    ...buildFittings(scene),
    items: withElectricalDetails((opts.items ?? emptyMesh)(scene), scene),
  };
}

/**
 * An items mesh with the dark details of the electrical plates (pin holes, screens) merged in: they use the item material
 * `builtin:furniture-dark`, which a furnished flat's items mesh already draws, so they cost no extra draw call. Viewers that rebuild the
 * items mesh themselves (models) call this on their own.
 */
export function withElectricalDetails(items: MeshData, scene: Scene): MeshData {
  return scene.electrical?.length ? mergeMeshData(items, buildElectricalDetails(scene)) : items;
}
