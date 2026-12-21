// A host that is not React: it uses `<flat-viewer>` from the packed `@flat/viewer/element` entry and nothing else of React.
import charme from '@flat/scene/fixtures/charme-3205.flat.json';
import type { Scene } from '@flat/scene';
import { defineFlatViewer } from '@flat/viewer/element';
import type { FlatViewerElement } from '@flat/viewer/element';

declare global {
  interface Window {
    __element?: { el: FlatViewerElement; events: { type: string; detail: unknown }[] };
  }
}

defineFlatViewer();
const el = document.querySelector('flat-viewer')!; // typed by HTMLElementTagNameMap
const events: { type: string; detail: unknown }[] = [];
for (const type of ['flat-select', 'flat-hover', 'flat-ready', 'flat-error', 'flat-view'] as const) {
  document.addEventListener(type, (e) => events.push({ type, detail: (e as CustomEvent).detail })); // events bubble and cross the shadow root
}
window.__element = { el, events };
el.scene = charme as unknown as Scene;
