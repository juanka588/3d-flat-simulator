import { describe, expect, it } from 'vitest';
import { COLD_C, HOT_C, openingLabel, roomLabelLines, temperatureColor } from './live-style';

describe('live style', () => {
  it('maps temperature to a clamped heat colour, cold bluer than hot', () => {
    expect(temperatureColor(COLD_C - 10)).toBe(temperatureColor(COLD_C));
    expect(temperatureColor(HOT_C + 10)).toBe(temperatureColor(HOT_C));
    const red = (c: string) => parseInt(c.slice(1, 3), 16);
    expect(red(temperatureColor(HOT_C))).toBeGreaterThan(red(temperatureColor(COLD_C)));
    expect(temperatureColor(21)).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('builds room label lines', () => {
    expect(roomLabelLines({})).toEqual([]);
    expect(roomLabelLines({ temperature: 21.46, humidity: 44.6, occupancy: true, alerts: ['Window open'] })).toEqual(['21.5\u00b0C \u00b7 45% \u00b7 occupied', 'Window open']);
  });
  it('labels openings', () => {
    expect([openingLabel(0), openingLabel(1), openingLabel(0.3)]).toEqual(['closed', 'open', '30% open']);
  });
});
