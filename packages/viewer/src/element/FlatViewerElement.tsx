import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { RootState } from '@react-three/fiber';
import { FlatCanvas } from '../FlatCanvas';
import { configureViewer } from '../config';
import { flyToPose, isLiveLighting, msToNextMinute, parseLightingAttribute, readContext, readScene, readSite, resolveLighting, sameLightingBase, selectDetail } from '../embed';
import type { CameraPose, FlatSelectDetail, LightingSpec, LiveState, Scene, Site, SiteContext } from '../embed';
import { keyDecision } from '../key-policy';
import { parseLampFixtures } from '../lamp-fixtures';
import type { LampFixtureMode } from '../lamp-fixtures';
import { setQualityOverride } from '../perf';
import { selectionForId } from '../selection';
import { DEFAULT_PERSON_HEIGHT_CM } from '../walk-camera';
import { messageOf, useViewerHealth } from '../viewer-health';
import type { Selection, ViewMode, ViewState } from '../view-types';
import { ELEMENT_CSS } from './styles';

export type FlatViewerView = ViewMode;
export type FlatViewerQuality = 'low' | 'high' | 'auto';
export type { FlatSelectDetail, LightingSpec };
export type { LampFixtureMode };
/** `flat-hover` detail: what is under the mouse (same shape as `flat-select`), or null when nothing is. */
export type FlatHoverDetail = FlatSelectDetail;

/** `flat-error` detail: where it went wrong and a readable message. */
export interface FlatErrorDetail {
  source: 'scene' | 'context' | 'render' | 'webgl';
  message: string;
}

/** Where the camera is now (world metres, Y up). `target` is the point an orbit camera looks at, `null` for a top or walk camera. */
export interface FlatCameraState {
  mode: ViewMode;
  position: [number, number, number];
  target: [number, number, number] | null;
}

export interface FlatViewerEventMap {
  'flat-select': CustomEvent<FlatSelectDetail | null>;
  'flat-hover': CustomEvent<FlatHoverDetail | null>;
  'flat-ready': CustomEvent<{ scene: string }>;
  'flat-error': CustomEvent<FlatErrorDetail>;
  'flat-view': CustomEvent<{ view: ViewMode }>;
}

const VIEWS: readonly ViewMode[] = ['orbit', 'top', 'walk'];
const PROPERTIES = ['scene', 'sceneUrl', 'view', 'liveState', 'highlight', 'selection', 'lighting', 'context', 'contextUrl', 'site', 'quality', 'assetsBase', 'modelOrigin', 'lampFixtures'] as const;
/** How long the first frames are drawn by day before a lamp-lit lighting is applied (see `#lightingOpen`). */
const LIGHTING_GATE_MS = 400;
const NO_HIGHLIGHT: readonly string[] = [];

// `HTMLElement` does not exist in node: importing the module there (SSR, tests) must not throw.
const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * `<flat-viewer>`: the 3D flat in a shadow root, for hosts that are not React (a Home Assistant panel, a Lit card, plain HTML).
 * It mounts its own React root; the host never sees React. See `docs/embedding.md`.
 *
 * Properties (all also settable before the element is defined): `scene`, `sceneUrl`, `view`, `liveState`, `highlight`, `selection`,
 * `lighting`, `context`, `contextUrl`, `site`, `quality`, `assetsBase`, `modelOrigin`, `lampFixtures`. Attributes: `scene-url`, `view`, `lighting`, `context-url`, `quality`,
 * `assets-base`, `model-origin`, `lamp-fixtures`.
 * Events (bubbling, composed): `flat-select`, `flat-hover`, `flat-ready`, `flat-error`, `flat-view`. Methods: `flyTo(id)`, `setView(view)`, `cameraState()`.
 */
export class FlatViewerElement extends Base {
  static observedAttributes = ['scene-url', 'view', 'lighting', 'context-url', 'quality', 'assets-base', 'model-origin', 'lamp-fixtures'];

  #shadow: ShadowRoot | null = null;
  #mount: HTMLDivElement | null = null;
  #root: Root | null = null;
  #scheduled = false;
  #unsubscribeHealth: (() => void) | null = null;

  #sceneInput: unknown = null;
  #scene: Scene | null = null;
  // The scene as parsed; `#scene` is the same with the `site` override applied (the same object when there is none).
  #sceneBase: Scene | null = null;
  #siteOverride: Site | null = null;
  #context: SiteContext | null = null;
  #contextUrl: string | null = null;
  #contextToken = 0;
  #clock: ReturnType<typeof setTimeout> | null = null;
  #sceneUrl: string | null = null;
  #loadToken = 0;
  #error: string | null = null;
  #mode: ViewMode = 'orbit';
  #camera: CameraPose | undefined;
  #liveState: LiveState | undefined;
  #highlight: readonly string[] = NO_HIGHLIGHT;
  #selectionId: string | null = null;
  #selection: Selection | null = null;
  #lightingSpec: LightingSpec = 'day';
  #quality: FlatViewerQuality = 'auto';
  #lampFixtures: LampFixtureMode = 'show';
  #assetsBase: string | null = null;
  #modelOrigin: string | null = null;
  #generation = 0;
  #ready = false;
  // A page that opens straight into lamp-lit lighting draws black under some GL implementations (SwiftShader: "texture format and
  // sampler type" mismatch while the first frames compile). So the first frames are drawn by day and the requested lighting is
  // applied right after them; `flat-ready` is sent once a frame has been drawn with the requested lighting.
  #lightingOpen = false;
  #dayLighting: ReturnType<typeof resolveLighting> | null = null;
  #gateTimer: ReturnType<typeof setTimeout> | null = null;
  #r3f: RootState | null = null;
  #hover: FlatHoverDetail | null = null;

  // Derived and cached so FlatCanvas sees the same objects until an input changes.
  #lighting: ReturnType<typeof resolveLighting> | null = null;
  #view: ViewState | null = null;

  // ---- properties ----------------------------------------------------------------------------------

  /** The flat to draw: a `Scene` (it is validated with the Scene schema), or null. Setting it clears `scene-url`'s result. */
  get scene(): Scene | null {
    return this.#scene;
  }
  set scene(value: Scene | null) {
    this.#loadToken += 1;
    this.#setSceneInput(value);
  }

  /** URL of a `*.flat.json` to fetch and parse (attribute `scene-url`). A fetch or parse failure shows an error state and fires `flat-error`. */
  get sceneUrl(): string | null {
    return this.#sceneUrl;
  }
  set sceneUrl(url: string | null) {
    this.#sceneUrl = url || null;
    if (this.#sceneUrl) void this.#fetchScene(this.#sceneUrl);
    else this.#loadToken += 1;
  }

  /** `orbit` (default), `top` (plan) or `walk` (first person). Attribute `view`. */
  get view(): FlatViewerView {
    return this.#mode;
  }
  set view(value: FlatViewerView) {
    this.setView(value);
  }

  /** Runtime device state keyed by scene ids (`@flat/scene/live`). */
  get liveState(): LiveState | null {
    return this.#liveState ?? null;
  }
  set liveState(value: LiveState | null) {
    this.#liveState = value ?? undefined;
    this.#schedule();
  }

  /** Scene ids to outline in orange. */
  get highlight(): string[] {
    return [...this.#highlight];
  }
  set highlight(value: string[] | null) {
    this.#highlight = Array.isArray(value) && value.length > 0 ? [...value] : NO_HIGHLIGHT;
    this.#schedule();
  }

  /** Scene id of the selected entity (outlined), or null. A click in the viewer changes it too (and fires `flat-select`). Zones: `zone:<room>/<zone>`. */
  get selection(): string | null {
    return this.#selectionId;
  }
  set selection(id: string | null) {
    this.#selectionId = id || null;
    this.#selection = null;
    this.#rebuildView();
  }

  /**
   * `'day' | 'evening' | 'night' | 'auto'`, or `{ date?, time?, lampsOn?, live? }`. Evening and night switch every lamp on: rooms without a window are lit by them.
   * `auto` is live: the sun of the flat's site (`scene.site`, or the `site` property) now, in its time zone, looked at again every minute; the lamps are on once
   * the sun has set (`{ live: true, lampsOn }` forces them). Attribute `lighting` (a name or JSON).
   */
  get lighting(): LightingSpec {
    return this.#lightingSpec;
  }
  set lighting(spec: LightingSpec | null | undefined) {
    this.#lightingSpec = spec ?? 'day';
    this.#lighting = null;
    // The day-first gate is for the first frames only: a lighting asked for after a frame has been drawn is applied at once (it used to be swallowed).
    if (this.#ready) this.#lightingOpen = true;
    this.#armClock();
    this.#rebuildView();
  }

  /** Neighbouring buildings of the site (`SiteContext` JSON, an object or a string, or null): drawn, and they shade the flat. Attribute `context-url` fetches it. */
  get context(): SiteContext | null {
    return this.#context;
  }
  set context(value: SiteContext | string | null) {
    this.#contextToken += 1;
    this.#setContext(value);
  }

  /** URL of a `SiteContext` JSON to fetch (attribute `context-url`). A failure fires `flat-error` (`source: 'context'`) and the flat is drawn without neighbours. */
  get contextUrl(): string | null {
    return this.#contextUrl;
  }
  set contextUrl(url: string | null) {
    this.#contextUrl = url || null;
    if (this.#contextUrl) void this.#fetchContext(this.#contextUrl);
    else this.#contextToken += 1;
  }

  /** Where the flat is (`Site`: latitude, longitude, northAngle, timezone, ...): replaces `scene.site` for the sun, the sky and the compass. For a host that knows the location (a fallback). Null: the scene's own. */
  get site(): Site | null {
    return this.#siteOverride;
  }
  set site(value: Site | null) {
    if (value === null || value === undefined) {
      this.#siteOverride = null;
    } else {
      const r = readSite(value);
      if (!r.ok) {
        this.#emit('flat-error', { source: 'scene', message: r.error } satisfies FlatErrorDetail);
        return;
      }
      this.#siteOverride = r.site;
    }
    this.#applySite();
  }

  /** `'low' | 'high' | 'auto'`: the rendering profile (pixel ratio, shadow maps, probes). Attribute `quality`. Shared by every viewer on the page. */
  get quality(): FlatViewerQuality {
    return this.#quality;
  }
  set quality(value: FlatViewerQuality) {
    const q: FlatViewerQuality = value === 'low' || value === 'high' ? value : 'auto';
    if (q === this.#quality) return;
    this.#quality = q;
    setQualityOverride(q === 'auto' ? null : q);
    this.#generation += 1; // the canvas reads the profile when it mounts
    this.#ready = false;
    this.#closeGate();
    this.#rebuildView();
    this.#schedule();
  }

  /** `'show' | 'small' | 'hidden'`: how the lamp fixture meshes (bulb, downlight disc, ceiling panel) are drawn; `small` and `hidden` suit a close-up of a ceiling lamp. The light is unchanged. Attribute `lamp-fixtures`. */
  get lampFixtures(): LampFixtureMode {
    return this.#lampFixtures;
  }
  set lampFixtures(value: LampFixtureMode) {
    const mode = parseLampFixtures(value);
    if (mode === this.#lampFixtures) return;
    this.#lampFixtures = mode;
    this.#schedule();
  }

  /** Folder URL of the static library files (`models/`, `models-hd/`, `materials/`, `env/`). Attribute `assets-base`. Global to the page. */
  get assetsBase(): string | null {
    return this.#assetsBase;
  }
  set assetsBase(value: string | null) {
    this.#assetsBase = value || null;
    this.#configure();
  }

  /** Origin of the user's own scene server for provider models (attribute `model-origin`). Never needed for the CC0 library. */
  get modelOrigin(): string | null {
    return this.#modelOrigin;
  }
  set modelOrigin(value: string | null) {
    this.#modelOrigin = value || null;
    this.#configure();
  }

  // ---- methods -------------------------------------------------------------------------------------

  /** Switches the view; the camera goes back to the default framing of that view. */
  setView(view: FlatViewerView): void {
    if (!VIEWS.includes(view)) return;
    const changed = view !== this.#mode;
    this.#mode = view;
    this.#camera = undefined;
    this.#rebuildView();
    if (changed) this.#emit('flat-view', { view });
  }

  /**
   * Moves the camera to frame a room, item, light, opening or wall (instantly, no animation) in the current view: orbit and top
   * frame it, walk stands in its room. Returns false for an id the scene does not have (or before a scene is loaded).
   */
  flyTo(id: string): boolean {
    if (!this.#scene) return false;
    const rect = this.getBoundingClientRect();
    const pose = flyToPose(this.#scene, id, this.#mode, rect.width > 0 && rect.height > 0 ? rect.width / rect.height : undefined);
    if (!pose) return false;
    this.#camera = pose;
    this.#rebuildView();
    return true;
  }

  /** The camera as drawn, or null before the first frame. */
  cameraState(): FlatCameraState | null {
    if (!this.#r3f) return null;
    const s = this.#r3f.get(); // the live state: the `onCreated` snapshot has no controls yet
    const controls = s.controls as { target?: { x: number; y: number; z: number } } | null;
    const t = this.#mode === 'orbit' ? controls?.target : undefined;
    return { mode: this.#mode, position: [s.camera.position.x, s.camera.position.y, s.camera.position.z], target: t ? [t.x, t.y, t.z] : null };
  }

  // ---- lifecycle -----------------------------------------------------------------------------------

  connectedCallback(): void {
    for (const name of PROPERTIES) this.#upgrade(name);
    if (!this.#shadow) {
      this.#shadow = this.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = ELEMENT_CSS;
      this.#mount = document.createElement('div');
      this.#mount.className = 'stage';
      this.#shadow.append(style, this.#mount);
      this.addEventListener('pointerdown', this.#focusOnPointer);
      this.addEventListener('keydown', this.#onKey);
      this.addEventListener('keyup', this.#onKey);
    }
    if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
    this.#root = createRoot(this.#mount!);
    this.#unsubscribeHealth = useViewerHealth.subscribe((state, prev) => {
      const p = state.problem;
      if (p && p !== prev.problem && this.isConnected) this.#emit('flat-error', { source: p.source === 'webgl' ? 'webgl' : 'render', message: p.message } satisfies FlatErrorDetail);
    });
    this.#configure();
    this.#armClock();
    this.#rebuildView();
  }

  disconnectedCallback(): void {
    this.#stopClock();
    this.#unsubscribeHealth?.();
    this.#unsubscribeHealth = null;
    // Unmounting the Canvas disposes its renderer and releases the WebGL context.
    this.#root?.unmount();
    this.#root = null;
    this.#r3f = null;
    this.#hover = null;
    this.#ready = false;
    this.#closeGate();
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    switch (name) {
      case 'scene-url':
        this.sceneUrl = value;
        break;
      case 'view':
        if (value && VIEWS.includes(value as ViewMode)) this.setView(value as ViewMode);
        break;
      case 'lighting': {
        const spec = parseLightingAttribute(value);
        if (spec) this.lighting = spec;
        else if (value === null) this.lighting = 'day';
        break;
      }
      case 'context-url':
        this.contextUrl = value;
        break;
      case 'quality':
        this.quality = value === 'low' || value === 'high' ? value : 'auto';
        break;
      case 'assets-base':
        this.assetsBase = value;
        break;
      case 'model-origin':
        this.modelOrigin = value;
        break;
      case 'lamp-fixtures':
        this.lampFixtures = parseLampFixtures(value);
        break;
    }
  }

  // ---- internals -----------------------------------------------------------------------------------

  /** A property set on the element before it was upgraded shadows the accessor: take it back through the setter. */
  #upgrade(name: (typeof PROPERTIES)[number]): void {
    if (Object.prototype.hasOwnProperty.call(this, name)) {
      const value = (this as unknown as Record<string, unknown>)[name];
      delete (this as unknown as Record<string, unknown>)[name];
      (this as unknown as Record<string, unknown>)[name] = value;
    }
  }

  #focusOnPointer = (): void => {
    if (document.activeElement !== this) this.focus({ preventScroll: true });
  };

  #emit<K extends keyof FlatViewerEventMap>(name: K, detail: FlatViewerEventMap[K] extends CustomEvent<infer D> ? D : never): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  #configure(): void {
    if (this.#assetsBase === null && this.#modelOrigin === null) return;
    const base = this.#assetsBase ?? '/';
    const origin = this.#modelOrigin;
    configureViewer({ assetsBase: base.endsWith('/') ? base : `${base}/`, modelOrigin: () => origin, subscribe: () => () => undefined });
  }

  /** The scene with the `site` override applied: the same object when there is none (every geometry cache is keyed on the scene object). */
  #withSite(scene: Scene): Scene {
    return this.#siteOverride ? { ...scene, site: this.#siteOverride } : scene;
  }

  #applySite(): void {
    if (!this.#sceneBase) return;
    this.#scene = this.#withSite(this.#sceneBase);
    this.#lighting = null;
    this.#dayLighting = null;
    if (this.#ready) this.#lightingOpen = true;
    this.#armClock();
    this.#rebuildView();
  }

  #setContext(value: unknown): void {
    if (value === null || value === undefined) {
      this.#context = null;
    } else {
      const r = readContext(value);
      if (!r.ok) {
        this.#context = null;
        this.#emit('flat-error', { source: 'context', message: r.error } satisfies FlatErrorDetail);
      } else {
        this.#context = r.context;
      }
    }
    // The neighbours show (or go) with the context: the lighting view says so.
    this.#lighting = null;
    this.#dayLighting = null;
    if (this.#ready) this.#lightingOpen = true;
    this.#rebuildView();
  }

  async #fetchContext(url: string): Promise<void> {
    const token = ++this.#contextToken;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
      const text = await res.text();
      if (token !== this.#contextToken) return;
      this.#setContext(text);
    } catch (e) {
      if (token !== this.#contextToken) return;
      this.#emit('flat-error', { source: 'context', message: `could not load the site context from ${url}: ${messageOf(e)}` } satisfies FlatErrorDetail);
    }
  }

  /** A live lighting (`auto`) is looked at again at the start of every minute (and only while the element is connected and has a scene). */
  #armClock(): void {
    this.#stopClock();
    if (!this.isConnected || !this.#scene || !isLiveLighting(this.#lightingSpec)) return;
    this.#clock = setTimeout(this.#tick, msToNextMinute());
  }

  #stopClock(): void {
    if (this.#clock !== null) clearTimeout(this.#clock);
    this.#clock = null;
  }

  #tick = (): void => {
    this.#clock = null;
    const scene = this.#scene;
    if (scene && isLiveLighting(this.#lightingSpec)) {
      const next = resolveLighting(scene, this.#lightingSpec, { hasContext: this.#context !== null });
      // Nothing to redraw when the minute changed nothing visible (deep night keeps one lighting).
      if (!this.#lighting || JSON.stringify(this.#lighting) !== JSON.stringify(next)) {
        this.#lighting = next;
        if (this.#ready) this.#lightingOpen = true;
        this.#rebuildView();
      }
    }
    this.#armClock();
  };

  /** The key policy (see `key-policy.ts`): only a focused element hears keys at all; it keeps its keys and plain letters from the page. */
  #onKey = (e: KeyboardEvent): void => {
    const d = keyDecision(e, { walking: this.#mode === 'walk' });
    if (d.stop) e.stopPropagation();
    if (d.blur && e.type === 'keydown') this.blur();
  };

  #onHover = (selection: Selection | null): void => {
    const detail = selectDetail(selection);
    if (detail === null && this.#hover === null) return;
    this.#hover = detail;
    this.#emit('flat-hover', detail);
  };

  async #fetchScene(url: string): Promise<void> {
    const token = ++this.#loadToken;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
      const text = await res.text();
      if (token !== this.#loadToken) return;
      this.#setSceneInput(text);
    } catch (e) {
      if (token !== this.#loadToken) return;
      this.#fail(`could not load the scene from ${url}: ${messageOf(e)}`);
    }
  }

  #fail(message: string): void {
    this.#scene = null;
    this.#sceneBase = null;
    this.#sceneInput = null;
    this.#error = message;
    this.#rebuildView();
    this.#emit('flat-error', { source: 'scene', message } satisfies FlatErrorDetail);
  }

  #setSceneInput(input: unknown): void {
    if (input === this.#sceneInput && (input !== null || this.#error === null)) return;
    this.#sceneInput = input;
    this.#ready = false;
    this.#closeGate();
    this.#dayLighting = null;
    this.#camera = undefined;
    this.#selection = null;
    this.#lighting = null;
    if (input === null || input === undefined) {
      this.#scene = null;
      this.#sceneBase = null;
      this.#error = null;
      this.#rebuildView();
      return;
    }
    const parsed = readScene(input);
    if (!parsed.ok) {
      this.#fail(parsed.error);
      return;
    }
    this.#sceneBase = parsed.scene;
    this.#scene = this.#withSite(parsed.scene);
    this.#error = null;
    this.#armClock();
    this.#rebuildView();
  }

  /** Recomputes the ViewState (a new object only when an input changed) and schedules a render. */
  #rebuildView(): void {
    const scene = this.#scene;
    if (scene) {
      const wanted = (this.#lighting ??= resolveLighting(scene, this.#lightingSpec, { hasContext: this.#context !== null }));
      const lit = !wanted.sunEnabled || Object.values(wanted.lamps).some((l) => l.on === true);
      const lighting = lit && !this.#lightingOpen ? (this.#dayLighting ??= resolveLighting(scene, 'day', { hasContext: this.#context !== null })) : wanted;
      const selection = this.#selection ?? (this.#selectionId ? selectionForId(scene, this.#selectionId) : null);
      this.#view = { mode: this.#mode, selection, lighting, personHeightCm: DEFAULT_PERSON_HEIGHT_CM, ...(this.#camera ? { camera: this.#camera } : {}), showMeasures: false };
    } else {
      this.#view = null;
    }
    this.#schedule();
  }

  #schedule(): void {
    if (this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      this.#render();
    });
  }

  #onSelect = (selection: Selection | null): void => {
    this.#selection = selection;
    this.#selectionId = selectDetail(selection)?.id ?? null;
    this.#rebuildView();
    this.#emit('flat-select', selectDetail(selection));
  };

  #onUserCamera = (): void => {
    if (!this.#camera) return;
    this.#camera = undefined;
    this.#rebuildView();
  };

  #onFrame = (frame: { view: ViewState }): void => {
    if (this.#ready || !this.#scene) return;
    if (this.#lighting && sameLightingBase(frame.view.lighting, this.#lighting)) {
      this.#ready = true;
      this.#emit('flat-ready', { scene: this.#scene.name });
    } else if (!this.#lightingOpen && this.#gateTimer === null) {
      this.#gateTimer = setTimeout(() => {
        this.#gateTimer = null;
        this.#lightingOpen = true;
        this.#rebuildView();
      }, LIGHTING_GATE_MS);
    }
  };

  #closeGate(): void {
    if (this.#gateTimer !== null) clearTimeout(this.#gateTimer);
    this.#gateTimer = null;
    this.#lightingOpen = false;
  }

  #onExitWalk = (): void => this.setView('orbit');

  #acceptsKey = (target: EventTarget | null): boolean => target === this || (target instanceof Node && this.contains(target));

  #render(): void {
    const root = this.#root;
    if (!root) return;
    const scene = this.#scene;
    const view = this.#view;
    if (this.#error) {
      root.render(
        <div className="note error" role="alert">
          {this.#error}
        </div>,
      );
    } else if (!scene || !view) {
      root.render(<div className="note">No scene</div>);
    } else {
      root.render(
        <FlatCanvas
          key={this.#generation}
          scene={scene}
          view={view}
          showStructural={false}
          {...(this.#liveState ? { liveState: this.#liveState } : {})}
          highlight={this.#highlight}
          acceptsKey={this.#acceptsKey}
          keyTarget={this}
          context={this.#context}
          lampFixtures={this.#lampFixtures}
          onHover={this.#onHover}
          onSelect={this.#onSelect}
          onUserCamera={this.#onUserCamera}
          onExitWalk={this.#onExitWalk}
          onFrame={this.#onFrame}
          onCreated={(state) => {
            this.#r3f = state;
          }}
        />,
      );
    }
  }
}
