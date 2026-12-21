import { describe, expect, it } from 'vitest';
import { FlatViewerElement, defineFlatViewer } from './index';

// No DOM here (node): importing the entry must not touch `HTMLElement` or `customElements`, so a server render or a unit test of a
// host that imports it works. The element itself is exercised in a browser by `pnpm smoke:consumer`.
describe('@flat/viewer/element in node', () => {
  it('is side-effect free to import and defineFlatViewer is a no-op without a registry', () => {
    expect(typeof FlatViewerElement).toBe('function');
    expect(() => defineFlatViewer()).not.toThrow();
    expect(() => defineFlatViewer('my-flat')).not.toThrow();
  });
});
