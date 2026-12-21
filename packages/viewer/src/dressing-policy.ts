import type { Item } from '@flat/scene';

/** The part of a controller state the policy reads. */
export interface ModelStateLike {
  status: string;
  source: string;
}

/**
 * The items that get their visual dressing (a mattress, duvet and pillows on a bed frame, `Item.dressing`).
 * The dressing stands in for what the shop does not sell with a frame, so it belongs on the REAL frame model (or its placeholder
 * box) only. A library lookalike is a whole bed that brings its own mattress and bedding (and a generator's bed does too, see
 * `bedDressingOf`): a second mattress on top of it overlapped the model and, being a different bed, never lined up with it.
 */
export function dressedItems<T extends Item>(items: readonly T[], stateOf: (id: string) => ModelStateLike | undefined): T[] {
  return items.filter((i) => {
    const s = stateOf(i.id);
    return !(s && s.status === 'ready' && s.source === 'lookalike');
  });
}
