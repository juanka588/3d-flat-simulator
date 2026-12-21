# Live state (`@flat/scene/live`)

Runtime device state drawn on top of the design scene. It is **not** part of the Scene file (`version: 1` is unchanged) and
it is not a command channel. Pure types, zod schemas and functions: no renderer, no I/O, nothing about where states come from.

## Pieces

| Export | What |
|---|---|
| `LiveState` | State keyed by **scene ids**: `lights`, `openings`, `rooms` (with per-floor-zone `zones`), `items`, `electrical`. Everything optional. |
| `Bindings` | The consumer-owned link file: opaque external ids to scene ids, by role. |
| `validateBindings(scene, bindings)` | Unknown targets, unknown floor zones, role/kind mismatches, duplicates. Returns `LiveIssue[]`. |
| `validateLiveState(scene, live)` | Ids (and zones) the scene does not have. They are ignored when drawing; this reports them. |
| `applyLiveState(scene, live)` | `{ scene, overlay }`: a derived Scene where bound lights take `on`, `kelvin` and lumens x `brightness` (every other part shared; the same object when no light changes), and the overlay for rooms, items, openings and electrical points. |
| `liveLampOverrides(scene, live)` | The same light values as `LightingView.lamps` overrides, for a renderer that wants to keep the Scene object. |

## Drawing it

```tsx
import { FlatCanvas } from '@flat/viewer';
import type { LiveState } from '@flat/scene/live';

const live: LiveState = {
  lights: { 'l-sejour': { on: true, brightness: 0.4, kelvin: 2700 } },
  rooms: { sejour: { temperature: 21.5, humidity: 48, zones: { cuisine: { temperature: 24 } } } },
  items: { 'tv-sejour': { active: true, badge: 'TV on', tone: 'info' } },
  openings: { 'door-entry': { open: false } },
};
<FlatCanvas scene={scene} view={view} liveState={live} highlight={['tv-sejour']} onSelect={...} />;
```

- Lights go through the viewer's normal photometry as lamp overrides. The Scene object is not replaced, so a light, room or item
  state change rebuilds no wall/shell geometry and reloads no model (`shellBuildCount()` from `@flat/viewer` stays put; see
  `e2e/live.e2e.ts`).
- Rooms: heat tint on the floor (blue 16 C to red 28 C) and a label (temperature, humidity, occupancy, alerts). A `zones` entry
  tints just that floor zone, on top of the room's tint.
- Items: badge pill above the item, a green box while `active`, an orange box when listed in `highlight`.
- Openings: an open/closed label. The door leaf is part of the merged fittings mesh, so a swinging leaf is not drawn yet.
- `rgb` on a light is carried in the overlay but not drawn: the photometry works in kelvin.

## `bindings.json`

The consumer owns this file; ids in `source` mean nothing here. Example with made-up ids:

```json
{
  "version": 1,
  "sceneName": "Blanc Nature - Charme 3205",
  "links": [
    { "source": "light.example_ceiling", "target": { "kind": "light", "id": "l-sejour" }, "role": "switch" },
    { "source": "light.example_ceiling", "target": { "kind": "light", "id": "l-sejour" }, "role": "brightness" },
    { "source": "sensor.example_living_temperature", "target": { "kind": "room", "id": "sejour" }, "role": "temperature" },
    { "source": "sensor.example_kitchen_temperature", "target": { "kind": "room", "id": "sejour", "zone": "cuisine" }, "role": "temperature" },
    { "source": "media_player.example_tv", "target": { "kind": "item", "id": "tv-sejour" }, "role": "state" },
    { "source": "binary_sensor.example_door", "target": { "kind": "opening", "id": "door-entry" }, "role": "contact" }
  ]
}
```

Roles per target kind: light `switch | brightness | colour`; opening `contact`; room `temperature | humidity | occupancy | alert`
(optional `zone` = a floor zone id of that room); item `state | alert`; electrical `power | state`.

Demo: `/?live=demo` in the web app animates a fake state on the Charme fixture (`apps/web/src/live-demo/`).
