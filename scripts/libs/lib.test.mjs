import { describe, expect, it } from 'vitest';
import { entriesOf, externalMatcher, publishedExports } from './lib.mjs';
import { publishedManifest } from './pack.mjs';

const json = {
  name: '@flat/x',
  version: '0.1.0',
  exports: { '.': './src/index.ts', './live': './src/live/index.ts', './node': './src/node/index.ts', './fixtures/*': './fixtures/*' },
  flatLibrary: { skipExports: ['./node'], sideEffects: ['./dist/register.js'] },
  dependencies: { '@flat/scene': 'workspace:*', zod: '^4.0.0' },
  peerDependencies: { three: '^0.186.0' },
  files: ['dist'],
};

describe('library build derives everything from exports', () => {
  it('builds every TypeScript entry that is not skipped, including a subpath added later', () => {
    expect(entriesOf(json).map((e) => [e.key, e.out])).toEqual([['.', 'index'], ['./live', 'live/index']]);
  });
  it('publishes types + import conditions, passes data files through and drops skipped keys', () => {
    expect(publishedExports(json)).toEqual({
      '.': { types: './dist/index.d.ts', import: './dist/index.js' },
      './live': { types: './dist/live/index.d.ts', import: './dist/live/index.js' },
      './fixtures/*': './fixtures/*',
    });
  });
  it('accepts a conditions object with a development source (a future workspace layout)', () => {
    const j = { exports: { '.': { development: './src/index.ts', import: './dist/index.js' } } };
    expect(entriesOf(j)).toEqual([{ key: '.', src: './src/index.ts', out: 'index' }]);
  });
  it('keeps dependencies, peers and node built-ins external, and nothing else', () => {
    const ext = externalMatcher(json);
    expect(['zod', '@flat/scene', 'three', 'three/examples/jsm/x.js?url', 'node:fs'].every(ext)).toBe(true);
    expect(ext('./local')).toBe(false);
    expect(ext('three-stdlib')).toBe(false);
  });
  it('pins workspace dependencies to the sibling version in the tarball manifest', () => {
    const m = publishedManifest(json, () => '0.1.0');
    expect(m.dependencies).toEqual({ '@flat/scene': '0.1.0', zod: '^4.0.0' });
    expect(m.main).toBe('./dist/index.js');
    expect(m.sideEffects).toEqual(['./dist/register.js']);
    expect(m.peerDependencies).toEqual({ three: '^0.186.0' });
  });
});
