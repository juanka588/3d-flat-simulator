/* global Buffer */
// Brand and product strings that must never appear in a PUBLIC model (GLB node / mesh / material / image / extras names, the glTF asset
// block, catalog entries, manifest entries). Own-work "inspiration" models are published under generic names; see
// `.claude/skills/model-product/SKILL.md` section 0 and `scripts/models/own.mjs`. Used by the build (`own.mjs`), the CI gate
// (`scripts/ci/check-models.mjs`) and the unit test `scripts/models/own.test.mjs`.
//
// Matching is case- and accent-insensitive and bounded by letters: `ikea` hits "IKEA_chair" and "ikea-80" but not "bikeability";
// `nest` hits "Nest Hub" and "nest_hub" but not "nested".

/** Brand, retailer, series and product-model words (lowercase, accents folded). */
export const BRAND_WORDS = [
  'bosch', 'ikea', 'sony', 'playstation', 'ps5', 'nintendo', 'switch', 'joy-con', 'joycon', 'tefal', 'ninja', 'silvercrest', 'lidl',
  'gourmetmaxx', 'sodastream', 'google', 'nest', 'dell', 'ultrasharp', 'toptro',
  'angsjon', 'backsjon', 'besta', 'bjorkoviken', 'barslov', 'tibbleby', 'bergmund', 'metod', 'maximera', 'havstorp', 'kallax', 'faxalven', 'eket', 'mandal',
  'amazon', 'cdiscount', 'fnac',
  // product model codes of the personal models these were built from
  'hba573br0', 'bfl550mb0', 'cfi-?1000', 'ki150d10', 'bn750eu', 'up2716d', 'bn750', 'up2716',
];

const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const RE = new RegExp(`(?<![a-z])(?:${BRAND_WORDS.join('|')})(?![a-z])`, 'g');

/** Distinct brand words found in `text` (accent- and case-folded). */
export function findBrands(text) {
  return [...new Set(fold(text).match(RE) ?? [])];
}

/** The JSON chunk of a GLB as text (throws on a file that is not a binary glTF). */
export function glbJsonText(buf) {
  const b = Buffer.from(buf);
  if (b.length < 20 || b.toString('latin1', 0, 4) !== 'glTF') throw new Error('not a binary glTF');
  const len = b.readUInt32LE(12);
  return b.toString('utf8', 20, 20 + len);
}

/**
 * Brand words in the JSON chunk of a GLB (names of nodes, meshes, materials, images, accessors; extras; the asset block; URIs).
 * Embedded images carry no text: the build re-encodes every texture with sharp, which drops EXIF / XMP.
 */
export function findBrandsInGlb(buf) {
  return findBrands(glbJsonText(buf));
}
