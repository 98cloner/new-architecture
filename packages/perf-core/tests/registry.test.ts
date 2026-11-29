import { describe, expect, it } from 'vitest';
import {
  FLAGS, FLAG_KEYS, LAB_DEFAULTS, LEGACY_FLAGS, SCENE_FLAG_KEYS, parseSpec, requestFlags, resolveFlags, toSceneFlags,
} from '../src/registry';
import { DEFAULT_FLAGS, parseFlagSpec } from '../src/flags';

describe('registry shape', () => {
  it('has one definition per key, no duplicates, and every scene key is a flag', () => {
    expect(FLAGS.map((f) => f.key).sort()).toEqual([...FLAG_KEYS].sort());
    expect(new Set(FLAG_KEYS).size).toBe(FLAG_KEYS.length);
    for (const k of SCENE_FLAG_KEYS) expect(FLAG_KEYS).toContain(k);
  });
  it('lab defaults keep experimental flags OFF (documented lab policy)', () => {
    for (const f of FLAGS) if (f.group === 'experimental' && f.key !== 'gpuProfiling') expect(LAB_DEFAULTS[f.key]).toBe(false);
    expect(LAB_DEFAULTS.renderBundles).toBe(false);
    expect(LAB_DEFAULTS.workerRenderer).toBe(false);
    expect(LAB_DEFAULTS.gpuProfiling).toBe(false);
  });
  it('legacy is everything off', () => { expect(Object.values(LEGACY_FLAGS).every((v) => v === false)).toBe(true); });
});

describe('parseSpec', () => {
  it('handles +, -, bare names, keywords and left-to-right order', () => {
    expect(parseSpec('-dirtyTracking', LAB_DEFAULTS).flags.dirtyTracking).toBe(false);
    expect(parseSpec('+workerRenderer', LAB_DEFAULTS).flags.workerRenderer).toBe(true);
    expect(parseSpec('workerRenderer', LAB_DEFAULTS).flags.workerRenderer).toBe(true);
    expect(parseSpec('legacy,+frameSkip', LAB_DEFAULTS).flags).toEqual({ ...LEGACY_FLAGS, frameSkip: true });
    expect(parseSpec('+frameSkip,legacy', LAB_DEFAULTS).flags).toEqual(LEGACY_FLAGS);
    expect(parseSpec('legacy,default', LEGACY_FLAGS).flags).toEqual(LAB_DEFAULTS);
    expect(parseSpec(' -frameSkip , +frameSkip ', LAB_DEFAULTS).flags.frameSkip).toBe(true);
  });
  it('`all` turns every flag on, including experimental ones (documented; use resolveFlags to see what is effective)', () => {
    expect(Object.values(parseSpec('all', LEGACY_FLAGS).flags).every(Boolean)).toBe(true);
  });
  it('reports unknown names without throwing and without changing flags', () => {
    const r = parseSpec('nonsense,-bogus,+frameSkip', LEGACY_FLAGS);
    expect(r.unknown).toEqual(['nonsense', '-bogus']);
    expect(r.flags).toEqual({ ...LEGACY_FLAGS, frameSkip: true });
  });
  it('stays compatible with the flag lab original API', () => {
    expect(parseFlagSpec('nonsense')).toEqual(DEFAULT_FLAGS);
    expect(parseFlagSpec('legacy').frameSkip).toBe(false);
  });
});

describe('requestFlags precedence: defaults < storage < url', () => {
  it('url beats storage beats defaults', () => {
    const r = requestFlags({ defaults: LEGACY_FLAGS, stored: '+frameSkip,+dirtyTracking', url: '-frameSkip' });
    expect(r.flags.frameSkip).toBe(false);
    expect(r.flags.dirtyTracking).toBe(true);
    expect(r.sources).toEqual(['defaults', 'storage', 'url']);
  });
  it('url `legacy` clears storage choices; absent sources are not listed', () => {
    const r = requestFlags({ defaults: LAB_DEFAULTS, stored: '+renderBundles', url: 'legacy' });
    expect(r.flags).toEqual(LEGACY_FLAGS);
    expect(requestFlags({ defaults: LAB_DEFAULTS }).sources).toEqual(['defaults']);
  });
  it('collects unknown tokens from both sources', () => {
    expect(requestFlags({ defaults: LEGACY_FLAGS, stored: 'x', url: '-y' }).unknown).toEqual(['x', '-y']);
  });
  it('is deterministic', () => {
    const a = requestFlags({ defaults: LAB_DEFAULTS, stored: '-frameSkip', url: '+workerRenderer' });
    const b = requestFlags({ defaults: LAB_DEFAULTS, stored: '-frameSkip', url: '+workerRenderer' });
    expect(a).toEqual(b);
  });
});

describe('resolveFlags (requested vs effective)', () => {
  const all = { ...LEGACY_FLAGS, bindGroupCache: true, workerRenderer: true, scrollTimeline: true, gpuProfiling: true };
  it('drops flags whose capability is missing and says why', () => {
    const r = resolveFlags(all, { webgpu: true });
    expect(r.requested).toEqual(all);
    expect(r.effective.bindGroupCache).toBe(true);
    expect(r.effective.workerRenderer).toBe(false);
    expect(r.unavailable.workerRenderer).toEqual({ kind: 'capability', missing: ['offscreen-canvas'] });
    expect(r.unavailable.scrollTimeline).toEqual({ kind: 'capability', missing: ['scroll-timeline'] });
    expect(r.unavailable.gpuProfiling).toEqual({ kind: 'capability', missing: ['timestamp-query'] });
  });
  it('treats everything as unavailable without any capability, and legacy as always effective-off', () => {
    expect(resolveFlags(all, {}).effective.bindGroupCache).toBe(false);
    expect(resolveFlags(LEGACY_FLAGS, {}).unavailable).toEqual({});
  });
  it('reports host-not-implemented flags separately from capability gaps', () => {
    const r = resolveFlags({ ...LEGACY_FLAGS, damageCulling: true }, { webgpu: true }, { damageCulling: 'renderer has no damage path' });
    expect(r.effective.damageCulling).toBe(false);
    expect(r.unavailable.damageCulling).toEqual({ kind: 'not-implemented', note: 'renderer has no damage path' });
  });
  it('never marks an unrequested flag as unavailable', () => {
    expect(resolveFlags(LEGACY_FLAGS, {}, { damageCulling: 'x' }).unavailable).toEqual({});
  });
});

describe('toSceneFlags', () => {
  it('projects exactly the scene subset', () => {
    expect(Object.keys(toSceneFlags(LAB_DEFAULTS)).sort()).toEqual([...SCENE_FLAG_KEYS].sort());
  });
});
