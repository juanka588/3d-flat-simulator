import type { LiveState } from '@flat/scene/live';

/** Period of the demo's cycles (seconds). */
const CYCLE_S = 24;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const wave = (t: number, periodS: number, phase = 0) => 0.5 + 0.5 * Math.sin(((t + phase) / periodS) * 2 * Math.PI);

/**
 * Fake device states for the Charme fixture at time `t` (seconds): lamps switching and dimming, room temperatures cycling
 * through the heat colours, a badge on the TV and the washing machine, a door opening. Pure and deterministic, so a test can
 * ask for any instant. No external system is involved.
 */
export function demoState(t: number): LiveState {
  const dim = clamp01(wave(t, CYCLE_S / 2));
  const phase = Math.floor(t / 6) % 4;
  const tvOn = Math.floor(t / 8) % 2 === 0;
  const washing = Math.floor(t / 12) % 2 === 1;
  return {
    lights: {
      'l-sejour': { on: true, brightness: 0.15 + 0.85 * dim, kelvin: 2700 + Math.round(1300 * dim) },
      'l-cuisine': { on: phase !== 1 },
      'l-alcove': { on: phase >= 2, brightness: 0.6 },
      'l-ch1': { on: phase % 2 === 0, brightness: 0.8 },
      'l-ch2': { on: false },
      'l-entree': { on: true, brightness: 0.4 },
      'l-sdb': { on: phase === 3 },
      'l-wc': { on: false },
    },
    rooms: {
      sejour: { temperature: 17 + 10 * wave(t, CYCLE_S), humidity: 45 + Math.round(10 * wave(t, CYCLE_S, 6)), occupancy: tvOn,
        // the open-plan kitchen is its own area, tinted separately from the rest of the living room
        zones: { cuisine: { temperature: 19 + 8 * wave(t, CYCLE_S, 12), occupancy: washing } },
      },
      ch1: { temperature: 27 - 10 * wave(t, CYCLE_S, 3), humidity: 50 },
      ch2: { temperature: 20 + 2 * wave(t, CYCLE_S, 9) },
      sdb: { temperature: 21 + 6 * wave(t, CYCLE_S / 2), humidity: 60 + Math.round(30 * wave(t, CYCLE_S / 2)), alerts: washing ? ['Humidity high'] : [] },
    },
    items: {
      'tv-sejour': { active: tvOn, badge: tvOn ? 'TV on' : 'standby', tone: tvOn ? 'info' : 'ok' },
      'sdb-washing-machine-ll': { active: washing, badge: washing ? `${Math.max(1, 60 - Math.floor((t % 12) * 5))} min` : 'done', tone: washing ? 'warn' : 'ok' },
    },
    openings: { 'door-ch1': { open: wave(t, CYCLE_S) > 0.6 } },
  };
}
