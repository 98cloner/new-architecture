import { describe, expect, it } from 'vitest';
import { DirtyFlag, DirtyTracker, rectDirtyBits } from '../src/perf/dirty';
import { DamageRegion, boundsIntersect, toScissor } from '../src/perf/damage';
import { captureScale, captureSize } from '../src/perf/adaptive-capture';
import { LayoutBatcher } from '../src/perf/layout-batcher';
import { JankProbe, detectWebKit } from '../src/perf/webkit-guard';
import { DEFAULT_FLAGS, parseFlagSpec } from '../src/perf/flags';
import { SceneModel } from '../src/lab/model';

describe('DirtyTracker', () => {
  it('starts dirty, drains once, stays clean', () => {
    let fired = 0;
    const t = new DirtyTracker({ onDirty: () => fired++ });
    const a = t.register();
    expect(t.anyDirty).toBe(true);
    expect(fired).toBe(1);
    const seen: number[] = [];
    t.drain((id) => seen.push(id));
    expect(seen).toEqual([a]);
    expect(t.anyDirty).toBe(false);
    t.drain(() => seen.push(-1));
    expect(seen).toEqual([a]);
  });
  it('ORs bits, counts redundant marks and fires onDirty once per clean→dirty edge', () => {
    let fired = 0;
    const t = new DirtyTracker({ onDirty: () => fired++ });
    const a = t.register(0);
    t.mark(a, DirtyFlag.TRANSFORM);
    t.mark(a, DirtyFlag.STYLE);
    t.mark(a, DirtyFlag.STYLE);
    expect(t.flagsOf(a)).toBe(DirtyFlag.TRANSFORM | DirtyFlag.STYLE);
    expect(t.stats.redundantMarks).toBe(1);
    expect(fired).toBe(1);
    t.drain(() => {});
    t.mark(a, DirtyFlag.SIZE);
    expect(fired).toBe(2);
  });
  it('visits only dirty objects: O(dirty), not O(all)', () => {
    const t = new DirtyTracker();
    const ids = Array.from({ length: 1000 }, () => t.register());
    t.clearAll();
    t.mark(ids[7]!, DirtyFlag.TRANSFORM);
    let visited = 0;
    t.drain(() => visited++);
    expect(visited).toBe(1);
  });
  it('unregistered handles are skipped and recycled', () => {
    const t = new DirtyTracker();
    const a = t.register();
    t.unregister(a);
    let n = 0;
    t.drain(() => n++);
    expect(n).toBe(0);
    expect(t.register()).toBe(a);
  });
  it('rectDirtyBits separates moves from resizes', () => {
    const r = { x: 0, y: 0, width: 10, height: 10 };
    expect(rectDirtyBits(r, { ...r, x: 3 })).toBe(DirtyFlag.TRANSFORM);
    expect(rectDirtyBits(r, { ...r, height: 12 })).toBe(DirtyFlag.SIZE);
    expect(rectDirtyBits(r, { ...r })).toBe(0);
  });
});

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

describe('damage', () => {
  it('unions bounds, intersects and builds a clamped scissor', () => {
    const d = new DamageRegion();
    expect(d.empty).toBe(true);
    d.add([10, 10, 20, 20]);
    d.add([15, 5, 40, 18]);
    expect(d.bounds).toEqual([10, 5, 40, 20]);
    expect(boundsIntersect([0, 0, 10, 10], [10, 0, 20, 10])).toBe(false);
    expect(boundsIntersect([0, 0, 11, 10], [10, 0, 20, 10])).toBe(true);
    expect(toScissor([-5, -5, 5, 5], 2, 100, 100, 0)).toEqual({ x: 0, y: 0, w: 10, h: 10 });
    expect(toScissor([200, 200, 300, 300], 1, 100, 100)).toBeNull();
  });
});

describe('adaptive capture', () => {
  it('never exceeds dpr, never goes below 1, honours the pixel budget', () => {
    expect(captureScale(100, 100, 3)).toBe(3);
    const big = captureScale(1000, 2000, 3, { maxPixels: 3_200_000, minScale: 1, hysteresis: 0.2, maxDimension: 8192 });
    expect(big).toBeLessThan(3);
    expect(big).toBeGreaterThanOrEqual(1);
    expect(captureScale(100, 100, 1)).toBe(1);
  });
  it('hysteresis keeps the previous scale for small changes', () => {
    const p = { maxPixels: 3_200_000, minScale: 1, hysteresis: 0.2, maxDimension: 8192 };
    expect(captureScale(430, 932, 3, p, 1.1)).toBeGreaterThan(0);
    const s = captureSize(430, 932, 3, p, 2.9);
    expect(s.scale).toBeCloseTo(2.9, 5);
  });
});

describe('LayoutBatcher (FastDOM)', () => {
  const mk = () => {
    const q: (() => void)[] = [];
    const b = new LayoutBatcher({ raf: (cb) => (q.push(cb), q.length), caf: () => {} });
    return { b, runFrame: () => q.splice(0).forEach((f) => f()) };
  };
  it('runs every read before every write, regardless of enqueue order', () => {
    const { b, runFrame } = mk();
    const log: string[] = [];
    b.write(() => log.push('w1'));
    b.read(() => log.push('r1'));
    b.write(() => log.push('w2'));
    b.read(() => log.push('r2'));
    runFrame();
    expect(log).toEqual(['r1', 'r2', 'w1', 'w2']);
  });
  it('a read scheduled inside a write is deferred to the next frame (no read-after-write)', () => {
    const { b, runFrame } = mk();
    const log: string[] = [];
    b.write(() => {
      log.push('w');
      b.read(() => log.push('r-late'));
    });
    runFrame();
    expect(log).toEqual(['w']);
    runFrame();
    expect(log).toEqual(['w', 'r-late']);
  });
  it('a write scheduled inside a read runs in the same frame', () => {
    const { b, runFrame } = mk();
    const log: string[] = [];
    b.read(() => b.write(() => log.push('w')));
    runFrame();
    expect(log).toEqual(['w']);
  });
});

describe('WebKit guard', () => {
  const css = { supports: () => true };
  it('detects Safari/iOS WebKit but not Blink', () => {
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    const chrome = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36';
    const crios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130 Mobile/15E148 Safari/604.1';
    expect(detectWebKit({ userAgent: safari }, css)).toMatchObject({ isWebKit: true, isIOS: true, affected: true });
    expect(detectWebKit({ userAgent: chrome }, css).isWebKit).toBe(false);
    expect(detectWebKit({ userAgent: crios }, css).isWebKit).toBe(true);
  });
  it('engages only for a resize storm with late frames, then releases', () => {
    const p = new JankProbe({ vsyncMs: 16, stormFrames: 4, lateFrames: 2, calmFrames: 5 });
    let t = 0;
    for (let i = 0; i < 20; i++) p.tick((t += 16), true); // storm but on-time frames → stay normal
    expect(p.mode).toBe('normal');
    for (let i = 0; i < 6; i++) p.tick((t += 40), true); // late frames during the storm
    expect(p.mode).toBe('throttled');
    expect([0, 1, 2, 3].filter((f) => p.allowSizeWrite(f))).toEqual([0, 2]);
    for (let i = 0; i < 6; i++) p.tick((t += 16), false);
    expect(p.mode).toBe('normal');
    expect(p.engagements).toBe(1);
  });
});

describe('flags', () => {
  it('parses +/-/legacy specs', () => {
    expect(parseFlagSpec('-dirtyTracking').dirtyTracking).toBe(false);
    expect(parseFlagSpec('+workerRenderer').workerRenderer).toBe(true);
    expect(parseFlagSpec('legacy').frameSkip).toBe(false);
    expect(parseFlagSpec('legacy,+frameSkip').frameSkip).toBe(true);
    expect(parseFlagSpec('nonsense')).toEqual(DEFAULT_FLAGS);
  });
});
