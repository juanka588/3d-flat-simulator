/**
 * `@flat/viewer/element`: the `<flat-viewer>` custom element (docs/embedding.md). Importing this module defines nothing; call
 * `defineFlatViewer()` once. It depends on the viewer only, and React stays an implementation detail of the element.
 */
import { FlatViewerElement } from './FlatViewerElement';

export { FlatViewerElement } from './FlatViewerElement';
export type { FlatCameraState, FlatErrorDetail, FlatHoverDetail, LampFixtureMode, FlatViewerEventMap, FlatViewerQuality, FlatViewerView } from './FlatViewerElement';
export type { FlatSelectDetail, LightingPreset, LightingSpec, LiveState, Site, SiteContext } from '../embed';

let claimed = false;

/**
 * Registers the element under `tagName` (default `flat-viewer`). Idempotent: a tag that is already defined is left alone, so two
 * bundles that both call it do not fight. A second tag gets a subclass (a constructor can be registered once).
 */
export function defineFlatViewer(tagName = 'flat-viewer'): void {
  if (typeof customElements === 'undefined' || customElements.get(tagName)) return;
  if (!claimed) {
    claimed = true;
    customElements.define(tagName, FlatViewerElement);
  } else {
    customElements.define(tagName, class extends FlatViewerElement {});
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'flat-viewer': FlatViewerElement;
  }
  interface HTMLElementEventMap {
    'flat-select': import('./FlatViewerElement').FlatViewerEventMap['flat-select'];
    'flat-hover': import('./FlatViewerElement').FlatViewerEventMap['flat-hover'];
    'flat-ready': import('./FlatViewerElement').FlatViewerEventMap['flat-ready'];
    'flat-error': import('./FlatViewerElement').FlatViewerEventMap['flat-error'];
    'flat-view': import('./FlatViewerElement').FlatViewerEventMap['flat-view'];
  }
}
