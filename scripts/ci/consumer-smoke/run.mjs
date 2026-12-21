/* global console, process, window */
// `pnpm smoke:consumer` (P12): proves the packed libraries work outside the workspace.
//   1. build + pack the libraries (skip with --skip-pack to reuse .tmp/packs);
//   2. check-no-retailer on the three tarballs;
//   3. npm-install the tarballs into a throw-away app under .tmp/consumer-smoke/app (peer versions taken from the viewer's package.json);
//   4. type-check it against the shipped .d.ts, `vite build` it, check-no-retailer on its dist;
//   5. serve the build and load it in headless Chromium (software WebGL): canvas drawn (non-blank pixels), no console error,
//      no failed request. Screenshot: .tmp/consumer-smoke/charme.png.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { preview } from 'vite';
import { buildLibrary } from '../../libs/build.mjs';
import { LIBRARIES, packDir, readPackage, root } from '../../libs/lib.mjs';
import { packLibraries } from '../../libs/pack.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const work = resolve(root, process.env.FLAT_SMOKE_DIR ?? '.tmp/consumer-smoke');
const app = join(work, 'app');
const publicDir = join(root, 'apps/web/public');
const SOFTWARE_GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited with ${r.status}`);
};
const step = (msg) => console.log(`\n[smoke:consumer] ${msg}`);

/** Non-blank test on the screenshot: not one flat colour, many distinct colours, and a good share of pixels away from the corner colour. */
export async function pixelStats(png) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const colours = new Set();
  const bg = [data[0], data[1], data[2]];
  let differing = 0;
  const total = info.width * info.height;
  for (let i = 0; i < data.length; i += 3) {
    colours.add(((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3));
    if (Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 24) differing += 1;
  }
  return { distinctColours: colours.size, differingShare: differing / total, width: info.width, height: info.height };
}

async function main() {
  const skipPack = process.argv.includes('--skip-pack');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });

  let tarballs;
  if (skipPack) {
    tarballs = LIBRARIES.map((n) => join(packDir(), `flat-${n}-${readPackage(n).json.version}.tgz`));
    for (const t of tarballs) if (!existsSync(t)) throw new Error(`${t} missing: run pnpm pack:libs (or drop --skip-pack)`);
  } else {
    step('build + pack the libraries');
    for (const n of LIBRARIES) await buildLibrary(n);
    tarballs = packLibraries();
  }

  step('check-no-retailer on the tarballs');
  run(process.execPath, [join(root, 'scripts/ci/check-no-retailer.mjs'), ...tarballs.flatMap((t) => ['--tarball', t])]);

  step('install the tarballs into a consumer app outside the workspace');
  mkdirSync(app, { recursive: true });
  cpSync(here, app, { recursive: true, filter: (p) => !/run\.mjs$|README\.md$/.test(p) });
  const viewer = readPackage('viewer').json;
  const web = JSON.parse(readFileSync(join(root, 'apps/web/package.json'), 'utf8'));
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const file = (n) => `file:${tarballs.find((t) => t.includes(`flat-${n}-`))}`;
  const peers = viewer.peerDependencies;
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify(
      {
        name: 'flat-consumer-smoke',
        private: true,
        type: 'module',
        dependencies: {
          '@flat/scene': file('scene'),
          '@flat/assets': file('assets'),
          '@flat/viewer': file('viewer'),
          ...peers,
          // Tooling goes in `dependencies` too: pnpm sets npm_config_* variables that make a nested `npm install` skip dev dependencies.
          '@vitejs/plugin-react': web.devDependencies['@vitejs/plugin-react'],
          vite: web.devDependencies.vite,
          typescript: rootPkg.devDependencies.typescript,
          '@types/react': web.devDependencies['@types/react'],
          '@types/react-dom': web.devDependencies['@types/react-dom'],
          '@types/three': web.devDependencies['@types/three'],
        },
        // The sibling @flat/* dependencies are exact versions that exist only as these tarballs.
        overrides: { '@flat/scene': file('scene'), '@flat/assets': file('assets') },
      },
      null,
      2,
    ),
  );
  run('npm', ['install', '--no-audit', '--no-fund', '--prefer-offline', '--loglevel=error'], { cwd: app });

  step('type-check the consumer against the shipped declarations');
  run(process.execPath, [join(app, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'], { cwd: app });

  step('vite build (assets from apps/web/public: CC0 / HD library only)');
  const env = { ...process.env, ASSETS_PUBLIC: publicDir };
  run(process.execPath, [join(app, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: app, env });
  run(process.execPath, [join(root, 'scripts/ci/check-no-retailer.mjs'), '--dir', join(app, 'dist')]);

  step('load it in headless Chromium (software WebGL)');
  const server = await preview({ root: app, configFile: join(app, 'vite.config.js'), logLevel: 'warn', preview: { host: '127.0.0.1', port: 0, strictPort: false } });
  const url = server.resolvedUrls.local[0];
  const browser = await chromium.launch({ args: SOFTWARE_GL });
  const problems = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
    });
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} (${r.failure()?.errorText})`));
    page.on('response', (r) => {
      if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
    });
    await page.goto(url);
    await page.waitForFunction(() => (window.__smoke?.frames ?? 0) >= 2, undefined, { timeout: 120_000 });
    await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 30_000 });
    // Software GL compiles the shaders for a few seconds: wait until the picture stops being the clear colour.
    let stats;
    let png;
    const deadline = Date.now() + 90_000;
    do {
      await page.waitForTimeout(1500);
      png = await page.screenshot();
      stats = await pixelStats(png);
    } while ((stats.distinctColours < 200 || stats.differingShare < 0.15) && Date.now() < deadline);
    writeFileSync(join(work, 'charme.png'), png);
    const info = await page.evaluate(() => window.__smoke);
    console.log(`scene "${info?.scene}", ${info?.frames} frames, ${stats.distinctColours} colours, ${(stats.differingShare * 100).toFixed(1)}% of pixels off the corner colour`);
    if (!info?.scene?.includes('Charme')) problems.push(`unexpected scene ${info?.scene}`);
    if (stats.distinctColours < 200 || stats.differingShare < 0.15) problems.push(`canvas looks blank (${JSON.stringify(stats)})`);
    if ((await page.locator('canvas').count()) < 1) problems.push('no canvas');
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }
  if (problems.length > 0) {
    console.error(problems.map((p) => `  ${p}`).join('\n'));
    throw new Error(`consumer smoke failed (${problems.length} problem(s)); screenshot ${join(work, 'charme.png')}`);
  }
  console.log(`\n[smoke:consumer] OK, screenshot ${join(work, 'charme.png')}`);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
