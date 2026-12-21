import { defineFlatViewer } from '@flat/viewer/element';
import type { FlatViewerElement } from '@flat/viewer/element';

/**
 * Test host for the `<flat-viewer>` element: a bare page that defines it and hands `window.__host` to the e2e specs, which set
 * the scene and properties themselves. Served by the dev server only (`/element-host.html`); the app never imports it.
 */
interface ElementHost {
  el: FlatViewerElement;
  /** Page-level key listeners (what a Home Assistant panel has): every key that reaches `document` and `window`. */
  keys: { document: string[]; window: string[] };
}

declare global {
  interface Window {
    __host?: ElementHost;
  }
}

defineFlatViewer();
const el = document.createElement('flat-viewer');
el.setAttribute('assets-base', '/');
document.getElementById('stage')!.append(el);
const keys: ElementHost['keys'] = { document: [], window: [] };
document.addEventListener('keydown', (e) => keys.document.push(e.key));
window.addEventListener('keydown', (e) => keys.window.push(e.key));
window.__host = { el, keys };
