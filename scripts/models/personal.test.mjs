import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PERSONAL_FORMAT, addPersonal, compareDims, listPersonal, parseDims, removePersonal } from './personal.mjs';

/** A w x d x h box sitting on y=0, centred on x and z (the repo GLB frame). */
async function boxGlb(file, w, d, h) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const x = w / 2, z = d / 2;
  const pos = new Float32Array([-x, 0, -z, x, 0, -z, x, h, -z, -x, h, -z, -x, 0, z, x, 0, z, x, h, z, -x, h, z]);
  const idx = new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 6, 2, 3, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3]);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buffer))
    .setMaterial(doc.createMaterial('m'));
  const mesh = doc.createMesh('box').addPrimitive(prim);
  doc.createScene('s').addChild(doc.createNode('n').setMesh(mesh));
  await new NodeIO().write(file, doc);
}

let tmp;
let out;
beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'personal-')); out = join(tmp, 'personal-models'); });
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('dims helpers', () => {
  it('parseDims takes W,D,H in metres', () => {
    expect(parseDims('0.595, 0.548,0.594')).toEqual({ w: 0.595, d: 0.548, h: 0.594 });
    for (const bad of ['1,2', '1,2,x', '0,1,1', '1,1,11', '']) expect(() => parseDims(bad)).toThrow(/--dims/);
  });
  it('compareDims is a 2 % per-axis check', () => {
    expect(compareDims({ w: 0.6, d: 0.55, h: 0.6 }, { w: 0.595, d: 0.548, h: 0.594 }).ok).toBe(true);
    const r = compareDims({ w: 0.62, d: 0.55, h: 0.6 }, { w: 0.595, d: 0.548, h: 0.594 });
    expect(r.ok).toBe(false);
    expect(r.bad[0]).toMatch(/^width/);
  });
});

describe('add / list / remove', () => {
  it('adds a GLB whose box matches --dims, with a thumb and a meta.json the server reads', async () => {
    const glb = join(tmp, 'oven.glb');
    await boxGlb(glb, 0.595, 0.548, 0.594);
    const r = await addPersonal({ id: 'oven-60', glb, name: 'Generic oven 60', category: 'appliance', dims: { w: 0.595, d: 0.548, h: 0.594 }, thumb: true, colour: 'black', out, now: () => new Date('2026-12-22T10:00:00Z') });
    expect(r).toMatchObject({ id: 'oven-60', triangles: 12, thumb: true });
    const meta = JSON.parse(readFileSync(join(out, 'oven-60', 'meta.json'), 'utf8'));
    expect(meta).toEqual({ format: PERSONAL_FORMAT, name: 'Generic oven 60', category: 'appliance', dims: { w: 0.595, d: 0.548, h: 0.594 }, colour: 'black', created: '2026-12-22T10:00:00.000Z', personalUseOnly: true });
    expect(existsSync(join(out, 'oven-60', 'model.glb')) && existsSync(join(out, 'oven-60', 'thumb.webp'))).toBe(true);
    expect(listPersonal(out)).toMatchObject([{ id: 'oven-60', ok: true, name: 'Generic oven 60', category: 'appliance', thumb: true }]);
  });

  it('without --dims the GLB box is the size; a mismatch beyond 2 % is refused and leaves nothing behind', async () => {
    const glb = join(tmp, 'a.glb');
    await boxGlb(glb, 0.5, 0.4, 0.3);
    expect((await addPersonal({ id: 'box', glb, name: 'Box', category: 'decor', out })).meta.dims).toEqual({ w: 0.5, d: 0.4, h: 0.3 });
    await expect(addPersonal({ id: 'wrong', glb, name: 'Wrong', category: 'decor', dims: { w: 0.6, d: 0.4, h: 0.3 }, out })).rejects.toThrow(/does not match --dims within 2 %.*width/);
    expect(existsSync(join(out, 'wrong'))).toBe(false);
  });

  it('refuses a duplicate without --force, bad ids, unknown categories and missing files', async () => {
    const glb = join(tmp, 'a.glb');
    await boxGlb(glb, 0.5, 0.4, 0.3);
    await addPersonal({ id: 'box', glb, name: 'Box', category: 'decor', out });
    await expect(addPersonal({ id: 'box', glb, name: 'Box 2', category: 'decor', out })).rejects.toThrow(/exists/);
    expect((await addPersonal({ id: 'box', glb, name: 'Box 2', category: 'decor', out, force: true })).meta.name).toBe('Box 2');
    await expect(addPersonal({ id: '../x', glb, name: 'x', category: 'decor', out })).rejects.toThrow(/not a slug/);
    await expect(addPersonal({ id: 'y', glb, name: 'x', category: 'toaster', out })).rejects.toThrow(/--category/);
    await expect(addPersonal({ id: 'y', glb: join(tmp, 'none.glb'), name: 'x', category: 'decor', out })).rejects.toThrow(/no such file/);
  });

  it('--normalise brings a Blender-sized box to the exact dims and writes the thumb', async () => {
    const glb = join(tmp, 'rough.glb');
    await boxGlb(glb, 0.58, 0.55, 0.6); // 2.5 % off in width: needs the normaliser
    await expect(addPersonal({ id: 'rough', glb, name: 'Rough', category: 'appliance', dims: { w: 0.595, d: 0.55, h: 0.6 }, out })).rejects.toThrow(/width/);
    const r = await addPersonal({ id: 'rough', glb, name: 'Rough', category: 'appliance', dims: { w: 0.595, d: 0.55, h: 0.6 }, normalise: true, out });
    expect(r.measured.w).toBeCloseTo(0.595, 2);
    expect(existsSync(join(out, 'rough', 'thumb.webp'))).toBe(true);
    expect(existsSync(join(out, 'rough', '.normalised.glb'))).toBe(false);
  });

  it('remove deletes the folder; an unknown id is an error', async () => {
    const glb = join(tmp, 'a.glb');
    await boxGlb(glb, 0.5, 0.4, 0.3);
    await addPersonal({ id: 'box', glb, name: 'Box', category: 'decor', out });
    removePersonal('box', out);
    expect(listPersonal(out)).toEqual([]);
    expect(() => removePersonal('box', out)).toThrow(/no personal model/);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'README'), 'x');
    expect(listPersonal(out)).toEqual([]);
  });
});
