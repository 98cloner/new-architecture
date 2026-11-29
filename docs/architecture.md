# Architecture overview (as built, not as planned)

```
packages/perf-core/            shared, framework-neutral: flag registry + parser + capability resolution,
                               plus helpers moved from the lab (dirty, damage, layout-batcher, size-hub, bind-group-cache,
                               adaptive-capture, webkit-guard, render-bundles, gpu-profiler, scroll-timeline). Consumed as TS source.
ios-26-ui-showcase/            product: Liquid Glass renderer + iOS components + DOM fallback
  src/glass/                   GlassRenderer (WebGPU + HTML-in-Canvas), scheduler (frame.ts), cacheDevice (gpuCache.ts), FrameProfiler (profile.ts)
  src/runtime/                 flagStore.ts (pure) + flags.ts (browser singleton, window.__perf)
  src/ios/, src/scenes/        tokens, primitives, Dashboard/Workflows/Applications/Glass Lab
  src/Fallback.tsx             parallel DOM rendering of the same screens
new-arch-implement-flag-system/ benchmark lab (synthetic SceneRenderer, scenarios, benchmark UI)
bench/                         harness for the REAL showcase renderer (run.mjs, capture.mjs, instrument.js, stats.mjs)
```
Rules enforced today: neither app imports the other's `src/`; the lab reads perf-core only (including `?raw` for its Docs tab).

## Render pipeline and lifecycle (showcase, unchanged by this work)
`GlassRoot` mounts a `<canvas layoutsubtree content="drawable">`. If `htmlInCanvasSupported()` is false it renders `unsupported` (`<Fallback/>`).
Otherwise `GlassRenderer.create` requests an adapter/device, wraps the device with `cacheDevice` (texture-view memo, layout memo, bind-group dedupe), builds pipelines and registers a `paint` listener. Frames run on `paint` events (HTML-in-Canvas) and `invalidate()` from the shared scheduler (`frame.ts`, which paints only canvases that asked). A device failure (`requestDevice` rejects, e.g. the 512-invocation limit) sets `failed` and renders the fallback; this was verified on SwiftShader.

## Flag runtime (Phase 3, partial)
`requestFlags` (defaults < localStorage `liquid-gpu:perf` < `?perf=`) -> `resolveFlags(requested, capabilities, notImplemented)` -> effective snapshot.
`App` passes only `{bindGroupCache}` as `GlassRoot perf` -> `GlassRenderer.setPerf` -> `DeviceCache.setBindGroupCache`. The renderer never reads React or store state. `gpuProfiling` sets the existing `window.__glassProfile` hook. Console API: `window.__perf.{set,reset,legacy,snapshot}`; `window.__perfFlags` is the live snapshot.

## Fallback
Unchanged. Flags never affect the DOM path (`Fallback.tsx` does not read them). Verified: with WebGPU device creation failing, the app renders the fallback (baseline screenshots).

## Known duplication/overlap still to resolve
* Lab `BindGroupCache` vs showcase `cacheDevice` (the showcase one is shipped and keyed by resource ids with 3-frame eviction); lab `GpuProfiler` vs showcase `FrameProfiler`. Not merged: the lab versions are not used by the showcase. Keep one canonical implementation before any adoption.
* `ios/tokens.ts` and `glass/palette.ts` remain two token files (see `ios-26-ui-showcase/DESIGN.md`).
