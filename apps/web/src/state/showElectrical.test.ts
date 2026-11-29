import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialShowElectrical, SHOW_ELECTRICAL_KEY } from './viewStore';

const page = (search: string, stored: string | null = null) => {
  vi.stubGlobal('window', { location: { search } });
  vi.stubGlobal('localStorage', { getItem: (k: string) => (k === SHOW_ELECTRICAL_KEY ? stored : null), setItem: () => undefined });
};
afterEach(() => vi.unstubAllGlobals());

describe('the marker outline of the electrical plates (viewStore)', () => {
  it('is off in the app by default and follows the saved preference', () => {
    page('');
    expect(initialShowElectrical()).toBe(false);
    page('', '1');
    expect(initialShowElectrical()).toBe(true);
    page('', '0');
    expect(initialShowElectrical()).toBe(false);
  });

  it('is off in every ?test page (the render service for the assistant, the specs), whatever the saved preference', () => {
    page('?test&w=900&h=600&dpr=1');
    expect(initialShowElectrical()).toBe(false);
    page('?test', '1');
    expect(initialShowElectrical()).toBe(false);
  });
});
