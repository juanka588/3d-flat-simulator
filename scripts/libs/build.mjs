/* global console, process, URL */
// `pnpm build:libs`: ESM (vite library mode, one output file per source module so `sideEffects` can name single files) and
// `.d.ts` (tsc) for @flat/scene, @flat/assets and @flat/viewer, into packages/<name>/dist. Entries come from `exports`.
//   node scripts/libs/build.mjs [scene assets viewer]
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { LIBRARIES, entriesOf, externalMatcher, readPackage, root } from './lib.mjs';

const tsc = createRequire(join(root, 'package.json')).resolve('typescript/bin/tsc');

/** tsc `paths` that send `@flat/<dep>[/sub]` to the dependency's built declarations (not its source, which would be re-emitted). */
function workspacePaths(json) {
  const paths = {};
  for (const dep of Object.keys(json.dependencies ?? {}).filter((d) => d.startsWith('@flat/'))) {
    const pkg = readPackage(dep.slice('@flat/'.length));
    for (const e of entriesOf(pkg.json)) paths[dep + e.key.slice(1)] = [join(pkg.dir, 'dist', `${e.out}.d.ts`)];
  }
  return paths;
}

function declarations(pkg, entries) {
  const config = join(pkg.dir, 'tsconfig.dts.generated.json');
  writeFileSync(
    config,
    JSON.stringify({
      extends: '../../tsconfig.base.json',
      compilerOptions: {
        jsx: 'react-jsx',
        types: ['vite/client', 'node'],
        noEmit: false,
        declaration: true,
        emitDeclarationOnly: true,
        rootDir: 'src',
        outDir: 'dist',
        paths: workspacePaths(pkg.json),
      },
      files: entries.map((e) => e.src),
    }),
  );
  try {
    const r = spawnSync(process.execPath, [tsc, '-p', config], { cwd: pkg.dir, stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`${pkg.json.name}: tsc declaration build failed`);
  } finally {
    rmSync(config, { force: true });
  }
}

function sizes(dist) {
  let raw = 0;
  let gzip = 0;
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js')) {
        const buf = readFileSync(p);
        raw += buf.length;
        gzip += gzipSync(buf).length;
      }
    }
  };
  walk(dist);
  return { raw, gzip };
}

export async function buildLibrary(name) {
  const pkg = readPackage(name);
  const entries = entriesOf(pkg.json);
  if (entries.length === 0) throw new Error(`${pkg.json.name}: no buildable entry in exports`);
  const isExternal = externalMatcher(pkg.json);
  await build({
    root: pkg.dir,
    configFile: false,
    logLevel: 'warn',
    // The libraries are built for a consumer's bundler: `import.meta.env` stays the consumer's business, not ours.
    build: {
      target: 'es2022',
      minify: false,
      emptyOutDir: true,
      lib: { entry: Object.fromEntries(entries.map((e) => [e.out, join(pkg.dir, e.src)])), formats: ['es'] },
      rollupOptions: {
        external: isExternal,
        output: { preserveModules: true, preserveModulesRoot: 'src', entryFileNames: '[name].js' },
      },
    },
  });
  declarations(pkg, entries);
  const dist = join(pkg.dir, 'dist');
  const leaked = [];
  const scan = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) scan(p);
      else if (e.name.endsWith('.js') && /from ['"]node:/.test(readFileSync(p, 'utf8'))) leaked.push(relative(root, p));
    }
  };
  scan(dist);
  if (leaked.length > 0) throw new Error(`${pkg.json.name}: node built-ins imported by the browser build: ${leaked.join(', ')}`);
  const s = sizes(dist);
  console.log(`${pkg.json.name}: ${entries.map((e) => e.key).join(' ')}  dist js ${(s.raw / 1000).toFixed(1)} kB, ${(s.gzip / 1000).toFixed(1)} kB gzip (sum of per-file gzip)`);
  return s;
}

async function main() {
  const wanted = process.argv.slice(2);
  const names = wanted.length > 0 ? wanted : LIBRARIES;
  for (const n of LIBRARIES.filter((l) => names.includes(l))) await buildLibrary(n);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
