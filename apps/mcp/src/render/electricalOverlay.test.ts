import { describe, expect, it } from 'vitest';
import { RENDER_SCRIPT } from './pageSession';

/** The marker outline of the electrical plates is for the user's tab only: the pictures the assistant sees must never carry it. */
describe('the render path keeps the electrical marker overlay off', () => {
  it('turns it off before it captures, with the other comfort switches', () => {
    expect(RENDER_SCRIPT).toMatch(/setComfort\(\{[^}]*showElectrical: false[^}]*\}\)/);
    expect(RENDER_SCRIPT.indexOf('showElectrical: false')).toBeLessThan(RENDER_SCRIPT.indexOf('f.capture()'));
    expect(RENDER_SCRIPT.indexOf('showElectrical: false')).toBeLessThan(RENDER_SCRIPT.indexOf('f.passes('));
  });

  it('never turns it on', () => {
    expect(RENDER_SCRIPT).not.toMatch(/showElectrical: true/);
  });
});
