/**
 * The single source of truth for performance flags: names, labels, groups, risk, capability requirements, and the
 * defaults of each consumer profile. Parsing, capability resolution and the flag catalog (docs/feature-flags.md) all
 * derive from this table; do not list flag names anywhere else.
 *
 * Reconciles what used to be three contracts:
 *   - `PerfFlags`  (flag lab, src/perf/flags.ts)         -> the full key set below
 *   - `SceneFlags` (flag lab, src/lab/renderer.ts)       -> `SceneFlagKey` subset
 *   - the Worker checkbox (LiveLab.tsx)                  -> the `workerRenderer` flag
 */
export const FLAG_KEYS = [
  'dirtyTracking', 'frameSkip', 'damageCulling', 'layoutBatching', 'webkitThrottle', 'bindGroupCache',
  'renderBundles', 'adaptiveCapture', 'containment', 'scrollTimeline', 'workerRenderer', 'gpuProfiling',
] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];
export type PerfFlags = Record<FlagKey, boolean>;

/** Flags that the synthetic scene renderer of the flag lab understands (formerly `SceneFlags`). */
export const SCENE_FLAG_KEYS = ['dirtyTracking', 'frameSkip', 'damageCulling', 'bindGroupCache', 'renderBundles', 'adaptiveCapture', 'gpuProfiling'] as const satisfies readonly FlagKey[];
export type SceneFlagKey = (typeof SCENE_FLAG_KEYS)[number];
export type SceneFlags = Pick<PerfFlags, SceneFlagKey>;

export type FlagGroup = 'foundation' | 'resource' | 'platform' | 'experimental';
export type Risk = 'low' | 'medium' | 'high';
/** Browser/GPU capabilities a flag may need. Detected by the host app and passed to {@link resolveFlags}. */
export type Capability = 'webgpu' | 'html-in-canvas' | 'webkit' | 'scroll-timeline' | 'offscreen-canvas' | 'timestamp-query';
export type Capabilities = Partial<Record<Capability, boolean>>;

export interface FlagDef {
  key: FlagKey;
  label: string;
  group: FlagGroup;
  risk: Risk;
  requires: readonly Capability[];
  /** Default in the flag lab (its documented "safe validated ON, experimental OFF" policy). NOT evidence of benefit. */
  labDefault: boolean;
  summary: string;
}

export const FLAGS: readonly FlagDef[] = [
  { key: 'dirtyTracking', label: 'Dirty tracking', group: 'foundation', risk: 'medium', requires: [], labDefault: true, summary: 'Setters mark dirty bits; the frame walks only dirty objects.' },
  { key: 'frameSkip', label: 'Frame skip', group: 'foundation', risk: 'medium', requires: [], labDefault: true, summary: 'Return before encoding when nothing is dirty.' },
  { key: 'damageCulling', label: 'Damage culling', group: 'foundation', risk: 'high', requires: ['webgpu'], labDefault: true, summary: 'Retained scene texture + damage rect; items outside it are not encoded.' },
  { key: 'layoutBatching', label: 'Layout batching', group: 'resource', risk: 'low', requires: [], labDefault: true, summary: 'Shared ResizeObserver and read-then-write DOM batches.' },
  { key: 'bindGroupCache', label: 'Bind-group cache', group: 'resource', risk: 'medium', requires: ['webgpu'], labDefault: true, summary: 'Reuse GPUBindGroups keyed by resource identity.' },
  { key: 'adaptiveCapture', label: 'Adaptive capture', group: 'resource', risk: 'medium', requires: ['webgpu', 'html-in-canvas'], labDefault: true, summary: 'Capture resolution follows on-screen size (clamped).' },
  { key: 'containment', label: 'CSS containment', group: 'resource', risk: 'low', requires: [], labDefault: true, summary: '`contain: layout style` (+paint/size when safe) on layers.' },
  { key: 'webkitThrottle', label: 'WebKit throttle', group: 'platform', risk: 'medium', requires: ['webkit'], labDefault: true, summary: 'Throttle per-frame size writes of backdrop-filter glass on WebKit, after jank is confirmed.' },
  { key: 'scrollTimeline', label: 'Scroll timeline', group: 'platform', risk: 'low', requires: ['scroll-timeline'], labDefault: true, summary: 'CSS scroll-driven animation for purely visual scroll effects (native-scroll mode only).' },
  { key: 'renderBundles', label: 'Render bundles', group: 'experimental', risk: 'high', requires: ['webgpu'], labDefault: false, summary: 'Pre-recorded GPURenderBundles for stable layers.' },
  { key: 'workerRenderer', label: 'Worker renderer', group: 'experimental', risk: 'high', requires: ['webgpu', 'offscreen-canvas'], labDefault: false, summary: 'Device and encoder in a Worker with OffscreenCanvas.' },
  { key: 'gpuProfiling', label: 'GPU profiling', group: 'experimental', risk: 'low', requires: ['webgpu', 'timestamp-query'], labDefault: false, summary: 'Timestamp-query pass timing / profiler recording.' },
];

export const FLAG_BY_KEY: Readonly<Record<FlagKey, FlagDef>> = Object.fromEntries(FLAGS.map((f) => [f.key, f])) as Record<FlagKey, FlagDef>;
export const isFlagKey = (s: string): s is FlagKey => (FLAG_KEYS as readonly string[]).includes(s);

const make = (f: (d: FlagDef) => boolean): PerfFlags => Object.fromEntries(FLAGS.map((d) => [d.key, f(d)])) as PerfFlags;
/** The flag lab's documented defaults. */
export const LAB_DEFAULTS: Readonly<PerfFlags> = make((d) => d.labDefault);
/** Everything off: the behaviour before any optimisation. `legacy` in the flag syntax. */
export const LEGACY_FLAGS: Readonly<PerfFlags> = make(() => false);

// ------------------------------------------------------------------------------------------------ parsing
export interface ParseResult { flags: PerfFlags; unknown: string[] }

/**
 * Parse the comma list syntax on top of `base`:  `+name` / `-name` / `name` (= on), and the keywords
 * `legacy`|`none` (all off), `all` (every flag ON, including experimental), `default` (reset to `defaults`).
 * Tokens apply left to right, so later tokens win. Unknown names never throw and are returned in `unknown`.
 */
export function parseSpec(spec: string, base: PerfFlags, defaults: Readonly<PerfFlags> = LAB_DEFAULTS): ParseResult {
  const flags = { ...base }, unknown: string[] = [];
  for (const raw of spec.split(',')) {
    const t = raw.trim();
    if (!t) continue;
    if (t === 'legacy' || t === 'none') Object.assign(flags, LEGACY_FLAGS);
    else if (t === 'all') for (const k of FLAG_KEYS) flags[k] = true;
    else if (t === 'default') Object.assign(flags, defaults);
    else {
      const name = t.replace(/^[+-]/, '');
      if (isFlagKey(name)) flags[name] = !t.startsWith('-');
      else unknown.push(t);
    }
  }
  return { flags, unknown };
}

export interface RequestedFlags extends ParseResult {
  /** Which sources contributed, lowest precedence first. */
  sources: ('defaults' | 'storage' | 'url')[];
}

/**
 * Deterministic precedence, lowest to highest:  profile defaults  <  localStorage['liquid-gpu:perf']  <  `?perf=`.
 * Pure: pass the raw strings in (null/'' = absent), so it is unit-testable and safe outside a browser.
 */
export function requestFlags(input: { defaults: Readonly<PerfFlags>; stored?: string | null; url?: string | null }): RequestedFlags {
  let cur: PerfFlags = { ...input.defaults };
  const unknown: string[] = [], sources: RequestedFlags['sources'] = ['defaults'];
  for (const [name, spec] of [['storage', input.stored], ['url', input.url]] as const) {
    if (!spec) continue;
    const r = parseSpec(spec, cur, input.defaults);
    cur = r.flags; unknown.push(...r.unknown); sources.push(name);
  }
  return { flags: cur, unknown, sources };
}

export const STORAGE_KEY = 'liquid-gpu:perf';

/** Browser convenience wrapper around {@link requestFlags}; never throws (blocked storage = ignored). */
export function requestFlagsFromEnvironment(defaults: Readonly<PerfFlags>): RequestedFlags {
  let stored: string | null = null, url: string | null = null;
  try { stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null; } catch { /* storage blocked */ }
  try { url = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('perf') : null; } catch { /* no location */ }
  return requestFlags({ defaults, stored, url });
}

// ------------------------------------------------------------------------------------------------ capability resolution
/** Why a requested flag is not effective. `none` = effective (or not requested). */
export type Unavailable = { kind: 'capability'; missing: Capability[] } | { kind: 'not-implemented'; note: string };
export interface ResolvedFlags {
  requested: PerfFlags;
  effective: PerfFlags;
  /** Present only for flags that were requested ON but are not effective. */
  unavailable: Partial<Record<FlagKey, Unavailable>>;
}

/**
 * Requested vs effective state. A flag is effective only if it was requested AND every required capability is
 * present AND the host app implements it (`notImplemented` maps flag -> reason). Unsupported requests are reported
 * in `unavailable` rather than silently shown as active.
 */
export function resolveFlags(requested: PerfFlags, caps: Capabilities, notImplemented: Partial<Record<FlagKey, string>> = {}): ResolvedFlags {
  const effective = { ...LEGACY_FLAGS } as PerfFlags, unavailable: ResolvedFlags['unavailable'] = {};
  for (const d of FLAGS) {
    if (!requested[d.key]) continue;
    const note = notImplemented[d.key];
    if (note !== undefined) { unavailable[d.key] = { kind: 'not-implemented', note }; continue; }
    const missing = d.requires.filter((c) => !caps[c]);
    if (missing.length) unavailable[d.key] = { kind: 'capability', missing };
    else effective[d.key] = true;
  }
  return { requested, effective, unavailable };
}

/** Scene subset of a full flag set (what the lab's SceneRenderer consumes). */
export const toSceneFlags = (f: PerfFlags): SceneFlags => Object.fromEntries(SCENE_FLAG_KEYS.map((k) => [k, f[k]])) as SceneFlags;
