import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { ProductRecord } from '@flat/assets';
import { PRODUCT_CATEGORIES, ProductSnapshot, personalUrl } from '@flat/scene';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadConfig } from '../config';
import { SceneStore } from '../store';
import { createPersonalProvider, PERSONAL_FORMAT, PERSONAL_ID_RE } from './personal';
import { createProviderRegistry } from './registry';
import { tinyGlb } from './testkit';
import type { ProviderContext } from './types';

const ctx: ProviderContext = {
  fetch: () => {
    throw new Error('the personal provider must not touch the network');
  },
  cache: { get: () => undefined, set: () => undefined, delete: () => undefined },
  clock: { now: () => 0 },
  log: () => undefined,
};
const ORIGIN = 'http://localhost:5173';
let root: string;
let models: string;

function addModel(id: string, over: Record<string, unknown> = {}, opts: { glb?: Uint8Array | null; thumb?: boolean } = {}) {
  mkdirSync(join(models, id), { recursive: true });
  writeFileSync(join(models, id, 'meta.json'), JSON.stringify({ format: PERSONAL_FORMAT, name: 'Generic oven 60', category: 'appliance', dims: { w: 0.595, d: 0.548, h: 0.594 }, created: '2026-12-22T10:00:00.000Z', personalUseOnly: true, ...over }));
  if (opts.glb !== null) writeFileSync(join(models, id, 'model.glb'), opts.glb ?? tinyGlb());
  if (opts.thumb) writeFileSync(join(models, id, 'thumb.webp'), Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'flat-personal-'));
  models = join(root, 'personal-models');
  mkdirSync(models);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('personal provider', () => {
  it('lists the folders with a valid meta and a model, as valid records with a local: url, no network', async () => {
    addModel('oven-60', { colour: 'black', price: 0 }, { thumb: true });
    addModel('broken', {}, { glb: null }); // no model.glb: ignored
    addModel('bad meta', {}); // not a slug: ignored
    mkdirSync(join(models, 'not-a-model'));
    const p = createPersonalProvider({ dir: models, now: () => Date.parse('2026-12-22T12:00:00Z') });
    const found = await p.search('oven', { limit: 5 }, ctx);
    expect(found.map((r) => r.sku)).toEqual(['oven-60']);
    const r = found[0]!;
    expect(ProductRecord.safeParse(r).success).toBe(true);
    expect(r).toMatchObject({ provider: 'personal', url: 'local:personal/oven-60', photoUrl: 'local:personal/oven-60', price: 0, priceTtc: true, personalUseOnly: true, modelRef: 'model.glb', colours: ['black'], mount: 'floor' });
    expect(await p.search('toaster', { limit: 5 }, ctx)).toEqual([]);
    expect(await p.search('oven', { limit: 5, maxDims: { h: 0.5 } }, ctx)).toEqual([]);
  });

  it('a snapshot of a personal record validates (the url is the local: reference)', async () => {
    addModel('oven-60');
    const rec = await createPersonalProvider({ dir: models }).get('oven-60', ctx);
    const snap = { provider: rec.provider, sku: rec.sku, name: rec.name, url: rec.url, price: 0, currency: 'EUR', dims: rec.dims, category: rec.category, snapshotAt: '2026-12-22T12:00:00.000Z' };
    expect(ProductSnapshot.safeParse(snap).success).toBe(true);
    expect(ProductSnapshot.safeParse({ ...snap, url: 'local:other/oven' }).success).toBe(false);
    expect(ProductSnapshot.safeParse({ ...snap, url: 'file:///etc/passwd' }).success).toBe(false);
    expect(personalUrl('oven-60')).toBe(rec.url);
  });

  it('rejects ids that are not slugs (path traversal) and unknown ids', async () => {
    addModel('oven-60');
    const p = createPersonalProvider({ dir: models });
    for (const sku of ['../oven-60', 'oven-60/..', 'OVEN', '', 'nope']) {
      await expect(p.get(sku, ctx)).rejects.toMatchObject({ code: 'product_not_found' });
      await expect(p.fetchModel!(sku, ctx)).rejects.toMatchObject({ code: 'product_not_found' });
    }
    expect(await p.readPhoto('../x')).toBeUndefined();
  });

  it('streams model.glb and rejects an oversized or invalid meta', async () => {
    addModel('oven-60');
    addModel('wrong', { dims: { w: -1, d: 1, h: 1 } });
    const p = createPersonalProvider({ dir: models });
    const m = await p.fetchModel!('oven-60', ctx);
    expect(new Uint8Array(await new Response(m.stream).arrayBuffer()).byteLength).toBe(m.size);
    await expect(p.get('wrong', ctx)).rejects.toMatchObject({ code: 'product_not_found' });
  });
});

describe('registry + routes with the personal provider', () => {
  async function boot() {
    const config = loadConfig({}, { dataDir: join(root, 'data'), snapshotDebounceMs: 10, log: () => {}, rateLimitPerSec: 100000 });
    const store = await SceneStore.open(config);
    const providers = await createProviderRegistry({ enabled: ['personal'], personalDir: models });
    const app = createApp(store, config, providers);
    return { app, store, providers };
  }

  it('is found by the shared search, get, model and photo routes with the same guards as retailer models', async () => {
    addModel('oven-60', {}, { thumb: true });
    const { app, store, providers } = await boot();
    try {
      expect(providers.info().map((i) => [i.id, i.enabled, i.personalUseOnly, i.capabilities.model3d])).toContainEqual(['personal', true, true, true]);
      const s = (await (await app.request('/api/products/search?q=oven', { headers: { origin: ORIGIN } })).json()) as { results: { productId: string; source: string; has3d: boolean }[] };
      expect(s.results).toMatchObject([{ productId: 'personal:oven-60', source: 'personal', has3d: true }]);
      const g = (await (await app.request('/api/products/personal%3Aoven-60', { headers: { origin: ORIGIN } })).json()) as { source: string };
      expect(g.source).toBe('personal');
      const model = await app.request('/api/assets/products/personal/oven-60.glb', { headers: { origin: ORIGIN } });
      expect([model.status, model.headers.get('content-type'), model.headers.get('cache-control')]).toEqual([200, 'model/gltf-binary', 'no-store']);
      expect((await model.arrayBuffer()).byteLength).toBe(tinyGlb().byteLength);
      const photo = await app.request('/api/products/personal%3Aoven-60/photo', { headers: { origin: ORIGIN } });
      expect([photo.status, photo.headers.get('content-type')]).toEqual([200, 'image/webp']);
      // Guards: a foreign page or a cross-site fetch gets nothing; unknown ids 404.
      expect((await app.request('/api/assets/products/personal/oven-60.glb', { headers: { origin: 'https://evil.example' } })).status).toBe(403);
      expect((await app.request('/api/assets/products/personal/oven-60.glb', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
      expect((await app.request('/api/assets/products/personal/nope.glb', { headers: { origin: ORIGIN } })).status).toBe(404);
      expect((await app.request('/api/assets/products/personal/..%2Foven-60.glb', { headers: { origin: ORIGIN } })).status).toBe(404);
    } finally {
      await store.close();
    }
  });

  it('nothing is cached: a model replaced on disk is served at once', async () => {
    addModel('oven-60');
    const { app, store } = await boot();
    try {
      const first = await (await app.request('/api/assets/products/personal/oven-60.glb')).arrayBuffer();
      addModel('oven-60', { name: 'Oven v2' }, { glb: tinyGlb(200) });
      const second = await (await app.request('/api/assets/products/personal/oven-60.glb')).arrayBuffer();
      expect(second.byteLength).toBeGreaterThan(first.byteLength);
      const g = (await (await app.request('/api/products/personal%3Aoven-60')).json()) as { product: { name: string } };
      expect(g.product.name).toBe('Oven v2');
    } finally {
      await store.close();
    }
  });
});

describe('the CLI (scripts/models/personal.mjs) and the provider agree', () => {
  it('same meta format marker and id pattern', async () => {
    const cli = (await import(/* @vite-ignore */ pathToFileURL(fileURLToPath(new URL('../../../../scripts/models/personal.mjs', import.meta.url))).href)) as { PERSONAL_FORMAT: string; PERSONAL_ID_RE: RegExp; CATEGORIES: string[] };
    expect(cli.PERSONAL_FORMAT).toBe(PERSONAL_FORMAT);
    expect(cli.PERSONAL_ID_RE.source).toBe(PERSONAL_ID_RE.source);
    expect([...cli.CATEGORIES]).toEqual([...PRODUCT_CATEGORIES]);
  });
});
