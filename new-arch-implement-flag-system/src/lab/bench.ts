/**
 * Benchmark runner. Same scene (≥ 20 glass shapes + layers), same scenario, different flag sets → Before/After per phase.
 *
 * Metrics:
 *  - throughput FPS  = frames / wall time of (step + frame + queue.onSubmittedWorkDone). It is NOT capped by vsync, so it
 *    shows headroom (a skipped frame costs ~µs). On a software adapter (SwiftShader) it also includes CPU rasterisation.
 *  - encodeMs        = CPU time inside frame(): dirty walk + uploads + encode + submit.
 *  - mainMs          = main-thread time per frame (differs from encodeMs only in worker mode).
 *  - draws / passes  = commands that actually reached the GPUCommandEncoder.
 */
import { createDriver } from './driver';
import { LEGACY_SCENE_FLAGS, type FrameMetrics, type SceneFlags } from './renderer';
import { classifyBottleneck, type BottleneckReport } from '../perf/gpu-profiler';
import { SCENARIOS, type Scenario } from './scenarios';
import type { SceneInit } from './model';

export interface RunConfig {
  id: string;
  label: string;
  flags: SceneFlags;
  worker: boolean;
}

export interface RunResult {
  config: RunConfig;
  scenario: Scenario['id'];
  frames: number;
  fps: number;
  encodeMs: number;
  encodeP95: number;
  mainMs: number;
  mainP95: number;
  uploadMs: number;
  gpuMs: number;
  layerDraws: number;
  glassDraws: number;
  passes: number;
  culled: number;
  skippedPct: number;
  bindGroupsCreated: number;
  messageBytes: number;
  textureMB: number;
}

export interface BenchOptions {
  frames: number;
  warmup: number;
  scene: SceneInit;
  onProgress?: (msg: string) => void;
}

export const DEFAULT_SCENE: SceneInit = { width: 430, height: 932, dpr: 2, glassCount: 24, layerCount: 6, present: true };

const p95 = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!;
};
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export async function runScenario(scenario: Scenario, config: RunConfig, opts: BenchOptions): Promise<RunResult> {
  const driver = await createDriver(null, opts.scene, config.flags, config.worker);
  try {
    const total = opts.frames + opts.warmup;
    const ms: FrameMetrics[] = [];
    const main: number[] = [];
    let bytes = 0;
    let t0 = 0;
    // Initial full frame (not measured): captures, first draw.
    await driver.frame();
    await driver.whenIdle();
    for (let i = 0; i < total; i++) {
      if (i === opts.warmup) {
        await driver.whenIdle();
        t0 = performance.now();
      }
      const ts = performance.now();
      scenario.step(driver.model, i);
      const stepMs = performance.now() - ts;
      const fr = await driver.frame();
      await driver.whenIdle();
      if (i >= opts.warmup) {
        ms.push(fr.metrics);
        main.push(fr.mainMs + stepMs);
        bytes += fr.messageBytes;
      }
    }
    const wall = performance.now() - t0;
    const n = ms.length || 1;
    return {
      config,
      scenario: scenario.id,
      frames: ms.length,
      fps: (ms.length / wall) * 1000,
      encodeMs: avg(ms.map((m) => m.cpuMs)),
      encodeP95: p95(ms.map((m) => m.cpuMs)),
      mainMs: avg(main),
      mainP95: p95(main),
      uploadMs: avg(ms.map((m) => m.uploadMs)),
      gpuMs: avg(ms.map((m) => m.gpuMs)),
      layerDraws: avg(ms.map((m) => m.layerDraws)),
      glassDraws: avg(ms.map((m) => m.glassDraws)),
      passes: avg(ms.map((m) => m.passes)),
      culled: avg(ms.map((m) => m.culled)),
      skippedPct: (ms.filter((m) => m.skipped).length / n) * 100,
      bindGroupsCreated: avg(ms.map((m) => m.bindGroupsCreated)),
      messageBytes: bytes / n,
      textureMB: driver.textureMemory / 1048576,
    };
  } finally {
    driver.destroy();
  }
}

// ------------------------------------------------------------------------------------------------ phases
const P1: Partial<SceneFlags> = { dirtyTracking: true, frameSkip: true, damageCulling: true };
const flags = (...patches: Partial<SceneFlags>[]): SceneFlags => Object.assign({}, LEGACY_SCENE_FLAGS, ...patches);

export const CONFIGS = {
  baseline: { id: 'baseline', label: 'خط پایه (رفتار قبلی)', flags: flags(), worker: false },
  phase1: { id: 'phase1', label: 'فاز ۱: Dirty + Frame-skip + Damage', flags: flags(P1), worker: false },
  bg: { id: 'bg', label: '+ کش BindGroup', flags: flags(P1, { bindGroupCache: true }), worker: false },
  bundles: { id: 'bundles', label: '+ RenderBundle', flags: flags(P1, { bindGroupCache: true, renderBundles: true }), worker: false },
  adaptive: { id: 'adaptive', label: '+ کپچر تطبیقی', flags: flags(P1, { bindGroupCache: true, adaptiveCapture: true }), worker: false },
  worker: { id: 'worker', label: '+ Worker/OffscreenCanvas', flags: flags(P1, { bindGroupCache: true }), worker: true },
  all: { id: 'all', label: 'همهٔ بهینه‌سازی‌ها (بدون Worker)', flags: flags(P1, { bindGroupCache: true, adaptiveCapture: true }), worker: false },
} satisfies Record<string, RunConfig>;

export interface PhaseSpec {
  id: string;
  title: string;
  before: RunConfig;
  after: RunConfig;
  scenarios: Scenario['id'][];
  note: string;
}

export const PHASES: PhaseSpec[] = [
  { id: 'p1', title: 'فاز ۱ — Dirty-Flag + Frame-skip واقعی', before: CONFIGS.baseline, after: CONFIGS.phase1, scenarios: ['idle', 'one', 'five', 'all'], note: 'معیار اصلی: draws/passes و زمان Encode' },
  { id: 'p3-3', title: '۳.۳ — کش BindGroup', before: CONFIGS.phase1, after: CONFIGS.bg, scenarios: ['five', 'all'], note: 'تعداد BindGroup ساخته‌شده در هر فریم' },
  { id: 'p3-2', title: '۳.۲ — GPURenderBundle (آزمایشی)', before: CONFIGS.bg, after: CONFIGS.bundles, scenarios: ['five', 'all'], note: 'با Quad چهارراسی سود کوچک است؛ پیش‌فرض خاموش' },
  { id: 'p3-5', title: '۳.۵ — رزولوشن تطبیقی کپچر', before: CONFIGS.bg, after: CONFIGS.adaptive, scenarios: ['recapture'], note: 'زمان آپلود و حافظهٔ تکسچر' },
  { id: 'p3-1', title: '۳.۱ — Worker + OffscreenCanvas (آزمایشی)', before: CONFIGS.bg, after: CONFIGS.worker, scenarios: ['five', 'all'], note: 'زمان Main-thread در هر فریم' },
];

export async function runPhase(phase: PhaseSpec, opts: BenchOptions): Promise<{ phase: PhaseSpec; rows: { scenario: Scenario; before: RunResult; after: RunResult }[] }> {
  const rows = [];
  for (const sid of phase.scenarios) {
    const scenario = SCENARIOS.find((s) => s.id === sid)!;
    opts.onProgress?.(`${phase.title} · ${scenario.label} · قبل`);
    const before = await runScenario(scenario, phase.before, opts);
    opts.onProgress?.(`${phase.title} · ${scenario.label} · بعد`);
    const after = await runScenario(scenario, phase.after, opts);
    rows.push({ scenario, before, after });
  }
  return { phase, rows };
}

/**
 * Correctness guard for damage culling: after the same animation, the optimised renderer must present (nearly) the
 * same pixels as the legacy full-redraw renderer.
 */
export async function runEquivalence(opts: BenchOptions): Promise<{ maxChannelDiff: number; differingPct: number; pixels: number }> {
  const scenario = SCENARIOS.find((s) => s.id === 'five')!;
  const shots: Uint8ClampedArray[] = [];
  for (const cfg of [CONFIGS.baseline, CONFIGS.phase1]) {
    const d = await createDriver(null, { ...opts.scene }, cfg.flags, false);
    await d.frame();
    for (let i = 0; i < 40; i++) {
      scenario.step(d.model, i);
      await d.frame();
    }
    await d.whenIdle();
    shots.push(await d.snapshot());
    d.destroy();
  }
  const [a, b] = shots as [Uint8ClampedArray, Uint8ClampedArray];
  let max = 0;
  let diff = 0;
  for (let i = 0; i < a.length; i += 4) {
    let m = 0;
    for (let c = 0; c < 4; c++) m = Math.max(m, Math.abs(a[i + c]! - b[i + c]!));
    if (m > 2) diff++;
    max = Math.max(max, m);
  }
  return { maxChannelDiff: max, differingPct: (diff / (a.length / 4)) * 100, pixels: a.length / 4 };
}

// ------------------------------------------------------------------------------------------------ Phase 3.8 profiling
export interface ProfileReport extends BottleneckReport {
  passMs: Record<string, number>;
  gpuTimestamps: boolean;
}

/**
 * Where does a frame go? CPU encode (frame() minus upload), texture upload (capture), GPU pass time (timestamp
 * queries). Runs the *baseline* flags on an all-moving scene plus a re-capture scene (upload cost).
 */
export async function runProfile(opts: BenchOptions, config: RunConfig = CONFIGS.baseline): Promise<ProfileReport> {
  const withTs: RunConfig = { ...config, flags: { ...config.flags, gpuProfiling: true } };
  const all = SCENARIOS.find((s) => s.id === 'all')!;
  const rec = SCENARIOS.find((s) => s.id === 'recapture')!;
  const driver = await createDriver(null, opts.scene, withTs.flags, false);
  const sums: Record<string, { s: number; n: number }> = {};
  let encode = 0;
  let n = 0;
  try {
    await driver.frame();
    for (let i = 0; i < opts.frames + opts.warmup; i++) {
      all.step(driver.model, i);
      const fr = await driver.frame();
      await driver.whenIdle();
      if (i < opts.warmup) continue;
      n++;
      encode += fr.metrics.cpuMs - fr.metrics.uploadMs;
      for (const [k, v] of Object.entries(fr.metrics.passMs ?? {})) (sums[k] ??= { s: 0, n: 0 }, (sums[k].s += v), sums[k].n++);
    }
    let upload = 0;
    let un = 0;
    for (let i = 0; i < Math.max(10, opts.frames / 2); i++) {
      rec.step(driver.model, i);
      const fr = await driver.frame();
      await driver.whenIdle();
      upload += fr.metrics.uploadMs;
      un++;
    }
    const passMs: Record<string, number> = {};
    for (const [k, v] of Object.entries(sums)) passMs[k] = v.s / Math.max(1, v.n);
    const gpuMs = Object.values(passMs).reduce((a, b) => a + b, 0);
    return { ...classifyBottleneck(encode / Math.max(1, n), upload / Math.max(1, un), gpuMs), passMs, gpuTimestamps: Object.keys(passMs).length > 0 };
  } finally {
    driver.destroy();
  }
}
