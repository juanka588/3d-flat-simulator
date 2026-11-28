import type { MeshData, Owner } from './types';

/**
 * Concatenates two meshes into one, regrouped by material (a material in both gets ONE group, so merging adds no draw call when
 * `extra` only uses materials `base` already has) with the owner tables rebuilt. `base` is returned as is when `extra` is empty.
 */
export function mergeMeshData(base: MeshData, extra: MeshData): MeshData {
  if (extra.indices.length === 0) return base;
  if (base.indices.length === 0) return extra;
  return rebuild(base, extra);
}

function rebuild(base: MeshData, extra: MeshData): MeshData {
  const positions = new Float32Array(base.positions.length + extra.positions.length);
  const normals = new Float32Array(positions.length);
  const uvs = new Float32Array(base.uvs.length + extra.uvs.length);
  positions.set(base.positions);
  positions.set(extra.positions, base.positions.length);
  normals.set(base.normals);
  normals.set(extra.normals, base.normals.length);
  uvs.set(base.uvs);
  uvs.set(extra.uvs, base.uvs.length);
  const vertexShift = [0, base.positions.length / 3];
  const meshes = [base, extra];
  const order: string[] = [];
  for (const m of meshes) for (const g of m.groups) if (!order.includes(g.materialId)) order.push(g.materialId);
  const indices = new Uint32Array(base.indices.length + extra.indices.length);
  const groups: MeshData['groups'] = [];
  const owners: Owner[] = [];
  let at = 0;
  for (const materialId of order) {
    const start = at;
    for (const [mi, m] of meshes.entries()) {
      for (const g of m.groups) {
        if (g.materialId !== materialId) continue;
        for (let i = g.start; i < g.start + g.count; i += 3) {
          const tri = i / 3;
          const o = ownerOf(m.owners, tri);
          for (let k = 0; k < 3; k++) indices[at + k] = m.indices[i + k]! + vertexShift[mi]!;
          const last = owners[owners.length - 1];
          if (last && o && last.kind === o.kind && last.entityId === o.entityId && last.face === o.face && last.zoneId === o.zoneId) last.count += 1;
          else if (o) owners.push({ start: at / 3, count: 1, kind: o.kind, entityId: o.entityId, ...(o.face !== undefined ? { face: o.face } : {}), ...(o.zoneId !== undefined ? { zoneId: o.zoneId } : {}) });
          at += 3;
        }
      }
    }
    groups.push({ start, count: at - start, materialId });
  }
  return { positions, normals, uvs, indices, groups, owners };
}

function ownerOf(owners: readonly Owner[], tri: number): Owner | undefined {
  let lo = 0;
  let hi = owners.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const o = owners[mid]!;
    if (tri < o.start) hi = mid - 1;
    else if (tri >= o.start + o.count) lo = mid + 1;
    else return o;
  }
  return undefined;
}
