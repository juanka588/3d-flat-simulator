/* global console, process */
// Headless Blender product-modelling CLI (skill: .claude/skills/model-product). Cross-platform replacement of the zsh wrappers.
//
//   node scripts/models/blender/model.mjs render    <model.py> <outdir> [--views a,b] [--params '{json}'] [--engine EEVEE|CYCLES] [--samples n]
//                                                   [--res n] [--ev x] [--device AUTO|CPU|GPU] [--denoise 0|1] [--save 1] [--tag s]
//   node scripts/models/blender/model.mjs sheet     <out.png> <photo-or-render> [more images; `label=path` allowed]
//   node scripts/models/blender/model.mjs normalise <in.glb> <out.glb> --dims W,D,H [--front +z|-z|+x|-x]      (metres, item frame)
//   node scripts/models/blender/model.mjs normalise <in.glb> --dims W,D,H --personal <id> --name <text> --category <cat> [--colour c] [--price n] [--notes t] [--source t] [--force]
//                                                   (normalises straight into apps/server/local-assets/personal-models/<id>/ and writes meta.json + thumb.webp: see scripts/models/personal.mjs)
//   node scripts/models/blender/model.mjs where                                                                (which Blender would run)
// Global flags: --docker (or BLENDER_DOCKER=1), --blender <path>, --image <docker image>. `pnpm models:blender <subcommand> ...` is the same thing.
//
// Blender discovery: --docker / BLENDER_DOCKER=1 -> $BLENDER (or --blender) -> /Applications/Blender.app -> Windows install dirs -> `blender` on PATH.
// Docker mode runs tools/blender's headless image with the repo mounted read-only, the output folder read-write, and no network.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, '..', '..', '..');
export const DEFAULT_IMAGE = 'flat-blender:latest';
const MAC_APP = '/Applications/Blender.app/Contents/MacOS/Blender';
const SUBCOMMANDS = ['render', 'sheet', 'normalise', 'where'];
/** Flags that never take a value. */
const BOOLEAN_FLAGS = new Set(['docker', 'help', 'dry-run', 'verbose', 'gpu', 'force']);
const GLOBAL_FLAGS = ['docker', 'blender', 'image', 'dry-run', 'verbose', 'gpu', 'platform'];

/** `argv` (after the node script) -> { command, positional, flags }. `--k v`, `--k=v`, booleans; `--` ends flags. Throws on an unknown subcommand. */
export function parseArgs(argv) {
  const flags = {};
  const positional = [];
  let command;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { positional.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('--') && a.length > 2) {
      const eq = a.indexOf('=');
      const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (eq > 0) flags[key] = a.slice(eq + 1);
      else if (BOOLEAN_FLAGS.has(key)) flags[key] = true;
      else if (i + 1 < argv.length) flags[key] = argv[++i];
      else throw new Error(`flag --${key} needs a value`);
    } else if (command === undefined) command = a;
    else positional.push(a);
  }
  if (flags.help || command === undefined) return { command: 'help', positional, flags };
  if (!SUBCOMMANDS.includes(command)) throw new Error(`unknown subcommand "${command}" (expected ${SUBCOMMANDS.join(', ')})`);
  return { command, positional, flags };
}

const truthy = (v) => v === true || (typeof v === 'string' && /^(1|true|yes|on)$/i.test(v));

/** Windows install dirs, newest first (`C:\Program Files\Blender Foundation\Blender 5.2\blender.exe`). */
function windowsCandidates(env, readDir) {
  const out = [];
  for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files']) {
    if (!base) continue;
    const dir = join(base, 'Blender Foundation');
    let names;
    try { names = readDir(dir); } catch { continue; }
    for (const n of names.filter((x) => /^Blender \d/.test(x)).sort().reverse()) out.push(join(dir, n, 'blender.exe'));
  }
  return out;
}

/**
 * Decides how to run Blender. Pure apart from the injected probes, so it is unit-testable.
 * Returns { mode: 'docker', image, via } | { mode: 'native', path, via } | { mode: 'none', tried }.
 */
export function discoverBlender({ flags = {}, env = process.env, platform = process.platform, exists = existsSync, onPath = findOnPath, readDir = readdirSync } = {}) {
  if (truthy(flags.docker) || truthy(env.BLENDER_DOCKER)) {
    return { mode: 'docker', image: flags.image || env.BLENDER_IMAGE || DEFAULT_IMAGE, via: truthy(flags.docker) ? '--docker' : 'BLENDER_DOCKER' };
  }
  const tried = [];
  const explicit = flags.blender || env.BLENDER;
  if (explicit) {
    tried.push(explicit);
    if (exists(explicit)) return { mode: 'native', path: explicit, via: flags.blender ? '--blender' : '$BLENDER' };
    return { mode: 'none', tried, error: `${flags.blender ? '--blender' : '$BLENDER'} points at ${explicit}, which does not exist` };
  }
  if (platform === 'darwin') { tried.push(MAC_APP); if (exists(MAC_APP)) return { mode: 'native', path: MAC_APP, via: 'macOS app' }; }
  if (platform === 'win32') {
    for (const c of windowsCandidates(env, readDir)) { tried.push(c); if (exists(c)) return { mode: 'native', path: c, via: 'Program Files' }; }
  }
  tried.push('blender (PATH)');
  const p = onPath('blender', env, platform, exists);
  if (p) return { mode: 'native', path: p, via: 'PATH' };
  return { mode: 'none', tried };
}

/** First executable `name` on PATH (adds .exe on Windows). */
export function findOnPath(name, env = process.env, platform = process.platform, exists = existsSync) {
  const exts = platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const dir of (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)) {
    for (const e of exts) { const f = join(dir, name + e); if (exists(f)) return f; }
  }
  return undefined;
}

const NOT_FOUND = (d) => [
  'Blender not found. Tried: ' + d.tried.join(', ') + (d.error ? `\n${d.error}` : ''),
  'Options: install Blender 5.2 LTS (https://www.blender.org/download/lts/), set BLENDER=/path/to/blender, or use Docker: build once with',
  '  docker build --platform linux/amd64 -t flat-blender tools/blender      then add --docker (or BLENDER_DOCKER=1).',
].join('\n');

/** Positional/flag names accepted by run_model.py (`--k v` pairs). Others are rejected so typos do not vanish silently. */
const RENDER_FLAGS = ['views', 'params', 'engine', 'samples', 'res', 'ev', 'device', 'denoise', 'save', 'tag', 'world'];

/** Arguments after `--` for run_model.py / sheet.py, given a path mapper (host path -> path seen by Blender). */
export function buildBlenderArgs(command, positional, flags, mapPath) {
  if (command === 'render') {
    if (positional.length < 2) throw new Error('usage: render <model.py> <outdir> [flags]');
    for (const k of Object.keys(flags)) if (!RENDER_FLAGS.includes(k) && !GLOBAL_FLAGS.includes(k)) throw new Error(`render: unknown flag --${k}`);
    const extra = RENDER_FLAGS.filter((k) => flags[k] !== undefined).flatMap((k) => [`--${k}`, String(flags[k] === true ? '1' : flags[k])]);
    return { script: 'run_model.py', args: [mapPath(positional[0], 'ro'), mapPath(positional[1], 'rw'), ...extra] };
  }
  if (command === 'sheet') {
    if (positional.length < 2) throw new Error('usage: sheet <out.png> <image> [image...]  (`label=path` allowed)');
    const [out, ...imgs] = positional;
    const items = imgs.map((p, i) => {
      const eq = p.indexOf('=');
      const labelled = eq > 0 && !/^[a-zA-Z]:[\\/]/.test(p) && !p.slice(0, eq).includes('/');
      return labelled ? `${p.slice(0, eq)}=${mapPath(p.slice(eq + 1), 'ro')}` : `p${i + 1}=${mapPath(p, 'ro')}`;
    });
    return { script: 'sheet.py', args: [mapPath(out, 'rw'), ...items] };
  }
  throw new Error(`no Blender arguments for ${command}`);
}

/** Native: the argv for Blender. */
export function nativeCommand(blenderPath, script, args) {
  return { cmd: blenderPath, argv: ['-b', '--factory-startup', '--python-exit-code', '1', '--python', join(here, script), '--', ...args] };
}

/**
 * Docker: the argv for `docker run`. The repo is mounted read-only at /repo, each output directory read-write at /out/<n>, other input
 * directories read-only at /in/<n>. No network. Runs as the host user (not on Windows) with a throw-away HOME.
 */
export function dockerCommand({ image, command, positional, flags, cwd = process.cwd(), uid, gid }) {
  const mounts = []; // { host, target, mode }
  const mountFor = (hostDir, mode) => {
    const existing = mounts.find((m) => m.host === hostDir && m.mode === mode);
    if (existing) return existing.target;
    const target = mode === 'rw' ? `/out/${mounts.filter((m) => m.mode === 'rw').length}` : `/in/${mounts.filter((m) => m.mode === 'ro').length}`;
    mounts.push({ host: hostDir, target, mode });
    return target;
  };
  const mapPath = (p, mode) => {
    const abs = resolve(cwd, p);
    if (mode === 'rw') {
      if (command === 'sheet') return `${mountFor(dirname(abs), 'rw')}/${basename(abs)}`; // an output file: mount its folder
      return mountFor(abs, 'rw');
    }
    const rel = relative(REPO_ROOT, abs);
    if (!rel.startsWith('..') && !isAbsolute(rel)) return `/repo/${rel.split(/[\\/]/).join('/')}`;
    return `${mountFor(dirname(abs), 'ro')}/${basename(abs)}`;
  };
  const { script, args } = buildBlenderArgs(command, positional, flags, mapPath);
  const argv = ['run', '--rm', '--network', 'none', '--init'];
  argv.push('--platform', flags.platform ?? process.env.BLENDER_PLATFORM ?? 'linux/amd64'); // Blender publishes no Linux arm64 build
  if (uid !== undefined && gid !== undefined) argv.push('--user', `${uid}:${gid}`);
  argv.push('-e', 'HOME=/tmp', '-e', 'PYTHONDONTWRITEBYTECODE=1', '--tmpfs', '/tmp:exec,mode=1777', '-v', `${REPO_ROOT}:/repo:ro`);
  for (const m of mounts) argv.push('-v', `${m.host}:${m.target}${m.mode === 'ro' ? ':ro' : ''}`);
  if (truthy(flags.gpu) || truthy(process.env.BLENDER_GPUS)) argv.push('--gpus', 'all');
  argv.push(image, '--factory-startup', '--python-exit-code', '1', '--python', `/repo/scripts/models/blender/${script}`, '--', ...args);
  return { cmd: 'docker', argv, mounts };
}

function run(cmd, argv, { filter } = {}) {
  const r = spawnSync(cmd, argv, { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error) throw r.error;
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const keep = filter ? text.split('\n').filter((l) => filter.test(l)) : text.split('\n');
  if (keep.length) console.log(keep.join('\n').trimEnd());
  return r.status ?? 1;
}

const OUT_LINES = /STATS|SHEET|Error|Traceback|File "|Exception|failed/;

/** `normalise <in.glb> --personal <id> ...`: normalise into the personal models folder (the `personal` product provider reads it). */
async function normalisePersonal(positional, flags) {
  if (positional.length < 1) throw new Error('usage: normalise <in.glb> --dims W,D,H --personal <id> --name <text> --category <cat> [--colour c] [--price n] [--notes t] [--source t] [--force]');
  if (!flags.dims) throw new Error('normalise --personal needs --dims W,D,H (metres)');
  if ((flags.front ?? '+z') !== '+z') throw new Error('normalise --personal takes a Blender GLB (front +z); run the plain normalise with --front first');
  const { addPersonal, parseDims } = await import('../personal.mjs');
  const r = await addPersonal({
    id: String(flags.personal), glb: resolve(positional[0]), dims: parseDims(flags.dims), normalise: true, name: flags.name, category: flags.category,
    ...(flags.colour ? { colour: flags.colour } : {}), ...(flags.price !== undefined ? { price: Number(flags.price) } : {}), ...(flags.notes ? { notes: flags.notes } : {}),
    ...(flags.source ? { source: flags.source } : {}), force: flags.force === true,
  });
  console.log(JSON.stringify({ personal: `personal:${r.id}`, dir: r.dir, dims: r.meta.dims, triangles: r.triangles, bytes: r.bytes, thumb: r.thumb }));
  return 0;
}

async function normaliseCommand(positional, flags) {
  if (flags.personal !== undefined) return normalisePersonal(positional, flags);
  if (positional.length < 2) throw new Error('usage: normalise <in.glb> <out.glb> --dims W,D,H [--front +z]');
  if (!flags.dims) throw new Error('normalise needs --dims W,D,H (metres, item frame: width x, depth z, height y)');
  const dims = String(flags.dims).split(',').map(Number);
  if (dims.length !== 3 || dims.some((d) => !(d > 0 && d < 10))) throw new Error(`--dims must be three positive metres, got "${flags.dims}"`);
  const front = flags.front ?? '+z';
  if (!['+x', '-x', '+z', '-z'].includes(front)) throw new Error(`--front must be one of +x -x +z -z, got "${front}"`);
  const { normaliseGlb } = await import('./normalise-glb.mjs');
  const res = await normaliseGlb({ input: resolve(positional[0]), output: resolve(positional[1]), front, dims: { w: dims[0], d: dims[1], h: dims[2] } });
  console.log(JSON.stringify(res));
  return 0;
}

export async function main(argv = process.argv.slice(2)) {
  const { command, positional, flags } = parseArgs(argv);
  if (command === 'help') { console.log(readHelp()); return 0; }
  if (command === 'normalise') return normaliseCommand(positional, flags);
  const d = discoverBlender({ flags });
  if (command === 'where') { console.log(JSON.stringify(d)); return d.mode === 'none' ? 1 : 0; }
  if (d.mode === 'none') { console.error(NOT_FOUND(d)); return 2; }
  let plan;
  if (d.mode === 'docker') {
    const posix = process.platform !== 'win32';
    plan = dockerCommand({ image: d.image, command, positional, flags, uid: posix ? process.getuid() : undefined, gid: posix ? process.getgid() : undefined });
    for (const m of plan.mounts.filter((x) => x.mode === 'rw')) mkdirSync(m.host, { recursive: true });
  } else {
    const { script, args } = buildBlenderArgs(command, positional, flags, (p, mode) => { const a = resolve(p); if (mode === 'rw' && command === 'render') mkdirSync(a, { recursive: true }); else if (mode === 'rw') mkdirSync(dirname(a), { recursive: true }); return a; });
    plan = nativeCommand(d.path, script, args);
  }
  if (flags['dry-run']) { console.log([plan.cmd, ...plan.argv].join(' ')); return 0; }
  console.error(`[model] ${d.mode === 'docker' ? `docker ${d.image}` : d.path} (${d.via})`);
  return run(plan.cmd, plan.argv, { filter: flags.verbose ? undefined : OUT_LINES });
}

function readHelp() {
  return [
    'node scripts/models/blender/model.mjs <render|sheet|normalise|where> ...   (alias: pnpm models:blender)',
    '  render <model.py> <outdir> [--views a,b] [--params JSON] [--engine EEVEE|CYCLES] [--samples n] [--res n] [--ev x] [--device AUTO|CPU|GPU] [--save 1]',
    '  sheet <out.png> <photo.jpg> <render_x.png> ...        side-by-side contact sheet (photo | renders), `label=path` allowed',
    '  normalise <in.glb> <out.glb> --dims W,D,H [--front +z]  repo GLB conventions (metres, <= 40k tris, <= 2 MB)',
    '  normalise <in.glb> --dims W,D,H --personal <id> --name <text> --category <cat>   straight into apps/server/local-assets/personal-models/<id>/ (see models:personal)',
    '  where                                                   print how Blender would be run',
    'Global: --docker | BLENDER_DOCKER=1, --blender PATH | $BLENDER, --image flat-blender:latest, --gpu (docker --gpus all), --dry-run',
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => process.exit(code), (e) => { console.error(`model.mjs: ${e.message}`); process.exit(2); });
}
