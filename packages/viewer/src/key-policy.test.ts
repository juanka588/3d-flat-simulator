import { describe, expect, it } from 'vitest';
import { keyDecision } from './key-policy';
import type { KeyLike } from './key-policy';

const key = (key: string, code: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key, code, ctrlKey: false, metaKey: false, altKey: false, ...mods });
const orbit = { walking: false };

describe('keyDecision (the keys a focused <flat-viewer> keeps from the page)', () => {
  it('keeps the camera keys, whatever the layout', () => {
    for (const [k, c] of [['ArrowUp', 'ArrowUp'], ['ArrowLeft', 'ArrowLeft'], ['w', 'KeyW'], ['z', 'KeyW'], ['q', 'KeyA'], ['d', 'KeyD'], ['s', 'KeyS']] as const) {
      expect(keyDecision(key(k, c), orbit)).toEqual({ stop: true, blur: false });
    }
  });

  it('keeps plain letters, digits and the page shortcut keys (e, c, a, m, /) from the page', () => {
    for (const k of ['e', 'c', 'a', 'm', '/', '?', '1', ' ', 'E']) {
      expect(keyDecision(key(k, k === ' ' ? 'Space' : `Key${k.toUpperCase()}`), orbit).stop, k).toBe(true);
    }
  });

  it('Esc hands the focus back, except in the walk view where it leaves the walk first', () => {
    expect(keyDecision(key('Escape', 'Escape'), orbit)).toEqual({ stop: true, blur: true });
    expect(keyDecision(key('Escape', 'Escape'), { walking: true })).toEqual({ stop: true, blur: false });
  });

  it('leaves chords and non-printing keys to the page and the browser', () => {
    expect(keyDecision(key('c', 'KeyC', { metaKey: true }), orbit)).toEqual({ stop: false, blur: false });
    expect(keyDecision(key('k', 'KeyK', { ctrlKey: true }), orbit)).toEqual({ stop: false, blur: false });
    expect(keyDecision(key('l', 'KeyL', { altKey: true }), orbit)).toEqual({ stop: false, blur: false });
    expect(keyDecision(key('ArrowUp', 'ArrowUp', { ctrlKey: true }), orbit).stop).toBe(false);
    for (const [k, c] of [['Tab', 'Tab'], ['F5', 'F5'], ['Shift', 'ShiftLeft'], ['Enter', 'Enter'], ['PageDown', 'PageDown']] as const) {
      expect(keyDecision(key(k, c), orbit), k).toEqual({ stop: false, blur: false });
    }
  });
});
