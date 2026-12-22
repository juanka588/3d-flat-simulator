# Embedding the viewer

How another project (a Home Assistant panel, a Lovelace card, any web page) draws the flat. Two ways in:

- `@flat/viewer/element`: the `<flat-viewer>` custom element. No React knowledge needed; this page is about it.
- `@flat/viewer`: the `<FlatCanvas>` React component, for a React host (`packages/scene/src/live/README.md` shows the live-state props).

Nothing here is published to a registry yet: you install tarballs built from this repository (`docs/architecture/modules.md` section 8).

## 1. Install from tarballs

```sh
pnpm install --frozen-lockfile
pnpm pack:libs        # builds scene, assets and viewer, then writes .tmp/packs/flat-{scene,assets,viewer}-0.1.0.tgz
```

In the consumer (it must use Vite, or a bundler that handles `import x from 'file?url'`: the viewer imports three's Draco files that way):

```sh
npm i ./flat-scene-0.1.0.tgz ./flat-assets-0.1.0.tgz ./flat-viewer-0.1.0.tgz \
      react react-dom three @react-three/fiber @react-three/drei zustand
```

The peer ranges are react `^19.3.1`, three `^0.186.1`, @react-three/fiber `^9.8.2`, drei `^10.7.9`, zustand `^5.0.16`. React is an implementation detail of the
element: your own code never imports it. The siblings are exact-version dependencies that exist only as tarballs, so the consumer's `package.json` needs

```json
{ "overrides": { "@flat/scene": "file:./flat-scene-0.1.0.tgz", "@flat/assets": "file:./flat-assets-0.1.0.tgz" } }
```

`vite.config`: `optimizeDeps: { exclude: ['@flat/scene', '@flat/assets', '@flat/viewer'] }` and `resolve: { dedupe: ['three', 'react', 'react-dom', '@react-three/fiber', 'zustand'] }`.
`scripts/ci/consumer-smoke/` is a complete working consumer (`pnpm smoke:consumer` builds, packs, installs and drives it in headless Chromium).

## 2. Assets base

The CC0 / HD library (`models/`, `models-hd/`, `materials/`, `env/`) is not inside the packages. Serve a copy of `apps/web/public` at a URL folder and tell the element:

```html
<flat-viewer assets-base="/flat-assets/"></flat-viewer>
```

It is global to the page (it calls `configureViewer`), so the first element that sets it wins for all. Retailer (IKEA) models never ship in a package or a build: only if
you point `model-origin` at your own scene server on your LAN (`<flat-viewer model-origin="http://192.168.1.10:8787">`) are provider models fetched from there.
Without it the viewer falls back to the CC0 lookalikes and parametric shapes.

Your own models (the `personal` provider: `apps/server/local-assets/personal-models/<id>/`, made with Blender, see `docs/personal-models.md`) are provider models too: the same `model-origin`
serves them (`/api/assets/products/personal/<id>.glb`) and an item with `productRef: { provider: 'personal', sku: '<id>' }` and `mesh: { kind: 'provider' }` falls back to the
category stand-in without it. They are never in a package, a tarball or a build (`check-no-retailer` fails otherwise).

## 3. The element

```ts
import { defineFlatViewer } from '@flat/viewer/element';
defineFlatViewer();                       // idempotent; importing the module defines nothing. defineFlatViewer('my-tag') for another name.
const el = document.createElement('flat-viewer');   // typed through HTMLElementTagNameMap
el.scene = parsedScene;                   // or el.sceneUrl = '/charme.flat.json'
document.body.append(el);
```

The element fills its parent (`display:block; width:100%; height:100%; min-height:200px`): give the parent a height. It lives in a shadow root, so the page's CSS does not leak in.

| Property (attribute) | Type | Meaning |
|---|---|---|
| `scene` | `Scene \| null` | The flat. Validated with the Scene zod schema; invalid input shows an error state and fires `flat-error`. |
| `sceneUrl` (`scene-url`) | `string \| null` | Fetched and parsed. A network or parse failure shows a readable error and fires `flat-error`. The last of `scene` / `scene-url` set wins. |
| `view` (`view`) | `'orbit' \| 'top' \| 'walk'` | Default `orbit`. Same as `setView()`. |
| `liveState` | `LiveState \| null` | Runtime device state keyed by scene ids (section 5). Lights drive the lamps through the normal photometry; no geometry is rebuilt. |
| `highlight` | `string[]` | Scene ids outlined in orange. |
| `selection` | `string \| null` | Scene id to select and outline. A click in the viewer changes it too. Floor zones: `zone:<room>/<zone>`. |
| `lighting` (`lighting`) | `'day' \| 'evening' \| 'night' \| 'auto' \| { date?, time?, lampsOn?, live? }` | `day`: noon, sun, lamps off. `evening`: 20:00 on the winter solstice, every lamp on, so windowless rooms are lit by their lamps. `night`: 23:00, no sun, every lamp on. `auto`: live, the real sun of the flat's location (`scene.site`, or `site`) at the time it is NOW in the site's time zone, looked at again at the start of every minute; the lamps are on once the sun has set. The object form takes `date` (`YYYY-MM-DD`), `time` (`HH:mm`; default 12:00, or 20:00 when `lampsOn`), `lampsOn` and `live: true` (follow the clock for whatever `date` / `time` leave out; `{ live: true, lampsOn: true }` is now with the lamps always on). The attribute is a name or JSON: `lighting='{"lampsOn":true}'`. Sun, shadows, sky and the light that comes through the windows all follow the date and time, as in the app. A lighting set after the first frame is applied at once. |
| `context` (`context-url`) | `SiteContext \| string \| null` | The neighbouring buildings of the site (the app's IGN BD TOPO context, `packages/scene/fixtures/charme-3205.context.json`): an object or its JSON text; `context-url` / `contextUrl` fetches it. They are drawn (ghosted) and cast their shade on the flat. Validated with the `SiteContext` schema; an invalid one fires `flat-error` (`source: 'context'`) and is ignored. Without it the flat is lit without neighbours. |
| `site` | `Site \| null` | Where the flat is (`{ latitude, longitude, northAngle?, timezone?, ... }`, the scene's `Site`, validated with its zod schema; an invalid one fires `flat-error` and is ignored). It replaces `scene.site` for the sun, the sky, the compass and `auto`. For a host that knows the location (Home Assistant's `latitude` / `longitude` / `time_zone`) and the scene does not carry the right one. The element itself knows nothing about Home Assistant. |
| `quality` (`quality`) | `'low' \| 'high' \| 'auto'` | Rendering profile (pixel ratio, shadow maps, light probes). `auto` decides from the device. Shared by every viewer on the page; changing it remounts the canvas. |
| `lampFixtures` (`lamp-fixtures`) | `'show' \| 'small' \| 'hidden'` | How the lamp fixture meshes are drawn. `show` (default): as the app draws them. In a close-up of a ceiling lamp the fixture (a bulb, a downlight disc or an area panel, up to the size of the lamp's panel) can fill the screen: `small` scales every fixture down (an area panel is capped to 20 cm on its longer side), `hidden` draws no fixture mesh at all. Only the meshes change, the light a lamp emits (and its shadows) is the same. Also the `lampFixtures` prop of `FlatCanvas`. |
| `assetsBase` (`assets-base`), `modelOrigin` (`model-origin`) | `string \| null` | Section 2. |

Events (all `CustomEvent`, `bubbles` and `composed`, so a listener on `document` or on a card around the element hears them):

| Event | `detail` |
|---|---|
| `flat-select` | `{ kind, id, roomId?, zoneId?, face? } \| null` (`null`: click on empty space). `kind`: `room`, `zone`, `wall`, `opening`, `item`, `ceiling`, `electrical`, `context`. A floor click is `room` (or `zone`, with `id` = `zone:<room>/<zone>`). A wall click carries the room on the clicked face in `roomId`. Picking is off in walk view. |
| `flat-hover` | `{ kind, id, roomId?, zoneId?, face? } \| null`: what is under the mouse (same shape as `flat-select`), `null` when it is nothing. At most about 30 times a second, only when the entity changes. Desktop mouse and pen only: never on touch, never in walk view. See Hover below. |
| `flat-ready` | `{ scene }`: a frame has been drawn with the requested lighting. Fired again after a new scene. |
| `flat-error` | `{ source: 'scene' \| 'context' \| 'render' \| 'webgl', message }`. |
| `flat-view` | `{ view }`: the view changed (also when walk view is left with Esc). |

Methods: `setView(view)` (back to that view's default framing), `flyTo(id): boolean` and `cameraState(): { mode, position, target } | null`.
`flyTo` takes a room, item, light, opening or wall id and moves the camera at once (no animation): orbit and top frame it (a room like the room overview preset; an item, light or opening that belongs to a room from INSIDE that room, on the side it faces (an item's front, the room side of an opening), about 28 degrees up, climbing steeper when the room is too small for that distance; a wall from the south-east at 45 degrees; in top view the plan is centred on it), walk stands in its room. It returns `false` for an unknown id. Moving the camera by hand
drops the framed pose, as in the app.

Hover: on a desktop pointer the pickable entity under the mouse (an item, an opening, a wall face, a room floor or floor zone: what a click would select; lights have no
pick geometry, so they are not hoverable) gets a light orange tint (the selection's colour at a lower opacity), the cursor becomes a pointer and `flat-hover` is sent. It
reuses the click's pick path with one ray per look-up, at most every 33 ms; the canvas draws on demand, so the picture is redrawn only when the hovered entity changes, and
no geometry is rebuilt. A pressed button (a drag) clears it. There is no hover on touch screens.

Keyboard (it must not fight the page's own shortcuts, Home Assistant has global single-key ones: `e`, `c`, `a`, `m`, `/`...):

- The element is focusable (`tabindex="0"`, set when missing), takes the focus on a pointer press and shows a ring (`:host(:focus)`) while it has it.
- It hears keys only while it has the focus: it listens on itself, not on the window. Unfocused, it neither handles nor swallows anything, and the page's shortcuts work.
- Focused, it handles the camera keys (arrows move, W/A/S/D or Z/Q/S/D look, by key position) and Esc, and it calls `stopPropagation()` on those AND on every plain printable key
  (letters, digits, `/`, `?`, space), on `keydown` and `keyup`, so the page's `document` / `window` listeners never see them. Chords (Ctrl / Cmd / Alt + key) and non-printing keys
  (Tab, F-keys, a bare Shift) are left alone.
- Esc leaves the walk view; anywhere else it gives the focus back to the page.
- Walk view keeps pointer lock for the mouse look; Esc during a lock is the browser's own and releases it.

The policy is `packages/viewer/src/key-policy.ts` (unit-tested); `e2e/element.e2e.ts` runs it against a page-level `keydown` listener.

Real location and time: the sun comes from `scene.site` (latitude, longitude, time zone, `northAngle`; or the `site` property) and the date and time of `lighting`, exactly as in the
app; `lighting="auto"` plus a `context` gives the live sun, the neighbours' shade and the sky of now. The flat is drawn in its time zone, whatever the browser's.

Known limitation: a page that opens straight into lamp-lit lighting draws black on some GL implementations (SwiftShader in CI; P13 report). The element therefore draws its first
frames by day and applies `evening` / `night` about 0.4 s later; `flat-ready` waits for that.

## 4. Typing

`@flat/viewer/element` ships `.d.ts`: `FlatViewerElement`, `HTMLElementTagNameMap['flat-viewer']`, the event types in `HTMLElementEventMap`, and `FlatSelectDetail`, `FlatHoverDetail`,
`LightingSpec`, `LiveState`, `Site`, `SiteContext`. `Scene` and the other scene types come from `@flat/scene`.

## 5. Live state from Home Assistant (example with made-up ids)

The viewer knows nothing about Home Assistant. The consumer owns the mapping from its entity ids to scene ids (the `bindings.json` of `packages/scene/src/live/README.md`) and turns
states into a `LiveState` itself. This is `scripts/ci/consumer-smoke/src/ha-card.ts`, a card-shaped custom element without Lit that is built and driven by `pnpm smoke:consumer`
(open `ha-card.html` for the page):

```ts
const BINDINGS = {
  'light.example_ceiling': { light: 'l-sejour' },
  'sensor.example_living_temperature': { room: 'sejour' },
  'media_player.example_tv': { item: 'tv-sejour' },
  'binary_sensor.example_front_door': { opening: 'door-sejour-entree' },
} as const;

function liveStateFrom(hass: { states: Record<string, { state: string; attributes?: Record<string, unknown> } | undefined> }): LiveState {
  const live: LiveState = { lights: {}, rooms: {}, items: {}, openings: {} };
  for (const [entityId, target] of Object.entries(BINDINGS)) {
    const s = hass.states[entityId];
    if (!s) continue;
    if ('light' in target) live.lights![target.light] = { on: s.state === 'on', brightness: Number(s.attributes?.brightness ?? 255) / 255 };
    else if ('room' in target) live.rooms![target.room] = { temperature: Number(s.state) };
    else if ('item' in target) live.items![target.item] = { active: s.state === 'playing', badge: s.state === 'playing' ? 'TV on' : 'standby' };
    else live.openings![target.opening] = { open: s.state === 'on' };
  }
  return live;
}

class FlatHomeCard extends HTMLElement {
  set hass(hass) { this.viewer.liveState = liveStateFrom(hass); }   // Home Assistant calls this on every state change
  // connectedCallback: create <flat-viewer lighting="evening" assets-base="...">, set .scene, listen to 'flat-select' to open more-info
}
```

Notes: the lamps a `liveState` mentions follow their entity, the others follow `lighting` (so `evening` plus a switched-off light gives one dark room). Setting `liveState` on
every `hass` update is cheap: it rebuilds no walls, shell or models. Ids the scene does not have are ignored (`validateLiveState(scene, live)` lists them).
