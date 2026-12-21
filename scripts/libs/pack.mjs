/* global console, process, URL */
// `pnpm pack:libs`: one tarball per library into .tmp/packs (override with FLAT_PACK_DIR), from the output of `pnpm build:libs`.
// The tarball's package.json is generated from the workspace one: `exports` become `types` + `import` conditions pointing into dist
// (built entries are derived from the workspace `exports`, see lib.mjs), `workspace:*` becomes the sibling's exact version, and dev
// fields are dropped. The workspace package.json keeps source `exports` on purpose: tsx, node and the MCP server resolve
// `@flat/*` to TypeScript there without any `--conditions` flag.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { LIBRARIES, entriesOf, packDir, publishedExports, readPackage } from './lib.mjs';

/** The package.json that goes into the tarball. */
export function publishedManifest(json, versionOf) {
  const dependencies = Object.fromEntries(
    Object.entries(json.dependencies ?? {}).map(([n, v]) => [n, v.startsWith('workspace:') ? versionOf(n) : v]),
  );
  const exportsMap = publishedExports(json);
  const main = exportsMap['.'];
  const manifest = {
    name: json.name,
    version: json.version,
    description: json.description,
    type: 'module',
    sideEffects: json.flatLibrary?.sideEffects ?? json.sideEffects,
    ...(main && typeof main === 'object' ? { main: main.import, module: main.import, types: main.types } : {}),
    exports: exportsMap,
    files: json.files,
    dependencies,
    ...(json.peerDependencies ? { peerDependencies: json.peerDependencies } : {}),
  };
  return Object.fromEntries(Object.entries(manifest).filter(([, v]) => v !== undefined));
}

export function packLibraries(outDir = packDir()) {
  const versions = Object.fromEntries(LIBRARIES.map((n) => [readPackage(n).json.name, readPackage(n).json.version]));
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const tarballs = [];
  for (const name of LIBRARIES) {
    const pkg = readPackage(name);
    if (!existsSync(join(pkg.dir, 'dist'))) throw new Error(`${pkg.json.name}: dist missing, run pnpm build:libs first`);
    for (const e of entriesOf(pkg.json)) {
      if (!existsSync(join(pkg.dir, 'dist', `${e.out}.js`))) throw new Error(`${pkg.json.name}: dist/${e.out}.js missing (stale build?), run pnpm build:libs`);
    }
    const stage = join(outDir, 'stage', name);
    mkdirSync(stage, { recursive: true });
    for (const f of pkg.json.files ?? []) cpSync(join(pkg.dir, f), join(stage, f), { recursive: true });
    writeFileSync(join(stage, 'package.json'), JSON.stringify(publishedManifest(pkg.json, (n) => versions[n] ?? n), null, 2) + '\n');
    const r = spawnSync('npm', ['pack', '--silent', '--pack-destination', outDir], { cwd: stage, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`npm pack failed for ${pkg.json.name}: ${r.stderr}`);
    tarballs.push(join(outDir, r.stdout.trim().split('\n').pop()));
  }
  rmSync(join(outDir, 'stage'), { recursive: true, force: true });
  return tarballs;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    const tarballs = packLibraries();
    for (const t of tarballs) console.log(t);
    console.log(`${readdirSync(packDir()).length} tarballs in ${packDir()}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
