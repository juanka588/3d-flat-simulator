// Own-work models (scripts/models/own.mjs, brands.mjs): the public library carries no brand or product string.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { BRAND_WORDS, findBrands, findBrandsInGlb } from './brands.mjs';
import { checkOwnDir, ownDir, scrubDocument } from './own.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const hdDir = join(root, 'apps/web/public/models-hd');
const catalog = JSON.parse(readFileSync(join(hdDir, 'catalog.json'), 'utf8'));
const own = catalog.filter((e) => e.provider === 'own');
const manifest = JSON.parse(readFileSync(join(root, 'scripts/models/manifest-hd.json'), 'utf8'));
const ownEntries = manifest.models.filter((e) => e.source?.kind === 'own');

describe('findBrands', () => {
  it('finds brands, retailer series names and model codes, ignoring case, accents and separators', () => {
    expect(findBrands('Bosch IKEA ÄNGSJÖN BESTÅ Björköviken BÅRSLÖV Tibbleby PS5 Joy-Con joycon_blue Nest Hub mic_switch')).toEqual(
      expect.arrayContaining(['bosch', 'ikea', 'angsjon', 'besta', 'bjorkoviken', 'barslov', 'tibbleby', 'ps5', 'joy-con', 'joycon', 'nest', 'switch']),
    );
    for (const w of ['Sony', 'PlayStation', 'Nintendo', 'Tefal', 'Ninja', 'SilverCrest', 'Lidl', 'GOURMETmaxx', 'SodaStream', 'Google', 'Dell', 'UltraSharp', 'TOPTRO', 'METOD', 'MAXIMERA', 'HAVSTORP', 'KALLAX', 'FAXÄLVEN', 'EKET', 'MANDAL', 'Amazon', 'Cdiscount', 'Fnac']) {
      expect(findBrands(`a_${w}_b`), w).not.toEqual([]);
    }
    expect(BRAND_WORDS.length).toBeGreaterThan(40);
  });

  it('does not flag ordinary words that merely contain a brand word', () => {
    expect(findBrands('nested bikeability kettle_steel brushed_steel dock_black oak_grain fabric_colour')).toEqual([]);
  });
});

describe('scrubDocument', () => {
  it('renames, clears copyright / extras and refuses a name that is still a brand', () => {
    const doc = new Document();
    doc.createBuffer('b');
    doc.createScene('ikea_scene').setExtras({ source: 'x' });
    doc.createMaterial('fabric_tibbleby');
    doc.getRoot().getAsset().copyright = 'IKEA';
    expect(() => scrubDocument(doc, {})).toThrow(/brand or product string/);
    const changed = scrubDocument(doc, { ikea_scene: 'scene', fabric_tibbleby: 'fabric_beige' });
    expect(changed).toEqual(['ikea_scene -> scene', 'fabric_tibbleby -> fabric_beige']);
    expect(doc.getRoot().getAsset().copyright).toBe('');
    expect(doc.getRoot().listScenes()[0].getExtras()).toEqual({});
  });
});

describe('own-work models in the public library', () => {
  it('has the source GLBs, one per manifest entry, and no brand word in any of them', () => {
    expect(ownEntries.length).toBeGreaterThanOrEqual(19);
    const files = readdirSync(ownDir).filter((f) => f.endsWith('.glb')).sort();
    expect(files).toEqual(ownEntries.map((e) => `${e.slug}.glb`).sort());
    expect(checkOwnDir()).toEqual([]);
  });

  it('keeps every manifest entry brand-free, CC0 and generic (id, name, tags, source)', () => {
    for (const e of ownEntries) {
      expect(findBrands(JSON.stringify(e)), e.slug).toEqual([]);
      expect(e.source.licence).toBe('CC0-1.0');
      expect(e.source.file).toBe(`own/${e.slug}.glb`);
    }
  });

  it('lists every own entry in the HD catalog with a brand-free GLB, catalog entry and credit', () => {
    expect(own.map((e) => e.sourceId).sort()).toEqual(ownEntries.map((e) => e.slug).sort());
    for (const e of own) {
      expect(e.id).toBe(`own:${e.sourceId}`);
      expect(e.licence).toBe('CC0-1.0');
      expect(e.tier).toBe('hd');
      expect(findBrands(JSON.stringify(e)), e.id).toEqual([]);
      const glb = join(hdDir, e.file);
      expect(existsSync(glb), e.file).toBe(true);
      expect(findBrandsInGlb(readFileSync(glb)), e.file).toEqual([]);
    }
  });

  it('names no brand in the credits rows of the own-work models', () => {
    const credits = readFileSync(join(root, 'docs/MODELS-CREDITS.md'), 'utf8');
    const rows = credits.split('\n').filter((l) => l.includes('(`own:'));
    expect(rows.length).toBe(own.length);
    for (const r of rows) expect(findBrands(r), r).toEqual([]);
  });
});
