import { describe, expect, it } from 'vitest';
import { DirtyFlag } from '@new-arch/perf-core';
import { SceneModel } from '../src/lab/model';

describe('SceneModel setters', () => {
  const init = { width: 400, height: 800, dpr: 1, glassCount: 24, layerCount: 6 };
  it('a setter marks only its object, and only when the value changes', () => {
    const m = new SceneModel(init, true);
    m.tracker.clearAll();
    m.glass[3]!.cx = m.glass[3]!.cx; // same value
    expect(m.tracker.anyDirty).toBe(false);
    m.glass[3]!.cx += 5;
    expect(m.tracker.dirtyCount).toBe(1);
    const seen: number[] = [];
    m.tracker.drain((h) => seen.push(m.byHandle[h]!.index));
    expect(seen).toEqual([3]);
  });
  it('legacy mode does not mark', () => {
    const m = new SceneModel(init, false);
    m.tracker.clearAll();
    m.glass[0]!.cx += 5;
    expect(m.tracker.anyDirty).toBe(false);
  });
  it('packDirty ships only dirty records (worker protocol)', () => {
    const m = new SceneModel(init, true);
    m.tracker.clearAll();
    m.glass[1]!.cy += 2;
    const p = m.packDirty();
    expect(p.length).toBe(10);
    expect(m.packAll().length).toBe(10 * (24 + 6));
  });
  it('applyPacked on a replica reproduces the state and marks it dirty', () => {
    const a = new SceneModel(init, true);
    const b = new SceneModel(init, true);
    b.tracker.clearAll();
    a.tracker.clearAll();
    a.glass[2]!.cx = 123;
    b.applyPacked(a.packDirty());
    expect(b.glass[2]!.cx).toBe(123);
    expect(b.tracker.dirtyCount).toBe(1);
  });
});
