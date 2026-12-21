import { ownerAt } from '@flat/scene';
import type { MeshData, Scene } from '@flat/scene';
import { useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { Raycaster, Vector2 } from 'three';
import type { Intersection, Mesh, Object3D } from 'three';
import { SelectionBox } from './ItemsMesh';
import type { ItemModels } from './ItemsMesh';
import { SelectionHighlight } from './SelectionHighlight';
import { withHitContext } from './selection';
import type { Selection } from './view-types';

/** Hover is looked up at most this often (about 30 Hz). */
export const HOVER_INTERVAL_MS = 33;

/** Names of the meshes a hover (like a click) can land on: the shell parts and the drawn models. Helpers and shadow casters are not in it. */
const PICKABLE = new Set(['walls', 'floors', 'fittings', 'items', 'glass', 'items-glb', 'item-placeholder']);

function collectPickable(root: Object3D, out: Mesh[]): void {
  if (!root.visible) return;
  if (PICKABLE.has(root.name) && (root as Mesh).isMesh) out.push(root as Mesh);
  for (const child of root.children) collectPickable(child, out);
}

/** The item a hit on a model (or its placeholder box) belongs to: an instance of an InstancedMesh, or the group the part sits in. */
function itemIdOf(hit: Intersection): string | undefined {
  const ids = hit.object.userData['itemIds'] as readonly string[] | undefined;
  if (ids) return ids[hit.instanceId ?? 0];
  for (let o: Object3D | null = hit.object; o; o = o.parent) {
    const id = o.userData['itemId'] as string | undefined;
    if (id) return id;
  }
  return undefined;
}

/** What a ray hit is, in the terms of a click (`ShellMesh` and `ItemsMesh` do the same on click): null for something that is not an entity. */
export function selectionOfHit(hit: Intersection, scene: Scene): Selection | null {
  const owners = hit.object.userData['owners'] as MeshData['owners'] | undefined;
  if (owners) {
    const owner = hit.faceIndex == null ? undefined : ownerAt(owners, hit.faceIndex);
    if (!owner) return null;
    const sel: Selection = { kind: owner.kind, entityId: owner.entityId, face: owner.face, ...(owner.zoneId !== undefined ? { zoneId: owner.zoneId } : {}) };
    return withHitContext(scene, sel, [hit.point.x, hit.point.z]);
  }
  const itemId = itemIdOf(hit);
  return itemId ? { kind: 'item', entityId: itemId } : null;
}

const same = (a: Selection | null, b: Selection | null): boolean =>
  a === b || (!!a && !!b && a.kind === b.kind && a.entityId === b.entityId && a.face === b.face && a.zoneId === b.zoneId && a.roomId === b.roomId);

interface HoverPickerProps {
  scene: Scene;
  models: ItemModels;
  /** The shell meshes a highlight can be cut from. */
  meshes: readonly MeshData[];
  /** The current selection: it has its own (stronger) outline, so it gets no hover tint. */
  selection: Selection | null | undefined;
  onHover?: (selection: Selection | null) => void;
}

/**
 * Hover for desktop pointers (not touch): the entity under the pointer gets a light tint (`SelectionHighlight` / `SelectionBox`, lighter than
 * a selection), the cursor becomes a pointer, and `onHover` is told when it changes. It reuses the pick path of a click (the owners of the
 * shell meshes, the item ids of the models) with one ray per look-up, at most every `HOVER_INTERVAL_MS`; nothing is rebuilt and, as the
 * canvas draws on demand, a frame is asked for only when the hovered entity changes. A drag (any button down) clears it.
 */
export function HoverPicker({ scene, models, meshes, selection, onHover }: HoverPickerProps) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const three = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  const [hover, setHover] = useState<Selection | null>(null);
  const current = useRef<Selection | null>(null);
  const sceneRef = useRef(scene);
  const onHoverRef = useRef(onHover);
  useEffect(() => {
    sceneRef.current = scene;
    onHoverRef.current = onHover;
  });

  useEffect(() => {
    const el = gl.domElement;
    const raycaster = new Raycaster();
    const ndc = new Vector2();
    let last: PointerEvent | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastRun = -Infinity;
    const set = (next: Selection | null) => {
      if (same(current.current, next)) return;
      current.current = next;
      el.style.cursor = next ? 'pointer' : '';
      setHover(next);
      onHoverRef.current?.(next);
      invalidate();
    };
    const run = () => {
      timer = null;
      lastRun = performance.now();
      const e = last;
      if (!e) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const candidates: Mesh[] = [];
      const shell = three.getObjectByName('shell');
      if (shell) collectPickable(shell, candidates);
      const hit = raycaster.intersectObjects(candidates, false)[0];
      set(hit ? selectionOfHit(hit, sceneRef.current) : null);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (e.buttons !== 0) {
        last = null;
        set(null);
        return;
      }
      last = e;
      if (timer === null) timer = setTimeout(run, Math.max(0, HOVER_INTERVAL_MS - (performance.now() - lastRun)));
    };
    const leave = () => {
      last = null;
      set(null);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointerdown', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('pointerdown', leave);
      if (timer !== null) clearTimeout(timer);
      el.style.cursor = '';
      if (current.current) onHoverRef.current?.(null);
      current.current = null;
    };
  }, [gl, camera, three, invalidate]);

  if (!hover || same(hover, selection ?? null)) return null;
  if (hover.kind === 'item' && models.claimed.has(hover.entityId)) {
    const item = scene.items.find((i) => i.id === hover.entityId);
    return item ? <SelectionBox item={item} controller={models.controller} hover /> : null;
  }
  return (
    <>
      {meshes.map((m, i) => (
        <SelectionHighlight key={i} mesh={m} entityId={hover.entityId} zoneId={hover.zoneId} hover />
      ))}
    </>
  );
}
