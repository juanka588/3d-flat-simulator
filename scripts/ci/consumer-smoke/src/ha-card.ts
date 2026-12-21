// Example (docs/embedding.md): a card-shaped custom element that hosts <flat-viewer> and feeds it a LiveState built from a
// `hass.states`-like object. No Home Assistant code is imported: `Hass` below is the shape of the data a card is handed, and
// the mapping table (`BINDINGS`) is the consumer's own file, with made-up entity ids.
import charme from '@flat/scene/fixtures/charme-3205.flat.json';
import type { Scene } from '@flat/scene';
import type { LiveState } from '@flat/scene/live';
import { defineFlatViewer } from '@flat/viewer/element';
import type { FlatViewerElement } from '@flat/viewer/element';

interface EntityState {
  state: string;
  attributes?: Record<string, unknown>;
}
interface Hass {
  states: Record<string, EntityState | undefined>;
}

/** entity id -> what it drives in the flat (scene ids). Owned by the consumer, never by the viewer. */
const BINDINGS = {
  'light.example_ceiling': { light: 'l-sejour' },
  'light.example_kitchen': { light: 'l-cuisine' },
  'sensor.example_living_temperature': { room: 'sejour' },
  'media_player.example_tv': { item: 'tv-sejour' },
  'binary_sensor.example_front_door': { opening: 'door-sejour-entree' },
} as const;

/** Turns the states into the viewer's live state (a pure function: easy to test, no side effects). */
export function liveStateFrom(hass: Hass): LiveState {
  const live: Required<Pick<LiveState, 'lights' | 'rooms' | 'items' | 'openings'>> = { lights: {}, rooms: {}, items: {}, openings: {} };
  for (const [entityId, target] of Object.entries(BINDINGS)) {
    const s = hass.states[entityId];
    if (!s) continue;
    if ('light' in target) {
      const brightness = typeof s.attributes?.brightness === 'number' ? s.attributes.brightness / 255 : 1; // HA brightness is 0-255
      live.lights[target.light] = { on: s.state === 'on', brightness };
    } else if ('room' in target) {
      const temperature = Number(s.state);
      if (Number.isFinite(temperature)) live.rooms[target.room] = { temperature };
    } else if ('item' in target) {
      const on = s.state === 'playing' || s.state === 'on';
      live.items[target.item] = { active: on, badge: on ? 'TV on' : 'standby', tone: on ? 'info' : 'ok' };
    } else {
      live.openings[target.opening] = { open: s.state === 'on' }; // a contact sensor is "on" when open
    }
  }
  return live;
}

class FlatHomeCard extends HTMLElement {
  #viewer: FlatViewerElement | null = null;
  #last = '';

  /** Home Assistant sets `hass` on a card every time any state changes: only push to the viewer when the mapped result changed. */
  set hass(hass: Hass) {
    const live = liveStateFrom(hass);
    const key = JSON.stringify(live);
    if (key === this.#last) return;
    this.#last = key;
    if (this.#viewer) this.#viewer.liveState = live;
  }

  connectedCallback(): void {
    if (this.#viewer) return;
    defineFlatViewer();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>:host{display:block} .box{height:420px;border-radius:12px;overflow:hidden;background:#fff}</style><div class="box"><flat-viewer lighting="evening" assets-base="/"></flat-viewer></div>`;
    this.#viewer = root.querySelector('flat-viewer')!;
    this.#viewer.scene = charme as unknown as Scene;
    this.#viewer.addEventListener('flat-select', (e) => {
      // A real card would open the more-info dialog of the entity bound to the picked item here.
      this.dispatchEvent(new CustomEvent('flat-card-pick', { detail: e.detail, bubbles: true, composed: true }));
    });
    if (this.#last) this.#viewer.liveState = JSON.parse(this.#last) as LiveState;
  }
}
customElements.define('flat-home-card', FlatHomeCard);

declare global {
  interface Window {
    __card?: FlatHomeCard & { hass: Hass };
  }
}

// The mock: lights on, 21.5 C, TV playing; the first light switches off after a while, like a user pressing the wall switch.
const hass: Hass = {
  states: {
    'light.example_ceiling': { state: 'on', attributes: { brightness: 255 } },
    'light.example_kitchen': { state: 'on', attributes: { brightness: 128 } },
    'sensor.example_living_temperature': { state: '21.5' },
    'media_player.example_tv': { state: 'playing' },
    'binary_sensor.example_front_door': { state: 'off' },
  },
};
const card = document.getElementById('card') as FlatHomeCard & { hass: Hass };
card.hass = hass;
window.__card = card;
