import { isCameraKey } from './camera-input';

/**
 * The keyboard policy of the embedded viewer (`<flat-viewer>`). A host page such as Home Assistant has global single-key shortcuts
 * (`e`, `c`, `a`, `m`, `/`...). The element therefore:
 *  - hears keys only while it has the focus (it is a focusable host; the camera keys are listened to on the host, not on the window),
 *    so while it has not the focus it neither handles nor swallows anything;
 *  - while it has the focus, keeps the keys it handles (camera keys, Esc) AND every plain printable key to itself
 *    (`stopPropagation`), so the page's document and window listeners never see them;
 *  - leaves chorded keys (Ctrl / Meta / Alt + key: copy, reload, the page's own chords) and non-printing keys (Tab, F5...) alone.
 * Esc leaves the walk view (handled by the walk rig); anywhere else it hands the focus back to the page.
 */
export interface KeyLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

export interface KeyDecision {
  /** Do not let the event reach the page (`stopPropagation`). */
  stop: boolean;
  /** Give the focus back (Esc, outside the walk view). */
  blur: boolean;
}

export function keyDecision(e: KeyLike, ctx: { walking: boolean }): KeyDecision {
  if (e.ctrlKey || e.metaKey || e.altKey) return { stop: false, blur: false };
  if (e.code === 'Escape' || e.key === 'Escape') return { stop: true, blur: !ctx.walking };
  if (isCameraKey(e.code)) return { stop: true, blur: false };
  // A printable key: `key` is the character itself (a letter, a digit, '/', '?', a space); named keys are longer.
  if (e.key.length === 1) return { stop: true, blur: false };
  return { stop: false, blur: false };
}
