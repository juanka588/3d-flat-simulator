import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { documentFromFile } from './normalise.mjs';

// A bed in the item frame has its HEAD at the back (-z), like the generated bed and the dressing the viewer puts on a bare frame
// (packages/assets/src/meshes/bed-dressing.ts). The bed models are normalised with `front: +z` = the foot end. Two beds were baked
// with the wrong source front (the head ended up at -x): this reads every committed bed model and checks where its tall part is.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Centroid (x, z) of the highest third of the vertices of a model, in the item frame (node transforms applied). */
async function topCentroid(path) {
  const doc = await documentFromFile(path);
  const pts = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      for (let i = 0; i < pos.getCount(); i++) {
        const [x, y, z] = pos.getElement(i, []);
        pts.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]);
      }
    }
  }
  const ys = pts.map((p) => p[1]).sort((a, b) => a - b);
  const cut = ys[Math.floor(ys.length * 0.66)];
  const top = pts.filter((p) => p[1] >= cut);
  const mid = (k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2;
  return { x: top.reduce((n, p) => n + p[0], 0) / top.length - mid(0), z: top.reduce((n, p) => n + p[2], 0) / top.length - mid(2) };
}

describe('bed models in the library', () => {
  for (const dir of ['models', 'models-hd']) {
    const catalog = JSON.parse(readFileSync(resolve(root, 'apps/web/public', dir, 'catalog.json'), 'utf8'));
    for (const e of catalog.filter((a) => a.category === 'bed')) {
      it(`${e.id}: the headboard is at the back (-z), not at a side`, async () => {
        const c = await topCentroid(resolve(root, 'apps/web/public', dir, e.file));
        expect(c.z).toBeLessThan(0);
        expect(Math.abs(c.x)).toBeLessThan(Math.abs(c.z));
      }, 60_000);
    }
  }
});
