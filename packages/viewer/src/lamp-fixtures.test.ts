import { describe, expect, it } from 'vitest';
import { fixtureScale, gridFixtureScale, parseLampFixtures, SMALL_FIXTURE_SCALE, SMALL_PANEL_MAX_M } from './lamp-fixtures';

describe('lamp fixture display', () => {
  it('parses the three modes and falls back to show', () => {
    expect(['show', 'small', 'hidden'].map((m) => parseLampFixtures(m))).toEqual(['show', 'small', 'hidden']);
    expect([parseLampFixtures('big'), parseLampFixtures(null), parseLampFixtures(undefined), parseLampFixtures(3)]).toEqual(['show', 'show', 'show', 'show']);
    expect(parseLampFixtures('nope', 'hidden')).toBe('hidden');
  });

  it('show is today: unit scale for bulbs and discs, width x depth for a panel', () => {
    expect(fixtureScale('show', { type: 'point', width: 0, depth: 0 })).toEqual([1, 1, 1]);
    expect(fixtureScale('show', { type: 'spot', width: 0, depth: 0 })).toEqual([1, 1, 1]);
    expect(fixtureScale('show', { type: 'area', width: 1.2, depth: 0.6 })).toEqual([1.2, 1, 0.6]);
    expect(gridFixtureScale('show')).toBe(1);
  });

  it('small shrinks every fixture and caps a big panel, keeping its aspect', () => {
    expect(fixtureScale('small', { type: 'point', width: 0, depth: 0 })).toEqual([SMALL_FIXTURE_SCALE, SMALL_FIXTURE_SCALE, SMALL_FIXTURE_SCALE]);
    const [sx, , sz] = fixtureScale('small', { type: 'area', width: 1.2, depth: 0.6 })!;
    expect(Math.max(sx, sz)).toBeCloseTo(SMALL_PANEL_MAX_M, 9);
    expect(sx / sz).toBeCloseTo(2, 9);
    const [tx, , tz] = fixtureScale('small', { type: 'area', width: 0.2, depth: 0.2 })!;
    expect([tx, tz]).toEqual([0.2 * SMALL_FIXTURE_SCALE, 0.2 * SMALL_FIXTURE_SCALE]);
    expect(gridFixtureScale('small')).toBe(SMALL_FIXTURE_SCALE);
  });

  it('hidden draws no mesh', () => {
    expect(fixtureScale('hidden', { type: 'area', width: 1, depth: 1 })).toBeNull();
    expect(gridFixtureScale('hidden')).toBeNull();
  });
});
