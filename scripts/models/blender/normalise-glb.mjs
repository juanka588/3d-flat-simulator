// Blender GLB -> repo GLB conventions, through the shared normaliser (scripts/models/normalise.mjs): metres, bottom at y=0, footprint centre at
// the origin, front = +z, welded, <= 40k triangles, Meshopt, <= 2 MB (HD tier budget). Real dimensions are applied as a (near-uniform) scale per axis
// in the ITEM frame: width = x, depth = z, height = y. Blender models exported by run_model.py already have front = +z, so use front '+z'.
import { writeFileSync } from 'node:fs';
import { getBounds, transformMesh } from '@gltf-transform/functions';
import { HD_BUDGETS, documentFromFile, normalise } from '../normalise.mjs';
import { renderThumb } from '../render.mjs';

/** Per-axis scale that maps the source bounds to the target dims; `front` on x means the source depth runs along x. */
export function axisScale(ext, target, front) {
  return front.endsWith('x') ? [target.d / ext[0], target.h / ext[1], target.w / ext[2]] : [target.w / ext[0], target.h / ext[1], target.d / ext[2]];
}

/** Writes `output` (+ `<output>.thumb.webp` as `.thumb.webp` next to it) and returns { out, bytes, triangles, materials, dims, target, scale }. */
export async function normaliseGlb({ input, output, front = '+z', dims }) {
  let scale;
  let thumb;
  const load = async () => {
    const doc = await documentFromFile(input);
    const sc = doc.getRoot().listScenes()[0];
    const b = getBounds(sc);
    scale = axisScale([0, 1, 2].map((i) => b.max[i] - b.min[i]), dims, front);
    sc.traverse((n) => { if (n.getMesh()) transformMesh(n.getMesh(), [scale[0], 0, 0, 0, 0, scale[1], 0, 0, 0, 0, scale[2], 0, 0, 0, 0, 1]); });
    return doc;
  };
  const res = await normalise(load, { front, unitScale: 1, texMax: 1024, maxTris: 40000, maxBytes: HD_BUDGETS.modelBytes, onStageA: async (doc) => { thumb = await renderThumb(doc, 160); } });
  writeFileSync(output, res.glb);
  writeFileSync(output.replace(/\.glb$/, '.thumb.webp'), thumb);
  return { out: output, bytes: res.glb.length, triangles: res.triangles, materials: res.materials, dims: res.dims, target: dims, nonUniformScale: scale.map((x) => +x.toFixed(3)), textureMax: res.textureMax };
}
