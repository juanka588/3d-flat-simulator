/* global process */
// Shared helpers of the library build (docs/architecture/modules.md section 8.3, P12): which packages are libraries, which
// entries they build (derived from `exports`, so a new subpath such as `@flat/scene/live` needs no change here) and what
// the published `package.json` looks like.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Library packages in build order (a package after the ones it depends on). */
export const LIBRARIES = ['scene', 'assets', 'viewer'];
export const packDir = (env = process.env) => resolve(root, env.FLAT_PACK_DIR ?? '.tmp/packs');

export function readPackage(name) {
  const dir = join(root, 'packages', name);
  return { name, dir, json: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) };
}

const SOURCE = /^\.\/src\/(.+)\.tsx?$/;

/** The source file an `exports` value stands for (a string, or a conditions object: `development` / `import` / `default`). */
function sourceTarget(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return sourceTarget(value.development ?? value.import ?? value.default);
  return undefined;
}

/**
 * Entries to build, from `exports`: `[{ key, src, out }]` for every key whose target is a TypeScript file under `src/`
 * (`./src/live/index.ts` -> out `live/index`). Keys listed in `flatLibrary.skipExports` stay workspace-only. Anything else
 * (JSON fixtures) is not built: it ships as it is, through `files`.
 */
export function entriesOf(json) {
  const skip = new Set(json.flatLibrary?.skipExports ?? []);
  const out = [];
  for (const [key, value] of Object.entries(json.exports ?? {})) {
    if (skip.has(key)) continue;
    const target = sourceTarget(value);
    const m = target && SOURCE.exec(target);
    if (m) out.push({ key, src: target, out: m[1] });
  }
  return out;
}

/** `exports` of the published package: `types` + `import` for built entries, the rest passed through, skipped keys dropped. */
export function publishedExports(json) {
  const skip = new Set(json.flatLibrary?.skipExports ?? []);
  const exportsOut = {};
  for (const [key, value] of Object.entries(json.exports ?? {})) {
    if (skip.has(key)) continue;
    const target = sourceTarget(value);
    const m = target && SOURCE.exec(target);
    exportsOut[key] = m ? { types: `./dist/${m[1]}.d.ts`, import: `./dist/${m[1]}.js` } : target;
  }
  return exportsOut;
}

/** Specifier prefixes that stay external: dependencies, peer dependencies and Node built-ins. */
export function externalMatcher(json) {
  const names = [...Object.keys(json.dependencies ?? {}), ...Object.keys(json.peerDependencies ?? {})];
  return (id) => id.startsWith('node:') || names.some((n) => id === n || id.startsWith(`${n}/`));
}

export const builtDir = (pkg) => join(pkg.dir, 'dist');
export const isBuilt = (pkg) => existsSync(join(pkg.dir, 'dist'));
