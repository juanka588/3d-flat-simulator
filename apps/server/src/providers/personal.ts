import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { matchProducts, ProductRecord, type ProviderCapabilities } from '@flat/assets';
import { Dims, PERSONAL_PROVIDER_ID, ProductCategory, personalUrl } from '@flat/scene';
import { ProviderError, type ModelStream, type ProductProvider, type ProviderContext, type SearchOptions } from './types';

/**
 * The `personal` provider: models the user made or bought themselves (Blender, a scan, a downloaded GLB), kept on this machine in the
 * gitignored `apps/server/local-assets/personal-models/<id>/`:
 *
 *   model.glb    binary glTF in the repo conventions (front +z, bottom y=0, metres; `pnpm models:personal add` and `models:blender normalise` write it)
 *   meta.json    `PersonalMeta` below
 *   thumb.webp   optional thumbnail (served as the product photo)
 *
 * No network: nothing here uses `ctx.fetch`. The record's `url` is `local:personal/<id>` (there is no shop page), `price` defaults to 0.
 * The model goes through the same product model route as retailer models, so the viewer treats it like one (and falls back to the category
 * stand-in where the server is not reachable: Pages, another machine).
 */

/** `format` of `meta.json`: also the marker `scripts/ci/check-no-retailer.mjs` greps for (`denyContent`). */
export const PERSONAL_FORMAT = 'flat-personal-model';
export const PERSONAL_MODEL_FILE = 'model.glb';
export const PERSONAL_META_FILE = 'meta.json';
export const PERSONAL_THUMB_FILE = 'thumb.webp';
/** Folder name = sku. Lowercase slug: also keeps every path built from a sku inside the folder. */
export const PERSONAL_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const MODEL_MAX_BYTES = 20 * 1024 * 1024;

export const PersonalMeta = z.strictObject({
  format: z.literal(PERSONAL_FORMAT),
  name: z.string().min(1).max(200),
  category: ProductCategory,
  /** Metres: width (x), depth (z), height (y). */
  dims: Dims,
  colour: z.string().min(1).max(40).optional(),
  price: z.number().min(0).max(1_000_000).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  notes: z.string().max(1000).optional(),
  /** Where the design came from ("traced from the Bosch photo", "downloaded from ...", "own work"): free text, for the owner only. */
  source: z.string().max(500).optional(),
  /** ISO date-time. */
  created: z.string().min(10).max(40),
  personalUseOnly: z.literal(true),
});
export type PersonalMeta = z.infer<typeof PersonalMeta>;

const CAPABILITIES: ProviderCapabilities = { search: true, model3d: true, dims: 'structured', resolveUrl: false };

export interface PersonalProviderOptions {
  /** The `personal-models` folder. */
  dir: string;
  now?: () => number;
}

/** A personal-model record from its meta (also used by the CLI tests). */
export function personalRecord(id: string, meta: PersonalMeta, opts: { hasThumb: boolean; fetchedAt: string }): ProductRecord {
  return ProductRecord.parse({
    provider: PERSONAL_PROVIDER_ID,
    sku: id,
    name: meta.name,
    url: personalUrl(id),
    price: meta.price ?? 0,
    currency: meta.currency ?? 'EUR',
    priceTtc: true,
    dims: meta.dims,
    dimsSource: 'user',
    category: meta.category,
    mount: meta.category === 'mirror' || meta.category === 'frame' || meta.category === 'wall_cabinet' ? 'wall' : 'floor',
    styleTags: ['personal'],
    colours: meta.colour ? [meta.colour] : [],
    ...(opts.hasThumb ? { photoUrl: personalUrl(id) } : {}),
    modelRef: PERSONAL_MODEL_FILE,
    fetchedAt: opts.fetchedAt,
    personalUseOnly: true,
  });
}

/** Reads `<dir>/<id>/meta.json`; undefined when the folder, the model or the meta is missing or invalid (the entry is then ignored, with a log line by the caller). */
async function readEntry(dir: string, id: string): Promise<{ meta: PersonalMeta; hasThumb: boolean } | { error: string }> {
  try {
    const meta = PersonalMeta.parse(JSON.parse(await readFile(join(dir, id, PERSONAL_META_FILE), 'utf8')));
    const model = await stat(join(dir, id, PERSONAL_MODEL_FILE));
    if (!model.isFile()) return { error: `${PERSONAL_MODEL_FILE} is not a file` };
    const hasThumb = await stat(join(dir, id, PERSONAL_THUMB_FILE)).then((s) => s.isFile(), () => false);
    return { meta, hasThumb };
  } catch (e) {
    return { error: e instanceof Error ? e.message.slice(0, 200) : 'unreadable' };
  }
}

export function createPersonalProvider(options: PersonalProviderOptions) {
  const { dir } = options;
  const now = options.now ?? (() => Date.now());
  const warned = new Set<string>();

  async function all(log?: ProviderContext['log']): Promise<ProductRecord[]> {
    let names: string[];
    try {
      names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && PERSONAL_ID_RE.test(e.name)).map((e) => e.name).sort();
    } catch {
      return [];
    }
    const out: ProductRecord[] = [];
    const fetchedAt = new Date(now()).toISOString();
    for (const id of names) {
      const e = await readEntry(dir, id);
      if ('error' in e) {
        if (!warned.has(`${id}:${e.error}`)) {
          warned.add(`${id}:${e.error}`);
          log?.('warn', `personal model "${id}" ignored: ${e.error}`);
        }
        continue;
      }
      out.push(personalRecord(id, e.meta, { hasThumb: e.hasThumb, fetchedAt }));
    }
    return out;
  }

  async function one(sku: string): Promise<ProductRecord> {
    if (!PERSONAL_ID_RE.test(sku)) throw new ProviderError('product_not_found', `"${sku}" is not a personal model id`);
    const e = await readEntry(dir, sku);
    if ('error' in e) throw new ProviderError('product_not_found', `no personal model "${sku}" (${e.error})`, { hint: 'List yours with `pnpm models:personal list`; add one with `models:personal add`.' });
    return personalRecord(sku, e.meta, { hasThumb: e.hasThumb, fetchedAt: new Date(now()).toISOString() });
  }

  const provider: ProductProvider & { readPhoto(sku: string): Promise<Uint8Array | undefined> } = {
    id: PERSONAL_PROVIDER_ID,
    label: 'Personal models',
    capabilities: CAPABILITIES,
    personalUseOnly: true,
    note: 'Your own models from apps/server/local-assets/personal-models/ (Blender, scans). Local to this machine, never shared or committed.',
    onDisk: true,
    async search(query: string, opts: SearchOptions, ctx: ProviderContext) {
      return matchProducts(await all(ctx.log), {
        q: query,
        limit: opts.limit,
        ...(opts.category !== undefined ? { category: opts.category } : {}),
        ...(opts.minPrice !== undefined ? { minPrice: opts.minPrice } : {}),
        ...(opts.maxPrice !== undefined ? { maxPrice: opts.maxPrice } : {}),
        ...(opts.maxDims?.w !== undefined ? { maxW: opts.maxDims.w } : {}),
        ...(opts.maxDims?.d !== undefined ? { maxD: opts.maxDims.d } : {}),
        ...(opts.maxDims?.h !== undefined ? { maxH: opts.maxDims.h } : {}),
      }).matches;
    },
    get: (sku) => one(sku),
    async fetchModel(sku): Promise<ModelStream> {
      await one(sku); // validates the id and the meta
      const bytes = await readFile(join(dir, sku, PERSONAL_MODEL_FILE));
      if (bytes.byteLength > MODEL_MAX_BYTES) throw new ProviderError('model_unavailable', `personal model "${sku}" is ${bytes.byteLength} bytes (limit ${MODEL_MAX_BYTES})`);
      return {
        stream: new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
            c.close();
          },
        }),
        contentType: 'model/gltf-binary',
        size: bytes.byteLength,
      };
    },
    async readPhoto(sku) {
      if (!PERSONAL_ID_RE.test(sku)) return undefined;
      return readFile(join(dir, sku, PERSONAL_THUMB_FILE)).then((b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength), () => undefined);
    },
  };
  return provider;
}
