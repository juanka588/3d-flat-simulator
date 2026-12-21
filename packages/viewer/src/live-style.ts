import type { LiveRoom, LiveTone } from '@flat/scene/live';

/** Colours of an item badge per tone (text on a pill). */
export const TONE_COLORS: Record<LiveTone, { bg: string; fg: string }> = {
  ok: { bg: '#1f8a4c', fg: '#ffffff' },
  info: { bg: '#1559c9', fg: '#ffffff' },
  warn: { bg: '#e0a100', fg: '#1b1b1b' },
  alert: { bg: '#d3202c', fg: '#ffffff' },
};

/** Temperature range of the heat tint (degrees C): blue at or below COLD, red at or above HOT. */
export const COLD_C = 16;
export const HOT_C = 28;

/** Heat colour of a room temperature, `#rrggbb`: blue (cold) through pale green to red (hot). Clamped outside the range. */
export function temperatureColor(celsius: number): string {
  const t = Math.min(1, Math.max(0, (celsius - COLD_C) / (HOT_C - COLD_C)));
  const stops: [number, number, number][] = [
    [40, 110, 230],
    [90, 200, 160],
    [250, 210, 70],
    [225, 50, 45],
  ];
  const x = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = stops[i]!;
  const b = stops[i + 1]!;
  const hex = (k: 0 | 1 | 2) => Math.round(a[k] + (b[k] - a[k]) * f).toString(16).padStart(2, '0');
  return `#${hex(0)}${hex(1)}${hex(2)}`;
}

/** The text lines of a room label (temperature, humidity, occupancy, alerts); empty when there is nothing to say. */
export function roomLabelLines(room: LiveRoom): string[] {
  const out: string[] = [];
  const parts: string[] = [];
  if (room.temperature !== undefined) parts.push(`${room.temperature.toFixed(1)}\u00b0C`);
  if (room.humidity !== undefined) parts.push(`${Math.round(room.humidity)}%`);
  if (room.occupancy === true) parts.push('occupied');
  if (parts.length) out.push(parts.join(' \u00b7 '));
  for (const a of room.alerts ?? []) out.push(a);
  return out;
}

/** Text of an opening marker. */
export function openingLabel(open: number): string {
  return open <= 0 ? 'closed' : open >= 1 ? 'open' : `${Math.round(open * 100)}% open`;
}
