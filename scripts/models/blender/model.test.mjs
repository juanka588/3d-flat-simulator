/* global console, process */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, buildBlenderArgs, discoverBlender, dockerCommand, findOnPath, main, nativeCommand, parseArgs } from './model.mjs';

describe('parseArgs', () => {
  it('splits subcommand, positionals and flags', () => {
    const r = parseArgs(['render', 'm.py', 'out', '--views', 'a,b', '--engine=CYCLES', '--docker']);
    expect(r).toEqual({ command: 'render', positional: ['m.py', 'out'], flags: { views: 'a,b', engine: 'CYCLES', docker: true } });
  });
  it('keeps JSON params as one value and honours --', () => {
    expect(parseArgs(['render', 'm.py', 'o', '--params', '{"w":0.3}']).flags.params).toBe('{"w":0.3}');
    expect(parseArgs(['sheet', 'o.png', '--', '--odd.png']).positional).toEqual(['o.png', '--odd.png']);
  });
  it('rejects unknown subcommands and dangling flags; no args means help', () => {
    expect(() => parseArgs(['bake'])).toThrow(/unknown subcommand/);
    expect(() => parseArgs(['render', '--views'])).toThrow(/needs a value/);
    expect(parseArgs([]).command).toBe('help');
    expect(parseArgs(['render', '--help']).command).toBe('help');
  });
});

describe('discoverBlender', () => {
  const none = () => false;
  it('prefers docker when asked (flag or env)', () => {
    expect(discoverBlender({ flags: { docker: true }, env: {}, exists: none, onPath: () => undefined })).toMatchObject({ mode: 'docker', image: 'flat-blender:latest' });
    expect(discoverBlender({ flags: {}, env: { BLENDER_DOCKER: '1', BLENDER_IMAGE: 'x:1' }, exists: none, onPath: () => undefined })).toMatchObject({ mode: 'docker', image: 'x:1', via: 'BLENDER_DOCKER' });
    expect(discoverBlender({ flags: {}, env: { BLENDER_DOCKER: '0' }, platform: 'linux', exists: none, onPath: () => undefined }).mode).toBe('none');
  });
  it('order: $BLENDER, macOS app, Windows install, PATH', () => {
    const app = '/Applications/Blender.app/Contents/MacOS/Blender';
    expect(discoverBlender({ env: { BLENDER: '/opt/b' }, platform: 'darwin', exists: (p) => p === '/opt/b' || p === app })).toMatchObject({ mode: 'native', path: '/opt/b', via: '$BLENDER' });
    expect(discoverBlender({ env: {}, platform: 'darwin', exists: (p) => p === app, onPath: () => '/usr/bin/blender' })).toMatchObject({ path: app });
    expect(discoverBlender({ env: {}, platform: 'darwin', exists: none, onPath: () => '/usr/bin/blender' })).toMatchObject({ path: '/usr/bin/blender', via: 'PATH' });
    const win = discoverBlender({ env: { ProgramFiles: 'C:\\PF' }, platform: 'win32', readDir: () => ['Blender 4.5', 'Blender 5.2', 'Other'], exists: (p) => p.includes('Blender 5.2') });
    expect(win.mode).toBe('native');
    expect(win.path).toContain('Blender 5.2');
  });
  it('a $BLENDER that does not exist is an error, not a silent fallback', () => {
    const r = discoverBlender({ env: { BLENDER: '/nope' }, platform: 'darwin', exists: none, onPath: () => '/usr/bin/blender' });
    expect(r.mode).toBe('none');
    expect(r.error).toMatch(/does not exist/);
  });
  it('findOnPath walks PATH', () => {
    expect(findOnPath('blender', { PATH: '/a:/b' }, 'linux', (p) => p === '/b/blender')).toBe('/b/blender');
    expect(findOnPath('blender', { PATH: '' }, 'linux', () => true)).toBeUndefined();
  });
});

describe('command building', () => {
  const id = (p) => resolve(p);
  it('render forwards only known flags', () => {
    const { script, args } = buildBlenderArgs('render', ['m.py', 'out'], { views: 'front', samples: '8', docker: true }, id);
    expect(script).toBe('run_model.py');
    expect(args).toEqual([resolve('m.py'), resolve('out'), '--views', 'front', '--samples', '8']);
    expect(() => buildBlenderArgs('render', ['m.py', 'out'], { bogus: '1' }, id)).toThrow(/unknown flag/);
    expect(() => buildBlenderArgs('render', ['m.py'], {}, id)).toThrow(/usage/);
  });
  it('sheet labels images p1.. unless label=path is given', () => {
    const { args } = buildBlenderArgs('sheet', ['o.png', 'a.jpg', 'side=b.png'], {}, id);
    expect(args).toEqual([resolve('o.png'), `p1=${resolve('a.jpg')}`, `side=${resolve('b.png')}`]);
  });
  it('native argv is a headless script run that fails the process on a Python error', () => {
    const { cmd, argv } = nativeCommand('/b', 'run_model.py', ['x']);
    expect(cmd).toBe('/b');
    expect(argv.slice(0, 4)).toEqual(['-b', '--factory-startup', '--python-exit-code', '1']);
    expect(argv.at(-2)).toBe('--');
  });
  it('docker: repo read-only, output read-write, no network, outside inputs mounted read-only', () => {
    const inRepo = join(REPO_ROOT, 'scripts/models/blender/examples/generic_oven_60.py');
    const { cmd, argv, mounts } = dockerCommand({ image: 'img', command: 'render', positional: [inRepo, '/work/out'], flags: {}, cwd: '/work', uid: 1, gid: 2 });
    expect(cmd).toBe('docker');
    expect(argv).toEqual(expect.arrayContaining(['--network', 'none', '--platform', 'linux/amd64', '--user', '1:2']));
    expect(argv).toContain(`${REPO_ROOT}:/repo:ro`);
    expect(argv).toContain('/work/out:/out/0');
    expect(argv).toContain('/repo/scripts/models/blender/examples/generic_oven_60.py');
    expect(mounts).toHaveLength(1);
    const sheet = dockerCommand({ image: 'img', command: 'sheet', positional: ['/o/s.png', '/photos/p.jpg', join(REPO_ROOT, 'x.png')], flags: {}, cwd: '/' });
    expect(sheet.argv).toContain('/o:/out/0');
    expect(sheet.argv).toContain('/photos:/in/0:ro');
    expect(sheet.argv.join(' ')).toContain('p2=/repo/x.png');
    expect(sheet.argv.join(' ')).toContain('p1=/in/0/p.jpg');
  });
});

describe('where / dry-run', () => {
  it('--dry-run prints the command without needing Blender', async () => {
    const lines = [];
    const log = console.log;
    console.log = (l) => lines.push(l);
    try {
      expect(await main(['render', 'm.py', '/tmp/x', '--docker', '--dry-run'])).toBe(0);
    } finally { console.log = log; }
    expect(lines[0]).toMatch(/^docker run /);
  });
});

// CI-safe: runs only where Blender (native) exists; the Pages/check runners have none, so it is skipped there.
const found = discoverBlender({ env: { ...process.env, BLENDER_DOCKER: '' } });
describe.skipIf(found.mode !== 'native')('render the generic oven with the real Blender', () => {
  it('meets the acceptance gates', async () => {
    const out = mkdtempSync(join(tmpdir(), 'blender-oven-'));
    try {
      const code = await main(['render', join(REPO_ROOT, 'scripts/models/blender/examples/generic_oven_60.py'), out, '--views', 'front34', '--res', '320']);
      expect(code).toBe(0);
      const stats = JSON.parse(readFileSync(join(out, 'stats.json'), 'utf8'));
      expect(Math.max(...stats.spec_err_mm)).toBeLessThanOrEqual(1.5);
      expect(stats.floating_groups).toEqual([]);
      expect(stats.tris).toBeLessThanOrEqual(30000);
      expect(stats.glb_bytes).toBeLessThanOrEqual(2 * 1024 * 1024);
      expect(existsSync(join(out, 'render_front34.png'))).toBe(true);
    } finally { rmSync(out, { recursive: true, force: true }); }
  }, 120_000);
});
