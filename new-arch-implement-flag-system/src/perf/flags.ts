/**
 * Feature flags for every optimisation. Each one can be switched off to restore the previous behaviour
 * (regression escape hatch), at runtime or through the URL / localStorage:
 *
 *   ?perf=-dirtyTracking,+workerRenderer     (comma list, `+name` / `-name`, or `all` / `none` / `legacy`)
 *   localStorage['liquid-gpu:perf'] = same syntax
 *
 * Defaults: safe, validated optimisations ON; experimental ones (renderBundles, workerRenderer, gpuProfiling) OFF.
 */
export interface PerfFlags {
  /** Phase 1: setters mark dirty bits; the frame loop walks only dirty objects. */
  dirtyTracking: boolean;
  /** Phase 1: frame() returns before creating a command encoder when nothing is dirty. */
  frameSkip: boolean;
  /** Phase 1: retained scene texture + damage rectangle; items outside it never reach the GPUCommandEncoder. */
  damageCulling: boolean;
  /** Phase 2: one shared ResizeObserver, coalesced per rAF, FastDOM read/write batches. */
  layoutBatching: boolean;
  /** Phase 2: on WebKit, throttle per-frame box-size writes of backdrop-filter glass (every 2nd frame). */
  webkitThrottle: boolean;
  /** Phase 3.3: BindGroup / bind-group-layout cache keyed by resource ids. */
  bindGroupCache: boolean;
  /** Phase 3.2: pre-recorded GPURenderBundles for stable layers / glass groups. */
  renderBundles: boolean;
  /** Phase 3.5: capture texture resolution follows on-screen size (clamped). */
  adaptiveCapture: boolean;
  /** Phase 3.7: `contain: layout paint style` (+ size when explicit) on layers. */
  containment: boolean;
  /** Phase 3.6: CSS scroll-driven animations for purely visual scroll effects (native-scroll mode only). */
  scrollTimeline: boolean;
  /** Phase 3.1: WebGPU device + encoder in a Worker with OffscreenCanvas (experimental). */
  workerRenderer: boolean;
  /** Phase 3.8: timestamp-query GPU profiling. */
  gpuProfiling: boolean;
}

export const DEFAULT_FLAGS: Readonly<PerfFlags> = {
  dirtyTracking: true,
  frameSkip: true,
  damageCulling: true,
  layoutBatching: true,
  webkitThrottle: true,
  bindGroupCache: true,
  renderBundles: false,
  adaptiveCapture: true,
  containment: true,
  scrollTimeline: true,
  workerRenderer: false,
  gpuProfiling: false,
};

/** Everything off = the behaviour before these optimisations. */
export const LEGACY_FLAGS: Readonly<PerfFlags> = Object.fromEntries(
  (Object.keys(DEFAULT_FLAGS) as (keyof PerfFlags)[]).map((k) => [k, false]),
) as unknown as PerfFlags;

export const perfFlags: PerfFlags = { ...DEFAULT_FLAGS };

export function setPerfFlags(patch: Partial<PerfFlags>): PerfFlags {
  Object.assign(perfFlags, patch);
  return perfFlags;
}

export function resetPerfFlags(): PerfFlags {
  return Object.assign(perfFlags, DEFAULT_FLAGS);
}

/** Parse the `+name,-name,all,none,legacy` syntax on top of `base`. Unknown names are ignored. */
export function parseFlagSpec(spec: string, base: PerfFlags = DEFAULT_FLAGS): PerfFlags {
  const out = { ...base };
  const keys = Object.keys(DEFAULT_FLAGS) as (keyof PerfFlags)[];
  for (const raw of spec.split(',')) {
    const t = raw.trim();
    if (!t) continue;
    if (t === 'legacy' || t === 'none') Object.assign(out, LEGACY_FLAGS);
    else if (t === 'all') for (const k of keys) out[k] = true;
    else if (t === 'default') Object.assign(out, DEFAULT_FLAGS);
    else {
      const on = !t.startsWith('-');
      const name = t.replace(/^[+-]/, '') as keyof PerfFlags;
      if (keys.includes(name)) out[name] = on;
    }
  }
  return out;
}

/** Apply `?perf=` and localStorage overrides once at start-up. Safe outside the browser. */
export function applyFlagsFromEnvironment(): PerfFlags {
  try {
    let spec = '';
    if (typeof localStorage !== 'undefined') spec += localStorage.getItem('liquid-gpu:perf') ?? '';
    if (typeof location !== 'undefined') {
      const q = new URLSearchParams(location.search).get('perf');
      if (q) spec += (spec ? ',' : '') + q;
    }
    if (spec) Object.assign(perfFlags, parseFlagSpec(spec));
  } catch {
    /* storage blocked: keep defaults */
  }
  return perfFlags;
}
