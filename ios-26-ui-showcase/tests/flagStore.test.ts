import { describe, expect, it } from 'vitest';
import { NOT_IMPLEMENTED, SHOWCASE_DEFAULTS, createFlagStore } from '../src/runtime/flagStore';

const caps = { webgpu: true, 'html-in-canvas': true, 'timestamp-query': true };
describe('showcase flag store', () => {
  it('default profile is the shipped behaviour: only the pre-existing bind-group cache is on', () => {
    const s = createFlagStore({ capabilities: caps }).getSnapshot();
    expect(Object.entries(s.effective).filter(([, v]) => v).map(([k]) => k)).toEqual(['bindGroupCache']);
    expect(s.requested).toEqual(SHOWCASE_DEFAULTS);
  });
  it('requested vs effective: unimplemented flags are reported, never active', () => {
    const st = createFlagStore({ url: '+damageCulling,+dirtyTracking,+workerRenderer', capabilities: caps });
    const s = st.getSnapshot();
    expect(s.requested.damageCulling).toBe(true);
    expect(s.effective.damageCulling).toBe(false);
    expect(s.unavailable.damageCulling).toEqual({ kind: 'not-implemented', note: NOT_IMPLEMENTED.damageCulling });
    expect(s.effective.workerRenderer).toBe(false);
  });
  it('capability gaps are reported (gpuProfiling needs timestamp-query)', () => {
    const st = createFlagStore({ url: '+gpuProfiling', capabilities: { webgpu: true } });
    expect(st.getSnapshot().effective.gpuProfiling).toBe(false);
    expect(st.getSnapshot().unavailable.gpuProfiling).toEqual({ kind: 'capability', missing: ['timestamp-query'] });
    st.setCapabilities({ 'timestamp-query': true });
    expect(st.getSnapshot().effective.gpuProfiling).toBe(true);
  });
  it('can change and reset at runtime without a reload, and notifies subscribers', () => {
    const st = createFlagStore({ capabilities: caps });
    let n = 0; const off = st.subscribe(() => n++);
    st.set('-bindGroupCache'); expect(st.getSnapshot().effective.bindGroupCache).toBe(false);
    st.set('+bindGroupCache'); expect(st.getSnapshot().effective.bindGroupCache).toBe(true);
    st.legacy(); expect(Object.values(st.getSnapshot().effective).some(Boolean)).toBe(false);
    st.reset(); expect(st.getSnapshot().requested).toEqual(SHOWCASE_DEFAULTS);
    expect(n).toBe(4); off(); st.set('-bindGroupCache'); expect(n).toBe(4);
  });
  it('precedence: url overrides storage; unknown names are surfaced', () => {
    const st = createFlagStore({ stored: '-bindGroupCache,bogus', url: '+bindGroupCache', capabilities: caps });
    expect(st.getSnapshot().effective.bindGroupCache).toBe(true);
    expect(st.getSnapshot().unknown).toEqual(['bogus']);
  });
  it('snapshots are stable between changes (safe for useSyncExternalStore)', () => {
    const st = createFlagStore({ capabilities: caps });
    expect(st.getSnapshot()).toBe(st.getSnapshot());
  });
});
