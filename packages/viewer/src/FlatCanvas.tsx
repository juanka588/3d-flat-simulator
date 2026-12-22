import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { RootState } from '@react-three/fiber';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { BUILTIN_MATERIALS, buildElectricalMarkers, withElectricalDetails } from '@flat/scene';
import { DoubleSide } from 'three';
import { toBufferGeometry } from './geometry';
import { buildItems } from '@flat/assets';
import type { ShellMeshes } from '@flat/scene';
import type { Scene, SiteContext } from '@flat/scene';
import { CameraRig } from './CameraRig';
import { arrowsBelongToItem } from './camera-input';
import { buildingFraming } from './building-framing';
import { CompassDriver, CompassOverlay } from './Compass';
import { SelectionHighlight } from './SelectionHighlight';
import { StructuralOverlay } from './StructuralOverlay';
import { ShellMesh, CLICK_DRAG_TOLERANCE_PX } from './ShellMesh';
import { ItemsMesh, useItemModels } from './ItemsMesh';
import { HoverPicker } from './Hover';
import { dressedItems } from './dressing-policy';
import { VIEWER_ELEMENT_ID, WalkControls } from './WalkControls';
import { WalkOverlay } from './WalkOverlay';
import { CameraHelp } from './ControlsHelp';
import { PersonGhost } from './PersonGhost';
import { personPlacement } from './walk-start';
import type { PersonPlacement } from './walk-start';
import { DOOR_WALK_MATERIAL, DOOR_WHITE_WALK_MATERIAL, HANDLE_WALK_MATERIAL, createMaterialLibrary } from './materials';
import { getPerfProfile } from './perf';
import { createRoomAmbient, withRoomAmbient } from './room-ambient';
import { useProbesActive } from './ProbeGI';
import { shellFor } from './shell-cache';
import { withHitContext } from './selection';
import { MAX_ANISOTROPY, textureCache } from './texture-cache';
import { closedCasterGeometry, partyRecessGeometry, shadowCasterGeometry, sunShadowOnly } from './derived-geometry';
import { ContactShadows } from './ContactShadows';
import type { LampFixtureMode } from './lamp-fixtures';
import { LightingRig } from './LightingRig';
import { computeLighting, resolveLamps, roomLampBounce } from './lighting';
import { sceneKey } from './scene-identity';
import { applyLiveState, liveLampOverrides } from '@flat/scene/live';
import type { LiveState } from '@flat/scene/live';
import { contextReach } from './sun-bounds';
import type { Selection, ViewState } from './view-types';
import { ViewerGuard } from './ViewerGuard';
import { shouldInjectFault, useViewerHealth } from './viewer-health';
import { checkWebGl2 } from './gl-debug';
import { GlHealth } from './GlHealth';
import { GlDebugOverlay, NoWebGl } from './GlDebugOverlay';

// The top-view measures and the live-state overlay bring drei's Html and the Line2 stack; the design views need neither,
// so they load the first time they are shown (each behind its own Suspense: nothing else waits for them).
const PlanMeasures = lazy(() => import('./PlanMeasures').then((m) => ({ default: m.PlanMeasures })));
const LiveLayer = lazy(() => import('./LiveLayer').then((m) => ({ default: m.LiveLayer })));

/**
 * Props of the 3D viewer. Everything the host app and the viewer say to each other goes through them: the viewer reads no
 * app store and imports no editor or UI code.
 *
 * Inputs
 * - `scene`, `view`: what is drawn (`view.mode`, `view.selection`, lighting, camera pose, person). The viewer is a pure function of them.
 * - `context`: neighbouring buildings and ground, shown when `view.lighting.showContext`.
 * - `showStructural`: draw the structural/removable wall overlay in the top view (default true).
 * - `liveState`: runtime device state keyed by scene ids (`@flat/scene/live`). Lights drive the lamps through the same photometry
 *   (as view overrides: the Scene object, and so its walls/shell/models, is untouched); rooms get a heat tint and label, items a badge,
 *   openings an open/closed label. A state change never rebuilds geometry or reloads a model. Unknown ids are ignored.
 * - `highlight`: scene ids (items, walls, rooms, openings) to light up in orange, independent of the selection.
 * - `overlays`: React children rendered inside the `<Canvas>` (editor layers, markers); they may use r3f hooks.
 * - `viewport`: a forced render surface (CSS px + dpr) instead of filling the stage.
 * - `isManualClock`: the host steps time by hand (tests); camera and walker then move only when stepped.
 * - `acceptsKey`: whether a key aimed at an element drives the camera or the walker (default: always).
 *
 * Events
 * - Selection: `view.selection` is the current selection; `onSelect(selection | null)` is the pick event (a click on a
 *   wall, floor zone, opening or item, with the hit point folded into the selection; `null` for a click on empty space).
 *   Picking is off in walk mode. `onHover(selection | null)` (optional; passing it turns hover on): the entity under a mouse or pen pointer
 *   changes (at most about 30 times a second); it gets a light tint and the cursor a pointer. Never on touch, never in walk mode.
 * - Camera: `onUserCamera` (the user moved it by hand: drop `view.camera`), `onExitWalk`, `onWalkEnd(placement)`, `onPersonChange(placement)`.
 * - Host plumbing: `onCreated` (r3f state), `onFrame` (per frame, used by the test hook).
 */
export interface FlatCanvasProps {
  scene: Scene;
  view: ViewState;
  /** Show the structural/removable wall overlay in the top view. Default true. */
  showStructural?: boolean;
  /** Runtime state keyed by scene ids; see the module comment above. Optional: without it the viewer is exactly the design view. */
  liveState?: LiveState;
  /** Scene ids to highlight (orange), independent of `view.selection` and of the red plan-check `view.highlight`. */
  highlight?: readonly string[];
  /** Extra scene content rendered inside the `<Canvas>` (editor layers such as placement or zone handles). */
  overlays?: ReactNode;
  /** The host steps time by hand (tests): camera and walker move only when stepped. */
  isManualClock?: boolean;
  /** Whether a key aimed at this element drives the camera / walker (false for form fields and the like). Default: always. */
  acceptsKey?: (target: EventTarget | null) => boolean;
  /** Where the camera keys are heard (default: the window). The `<flat-viewer>` element passes itself: it listens only while it has the focus. */
  keyTarget?: EventTarget;
  /** Neighbouring buildings and ground (optional); shown when `view.lighting.showContext`. */
  context?: SiteContext | null;
  /** How the lamp fixture meshes are drawn: `show` (default), `small` or `hidden` (meshes only: the light a lamp emits is unchanged). See `lamp-fixtures.ts`. */
  lampFixtures?: LampFixtureMode;
  onSelect: (selection: Selection | null) => void;
  /** The entity under the pointer changed (null: none). Providing it enables hover (tint, pointer cursor); see the module comment. */
  onHover?: (selection: Selection | null) => void;
  /** Called when the user leaves walk mode (Esc / pointer-lock release). */
  onExitWalk?: () => void;
  /** Gives the host access to the r3f state (used by the test hook). */
  onCreated?: (state: RootState) => void;
  /** Called every frame with the scene/view the frame is drawn from (used by the test hook). */
  onFrame?: (frame: { scene: Scene; view: ViewState }) => void;
  /** The user dragged the person ghost: where it stands now (the walk starts there). */
  onPersonChange?: (placement: PersonPlacement) => void;
  /** Walk mode ended: where the walker stood and looked (the person ghost goes there). */
  onWalkEnd?: (placement: PersonPlacement) => void;
  /** The user started moving the camera by hand: `view.camera`, if set, should be dropped. */
  onUserCamera?: () => void;
  /** A forced render surface (CSS px + dpr) instead of filling the stage; used by the test hook and the headless renderer. */
  viewport?: { width: number; height: number; dpr: number } | null;
}

/** The 3D viewer: a pure function of `Scene` + `ViewState`. All UI chrome lives outside it. */
function FlatCanvasInner({ scene, view: viewProp, liveState, highlight, showStructural = true, overlays, isManualClock = false, acceptsKey, keyTarget, context = null, lampFixtures = 'show', onSelect, onHover, onExitWalk, onPersonChange, onWalkEnd, onCreated, onFrame, onUserCamera, viewport = null }: FlatCanvasProps) {
  const needle = useRef<HTMLDivElement>(null);
  // Live lights ride on the lighting view's lamp overrides, so the Scene object (the key of every geometry cache) never changes.
  // The key is the overrides' content: a room or item state change leaves it, and so the lighting input, alone.
  const lampKey = liveState ? JSON.stringify(liveLampOverrides(scene, liveState)) : '';
  const view = useMemo<ViewState>(() => {
    if (lampKey === '' || lampKey === '{}') return viewProp;
    return { ...viewProp, lighting: { ...viewProp.lighting, lamps: { ...viewProp.lighting.lamps, ...(JSON.parse(lampKey) as ViewState['lighting']['lamps']) } } };
  }, [viewProp, lampKey]);
  const overlay = useMemo(() => (liveState ? applyLiveState(scene, liveState).overlay : null), [scene, liveState]);
  const downAt = useRef<[number, number]>([0, 0]);

  const setNeedle = useCallback((degrees: number) => {
    const el = needle.current;
    if (!el) return;
    el.style.transform = `rotate(${degrees.toFixed(2)}deg)`;
    el.dataset.angle = degrees.toFixed(1);
  }, []);

  // One object per (scene, lighting, context) so the guard can keep the last combination that drew fine.
  const buildingMode = view.buildingMode ?? 'ghost';
  const framing = useMemo(() => buildingFraming(scene, view.lighting.showContext ? context : null), [scene, context, view.lighting.showContext]);
  const lightingInput = useMemo(() => ({ scene, lighting: view.lighting, context, viewMode: view.mode, buildingMode }), [scene, view.lighting, context, view.mode, buildingMode]);

  const placement = useMemo(() => personPlacement(scene, view.person), [scene, view.person]);

  const rememberPointerDown = (e: ReactPointerEvent) => {
    downAt.current = [e.clientX, e.clientY];
  };

  return (
    <>
    <div
      id={VIEWER_ELEMENT_ID}
      className={viewport ? 'viewer forced' : 'viewer'}
      style={viewport ? { right: 'auto', bottom: 'auto', width: viewport.width, height: viewport.height } : undefined}
      onPointerDownCapture={rememberPointerDown}>
      <Canvas
        frameloop="demand"
        shadows="percentage"
        gl={{ antialias: true }}
        dpr={viewport ? viewport.dpr : [1, getPerfProfile().maxDpr]}
        onCreated={onCreated}
        onPointerMissed={(e) => {
          const moved = Math.hypot(e.clientX - downAt.current[0], e.clientY - downAt.current[1]);
          if (view.mode !== 'walk' && moved <= CLICK_DRAG_TOLERANCE_PX) onSelect(null);
        }}
      >
        <color attach="background" args={['#e8ebf0']} />
        <GlHealth />
        <ViewerGuard value={lightingInput} source="lighting">
          {(l) => <LightingRig scene={l.scene} lighting={l.lighting} context={l.context} viewMode={l.viewMode} buildingMode={l.buildingMode} lampFixtures={lampFixtures} />}
        </ViewerGuard>
        <ViewerGuard value={scene} source="shell">
          {(sc) => <Shell scene={sc} view={view} highlight={highlight} onSelect={onSelect} onHover={onHover} />}
        </ViewerGuard>
        {view.mode === 'top' && showStructural && <StructuralOverlay scene={scene} />}
        {view.mode === 'top' && view.showMeasures === true && (
          <Suspense fallback={null}>
            <PlanMeasures scene={scene} selection={view.selection} />
          </Suspense>
        )}
        {overlay && (
          <Suspense fallback={null}>
            <LiveLayer scene={scene} overlay={overlay} highlight={highlight} />
          </Suspense>
        )}
        {overlays}
        {view.mode === 'walk' ? (
          <WalkControls key={`walk:${sceneKey(scene)}`} scene={scene} start={placement} onEnd={onWalkEnd} personHeightCm={view.personHeightCm} onExit={onExitWalk ?? noop} pose={view.camera?.mode === 'walk' ? view.camera : undefined} onUserCamera={onUserCamera} isManualClock={isManualClock} acceptsKey={acceptsKey} keyTarget={keyTarget} />
        ) : (
          <CameraRig key={`${view.mode}:${sceneKey(scene)}`} scene={scene} mode={view.mode} extraReach={contextReach(scene, view.lighting.showContext ? context : null)} framing={framing} pose={view.camera} onUserCamera={onUserCamera} isManualClock={isManualClock} acceptsKey={acceptsKey} keyTarget={keyTarget} itemOwnsArrows={arrowsBelongToItem(view.mode, view.selection)} />
        )}
        {view.showElectrical === true && <ElectricalMarkers scene={scene} />}
        {view.showPerson === true && view.mode !== 'walk' && (
          <PersonGhost scene={scene} heightCm={view.personHeightCm} placement={placement} onMove={onPersonChange ? (x, z) => onPersonChange({ x, z, yawDeg: placement.yawDeg }) : undefined} />
        )}
        {onFrame && <FrameReporter scene={scene} view={view} onFrame={onFrame} />}
        <CompassDriver onAngle={setNeedle} northAngle={scene.site.northAngle} />
      </Canvas>
      <CompassOverlay needle={needle} />
    </div>
      {/* A sibling of the viewer: clicks on it must not engage pointer lock. */}
      {view.mode === 'walk' && <WalkOverlay onExit={onExitWalk} />}
      {view.mode !== 'walk' && <CameraHelp mode={view.mode} />}
    </>
  );
}

/**
 * The 3D viewer. Checks up front that a WebGL2 context can be created (a phone with WebGL1 only, a blocklisted GPU, a
 * browser out of contexts) and says so with the reason instead of leaving a blank page; `?debug=gl` adds a capabilities overlay.
 */
export function FlatCanvas(props: FlatCanvasProps) {
  const support = useMemo(() => checkWebGl2(), []);
  useEffect(() => {
    if (!support.ok) useViewerHealth.getState().report({ source: 'webgl', message: support.reason, keptLastGood: false });
  }, [support]);
  return (
    <>
      {support.ok ? <FlatCanvasInner {...props} /> : <NoWebGl reason={support.reason} />}
      <GlDebugOverlay />
    </>
  );
}

const noop = () => undefined;

/** Name of the marker overlay mesh (the e2e and unit tests look for it). */
export const ELECTRICAL_MARKERS_NAME = 'electrical-markers';

/**
 * A bright magenta outline around every electrical plate: ONE mesh, ONE unlit material, not pickable, not a shadow caster, and flagged
 * `helper` so the segmentation passes skip it. Only mounted when the view asks for it (`showElectrical === true`).
 */
function ElectricalMarkers({ scene }: { scene: Scene }) {
  const geometry = useMemo(() => toBufferGeometry(buildElectricalMarkers(scene)), [scene]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  if (geometry.index === null || geometry.index.count === 0) return null;
  return (
    <mesh name={ELECTRICAL_MARKERS_NAME} geometry={geometry} renderOrder={3} raycast={noop} userData={{ helper: true }}>
      <meshBasicMaterial color="#ff1f8e" toneMapped={false} side={DoubleSide} />
    </mesh>
  );
}

function FrameReporter({ scene, view, onFrame }: { scene: Scene; view: ViewState; onFrame: NonNullable<FlatCanvasProps['onFrame']> }) {
  useFrame(() => onFrame({ scene, view }));
  return null;
}

/** Walk mode draws door leaves see-through (see DOOR_WALK_MATERIAL). */
const WALK_SWAP = { [BUILTIN_MATERIALS.door]: DOOR_WALK_MATERIAL, [BUILTIN_MATERIALS.doorWhite]: DOOR_WHITE_WALK_MATERIAL, [BUILTIN_MATERIALS.handle]: HANDLE_WALK_MATERIAL } as const;

function Shell({ scene, view, highlight, onSelect, onHover }: { scene: Scene; view: ViewState; highlight?: readonly string[]; onSelect: (s: Selection) => void; onHover?: (s: Selection | null) => void }) {
  if (shouldInjectFault(scene.name)) throw new Error('injected viewer fault (test)');
  const baseShell = useMemo(() => shellFor(scene), [scene]);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  // Items that resolve to a GLB model (or wait for one) are drawn by ItemsMesh; the rest stay in the shell's items mesh.
  const models = useItemModels(scene, invalidate);
  const shell = useMemo<ShellMeshes>(
    () =>
      models.claimed.size === 0 && models.fallbacks.size === 0
        ? baseShell
        : {
            ...baseShell,
            // An item whose model failed is drawn from the generator the chain ended at (the item's own `mesh` is still "provider").
            // The visual dressing (a mattress on a bed frame) is drawn for every item that is a bare frame, also those drawn from a model
            // (not from a library lookalike: that is a whole bed, see dressing-policy.ts).
            items: (() => {
              const drawn = scene.items.map((i) => (models.fallbacks.has(i.id) ? { ...i, mesh: models.fallbacks.get(i.id)! } : i));
              return withElectricalDetails(buildItems({ items: drawn.filter((i) => !models.claimed.has(i.id)) }, { dressed: dressedItems(drawn, (id) => models.controller.state(id)) }), scene);
            })(),
          },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `claimed` is a new set per render; its content changes with `version`
    [baseShell, scene.items, models.version, models.claimed.size, models.fallbacks.size],
  );
  // Per-room sky ambient (windowless rooms get less): an aoMap on the shell materials, see room-ambient.ts.
  // With the baked light probes (the default) neither this nor the lamp bounce below exists: the probes carry both.
  const probes = useProbesActive();
  const ambient = useMemo(() => (probes ? null : createRoomAmbient(scene)), [scene, probes]);
  useEffect(() => () => ambient?.dispose(), [ambient]);
  // Per-room lamp bounce (approximate indirect light of the lamps that are on, local to their room): data in a texture,
  // so switching a lamp changes texels and never the shaders.
  const lamps = useMemo(() => resolveLamps(scene, view.lighting), [scene, view.lighting]);
  // The bounce is white-balanced like the lamps themselves (see `awbWeight`).
  const awb = useMemo(() => {
    const m = computeLighting(scene, view.lighting);
    return m.ok ? m.awb : 0;
  }, [scene, view.lighting]);
  useLayoutEffect(() => {
    if (!ambient) return;
    ambient.bounce.set(roomLampBounce(scene, lamps, awb));
    invalidate();
  }, [ambient, scene, lamps, awb, invalidate]);
  // One material library per canvas, kept in step with the scene: an edit updates changed materials in place
  // (the same objects, so no texture is released, re-fetched or re-uploaded); it is never rebuilt per scene.
  const library = useMemo(
    () =>
      createMaterialLibrary(null, undefined, {
        anisotropy: Math.min(MAX_ANISOTROPY, gl.capabilities.getMaxAnisotropy()),
        onChange: () => invalidate(),
      }),
    [gl, invalidate],
  );
  // Updated while rendering (idempotent) so that meshes rendered below already see the new materials.
  const materials = useMemo(() => {
    library.update(scene.materials, ambient?.texture, ambient?.bounce.texture);
    return library.snapshot();
  }, [library, scene.materials, ambient]);
  // Materials the update removed are disposed once the render that stopped using them is committed.
  useEffect(() => library.commit());
  useEffect(() => {
    library.resume();
    return () => library.dispose();
  }, [library]);
  // After a lost WebGL context everything is re-uploaded: drop the cached sets and reload the used ones.
  useEffect(() => {
    const canvas = gl.domElement;
    const restored = () => {
      textureCache.reset();
      models.controller.restore();
      invalidate();
      useViewerHealth.getState().clear('webgl');
    };
    const lost = () => useViewerHealth.getState().report({ source: 'webgl', message: 'the graphics context was lost (GPU reset or too many tabs); it will be restored if the browser allows', keptLastGood: false });
    canvas.addEventListener('webglcontextrestored', restored);
    canvas.addEventListener('webglcontextlost', lost);
    return () => {
      canvas.removeEventListener('webglcontextrestored', restored);
      canvas.removeEventListener('webglcontextlost', lost);
    };
  }, [gl, models.controller, invalidate]);
  const roomMeshes = useMemo(
    () =>
      ambient
        ? {
            walls: withRoomAmbient(shell.walls, scene, ambient),
            floors: withRoomAmbient(shell.floors, scene, ambient),
            ceilings: withRoomAmbient(shell.ceilings, scene, ambient),
            fittings: withRoomAmbient(shell.fittings, scene, ambient),
            items: withRoomAmbient(shell.items, scene, ambient),
          }
        : { walls: shell.walls, floors: shell.floors, ceilings: shell.ceilings, fittings: shell.fittings, items: shell.items },
    [shell, scene, ambient],
  );

  const walk = view.mode === 'walk';
  const pick = walk ? undefined : (sel: Selection, point: [number, number]) => onSelect(withHitContext(scene, sel, point));
  const selectedId = view.selection?.entityId;
  const casters = useMemo(() => shadowCasterGeometry(shell), [shell]);
  useEffect(() => () => casters.dispose(), [casters]);
  const recess = useMemo(() => partyRecessGeometry(scene), [scene]);
  useEffect(() => () => recess?.dispose(), [recess]);
  const closedCasters = useMemo(() => closedCasterGeometry(shell, recess), [shell, recess]);
  useEffect(() => () => closedCasters.dispose(), [closedCasters]);
  const meshes = [shell.walls, shell.floors, shell.fittings, shell.items, shell.glass, ...(walk ? [shell.ceilings] : [])];

  return (
    <group name="shell">
      {/* Shadows come from one invisible merged mesh (see shadowCasterGeometry); the visible meshes only receive. */}
      <mesh name="shadow-casters" geometry={casters} castShadow raycast={noop}>
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
      {/* Walls, ceilings and the front-door recess once more as closed solids for the sun only (swollen, shadowed from both sides), so no light slides along a joint. */}
      <mesh name="shadow-casters-closed" geometry={closedCasters} castShadow raycast={noop} ref={sunShadowOnly}>
        <meshBasicMaterial colorWrite={false} depthWrite={false} shadowSide={DoubleSide} />
      </mesh>
      {/* Behind the front door: a dark closed recess, not the open sky (see partyRecessGeometry). Seen from outside it is culled. */}
      {recess && (
        <mesh name="party-recess" geometry={recess} raycast={noop}>
          <meshBasicMaterial color="#17181a" />
        </mesh>
      )}
      <ShellMesh name="walls" data={roomMeshes.walls} materials={materials} receiveShadow onSelect={pick} />
      <ShellMesh name="floors" data={roomMeshes.floors} materials={materials} receiveShadow onSelect={pick} />
      {/* Ceilings are hidden in orbit/top so the interior stays visible from above. */}
      {/* With probes the ceilings stay in the scene (hidden outside walk mode): the bake must see the roof in every view. */}
      {(walk || probes) && <ShellMesh name="ceilings" data={roomMeshes.ceilings} materials={materials} visible={walk} onSelect={pick} />}
      <ShellMesh name="fittings" data={roomMeshes.fittings} materials={materials} receiveShadow swap={walk && view.translucentDoors !== false ? WALK_SWAP : undefined} renderOrder={1} onSelect={pick} />
      <ShellMesh name="items" data={roomMeshes.items} materials={materials} receiveShadow onSelect={pick} />
      <ItemsMesh scene={scene} models={models} selectedId={selectedId} onSelect={pick} />
      {getPerfProfile().contactShadows && <ContactShadows scene={scene} itemMesh={shell.items} controller={models.controller} version={models.version} />}
      <ShellMesh name="glass" data={shell.glass} materials={materials} renderOrder={2} onSelect={pick} />
      {!walk && onHover && <HoverPicker scene={scene} models={models} meshes={meshes} selection={view.selection} onHover={onHover} />}
      {selectedId && meshes.map((m, i) => <SelectionHighlight key={i} mesh={m} entityId={selectedId} zoneId={view.selection?.zoneId} />)}
      {highlight?.map((id) => meshes.map((m, i) => <SelectionHighlight key={`live:${id}:${i}`} mesh={m} entityId={id} />))}
      {view.highlight?.map((id) => meshes.map((m, i) => <SelectionHighlight key={`${id}:${i}`} mesh={m} entityId={id} flagged />))}
    </group>
  );
}
