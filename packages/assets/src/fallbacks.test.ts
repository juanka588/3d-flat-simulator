import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GENERATORS, GENERATOR_LIMITS, ProductCategory, checkParametricMesh, defaultParametricFor } from '@flat/scene';
import type { Dims, Item } from '@flat/scene';
import { EMPTY_MESH_CATALOG } from './catalog/mesh-catalog';
import { resolveMesh } from './catalog/resolve';
import './register';

/** Fallback stand-ins: a product of any plausible size gets a parametric shape at its exact size, never a grey box. */

const ctx = { catalog: EMPTY_MESH_CATALOG, generators: GENERATORS };

type Limits = { w: [number, number]; d: [number, number]; h: [number, number] };
/** The size limits a generator's params schema declares (the bed's depth is its `l`). */
function limitsOf(id: string): Limits {
  const props = (z.toJSONSchema(GENERATORS.get(id)!.params, { io: 'input' }) as { properties: Record<string, { minimum?: number; maximum?: number }> }).properties;
  const range = (k: string): [number, number] => [props[k]!.minimum!, props[k]!.maximum!];
  return { w: range('w'), d: range(props['d'] ? 'd' : 'l'), h: range('h') };
}

/** The first-choice generator of each category with a stand-in. */
const PRIMARY: Record<string, string> = {
  bed: 'bed', wardrobe: 'wardrobe', bedside: 'nightstand', drawers: 'sideboard', shelf: 'bookshelf', sideboard: 'sideboard', tv_unit: 'tvUnit', table: 'table', desk: 'desk',
  chair: 'chair', armchair: 'sofa', sofa: 'sofa', rug: 'rug', mirror: 'mirror', cushion: 'cushion', throw: 'throwBlanket', curtain: 'curtains', frame: 'frame', plant: 'plant',
  vase: 'vase', lamp: 'lamp', wall_cabinet: 'kitchenWall', kitchen: 'kitchenBase', vanity: 'sideboard', kitchen_island: 'island', tall_cabinet: 'wardrobe', appliance_housing: 'wardrobe',
  washbasin: 'washbasin', towel_rail: 'wallFitting', radiator: 'radiator', hook: 'wallFitting', bath_accessory: 'wallFitting', shower_curtain: 'curtains', storage: 'basket',
};

const bounds = (m: { positions: ArrayLike<number> }) => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) for (let a = 0; a < 3; a++) [min[a], max[a]] = [Math.min(min[a]!, m.positions[i + a]!), Math.max(max[a]!, m.positions[i + a]!)];
  return { min, max };
};

describe('generator limits table', () => {
  it('matches the params schemas of the generators it names', () => {
    for (const [id, l] of Object.entries(GENERATOR_LIMITS)) expect(limitsOf(id), id).toEqual({ w: [...l.w], d: [...l.d], h: [...l.h] });
  });
  it('names a first-choice generator for every category that has a stand-in', () => {
    for (const c of ProductCategory.options) {
      if (['appliance', 'decor', 'other'].includes(c)) continue;
      expect(PRIMARY[c], c).toBeDefined();
    }
  });
});

describe('every category at the edges of its first-choice generator', () => {
  const corners = (l: Limits): Dims[] => l.w.flatMap((w) => l.d.flatMap((d) => l.h.map((h) => ({ w, d, h }))));
  for (const [category, generator] of Object.entries(PRIMARY)) {
    it(`${category} -> ${generator}`, () => {
      for (const dims of corners(limitsOf(generator))) {
        const def = defaultParametricFor(category as never, dims, 'X Produit - blanc');
        expect(def, `${category} ${JSON.stringify(dims)}`).toBeDefined();
        const check = checkParametricMesh({ generator: def!.generator, params: def!.params }, dims);
        expect(check, `${category} ${JSON.stringify(dims)} -> ${def!.generator}`).toMatchObject({ status: 'ok' });
        const g = GENERATORS.get(def!.generator)!;
        const mesh = g.generate(g.params.parse(def!.params));
        expect(mesh.indices.length, `${category} ${JSON.stringify(dims)}`).toBeGreaterThan(0);
        expect(mesh.positions.every(Number.isFinite)).toBe(true);
      }
    });
  }
});

describe('products beyond their first-choice generator still get a parametric shape', () => {
  const cases: [string, string, Dims, string][] = [
    ['tv_unit', 'BESTÅ / LACK Combinaison meuble TV 240x42x129 cm', { w: 2.4, d: 0.42, h: 1.29 }, 'tvUnit'],
    ['tv_unit', 'BESTÅ Meuble TV avec portes 120x42x74 cm', { w: 1.2, d: 0.42, h: 0.74 }, 'tvUnit'],
    ['tv_unit', 'Colonne TV 60x40x180 cm', { w: 0.6, d: 0.4, h: 1.8 }, 'tvUnit'],
    ['shelf', 'LACK Etagère murale 80x19 cm', { w: 0.8, d: 0.19, h: 0.05 }, 'wallFitting'],
    ['bed', 'SUNDVIK Lit bébé 60x120 cm', { w: 0.7, d: 1.3, h: 0.8 }, 'bed'],
    ['bed', 'Matelas sur cadre bas 90x200', { w: 0.9, d: 2, h: 0.5 }, 'bed'],
    ['drawers', 'MALM Commode 6 tiroirs 160x48x123 cm', { w: 1.6, d: 0.48, h: 1.23 }, 'sideboard'],
    ['drawers', 'Commode étroite 40x40x110 cm', { w: 0.4, d: 0.4, h: 1.1 }, 'sideboard'],
    ['kitchen', 'METOD Armoire haute 60x60x200 cm', { w: 0.6, d: 0.6, h: 2 }, 'wardrobe'],
    ['kitchen', 'Elément bas 300x60x90', { w: 3, d: 0.6, h: 0.9 }, 'kitchenBase'],
    ['kitchen_island', 'Desserte à roulettes 45x40x90 cm', { w: 0.45, d: 0.4, h: 0.9 }, 'kitchenBase'],
    ['tall_cabinet', 'Armoire de salle de bain 30x20x180 cm', { w: 0.3, d: 0.2, h: 1.8 }, 'bookshelf'],
    ['storage', 'Etagère de rangement haute 40x30x150 cm', { w: 0.4, d: 0.3, h: 1.5 }, 'bookshelf'],
    ['washbasin', 'Lave-mains 40x25x20 cm', { w: 0.4, d: 0.25, h: 0.2 }, 'handBasin'],
    ['sofa', 'Canapé d’angle 250x160x85 cm', { w: 2.5, d: 1.6, h: 0.85 }, 'sofa'],
    ['chair', 'Tabouret de bar 40x40x110 cm', { w: 0.4, d: 0.4, h: 1.1 }, 'chair'],
    ['chair', 'Tabouret enfant 30x30x45 cm', { w: 0.3, d: 0.3, h: 0.45 }, 'chair'],
    ['table', 'Table basse gigogne 30x30x35 cm', { w: 0.3, d: 0.3, h: 0.35 }, 'table'],
    ['wall_cabinet', 'Petit placard mural 60x12x40 cm', { w: 0.6, d: 0.12, h: 0.4 }, 'kitchenWall'],
  ];
  it.each(cases)('%s "%s" -> %s', (category, name, dims, generator) => {
    const item = { assetId: 'product:ikea-fr', dims, product: { provider: 'ikea-fr', sku: '12345678', name, category: category as never, url: 'https://x.test/', price: 10, currency: 'EUR', dims, snapshotAt: '2026-10-29T10:00:00Z' }, productRef: { provider: 'ikea-fr', sku: '12345678' } } as unknown as Item;
    const r = resolveMesh(item, ctx);
    expect(r.source, r.reason).toBe('parametric');
    expect(r.generator?.id).toBe(generator);
    expect(checkParametricMesh({ generator: r.generator!.id, params: r.generator!.params }, dims).status).toBe('ok');
  });

  it('draws the TV combination at its exact size: tall side cabinets, a low unit between them', () => {
    const dims = { w: 2.4, d: 0.42, h: 1.29 };
    const def = defaultParametricFor('tv_unit', dims, 'BESTÅ / LACK Combinaison meuble TV 240x42x129 cm')!;
    expect(def.generator).toBe('tvUnit');
    expect(def.params).toMatchObject({ side: 'both' });
    const g = GENERATORS.get('tvUnit')!;
    const { min, max } = bounds(g.generate(g.params.parse(def.params)));
    expect(max[1]! - min[1]!).toBeCloseTo(1.29, 3);
    expect(max[0]! - min[0]!).toBeCloseTo(2.4, 3);
    expect(max[2]! - min[2]!).toBeCloseTo(0.42, 3);
    // the plain low bench keeps its shape (no side cabinets)
    expect(defaultParametricFor('tv_unit', { w: 1.5, d: 0.4, h: 0.5 })!.params).not.toHaveProperty('side');
  });
});
