/* global console, process */
// Own-work models (`source.kind: "own"` in manifest-hd.json): GLBs the project author made in Blender, published under generic, brand-free names
// as CC0 "inspiration" models that the viewer picks as lookalikes for matching categories (appliance, sofa, vanity, ...).
//
//   node scripts/models/own.mjs import <in.glb> <slug> [--rename a=b,c=d]   scrub a GLB into scripts/models/own/<slug>.glb
//   node scripts/models/own.mjs check                                          scan every own source GLB for brand words
//
// `import` rewrites every name (scene, node, mesh, material, texture, accessor, buffer) and the extras / copyright / generator fields: a name that
// still reads as a brand or product (scripts/models/brands.mjs) must be renamed with `--rename old=new` or the import fails. The library build
// (`pnpm models:hd --own-only`) normalises the sources into apps/web/public/models-hd and scrubs again, so a hand-placed source cannot leak a name.
// Only models that are the author's own work belong here: photo-referenced, logo-free, renamed, textures procedural or flat colours. A model derived
// from a retailer's own 3D file never does (see .claude/skills/model-product/SKILL.md).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrands, findBrandsInGlb } from './brands.mjs';
import { documentFromFile, finishGlb } from './normalise.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const ownDir = join(here, 'own');
export const OWN_LICENCE = 'CC0-1.0';
export const OWN_AUTHOR = '3d-flat-simulator project';
export const OWN_POLICY_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

/**
 * Removes every product string from a document, in place: `rename` maps old names to generic ones (exact match, case-insensitive); the
 * copyright, extras and generator fields are cleared. Returns the names it changed. Throws when a brand word is still present after renaming.
 */
export function scrubDocument(doc, rename = {}) {
  const map = new Map(Object.entries(rename).map(([k, v]) => [k.toLowerCase(), v]));
  const changed = [];
  const root = doc.getRoot();
  const things = [...root.listScenes(), ...root.listNodes(), ...root.listMeshes(), ...root.listMaterials(), ...root.listTextures(), ...root.listAccessors(), ...root.listBuffers(), ...root.listSkins(), ...root.listAnimations(), ...root.listCameras()];
  for (const t of things) {
    const old = t.getName();
    const next = map.get(old.toLowerCase());
    if (next !== undefined && next !== old) { t.setName(next); changed.push(`${old} -> ${next}`); }
    if (findBrands(t.getName()).length) throw new Error(`name "${t.getName()}" is a brand or product string: pass --rename "${t.getName()}=<generic name>"`);
    if (typeof t.setExtras === 'function') t.setExtras({});
  }
  for (const p of root.listMeshes().flatMap((m) => m.listPrimitives())) p.setExtras({});
  root.setExtras({});
  const asset = root.getAsset();
  asset.copyright = '';
  asset.extras = {};
  for (const tex of root.listTextures()) {
    // The URI of an external image is a file name; embedded GLB images have none.
    const uri = tex.getURI();
    if (uri) tex.setURI(`${tex.getName() || 'image'}.${tex.getMimeType().split('/')[1] ?? 'bin'}`);
  }
  return changed;
}

/** A source GLB of the own-work folder, scrubbed. */
export async function loadOwnDocument(path, rename) {
  const doc = await documentFromFile(path);
  scrubDocument(doc, rename);
  return doc;
}

/** Imports `input` as `scripts/models/own/<slug>.glb` (scrubbed, Meshopt-compressed). Returns { path, bytes, changed }. */
export async function importOwn(input, slug, { rename = {}, out = ownDir } = {}) {
  if (!/^[a-z0-9][a-z0-9_]{0,63}$/.test(slug)) throw new Error(`slug "${slug}" must be lowercase letters, digits and _`);
  if (findBrands(slug).length) throw new Error(`slug "${slug}" is a brand or product string`);
  const doc = await documentFromFile(input);
  const changed = scrubDocument(doc, rename);
  const glb = await finishGlb(doc);
  const leaked = findBrandsInGlb(glb);
  if (leaked.length) throw new Error(`${slug}: brand words still in the GLB: ${leaked.join(', ')}`);
  mkdirSync(out, { recursive: true });
  const path = join(out, `${slug}.glb`);
  writeFileSync(path, glb);
  return { path, bytes: glb.length, changed };
}

/** Problems (brand words) of every GLB in the own-work folder. */
export function checkOwnDir(dir = ownDir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.glb')).flatMap((f) => findBrandsInGlb(readFileSync(join(dir, f))).map((w) => `${f}: brand word "${w}"`));
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'import') {
    const pos = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--rename');
    const ri = args.indexOf('--rename');
    const rename = ri >= 0 ? Object.fromEntries(args[ri + 1].split(',').map((p) => p.split('='))) : {};
    if (pos.length !== 2) throw new Error('usage: own.mjs import <in.glb> <slug> [--rename a=b,c=d]');
    const r = await importOwn(resolve(pos[0]), pos[1], { rename });
    console.log(`${pos[1]}: ${r.bytes} B${r.changed.length ? `, renamed ${r.changed.join(', ')}` : ''}`);
  } else if (cmd === 'check') {
    const problems = checkOwnDir();
    for (const p of problems) console.error(p);
    console.log(`${problems.length} problem(s)`);
    if (problems.length) process.exit(1);
  } else {
    throw new Error('usage: own.mjs import <in.glb> <slug> | check');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
