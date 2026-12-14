import { Html, Line } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plane, Raycaster, Vector2, Vector3 } from 'three';
import type { Scene, Vec2 } from '@flat/scene';
import { formatArea, measuresFor, measureTargetAt, roomAreaLabels } from './plan-measures';
import type { PlanDimension, PlanMeasureSet } from './plan-measures';
import type { Selection } from './view-types';

/** Name of the overlay group (the e2e specs look for it). */
export const PLAN_MEASURES_NAME = 'plan-measures';
export const MEASURE_COLOR = '#1559c9';
const DEPTH_COLOR = '#0f8a6a';
/** Half length of the end ticks of a dimension line (m). */
const TICK_M = 0.06;

const sameTarget = (a: PlanMeasureSet['target'] | null, b: PlanMeasureSet['target'] | null) => a?.kind === b?.kind && a?.id === b?.id;

/** The selection as a measure target (an item or an opening), else null. */
function selectedTarget(selection: Selection | null | undefined): PlanMeasureSet['target'] | null {
  if (selection?.kind === 'item') return { kind: 'item', id: selection.entityId };
  if (selection?.kind === 'opening') return { kind: 'opening', id: selection.entityId };
  return null;
}

/**
 * The window, door or item under the pointer (top view: the pick ray is vertical, so the floor point is the plan point). State only
 * changes when the target does, not on every pointer move. Null when the pointer is over bare floor or off the canvas.
 */
function useHoverTarget(scene: Scene): PlanMeasureSet['target'] | null {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const [target, setTarget] = useState<PlanMeasureSet['target'] | null>(null);
  const sceneRef = useRef(scene);
  useLayoutEffect(() => {
    sceneRef.current = scene;
  }, [scene]);
  useEffect(() => {
    const el = gl.domElement;
    const raycaster = new Raycaster();
    const ndc = new Vector2();
    const floor = new Plane(new Vector3(0, 1, 0), 0);
    const hit = new Vector3();
    const update = (next: PlanMeasureSet['target'] | null) => setTarget((prev) => (sameTarget(prev, next) ? prev : next));
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return; // no hover on touch screens: a tap selects, and the selection is measured
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      update(raycaster.ray.intersectPlane(floor, hit) ? measureTargetAt(sceneRef.current, [hit.x, hit.z]) : null);
    };
    const leave = () => update(null);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, [gl, camera]);
  return target;
}

/** End ticks perpendicular to the line plus the line itself, as segment pairs at height `y`. */
function dimensionSegments(d: PlanDimension, y: number): [number, number, number][] {
  const len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
  if (len < 1e-6) return [];
  const n: Vec2 = [-(d.b[1] - d.a[1]) / len, (d.b[0] - d.a[0]) / len];
  const p = (q: Vec2, s = 0): [number, number, number] => [q[0] + n[0] * s, y, q[1] + n[1] * s];
  return [p(d.a), p(d.b), p(d.a, -TICK_M), p(d.a, TICK_M), p(d.b, -TICK_M), p(d.b, TICK_M)];
}

function outlineSegments(outline: readonly Vec2[], y: number): [number, number, number][] {
  return outline.flatMap((q, i) => {
    const r = outline[(i + 1) % outline.length]!;
    return [[q[0], y, q[1]] as [number, number, number], [r[0], y, r[1]] as [number, number, number]];
  });
}

const LABEL_STYLE = { pointerEvents: 'none', userSelect: 'none', whiteSpace: 'nowrap' } as const;

/**
 * Top view only: the name and area of every room at its middle, and dimension lines for the window, door or item under the pointer
 * (else the selected one): its width, the distance from each side to the next wall face, the room depth in front of an opening.
 * Lines are drawn above the walls without depth test; labels are DOM (never in a canvas capture) and let the pointer through.
 */
export function PlanMeasures({ scene, selection }: { scene: Scene; selection?: Selection | null }) {
  const invalidate = useThree((s) => s.invalidate);
  const hovered = useHoverTarget(scene);
  const rooms = useMemo(() => roomAreaLabels(scene), [scene]);
  const y = useMemo(() => Math.max(2.6, ...scene.walls.map((w) => w.height)) + 0.05, [scene]);
  const selected = selectedTarget(selection);
  const shown = hovered ?? selected;
  const kind = shown?.kind;
  const id = shown?.id;
  const measures = useMemo(() => (kind && id ? measuresFor(scene, { kind, id }) : null), [scene, kind, id]);
  useEffect(() => invalidate(), [measures, invalidate]);

  const lines = useMemo(() => {
    if (!measures) return null;
    const main = measures.dimensions.filter((d) => d.kind !== 'depth').flatMap((d) => dimensionSegments(d, y));
    const depth = measures.dimensions.filter((d) => d.kind === 'depth').flatMap((d) => dimensionSegments(d, y));
    return { main: [...main, ...outlineSegments(measures.outline, y)], depth };
  }, [measures, y]);

  return (
    <group name={PLAN_MEASURES_NAME} userData={{ helper: true }}>
      {rooms.map((r) => (
        <Html key={r.roomId} position={[r.anchor[0], y, r.anchor[1]]} center zIndexRange={[2, 1]} style={LABEL_STYLE}>
          <div className={measures ? 'plan-room-label dimmed' : 'plan-room-label'} data-testid="plan-room-label" data-room={r.roomId}>
            <span className="plan-room-name">{r.name}</span>
            <span className="plan-room-area">{formatArea(r.area)}</span>
          </div>
        </Html>
      ))}
      {measures && lines && (
        <group name="plan-measure" userData={{ target: measures.target }}>
          {lines.main.length > 0 && <Line name="plan-measure-lines" points={lines.main} segments color={MEASURE_COLOR} lineWidth={1.6} depthTest={false} renderOrder={20} toneMapped={false} raycast={noop} />}
          {lines.depth.length > 0 && <Line name="plan-measure-depth" points={lines.depth} segments color={DEPTH_COLOR} lineWidth={1.2} dashed dashSize={0.08} gapSize={0.05} depthTest={false} renderOrder={20} toneMapped={false} raycast={noop} />}
          {measures.dimensions.map((d, i) => (
            <Html key={`${measures.target.id}:${i}`} position={[(d.a[0] + d.b[0]) / 2, y, (d.a[1] + d.b[1]) / 2]} center zIndexRange={[4, 3]} style={LABEL_STYLE}>
              <div className={`plan-dim-label ${d.kind}`} data-testid="plan-dim-label" data-kind={d.kind}>
                {d.label}
              </div>
            </Html>
          ))}
          <Html position={[measures.info.at[0], y, measures.info.at[1]]} center zIndexRange={[4, 3]} style={LABEL_STYLE}>
            <div className="plan-dim-info" data-testid="plan-dim-info" data-target={measures.target.id}>
              {measures.info.text}
            </div>
          </Html>
        </group>
      )}
    </group>
  );
}

const noop = () => undefined;
