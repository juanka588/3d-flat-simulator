import { describe, expect, it } from 'vitest';
import type { Item } from '@flat/scene';
import { dressedItems } from './dressing-policy';

const item = (id: string) => ({ id }) as Item;

describe('dressedItems', () => {
  const states: Record<string, { status: string; source: string }> = {
    frame: { status: 'ready', source: 'provider' },
    loading: { status: 'loading', source: 'placeholder' },
    lookalike: { status: 'ready', source: 'lookalike' },
    parametric: { status: 'settled', source: 'parametric' },
  };
  it('keeps the dressing on a provider frame, a placeholder and an item without a model state', () => {
    const out = dressedItems(['frame', 'loading', 'parametric', 'none'].map(item), (id) => states[id]);
    expect(out.map((i) => i.id)).toEqual(['frame', 'loading', 'parametric', 'none']);
  });
  it('drops it from an item drawn from a library lookalike, which has its own mattress', () => {
    expect(dressedItems(['frame', 'lookalike'].map(item), (id) => states[id]).map((i) => i.id)).toEqual(['frame']);
  });
});
