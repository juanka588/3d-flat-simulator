import { Html } from '@react-three/drei';
import { useEffect, useMemo } from 'react';
import { BoxGeometry, DoubleSide, MeshBasicMaterial, Shape, ShapeGeometry, Vector2 } from 'three';
import { itemDims, polygonCentroid } from '@flat/scene';
import type { Scene } from '@flat/scene';
import type { LiveOverlay, LiveZone } from '@flat/scene/live';
import { openingLabel, roomLabelLines, temperatureColor, TONE_COLORS } from './live-style';

/** Name of the live overlay group (the e2e specs look for it). */
export const LIVE_LAYER_NAME = 'live-layer';
/** Name of a room's heat-tint mesh; `userData.roomId` says which room. */
export const LIVE_ROOM_TINT_NAME = 'live-room-tint';
/** Height of the tint above the floor (m): over the floor, under any rug. */
const TINT_Y = 0.04;
const HIGHLIGHT_COLOR = '#ff9f1a';
const noop = () => undefined;

const LABEL_STYLE = { pointerEvents: 'none', userSelect: 'none' } as const;
// Inline styles: the library ships no stylesheet, so a host needs nothing but the component.
const FONT = '600 11px/1.25 system-ui, sans-serif';
const roomLabelStyle = (alert: boolean) => ({ font: FONT, padding: '3px 7px', borderRadius: 6, background: alert ? 'rgba(211,32,44,0.92)' : 'rgba(20,24,32,0.78)', color: '#fff', textAlign: 'center', whiteSpace: 'nowrap' }) as const;
const badgeStyle = (bg: string, fg: string) => ({ font: FONT, padding: '2px 8px', borderRadius: 999, background: bg, color: fg, whiteSpace: 'nowrap', boxShadow: '0 1px 4px rgba(0,0,0,0.35)' }) as const;
const openingStyle = (open: boolean) => ({ font: '600 10px/1.2 system-ui, sans-serif', padding: '1px 6px', borderRadius: 4, background: open ? 'rgba(224,161,0,0.95)' : 'rgba(60,70,85,0.8)', color: open ? '#1b1b1b' : '#fff', whiteSpace: 'nowrap' }) as const;

/**
 * State drawn on top of the design scene: heat tint and a label per room, badges on items, open/closed labels on openings,
 * highlight boxes for `highlight` ids that are items. Pure overlay: it never touches the shell, the models or the lighting, so
 * a state change redraws only these small meshes (geometry is cached per room polygon / item, only colours change).
 */
export function LiveLayer({ scene, overlay, highlight = [] }: { scene: Scene; overlay: LiveOverlay; highlight?: readonly string[] }) {
  return (
    <group name={LIVE_LAYER_NAME} userData={{ helper: true }}>
      {scene.rooms.map((room) => {
        const state = overlay.rooms[room.id];
        return state ? <RoomOverlay key={room.id} room={room} state={state} /> : null;
      })}
      {scene.items.map((item) => {
        const state = overlay.items[item.id];
        const lit = state?.active === true || highlight.includes(item.id);
        if (!state && !lit) return null;
        return <ItemOverlay key={item.id} item={item} badge={state?.badge} tone={state?.tone} active={state?.active === true} highlighted={highlight.includes(item.id)} />;
      })}
      {scene.openings.map((opening) => {
        const open = overlay.openings[opening.id];
        return open === undefined ? null : <OpeningMarker key={opening.id} scene={scene} openingId={opening.id} open={open} />;
      })}
    </group>
  );
}

type SceneRoom = Scene['rooms'][number];
type SceneItem = Scene['items'][number];

function RoomOverlay({ room, state }: { room: SceneRoom; state: NonNullable<LiveOverlay['rooms'][string]> }) {
  return (
    <group>
      <AreaOverlay roomId={room.id} polygon={room.polygon} state={state} labelDz={0.35} level={0} />
      {room.floorZones?.map((zone) => {
        const zoneState = state.zones?.[zone.id];
        return zoneState ? <AreaOverlay key={zone.id} roomId={room.id} zoneId={zone.id} polygon={zone.polygon} state={zoneState} labelDz={0} level={1} /> : null;
      })}
    </group>
  );
}

/** Heat tint over one polygon (a room, or a floor zone of it drawn above the room's own tint) and its label. */
function AreaOverlay({ roomId, zoneId, polygon, state, labelDz, level }: { roomId: string; zoneId?: string; polygon: SceneRoom['polygon']; state: LiveZone; labelDz: number; level: 0 | 1 }) {
  const geometry = useMemo(() => {
    const g = new ShapeGeometry(new Shape(polygon.map(([x, y]) => new Vector2(x, y))));
    g.rotateX(Math.PI / 2); // plan (x, y) -> world (x, z); the shape's +y becomes +z
    return g;
  }, [polygon]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const anchor = useMemo(() => polygonCentroid(polygon), [polygon]);
  const color = state.temperature !== undefined ? temperatureColor(state.temperature) : state.occupancy === true ? '#ffd24a' : undefined;
  // A zone sits above the room's tint and is more opaque, so it reads as its own area instead of a darker patch of the room.
  const material = useMemo(() => (color ? new MeshBasicMaterial({ color, transparent: true, opacity: level === 1 ? 0.8 : 0.55, depthWrite: false, toneMapped: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 - level, polygonOffsetUnits: -3 - level }) : null), [color, level]);
  useEffect(() => () => material?.dispose(), [material]);
  const lines = roomLabelLines(state);
  const alert = (state.alerts?.length ?? 0) > 0;
  return (
    <group>
      {material && <mesh name={LIVE_ROOM_TINT_NAME} userData={{ roomId, zoneId, helper: true }} geometry={geometry} material={material} position={[0, TINT_Y + level * 0.01, 0]} raycast={noop} renderOrder={4 + level} />}
      {lines.length > 0 && (
        <Html position={[anchor[0], 1.1 + level * 0.25, anchor[1] + labelDz]} center zIndexRange={[3, 2]} style={LABEL_STYLE}>
          <div className="live-room-label" style={roomLabelStyle(alert)} data-testid="live-room-label" data-room={roomId} data-zone={zoneId}>
            {lines.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </div>
        </Html>
      )}
    </group>
  );
}

function ItemOverlay({ item, badge, tone, active, highlighted }: { item: SceneItem; badge?: string; tone?: keyof typeof TONE_COLORS; active: boolean; highlighted: boolean }) {
  const dims = itemDims(item);
  const geometry = useMemo(() => {
    const g = new BoxGeometry(1, 1, 1);
    g.translate(0, 0.5, 0);
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useMemo(() => new MeshBasicMaterial({ color: highlighted ? HIGHLIGHT_COLOR : '#3fd17f', transparent: true, opacity: highlighted ? 0.35 : 0.18, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), [highlighted]);
  useEffect(() => () => material.dispose(), [material]);
  const colors = TONE_COLORS[tone ?? 'info'];
  const grow = 1.02;
  return (
    <group position={[item.position[0], item.elevation, item.position[1]]}>
      {(highlighted || active) && (
        <mesh name={highlighted ? 'live-highlight' : 'live-active'} userData={{ itemId: item.id, helper: true }} geometry={geometry} material={material} rotation={[0, (item.rotation * Math.PI) / 180, 0]} scale={[dims.w * grow, dims.h * grow, dims.d * grow]} raycast={noop} renderOrder={5} />
      )}
      {badge && (
        <Html position={[0, dims.h + 0.12, 0]} center zIndexRange={[4, 3]} style={LABEL_STYLE}>
          <div className="live-badge" data-testid="live-badge" data-item={item.id} style={badgeStyle(colors.bg, colors.fg)}>
            {badge}
          </div>
        </Html>
      )}
    </group>
  );
}

function OpeningMarker({ scene, openingId, open }: { scene: Scene; openingId: string; open: number }) {
  const at = useMemo(() => {
    const opening = scene.openings.find((o) => o.id === openingId);
    const wall = opening && scene.walls.find((w) => w.id === opening.wallId);
    if (!opening || !wall) return null;
    const dx = wall.end[0] - wall.start[0];
    const dz = wall.end[1] - wall.start[1];
    const len = Math.hypot(dx, dz) || 1;
    const y = (opening.sill ?? 0) + Math.min(opening.height, 2.1) / 2;
    return [wall.start[0] + (dx / len) * opening.offset, y, wall.start[1] + (dz / len) * opening.offset] as [number, number, number];
  }, [scene, openingId]);
  if (!at) return null;
  return (
    <Html position={at} center zIndexRange={[3, 2]} style={LABEL_STYLE}>
      <div className="live-opening" style={openingStyle(open > 0)} data-testid="live-opening" data-opening={openingId} data-open={open}>
        {openingLabel(open)}
      </div>
    </Html>
  );
}
