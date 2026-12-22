/* global console, process */
// Personal models CLI (`pnpm models:personal`): your own models (Blender, a scan, a downloaded GLB) for the `personal` product provider.
//
//   pnpm models:personal add <id> --glb <file.glb> --name "Bosch oven" --category appliance [--dims W,D,H] [--normalise] [--thumb | --thumb-file <img>]
//                                 [--colour c] [--price n] [--currency EUR] [--notes t] [--source t] [--force] [--out <dir>]
//   pnpm models:personal list   [--out <dir>]
//   pnpm models:personal remove <id> [--out <dir>]
//
// Files go to apps/server/local-assets/personal-models/<id>/ (gitignored, denied by scripts/ci/check-no-retailer.mjs, never in a package or build):
//   model.glb   meta.json   [thumb.webp]
// `--dims` are metres, width,depth,height (item frame: x, z, y). The GLB must already be in the repo conventions (front +z, bottom at y=0, footprint
// centred, metres; `pnpm models:blender normalise` writes that) and its bounding box must match `--dims` within 2 %. `--normalise` runs the normaliser first
// (needs `--dims`). Without `--dims` the box of the GLB is the size. The server reads the folder at start-up when it exists (restart it after the first add).
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PERSONAL_DIR = resolve(root, 'apps/server/local-assets/personal-models');
/** Must match apps/server/src/providers/personal.ts (a server test adds a model through this file and reads it back). */
export const PERSONAL_FORMAT = 'flat-personal-model';
export const PERSONAL_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const DIMS_TOLERANCE = 0.02;
export const CATEGORIES = [
  'bed', 'wardrobe', 'bedside', 'drawers', 'shelf', 'sideboard', 'tv_unit', 'table', 'desk', 'chair', 'armchair', 'sofa', 'rug', 'lamp', 'mirror', 'curtain', 'plant', 'vase', 'frame',
  'cushion', 'throw', 'wall_cabinet', 'kitchen', 'appliance', 'decor', 'other', 'washbasin', 'vanity', 'towel_rail', 'bath_accessory', 'shower_curtain', 'kitchen_island', 'tall_cabinet',
  'appliance_housing', 'hook', 'storage', 'radiator',
];
const MAX_TRIANGLES = 40_000;
const MAX_BYTES = 20 * 1024 * 1024;

/** `"0.6,0.55,0.6"` -> { w, d, h } (metres). Throws on anything else. */
export function parseDims(text) {
  const v = String(text).split(',').map((x) => Number(x.trim()));
  if (v.length !== 3 || v.some((x) => !Number.isFinite(x) || x <= 0 || x > 10)) throw new Error(`--dims must be three positive metres "W,D,H" (each at most 10), got "${text}"`);
  return { w: v[0], d: v[1], h: v[2] };
}

/** Largest relative difference per axis between the measured box and the wanted dims; the axes beyond `tolerance` are named in `bad`. */
export function compareDims(measured, wanted, tolerance = DIMS_TOLERANCE) {
  const rel = {};
  const bad = [];
  for (const [k, name] of [['w', 'width'], ['d', 'depth'], ['h', 'height']]) {
    rel[k] = Math.abs(measured[k] - wanted[k]) / wanted[k];
    if (rel[k] > tolerance) bad.push(`${name} ${measured[k].toFixed(3)} m vs ${wanted[k].toFixed(3)} m (${(rel[k] * 100).toFixed(1)} %)`);
  }
  return { rel, bad, ok: bad.length === 0 };
}

export function dirFor(out = PERSONAL_DIR) {
  return resolve(out);
}

function checkId(id) {
  if (!id || !PERSONAL_ID_RE.test(id)) throw new Error(`id "${id ?? ''}" is not a slug: lowercase letters, digits, - and _, starting with a letter or digit, at most 64 characters`);
}

/**
 * Adds (or, with `force`, replaces) a personal model. `glb` may already be the destination file (the Blender normaliser wrote it there).
 * Returns { id, dir, meta, measured, bytes, thumb }.
 */
export async function addPersonal({ id, glb, name, category, dims, normalise = false, thumb = false, thumbFile, colour, price, currency, notes, source, force = false, out, now = () => new Date() }) {
  checkId(id);
  if (!name || !name.trim()) throw new Error('--name is required');
  if (!CATEGORIES.includes(category)) throw new Error(`--category must be one of: ${CATEGORIES.join(', ')} (got "${category ?? ''}")`);
  if (!glb || !existsSync(glb)) throw new Error(`--glb: no such file "${glb ?? ''}"`);
  if (price !== undefined && !(Number.isFinite(price) && price >= 0)) throw new Error('--price must be a non-negative number');
  if (currency !== undefined && !/^[A-Z]{3}$/.test(currency)) throw new Error('--currency must be an ISO 4217 code like EUR');
  const dir = join(dirFor(out), id);
  const target = join(dir, 'model.glb');
  const replacing = existsSync(dir);
  if (replacing && !force && resolve(glb) !== resolve(target)) throw new Error(`personal model "${id}" exists (${dir}); use --force to replace it, or \`remove ${id}\` first`);
  mkdirSync(dir, { recursive: true });

  const wanted = dims;
  let produced;
  if (normalise) {
    if (!wanted) throw new Error('--normalise needs --dims W,D,H');
    const { normaliseGlb } = await import('./blender/normalise-glb.mjs');
    const tmp = join(dir, '.normalised.glb');
    produced = await normaliseGlb({ input: resolve(glb), output: tmp, front: '+z', dims: wanted });
    renameSync(tmp, target);
    renameSync(tmp.replace(/\.glb$/, '.thumb.webp'), join(dir, 'thumb.webp'));
    thumb = false; // written by the normaliser
  } else if (resolve(glb) !== resolve(target)) copyFileSync(glb, target);

  const { documentFromFile, countTriangles, measureDims } = await import('./normalise.mjs');
  const bytes = statSync(target).size;
  if (bytes > MAX_BYTES) throw new Error(`model.glb is ${bytes} bytes (limit ${MAX_BYTES}); run \`pnpm models:blender normalise\` or --normalise`);
  const doc = await documentFromFile(target);
  const measured = measureDims(doc);
  const triangles = countTriangles(doc);
  if (triangles > MAX_TRIANGLES) throw new Error(`model.glb has ${triangles} triangles (limit ${MAX_TRIANGLES}); simplify it or use --normalise`);
  if (measured.w <= 0 || measured.d <= 0 || measured.h <= 0) throw new Error('the GLB has an empty bounding box');
  const finalDims = wanted ?? measured;
  const cmp = compareDims(measured, finalDims);
  if (!cmp.ok) {
    if (!replacing) rmSync(dir, { recursive: true, force: true });
    throw new Error(`the GLB does not match --dims within ${DIMS_TOLERANCE * 100} %: ${cmp.bad.join('; ')}. Front must be +z, bottom at y=0, metres: run \`pnpm models:blender normalise <in> <out> --dims ${finalDims.w},${finalDims.d},${finalDims.h}\` (or add --normalise)`);
  }

  if (thumbFile) copyFileSync(thumbFile, join(dir, 'thumb.webp'));
  else if (thumb) {
    const { renderThumb } = await import('./render.mjs');
    writeFileSync(join(dir, 'thumb.webp'), await renderThumb(doc, 160));
  }

  const meta = {
    format: PERSONAL_FORMAT,
    name: name.trim(),
    category,
    dims: finalDims,
    ...(colour ? { colour } : {}),
    ...(price !== undefined ? { price } : {}),
    ...(currency ? { currency } : {}),
    ...(notes ? { notes } : {}),
    ...(source ? { source } : {}),
    created: now().toISOString(),
    personalUseOnly: true,
  };
  writeFileSync(join(dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
  return { id, dir, meta, measured, triangles, bytes, thumb: existsSync(join(dir, 'thumb.webp')), ...(produced ? { normalised: produced } : {}) };
}

export function listPersonal(out) {
  const base = dirFor(out);
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory() && PERSONAL_ID_RE.test(e.name))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((e) => {
      const d = join(base, e.name);
      try {
        const meta = JSON.parse(readFileSync(join(d, 'meta.json'), 'utf8'));
        return { id: e.name, ok: existsSync(join(d, 'model.glb')), name: meta.name, category: meta.category, dims: meta.dims, bytes: existsSync(join(d, 'model.glb')) ? statSync(join(d, 'model.glb')).size : 0, thumb: existsSync(join(d, 'thumb.webp')) };
      } catch {
        return { id: e.name, ok: false, name: '(no valid meta.json)' };
      }
    });
}

export function removePersonal(id, out) {
  checkId(id);
  const dir = join(dirFor(out), id);
  if (!existsSync(join(dir, 'meta.json')) && !existsSync(join(dir, 'model.glb'))) throw new Error(`no personal model "${id}" in ${dirFor(out)}`);
  rmSync(dir, { recursive: true, force: true });
  return dir;
}

function flagsOf(argv) {
  const flags = {};
  const positional = [];
  const BOOL = new Set(['normalise', 'thumb', 'force', 'help']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && a.length > 2) {
      const eq = a.indexOf('=');
      const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (eq > 0) flags[key] = a.slice(eq + 1);
      else if (BOOL.has(key)) flags[key] = true;
      else if (i + 1 < argv.length) flags[key] = argv[++i];
      else throw new Error(`flag --${key} needs a value`);
    } else positional.push(a);
  }
  return { flags, positional };
}

const HELP = [
  'pnpm models:personal add <id> --glb <file> --name <text> --category <cat> [--dims W,D,H] [--normalise] [--thumb | --thumb-file <img>]',
  '                         [--colour c] [--price n] [--currency EUR] [--notes t] [--source t] [--force] [--out <dir>]',
  'pnpm models:personal list [--out <dir>]',
  'pnpm models:personal remove <id> [--out <dir>]',
  `Models live in ${PERSONAL_DIR} (gitignored, personal use). Dims in metres, width,depth,height; the GLB box must match within 2 %.`,
].join('\n');

export async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') { console.log(HELP); return 0; }
  const { flags, positional } = flagsOf(rest);
  if (flags.help) { console.log(HELP); return 0; }
  const out = flags.out;
  if (command === 'add') {
    const r = await addPersonal({
      id: positional[0], glb: flags.glb ? resolve(flags.glb) : undefined, name: flags.name, category: flags.category,
      ...(flags.dims ? { dims: parseDims(flags.dims) } : {}), normalise: flags.normalise === true, thumb: flags.thumb === true,
      ...(flags['thumb-file'] ? { thumbFile: resolve(flags['thumb-file']) } : {}),
      ...(flags.colour ? { colour: flags.colour } : {}), ...(flags.price !== undefined ? { price: Number(flags.price) } : {}),
      ...(flags.currency ? { currency: flags.currency } : {}), ...(flags.notes ? { notes: flags.notes } : {}), ...(flags.source ? { source: flags.source } : {}),
      force: flags.force === true, ...(out ? { out } : {}),
    });
    console.log(`added personal:${r.id}  ${r.meta.name} (${r.meta.category})  ${r.meta.dims.w} x ${r.meta.dims.d} x ${r.meta.dims.h} m  ${r.triangles} tris  ${(r.bytes / 1024).toFixed(0)} KB${r.thumb ? '  thumb' : ''}`);
    console.log(`  ${r.dir}\n  place it: item.place with productRef { provider: 'personal', sku: '${r.id}' }, mesh { kind: 'provider' }, dims from meta. Restart the scene server if it was started before this folder existed.`);
    return 0;
  }
  if (command === 'list') {
    const rows = listPersonal(out);
    if (rows.length === 0) console.log(`no personal models in ${dirFor(out)}`);
    for (const r of rows) console.log(`${r.ok ? ' ' : '!'} personal:${r.id}\t${r.name}${r.category ? `\t${r.category}\t${r.dims.w} x ${r.dims.d} x ${r.dims.h} m\t${(r.bytes / 1024).toFixed(0)} KB${r.thumb ? '\tthumb' : ''}` : ''}`);
    return 0;
  }
  if (command === 'remove') {
    console.log(`removed ${removePersonal(positional[0], out)}`);
    return 0;
  }
  throw new Error(`unknown command "${command}" (add, list, remove)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => process.exit(code), (e) => { console.error(`models:personal: ${e.message}`); process.exit(2); });
}
