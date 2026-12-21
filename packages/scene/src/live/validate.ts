import type { Scene } from '../schema';
import { ROLES_BY_KIND } from './schema';
import type { BindingKind, Bindings, LiveState } from './schema';

export interface LiveIssue {
  code: 'unknown-id' | 'role-mismatch' | 'duplicate' | 'bad-target';
  path: string;
  message: string;
}

/** Ids of the scene, per binding kind. */
function idsOf(scene: Scene): Record<BindingKind, ReadonlySet<string>> {
  return {
    light: new Set(scene.lights.map((l) => l.id)),
    opening: new Set(scene.openings.map((o) => o.id)),
    room: new Set(scene.rooms.map((r) => r.id)),
    item: new Set(scene.items.map((i) => i.id)),
    electrical: new Set(scene.electrical.map((e) => e.id)),
  };
}

const zoneIds = (scene: Scene, roomId: string): ReadonlySet<string> => new Set(scene.rooms.find((r) => r.id === roomId)?.floorZones?.map((z) => z.id));

/**
 * Checks a bindings file against a scene: targets that do not exist, roles that do not fit the kind of target
 * (`temperature` on a light), and duplicates (the same source feeding the same role of the same target twice, or two
 * sources feeding one role of one target: the last would silently win).
 */
export function validateBindings(scene: Scene, bindings: Bindings): LiveIssue[] {
  const ids = idsOf(scene);
  const issues: LiveIssue[] = [];
  const bySlot = new Map<string, number>();
  bindings.links.forEach((link, i) => {
    const path = `links[${i}]`;
    const { kind, id, zone } = link.target;
    if (!ids[kind].has(id)) issues.push({ code: 'unknown-id', path: `${path}.target.id`, message: `no ${kind} "${id}" in the scene` });
    if (zone !== undefined) {
      if (kind !== 'room') issues.push({ code: 'bad-target', path: `${path}.target.zone`, message: `a zone only applies to a room target, not a ${kind}` });
      else if (ids.room.has(id) && !zoneIds(scene, id).has(zone)) issues.push({ code: 'unknown-id', path: `${path}.target.zone`, message: `room "${id}" has no floor zone "${zone}"` });
    }
    if (!ROLES_BY_KIND[kind].includes(link.role)) issues.push({ code: 'role-mismatch', path: `${path}.role`, message: `role "${link.role}" does not apply to a ${kind} (use ${ROLES_BY_KIND[kind].join(', ')})` });
    const slot = `${kind}\0${id}\0${zone ?? ''}\0${link.role}`;
    const first = bySlot.get(slot);
    if (first !== undefined) issues.push({ code: 'duplicate', path, message: `${kind} "${id}"${zone ? ` zone "${zone}"` : ''} already has a "${link.role}" link (links[${first}])` });
    else bySlot.set(slot, i);
  });
  return issues;
}

/** Ids in a live state that the scene does not have (they are ignored when drawing, reported here). */
export function validateLiveState(scene: Scene, live: LiveState): LiveIssue[] {
  const ids = idsOf(scene);
  const issues: LiveIssue[] = [];
  const sections: [keyof LiveState, BindingKind][] = [
    ['lights', 'light'],
    ['openings', 'opening'],
    ['rooms', 'room'],
    ['items', 'item'],
    ['electrical', 'electrical'],
  ];
  for (const [section, kind] of sections) {
    for (const id of Object.keys(live[section] ?? {})) {
      if (!ids[kind].has(id)) issues.push({ code: 'unknown-id', path: `${section}.${id}`, message: `no ${kind} "${id}" in the scene` });
    }
  }
  for (const [roomId, room] of Object.entries(live.rooms ?? {})) {
    if (!ids.room.has(roomId)) continue;
    for (const zone of Object.keys(room.zones ?? {})) {
      if (!zoneIds(scene, roomId).has(zone)) issues.push({ code: 'unknown-id', path: `rooms.${roomId}.zones.${zone}`, message: `room "${roomId}" has no floor zone "${zone}"` });
    }
  }
  return issues;
}
