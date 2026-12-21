// A host app that knows nothing of the workspace: it only imports the three packed libraries (`pnpm pack:libs`).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_LIGHTING, parseScene } from '@flat/scene';
import type { Scene } from '@flat/scene';
import charme from '@flat/scene/fixtures/charme-3205.flat.json';
import { assertGeneratorsRegistered } from '@flat/assets';
import { FlatCanvas, configureViewer } from '@flat/viewer';
import type { ViewState } from '@flat/viewer';

declare global {
  interface Window {
    __smoke?: { frames: number; scene: string; generators: boolean; error?: string };
  }
}

// Importing `@flat/assets` registers the parametric generators (its `sideEffects` entry): a bundler that dropped it fails here.
assertGeneratorsRegistered();
// The committed CC0 library (models/, models-hd/, materials/, env/) is served from this app's public folder.
configureViewer({ assetsBase: import.meta.env.BASE_URL, modelOrigin: () => null, subscribe: () => () => undefined });

const parsed = parseScene(charme);
if (!parsed.ok) throw new Error(parsed.errors.join('; '));
const scene: Scene = parsed.scene;
const view: ViewState = { mode: 'orbit', selection: null, lighting: { ...DEFAULT_LIGHTING, date: '2026-06-21', time: '12:00' }, personHeightCm: 175 };

window.__smoke = { frames: 0, scene: scene.name, generators: true };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div id="stage">
      <FlatCanvas
        scene={scene}
        view={view}
        onSelect={() => undefined}
        onFrame={() => {
          if (window.__smoke) window.__smoke.frames += 1;
        }}
      />
    </div>
  </StrictMode>,
);
