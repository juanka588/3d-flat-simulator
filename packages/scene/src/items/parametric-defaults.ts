import type { Dims } from '../primitives';
import type { ProductCategory } from '../products';
import { colourFromWords } from './colour-words';

// ---------------------------------------------------------------------------------------------
// Default parametric shape per product category
// ---------------------------------------------------------------------------------------------

type Params = Record<string, number | string | boolean>;
/** Words of a desk chair that swivels on casters. */
const OFFICE_CHAIR_WORDS = /\b(bureau|office|ergonom\w*|gaming|gamer|swivel|pivotante?|task chair|desk chair)\b/;
const foldName = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Product names of a kitchen island (French and English). */
const ISLAND_NAME = /\b(ilot|island)\b/;
/** Product names of a sheer curtain (voile). */
const SHEER_NAME = /\b(voilage|voile|sheer|transparent)/;
/** Kind of lamp a product name and height suggest: hanging, wall, floor or table. */
function lampKind(words: string, h: number): 'hanging' | 'wall' | 'floor' | 'table' {
  if (/suspension|pendant|plafonnier|ceiling/.test(words)) return 'hanging';
  if (/applique|wall/.test(words)) return 'wall';
  if (/lampadaire|floor|liseuse|standing/.test(words)) return 'floor';
  return h >= 1 ? 'floor' : 'table';
}
/** Product names of a kitchen sink unit and of a pedestal basin. */
const SINK_NAME = /\b(evier|sink)\b/;
const PEDESTAL_NAME = /colonne|pedestal|pied/;
const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
/** Island products with a turning / extendable table top (a "table-island"), and with open shelves or a wine rack. */
const SWIVEL_NAME = /\b(rotati\w*|pivotan\w*|swivel\w*|extensible|extendable|table (a manger|de bar|bar)|dining)\b/;
const WINE_NAME = /casiers? a vin|range[- ]bouteilles?|porte[- ]bouteilles?|wine/;
const SHELVES_NAME = /etageres?|shelves|shelf|niches?/;
const BLACK_WORDS = /\b(noir|noire|noirs|black|anthracite)\b/;
const STORAGE_NAME = /\b(rangements?|storage)\b/;

/** The island generator's params for an island product: base cabinets, plus a swivel top and open bays when the name says so. */
function islandFor(name: string, w: number, d: number, h: number, colour = ''): Params {
  const params: Params = { w, d, h, overhang: Math.min(0.3, Math.min(w, d) * 0.35), doors: clampInt(w / 0.5, 0, 6) };
  // Black / anthracite products get the matt anthracite fronts; built-in LED lighting a strip under the top; "rangement" (storage) two doors and two drawers.
  if (BLACK_WORDS.test(`${name} ${foldName(colour)}`)) params['finish'] = 'anthracite';
  if (/\bled\b/.test(name)) params['led'] = true;
  if (STORAGE_NAME.test(name) && w >= 1) {
    params['doors'] = 2;
    params['drawers'] = 2;
  }
  if (w >= 1) {
    // Bays at the right end: a wine rack and/or open shelves; the doors keep the rest of the width.
    if (WINE_NAME.test(name)) params['wineBays'] = 1;
    if (SHELVES_NAME.test(name)) params['shelfBays'] = 1;
    if (params['wineBays'] !== undefined || params['shelfBays'] !== undefined) params['doors'] = clampInt((w - 0.34 * ((params['wineBays'] ? 1 : 0) + (params['shelfBays'] ? 1 : 0))) / 0.5, 1, 6);
  }
  if (w >= 0.9 && d >= 0.45 && SWIVEL_NAME.test(name)) {
    // Shown closed: the top lies along the island and ends where it ends, so the item box is exactly the listed size (turn it with topAngle on a concept item).
    params['topLength'] = Math.min(3, w - 0.02);
    params['topWidth'] = Math.min(0.55, d * 0.8);
  }
  return params;
}

type Range = readonly [number, number];
/**
 * Size limits (m) of the generators a product can fall back on, as their params schemas declare them (a test compares
 * the two). A product outside the limits of its first-choice generator moves on to the next one that holds it, so a
 * stand-in exists for any plausible size instead of a grey placeholder box.
 */
export const GENERATOR_LIMITS: Readonly<Record<string, { w: Range; d: Range; h: Range }>> = {
  bed: { w: [0.6, 2.4], d: [1.1, 2.4], h: [0.45, 1.6] },
  wardrobe: { w: [0.4, 5], d: [0.3, 1], h: [1, 3] },
  nightstand: { w: [0.25, 0.8], d: [0.25, 0.6], h: [0.3, 0.8] },
  sideboard: { w: [0.3, 3], d: [0.2, 0.8], h: [0.3, 1.6] },
  bookshelf: { w: [0.3, 3], d: [0.15, 0.6], h: [0.5, 2.8] },
  tvUnit: { w: [0.6, 4], d: [0.25, 0.7], h: [0.25, 2.4] },
  table: { w: [0.25, 4], d: [0.25, 2.4], h: [0.2, 1.2] },
  kitchenBase: { w: [0.01, 3.6], d: [0.3, 0.9], h: [0.5, 1.2] },
  kitchenWall: { w: [0.1, 2.4], d: [0.1, 0.6], h: [0.3, 1.2] },
  island: { w: [0.6, 3.5], d: [0.5, 1.6], h: [0.5, 1.2] },
  washbasin: { w: [0.3, 1.8], d: [0.3, 0.8], h: [0.6, 1.2] },
  handBasin: { w: [0.25, 0.6], d: [0.18, 0.4], h: [0.15, 0.35] },
  wallFitting: { w: [0.02, 3], d: [0.01, 0.6], h: [0.02, 2] },
  basket: { w: [0.05, 1.5], d: [0.05, 1.5], h: [0.04, 1] },
  officeChair: { w: [0.45, 0.8], d: [0.45, 0.8], h: [0.85, 1.4] },
};
const within = (v: number, r: Range) => v >= r[0] && v <= r[1];
const fits = (generator: string, { w, d, h }: Dims): boolean => {
  const l = GENERATOR_LIMITS[generator];
  return l === undefined || (within(w, l.w) && within(d, l.d) && within(h, l.h));
};
type Choice = { generator: string; params: Params };
/** The first candidate whose generator holds the size; none does: the first one (it then fails the generator's own check). */
function firstFitting(dims: Dims, ...candidates: Choice[]): Choice {
  return candidates.find((c) => fits(c.generator, dims)) ?? candidates[0]!;
}

/** A cupboard / sideboard with doors (or drawers when it is a chest), sized to `dims`. */
const cupboard = ({ w, d, h }: Dims): Choice => ({ generator: 'sideboard', params: { w, d, h, doors: clampInt(w / 0.6, 0, 6), drawers: 0 } });
/** A tall hinged-door cabinet. */
const tallCupboard = ({ w, d, h }: Dims): Choice => ({ generator: 'wardrobe', params: { w, d, h, doors: clampInt(w / 0.5, 1, 8), doorType: 'hinged' } });
/** Open shelving. */
const shelving = ({ w, d, h }: Dims): Choice => ({ generator: 'bookshelf', params: { w, d, h, shelves: clampInt(h / 0.38 - 1, 0, 12) } });
/** The TV unit generator at `dims`: the low bench, or (taller than 1 m and wide enough) the combination with tall cabinets at both ends. */
function tvUnitFor({ w, d, h }: Dims): Choice {
  const doors = clampInt(w / 0.6, 0, 6);
  if (h <= 1) return { generator: 'tvUnit', params: { w, d, h, doors, drawers: 0 } };
  if (w >= 1.2) return { generator: 'tvUnit', params: { w, d, h, doors: clampInt((w - 0.8) / 0.5, 1, 6), drawers: 0, side: 'both' } };
  return { generator: 'tvUnit', params: { w, d, h, doors, drawers: 0 } };
}

/**
 * The generator and params that best stand for a product of `category` at exact `dims` (D6), or `undefined`
 * for categories without a sensible parametric shape (appliance, decor, other). `name` and `colour` (the chosen variant) give the colour. The params are NOT
 * validated here; `resolveMesh` checks them against the registry.
 */
export function defaultParametricFor(category: ProductCategory, dims: Dims, name?: string, colour?: string): { generator: string; params: Params } | undefined {
  const { w, d, h } = dims;
  // Colour of the stand-in (a palette name from the product's colour words); absent when the words name none.
  const named = colourFromWords(name, colour);
  const tint: Params = named !== undefined ? { colour: named } : {};
  const words = name !== undefined ? foldName(name) : '';
  switch (category) {
    case 'bed':
      return { generator: 'bed', params: { w, l: d, h, headboard: h >= 0.6 } };
    case 'wardrobe':
      return firstFitting(dims, { generator: 'wardrobe', params: { w, d, h, doors: clampInt(w / 0.5, 1, 8), doorType: w < 1 ? 'hinged' : 'sliding' } }, cupboard(dims), shelving(dims));
    case 'bedside':
      return firstFitting(dims, { generator: 'nightstand', params: { w, d, h, drawers: h >= 0.45 ? 2 : 1 } }, { generator: 'sideboard', params: { w, d, h, doors: 0, drawers: clampInt(h / 0.25, 1, 4) } });
    case 'drawers':
      return firstFitting(dims, { generator: 'sideboard', params: { w, d, h, doors: 0, drawers: clampInt(h / 0.25, 1, 4) } }, shelving(dims), tallCupboard(dims));
    case 'shelf':
      // A wall shelf (a thin board) is a slab; anything else a bookshelf, or a cupboard when it is deeper or lower than a bookshelf goes.
      return firstFitting(dims, { generator: 'bookshelf', params: { w, d, h, shelves: clampInt(h / 0.38 - 1, 0, 12) } }, { generator: 'wallFitting', params: { w, d, h, kind: 'worktop', ...tint } }, cupboard(dims), tallCupboard(dims));
    case 'sideboard':
      return firstFitting(dims, cupboard(dims), tallCupboard(dims), shelving(dims));
    case 'tv_unit':
      // Low units are the TV bench; a tall unit (a BESTA-style combination 240x42x129) is the bench with tall side cabinets, narrow ones a plain tall cabinet.
      return firstFitting(dims, tvUnitFor(dims), cupboard(dims), shelving(dims), tallCupboard(dims));
    case 'table':
      return { generator: 'table', params: { w, d, h, legs: 4 } };
    case 'desk':
      return { generator: 'desk', params: { w, d, h, drawers: w >= 1.2 ? 2 : 0 } };
    case 'chair':
      // A swivel desk chair (office / bureau / ergonomic / gaming) is the office chair: base on casters, mesh back, headrest above 1.1 m.
      if (OFFICE_CHAIR_WORDS.test(words) && fits('officeChair', dims)) {
        const white = /\b(blanc|blanche|white)\b/.test(`${words} ${foldName(colour ?? '')}`);
        return { generator: 'officeChair', params: { w, d, h, seat: Math.max(0.38, Math.min(0.6, h * 0.41)), headrest: h >= 1.1, arms: w >= 0.55, frame: white ? 'white' : 'black', ...tint } };
      }
      // A bar stool or high chair sits higher than a dining chair (seat about two thirds of the height).
      return { generator: 'chair', params: { w, d, h, seat: h >= 0.95 ? Math.max(0.55, Math.min(0.75, h * 0.66)) : Math.max(0.25, Math.min(0.55, h * 0.53)) } };
    case 'armchair':
      return { generator: 'sofa', params: { w, d, h, seats: 1 } };
    case 'sofa':
      return { generator: 'sofa', params: { w, d, h, seats: clampInt((w - 0.3) / 0.65, 1, 6) } };
    case 'rug':
      return { generator: 'rug', params: { w, d, h, photo: true, ...tint } };
    case 'mirror':
      return { generator: 'mirror', params: { w, d, h } };
    case 'cushion':
      return { generator: 'cushion', params: { w, d, h, photo: true, ...tint } };
    case 'throw':
      return { generator: 'throwBlanket', params: { w, d, h, photo: true, ...tint } };
    case 'curtain':
      return { generator: 'curtains', params: { w, d, h, sheer: SHEER_NAME.test(words), tint: true, ...tint } };
    case 'frame':
      return { generator: 'frame', params: { w, d, h, photo: true, ...tint } };
    case 'plant':
      return { generator: 'plant', params: { w, d, h, ...tint } };
    case 'vase':
      return { generator: 'vase', params: { w, d, h, tint: true, ...tint } };
    case 'lamp':
      return { generator: 'lamp', params: { w, d, h, kind: lampKind(words, h), tint: true, ...tint } };
    case 'wall_cabinet':
      return firstFitting(dims, { generator: 'kitchenWall', params: { w, d, h, doors: clampInt(w / 0.45, 1, 4) } }, cupboard(dims), shelving(dims));
    case 'kitchen':
      // A free-standing island (by its name): base cabinets, a full worktop and a stool overhang instead of a single run unit.
      if (name !== undefined && ISLAND_NAME.test(foldName(name)) && Math.min(w, d) >= 0.5) {
        return { generator: 'island', params: islandFor(words, w, d, h, colour) };
      }
      // A tall unit (a larder, an oven column) is a hinged-door cabinet, not a base unit.
      return firstFitting(dims, { generator: 'kitchenBase', params: { w, d, h, doors: clampInt(w / 0.45, 0, 4), drawers: 0, worktop: true } }, tallCupboard(dims), cupboard(dims), shelving(dims));
    case 'vanity':
      return firstFitting(dims, { generator: 'sideboard', params: { w, d, h, doors: 0, drawers: clampInt(h / 0.25, 1, 4) } }, { generator: 'kitchenBase', params: { w, d, h, doors: clampInt(w / 0.45, 0, 4), drawers: 0, worktop: true } }, tallCupboard(dims));
    case 'kitchen_island':
      // A cart or a narrow trolley is smaller than the island generator goes: a base unit with a worktop.
      return firstFitting(dims, { generator: 'island', params: islandFor(words, w, d, h, colour) }, { generator: 'kitchenBase', params: { w, d, h, doors: clampInt(w / 0.45, 0, 4), drawers: 0, worktop: true } }, cupboard(dims));
    case 'tall_cabinet':
    case 'appliance_housing':
      return firstFitting(dims, tallCupboard(dims), shelving(dims), cupboard(dims));
    case 'washbasin':
      // The washbasin generator only covers bathroom sizes; anything else (a tall column, a wall basin) is a plain cabinet.
      if (w >= 0.3 && w <= 1.8 && d >= 0.3 && d <= 0.8 && h >= 0.6 && h <= 1) {
        return { generator: 'washbasin', params: { kind: SINK_NAME.test(words) ? 'sink' : PEDESTAL_NAME.test(words) ? 'pedestal' : 'vanity', w, d, h, ...tint } };
      }
      return firstFitting(dims, { generator: 'handBasin', params: { w, d, h } }, cupboard(dims), tallCupboard(dims), shelving(dims));
    case 'towel_rail':
      return { generator: 'wallFitting', params: { w, d, h, kind: 'rail', ...tint } };
    case 'radiator':
      return { generator: 'radiator', params: { w, d, h, kind: /serviette|towel/.test(words) ? 'towel' : 'panel' } };
    case 'hook':
      return { generator: 'wallFitting', params: { w, d, h, kind: 'hook', ...tint } };
    case 'bath_accessory':
      return { generator: 'wallFitting', params: { w, d, h, kind: 'accessory', ...tint } };
    case 'shower_curtain':
      return { generator: 'curtains', params: { w, d, h, sheer: false, panels: 1, tint: true, ...tint } };
    case 'storage':
      return firstFitting(dims, { generator: 'basket', params: { w, d, h, ...tint } }, shelving(dims), cupboard(dims), tallCupboard(dims));
    case 'appliance':
    case 'decor':
    case 'other':
      return undefined;
  }
}
