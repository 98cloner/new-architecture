/**
 * Performance-flag store for the showcase. Pure (no window/React access) so it is unit-tested; the browser singleton
 * lives in ./flags.ts. Reconciles requested vs effective state using the shared registry in @new-arch/perf-core.
 *
 * Policy (ADR 0002): the showcase default profile is its SHIPPED behaviour, and no optimisation is on by default
 * until it has passed the validation gate (docs/evidence-report.md). Today that means:
 *   bindGroupCache  ON   - the shipped renderer already deduplicates bind groups (glass/gpuCache.ts); the flag exists so
 *                          the cache can be switched OFF at runtime to A/B it. It is not a new optimisation.
 *   everything else OFF  - and most are "not implemented" by the showcase renderer (see NOT_IMPLEMENTED).
 */
import { LEGACY_FLAGS, parseSpec, requestFlags, resolveFlags, type Capabilities, type FlagKey, type PerfFlags, type ResolvedFlags } from '@new-arch/perf-core';

export const SHOWCASE_DEFAULTS: Readonly<PerfFlags> = { ...LEGACY_FLAGS, bindGroupCache: true };

/** Flags the showcase renderer has no mechanism for. Requesting them is reported, never silently "active". */
export const NOT_IMPLEMENTED: Readonly<Partial<Record<FlagKey, string>>> = {
  dirtyTracking: 'No dirty-bit path in GlassRenderer; repaints are driven by HTML-in-Canvas paint events and the per-canvas scheduler (glass/frame.ts).',
  frameSkip: 'The scheduler already only paints canvases that asked for a frame; no separate skip path was added or measured.',
  damageCulling: 'Glass-on-glass backdrops read the live composite; culling needs a retained composite per z boundary. Not implemented.',
  layoutBatching: 'GlassRenderer already memoizes layout reads per frame (openLayoutMemo/closeLayoutMemo). The lab batcher is not integrated.',
  webkitThrottle: 'Not integrated; needs a runtime jank probe on WebKit first.',
  renderBundles: 'Not implemented in GlassRenderer (experimental, unmeasured).',
  adaptiveCapture: 'The showcase has its own capture adaptation (stats.adapting); the lab policy is not integrated.',
  containment: 'Not integrated; `contain: size` collapses content-sized glass layers (lab finding).',
  scrollTimeline: 'ScrollView is JS-driven (touch-action: none); there is no native scroll for a ScrollTimeline to follow.',
  workerRenderer: 'HTML-in-Canvas capture (drawElementImageToTexture) requires the main thread and DOM; not possible for GlassRenderer.',
};

export interface FlagSnapshot extends ResolvedFlags {
  unknown: string[];
  capabilities: Capabilities;
  /** Raw requested spec sources, lowest precedence first. */
  sources: string[];
}
export interface FlagStoreInit { url?: string | null; stored?: string | null; capabilities?: Capabilities }

export function createFlagStore(init: FlagStoreInit = {}) {
  const first = requestFlags({ defaults: SHOWCASE_DEFAULTS, stored: init.stored, url: init.url });
  let requested = first.flags, unknown = first.unknown, sources: string[] = first.sources, caps: Capabilities = { ...init.capabilities };
  let snap: FlagSnapshot;
  const listeners = new Set<() => void>();
  const recompute = () => { snap = { ...resolveFlags(requested, caps, NOT_IMPLEMENTED), unknown, capabilities: { ...caps }, sources }; };
  const emit = () => { recompute(); listeners.forEach((l) => l()); };
  recompute();
  return {
    getSnapshot: () => snap,
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    /** Apply a spec (`+name,-name,legacy,default,all`) on top of the CURRENT requested state. No reload needed. */
    set(spec: string) { const r = parseSpec(spec, requested, SHOWCASE_DEFAULTS); requested = r.flags; unknown = r.unknown; emit(); },
    /** Restore the shipped default profile. */
    reset() { requested = { ...SHOWCASE_DEFAULTS }; unknown = []; emit(); },
    /** Everything off (regression escape hatch). In the showcase this also turns the bind-group cache off. */
    legacy() { requested = { ...LEGACY_FLAGS }; unknown = []; emit(); },
    setCapabilities(c: Capabilities) { caps = { ...caps, ...c }; emit(); },
  };
}
export type FlagStore = ReturnType<typeof createFlagStore>;
