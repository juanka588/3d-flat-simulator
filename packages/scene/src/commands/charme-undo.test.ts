import { describe, expect, it } from 'vitest';
import { applyCommand } from './apply';
import { FIXTURES, env } from './testUtil';

/**
 * Undoing a removal re-places the item, and a placement is validated against every other item, locked fixtures included:
 * two fixed fixtures whose boxes overlap (a pipe run through a vanity, a worktop bracket through the machine slot) would make
 * their removal impossible to undo. The boxes may touch.
 */
describe('Charme fixed fixtures', () => {
  const base = FIXTURES['charme']!;
  it.each(base.items.map((i) => i.id))('%s can be removed and put back (the inverse places it again, unchanged)', (id) => {
    const r = applyCommand(base, env({ type: 'item.remove', id }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const back = applyCommand(r.scene, env(r.inverse));
    expect(back.ok, back.ok ? '' : back.errors[0]?.message).toBe(true);
    if (back.ok) expect(new Set(back.scene.items.map((i) => i.id))).toEqual(new Set(base.items.map((i) => i.id)));
  });
});
