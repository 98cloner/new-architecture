# Evidence report: performance claims and the Phase 4 validation gate

**Gate status: NOT PASSED. Phase 5 (component migration) was not started and no UI was migrated.**
Everything below describes what was actually run. Nothing is extrapolated to real GPUs, other browsers or devices.

Raw data: `docs/evidence/raw/` (`phase0-baseline.json`, `phase4-bindgroupcache-ab.json`, `runtime-toggle-check.json`).
Procedure: `docs/performance-runbook.md`. Repo commit at run time: `ac36af5` plus the uncommitted changes in this working tree.

## 1. Environment (the only tier tested)

| Item | Value |
|---|---|
| Browser | Chrome Headless Shell 159.0.8154.6 (same build as the lab's reference run) |
| WebGPU adapter | `SwiftShader Device (Subzero)`, a **software rasteriser on the CPU** (no real GPU) |
| Host | 2 vCPU Xeon 2.60 GHz VM, 2 GB RAM, Linux 6.1; other processes were idle during runs |
| Viewport / DPR | 430x932 CSS px, DPR 1 |
| Flags | `--enable-unsafe-webgpu --use-angle=swiftshader --use-webgpu-adapter=swiftshader --ignore-gpu-blocklist --enable-webgpu-developer-features` |

### Finding E1: the unmodified production renderer cannot start on this adapter
`GlassRenderer.create` requests `maxComputeInvocationsPerWorkgroup: 512` (the luma kernel, a 32x16 workgroup).
SwiftShader supports 256, so `requestDevice` fails and `GlassRoot` renders `<Fallback/>`. This **verifies the DOM fallback path
engages correctly** (screenshots in `docs/baseline/fallback-*.png`) but means the real renderer cannot be measured unmodified here.

**Measurement variant.** `bench/patches/luma-256.patch` (applied only to a scratch copy by `bench/build-variant.sh`) changes
*only* the luma kernel to 16x16 (same 256x16 px tile per group, same dispatch count, different float summation order).
All A/B numbers are from this variant of the **real `GlassRenderer`**. The production source is not modified. Luma values may differ from production in the last float bits.

## 2. Audit of the flag lab's claims (source: `src/data/reference.json`, `Findings.tsx`, `Docs.tsx`, `tests/bench/run.mjs`)

Method: read the raw JSON, recompute ratios, cross-check identical configurations across phases, trace each to code and scenario.

**Data-quality findings about the lab's evidence**
* `reference.json` holds **one aggregated row per configuration** (mean over 40 frames, 20 at DPR 3). It has no per-frame/per-run samples and no p95, although the harness collects `encodeP95`. Medians, p95 and spread **cannot be recomputed**.
* **One run per configuration, fixed before-then-after order, no repeats, no CI.**
* **Run-to-run noise is as large as most claimed deltas.** The identical flag set (`phase1`, five-shape scenario) is recorded as 0.150 ms encode in phase p1 ("after") and 0.108 ms in p3-3 ("before"): a 39% gap with no change. The `bindGroupCache` config shows 0.118 ms in p3-3 and 0.105 ms in p3-2 for the same setup.
* Software adapter, uncapped throughput FPS ("not capped by vsync", per `bench.ts`), headless, DPR 1 for the main table.
* The Findings text analyses a **different repository** (`nshelia/liquid-gpu@72749ff`), and says the damage-culling level "is not applied" in that repo's main renderer.
* The documented `?perf=` / `localStorage['liquid-gpu:perf']` flags (`perfFlags`, `applyFlagsFromEnvironment`) were **not consumed by the lab app** (only defined and displayed in Docs); the lab renderer used its own `SceneFlags` from UI state. The lab defaults enable unverified optimisations and `all` also enables experimental flags.

**Claim table**

| # | Claim (lab) | Raw data check | Production (`GlassRenderer`) status |
|---|---|---|---|
| C1 | Idle 8.2 -> 6557 fps (about 800x) | Arithmetic reproduces (6557/8.155 = 804). It is the throughput of an `await` loop that skips all work (0 draws), not a user-visible rate. | **Unverified / not applicable**: showcase has no frameSkip path; its scheduler already paints only canvases that requested a frame. |
| C2 | One moving glass: 24 -> 4 draws, 11 -> 1 pass, encode 0.317 -> 0.053 ms | Counters consistent in raw. Timing is single-run on a synthetic scene. | **Unverified**: no dirty/damage path in the showcase. Real frame is ~77 passes (see below), not 11. Not implemented, flag stays off. |
| C3 | Damage-culled output identical to full redraw (max channel diff 0) | 400,760 px = 430x932 at DPR 1; one comparison on the synthetic scene. | **Unverified**: validates a lab helper only. Production pixel equivalence could not be measured (E2). |
| C4 | Bind-group cache: 39 -> 0 bind groups/frame ("all" scenario) | Cumulative across phases (39 baseline, 24 after p1, 0 after cache). Timing effect is mixed: five 0.108 -> 0.118 ms (slower), all 0.198 -> 0.135 ms, inside the 39% noise seen above. | **Mechanism reproduced; user-visible benefit not demonstrated** (section 3). The showcase *already ships* this cache (`glass/gpuCache.ts`). |
| C5 | RenderBundles enc 0.18 -> 0.15 ms | Single run; five: 0.105 -> 0.067 ms but throughput 29.5 -> 30.0 fps. Lab itself calls the gain small. | **Unverified**, off, not implemented in showcase. |
| C6 | Worker/OffscreenCanvas protocol | Raw shows *slower* (five: encode 0.052 -> 0.142 ms, 30.4 -> 24.5 fps). | **Not possible** for HTML-in-Canvas capture (main-thread DOM). Off. |
| C7 | Adaptive capture at DPR 3: 6.49 -> 8.95 fps, upload 12.9 -> 10.6 ms, texture 23.8 -> 18.7 MB (-21.5%) | Single run, 20 frames. The memory delta is deterministic arithmetic of the capture policy; the time delta is not established. | **Unverified**: showcase has its own capture adaptation; lab policy not integrated. |
| C8 | DOM layout batching: forced layouts 26.3 -> 1; script 0.20 -> 0.068 ms | The forced-layout *count* is a plausible deterministic metric. Script times are at the ~0.1 ms timer-resolution floor (p95 0.3 -> 0.2). | **Unverified** on the showcase (synthetic DOM bench; renderer already memoizes layout reads). |
| C9 | GPU profile "~996 ms/frame, fragment-shader bound" | Passes sum correctly (139.5 + 52.2 + 804.3). On SwiftShader this is CPU rasterisation time. | **Not meaningful** for real GPUs. |

Scale check: the lab scene encodes 11 passes at 0.3-0.4 ms CPU. The real showcase encodes **66-91 render passes** at **12-47 ms renderer CPU per frame** (table 3a). The lab's absolute numbers do not transfer.

## 3. Reproduction on the real showcase renderer

### 3a. Phase 0 baseline (default flags, 5 runs, `phase0-baseline.json`)
Renderer frame CPU (FrameProfiler median, ms) per run: idle 12.0 (11.6-12.1), tabs 36.6 (36.3-37.4), scroll 42.2 (40.7-44.0), menu 46.7 (45.8-47.3), drag 41.4 (39.8-41.6). Run-to-run CV is about 1-3% for these. Passes/frame: 77 idle, 79 tabs, 66 scroll, 91 menu, 77 drag. Peak texture memory estimate 51-60 MB. Long tasks are large and noisy under software rasterisation (e.g. tabs 1.2-1.7 s total per scenario).
Observation (not acted on): the renderer produced about 30 frames/s during the "idle" Dashboard scenario (live metrics keep it drawing); whether those frames are redundant is an **unverified candidate** (docs/feature-flags.md, candidates).

### 3b. A/B: shipped default (`bind-group cache ON`) vs `?perf=-bindGroupCache`
5 measured runs per arm after one throw-away run, fresh browser per run, order alternating (`d n n d d n n d d n`), 3 s warm-up, scenarios idle/tabs/scroll/menu(appearance change)/drag. Pre-registered rule: "improves/regresses" needs |median change| >= 10%, bootstrap CI of median difference excluding 0, and non-overlapping run ranges (`bench/stats.mjs`). 0 errors. Flags verified in-page (`default: cache on`, `nocache: off`).

| Scenario | bind groups/frame ON -> OFF | renderer CPU median ms ON / OFF | renderer CPU p90 ms ON / OFF | raf p95 ms ON / OFF | passes/frame | peak tex MB |
|---|---|---|---|---|---|---|
| idle | 2.0 -> 87.0 | 12.3 / 12.4 | 14.6 / 14.3 | 16.8 / 16.8 | 77 / 77 | 51.4 / 51.4 |
| tabs | 22.2 -> 89.0 | 38.8 / 37.2 | 48.5 / 48.4 | 66.7 / 66.7 | 79.0 / 79.7 | 54.9 / 54.6 |
| scroll | 6.5 -> 76.2 | 43.6 / 43.7 | 49.4 / 49.6 | 50.1 / 50.1 | 66.3 / 66.0 | 54.9 / 54.6 |
| menu | 12.6 -> 94.1 | 47.1 / 47.5 | 55.7 / 56.9 | 66.7 / 66.7 | 90.6 / 90.3 | 58.2 / 59.5 |
| drag | 9.1 -> 85.0 | 42.3 / 41.5 | 49.4 / 46.8 | 66.7 / 66.6 | 76.8 / 76.8 | 58.2 / 59.5 |

**Result.**
* **Reproduced:** the cache removes about 4x-43x of `createBindGroup` calls per frame (ranges across runs do not overlap; ON 2.0 [2.0-2.0] vs OFF 87.0 [87.0-87.0] at idle). Draws, captures and buffer writes are identical.
* **Not demonstrated:** any change in renderer CPU time, frame pacing, long tasks or input-to-frame latency. All such comparisons are "no detectable difference" (|median change| <= 5% in every scenario for renderer CPU) or "inconclusive" (long tasks and input latency, where run-to-run variability is high). On this software-rasterised setup bind-group creation is not a measurable fraction of the 12-47 ms/frame.
* **Variability:** renderer CPU CV about 1-3%; long tasks vary up to 3x between runs (e.g. scroll 660-2049 ms), so they cannot support any claim in either direction.
* **Consequence:** the lab's bind-group-cache timing claims (C4) are **not supported as a speedup on the production renderer**; only the call-count reduction is. The cache stays ON because it is already shipped behaviour (removing it would be a change with no evidence of benefit).

### 3c. Runtime reversibility (`runtime-toggle-check.json`)
In one page session, no reload: cache ON 2.0 bind groups/frame -> `__perf.set('-bindGroupCache')` 87.0 -> `__perf.reset()` 3.0 (a short window including post-toggle re-population) and `effective.bindGroupCache === true` afterwards. Requesting `+damageCulling` yields `requested: true, effective: false, reason: not-implemented`. No page errors.

## 4. Not measured / unavailable (and why)

| Required metric | Status |
|---|---|
| GPU pass time | **Not available.** The renderer's `FrameProfiler` recorded `timedFrames: 0`: its timestamp readback (`mapAsync`) aborts here with "A valid external Instance reference no longer exists". Hypothesis that an un-retained `GPUAdapter` is the cause was **tested and rejected** (retaining it did not help); cause unresolved. SwiftShader GPU time would not represent real GPUs anyway. |
| Pixel equivalence on the canvas path | **Not available.** Playwright/CDP screenshots of the WebGPU canvas are blank, and in-page swap-chain readback hit the same `mapAsync` abort. The tolerance rule is defined in `bench/capture.mjs` (`--mode=equivalence`) but it could not run, so canvas-path pixel equivalence for any flag is **unverified**. Only the bind-group cache A/B ran, and it has no output-affecting mechanism, but this was not pixel-verified. |
| Canvas-path baseline screenshots | Not captured (same cause). Baseline visuals exist for the DOM fallback only (8 PNGs: 4 screens x light/dark). Tinted material, menus, sheets: **not captured**. |
| Real-GPU / DPR 2-3 / mobile / Safari / WebKit | **Not tested.** One tier only. |
| Dropped-frame/pacing fidelity | rAF deltas are quantised (16.7 / 50 / 66.7 ms multiples) by the software rasteriser; reported but not representative of 60/120 Hz devices. |
| Input-to-frame latency | Measured as pointer-move timestamp to next rAF callback start (not to presentation); high variability. |
| Texture memory | Estimated from `createTexture` descriptors (format bytes x size x mips); excludes driver padding. |
| Dev UI in Glass Lab | **Not implemented** (console API `window.__perf` only). |
| Independent sign-off | **None.** I authored both the harness and the analysis. The gate requires a different engineer to rerun/audit. |

## 5. Gate checklist (Phase 4 exit)

| Requirement | Result |
|---|---|
| Every claim reproduced or explicitly unverified | Done: C1-C9 each marked; none reproduced as a user-visible speedup on production |
| Correctness checks pass | **Incomplete**: fallback verified; canvas-path pixel/interaction equivalence not measurable here |
| Material regressions resolved | None observed in the one A/B run; scope was a single flag |
| >= 5 runs per configuration per target tier | Met for the single (software) tier; other tiers absent |
| Independent reviewer sign-off | **Missing** |

**Decision:** gate not passed; UI migration (Phase 5) is blocked. All optimisation flags except the pre-existing bind-group cache are off and mostly not implemented in the showcase.
