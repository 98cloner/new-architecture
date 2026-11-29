# Rewrite plan: iOS 26 showcase components and design

**Status:** Proposed; this document does not implement the rewrite.

## Goal

Refactor `ios-26-ui-showcase/` into a coherent, reusable iOS 26 component system while using the reversible performance mechanisms explored in `new-arch-implement-flag-system/`. Preserve the showcase's visual identity and user flows, improve consistency between its WebGPU and DOM renderers, and make performance changes measurable and easy to roll back.

## Current state and constraints

- `ios-26-ui-showcase/src/App.tsx` composes the Dashboard, Workflows, Applications, and Glass Lab screens. `src/glass/` contains both the WebGPU renderer and a large set of controls and presentation components; `src/glass/index.ts` is its public barrel.
- `src/ios/tokens.ts` defines iOS surfaces, typography, radii, and safe-area values on top of `src/glass/palette.ts`. The design tokens and their comments should be reconciled into one documented source of truth.
- `src/Fallback.tsx` renders parallel DOM versions of the screens when WebGPU or HTML-in-Canvas is unavailable. The rewrite must keep that path functional and visually consistent.
- `new-arch-implement-flag-system/src/perf/` contains reusable candidates such as `dirty.ts`, `damage.ts`, `layout-batcher.ts`, `size-hub.ts`, `bind-group-cache.ts`, `adaptive-capture.ts`, `webkit-guard.ts`, `render-bundles.ts`, `gpu-profiler.ts`, and `flags.ts`.
- The flag lab currently has two overlapping flag contracts: the broader `PerfFlags` in `src/perf/flags.ts`, and the narrower `SceneFlags` in `src/lab/renderer.ts`; Worker mode is also toggled separately in `src/components/LiveLab.tsx`. Reconcile them before wiring flags into the showcase.
- `new-arch-implement-flag-system/src/lab/renderer.ts` is a benchmark scene renderer, not a drop-in replacement for the showcase's `src/glass/renderer.ts`. Use its measurements and reusable helpers, but integrate into the showcase renderer deliberately.
- The showcase already has a frame scheduler, GPU cache/pool, and `FrameProfiler` (`src/glass/frame.ts`, `gpuCache.ts`, and `profile.ts`). Audit these against the flag lab's equivalents before adding or replacing anything; avoid parallel implementations with different invalidation and cleanup rules.
- Both apps are currently standalone Vite projects. There is no root workspace or shared package yet; both package manifests also use the same generic package name.

## Guiding decisions

1. **Keep product UI separate from the benchmark UI.** Preserve the iOS showcase's design. Borrow the flag lab's runtime controls and engineering patterns, not its benchmark screen styling or copy.
2. **Do not import source directly from a sibling app.** The preferred shared-code destination is a small root workspace package such as `packages/perf-core/`. Keep benchmark-only scenes and renderers in the flag-lab app; keep iOS components and the production Liquid Glass renderer in the showcase.
3. **One component contract, two rendering paths.** Components should own their semantics, state, and accessible behavior. WebGPU-specific material/rendering and DOM fallback styling should be adapters behind that shared contract, rather than two independently evolving versions of each screen.
4. **Flags must be reversible and capability-aware.** Preserve a baseline path, report when a requested feature is unsupported, and keep high-risk experiments off by default until measured on the real showcase renderer.
5. **Optimize from measurements, not assumptions.** Establish the baseline first; do not set performance targets based only on the benchmark renderer or uncapped FPS.
6. **Treat performance claims as hypotheses until independently reproduced.** Research reports, benchmark summaries, and engineering notes are not evidence by themselves. Audit the raw data and methodology, re-run the claims on the real showcase renderer, and pass a blocking correctness/performance review before any UI component is migrated to or merged with the new architecture.
7. **The flag lab is a starting point, not the solution space.** Continuously look for effective solutions it does not cover; incorporate them when they are measurable, correct, supportable, and improve real user experience.
8. **Optimize for maintainable smoothness.** High performance must coexist with readable, modular, documented code. Prefer measured, explainable improvements over opaque micro-optimizations or unnecessary abstraction.

## Ongoing optimization discovery

During every phase and component slice, profile the real showcase and look for bottlenecks that the current `new-arch-implement-flag-system` flags or benchmark do not cover. Consider, where evidence supports it, React render/subscription hot paths, unnecessary state work, scheduling and input-to-frame latency, DOM layout/paint, capture and texture costs, shader/pipeline/resource lifetime, and startup or asset costs. This list is a prompt for investigation, not a mandate to add every technique.

For each candidate, write down the bottleneck, hypothesis, affected path, expected user-visible benefit, complexity/risk, and a reproducible measurement. Compare it against the same baseline; test correctness, accessibility, browser support, fallback behavior, and cleanup. **If it demonstrates a repeatable improvement and passes the validation gate, adopt it even if it is absent from the existing flag system.** If it does not, record why it was rejected or leave it explicitly unverified. Do not add a flag or abstraction without a clear rollback, ownership, and maintenance reason.

Measure smoothness as well as raw throughput: frame pacing and dropped frames, high-percentile frame and input-to-frame latency, long tasks, interaction responsiveness, and GPU/CPU/upload costs. Average FPS alone is not a sufficient acceptance metric.

## Documentation, readability, and maintainability requirements

The deliverable is a maintainable engineering ecosystem, not just a fast demo. Keep code modular, consistently named, strongly typed where practical, and free of duplicate schedulers, caches, renderer contracts, or design tokens. Optimize only profiled hot paths; explain non-obvious optimizations and their trade-offs in nearby code or an ADR. Readability is a quality requirement, not a reason to accept avoidable jank.

Maintain, and update with each implementation slice:

- an architecture overview covering module boundaries, render pipeline, lifecycle, and WebGPU/DOM fallback;
- a design-system and component guide covering tokens, public APIs, accessibility, and interaction states;
- a feature-flag catalog with defaults, capability requirements, risk, rollback, and validation status;
- a benchmark runbook and evidence report with exact versions/configuration, workloads, metrics, raw-log location, uncertainty, and known limitations;
- concise decision records for major alternatives and the reasons they were accepted or rejected, plus current setup, test, and troubleshooting instructions.

Keep large raw datasets as build/CI artifacts rather than committing them wholesale; commit concise reproducible summaries and links to the evidence. Documentation must describe what was actually measured and shipped, not planned or assumed behavior.

## Target structure (proposed)

```text
packages/perf-core/                 # shared flag registry and framework-neutral helpers
  src/flags.ts
  src/dirty.ts
  src/damage.ts
  src/layout-batcher.ts
  ...
docs/
  architecture.md
  performance-runbook.md
  decisions/                         # architecture decision records
ios-26-ui-showcase/
  COMPONENTS.md
  DESIGN.md
  src/design/                        # semantic iOS tokens and theme
  src/components/primitives/         # shared accessible controls and surfaces
  src/components/presenters/         # menus, sheets, alerts, popovers, navigation
  src/runtime/                       # flag provider and renderer adapter
  src/scenes/                        # Dashboard, Workflows, Applications, Glass Lab
new-arch-implement-flag-system/
  src/lab/                           # benchmark-only scene model/renderer and scenarios
  src/components/                    # benchmark UI
```

Treat this as a destination, not a required one-shot move. Keep changes reviewable and preserve each app's ability to build independently through the workspace.

## Phased migration

### 0. Capture the baseline

- Inventory public component props, screen flows, motion, and WebGPU/DOM differences before changing implementations.
- Build both apps and capture representative light, dark, and tinted states for each screen, including menus, sheets, and navigation transitions.
- Record a reproducible performance baseline for the *showcase renderer*: CPU frame time (median and p95), capture/upload time, GPU pass time when supported, skipped frames, draw/pass counts, and texture memory.
- Use the flag lab's idle, single-object, multi-object, and resize scenarios as workload ideas, then add equivalent measurements around the actual `GlassRenderer`.

**Exit gate:** baseline screenshots, interaction checklist, and benchmark procedure are checked into or documented with the project before renderer behavior changes.

### 1. Document the design system and component boundaries

- Add a design spec for semantic colors, grouped surfaces, type ramp, spacing, continuous-corner radii, safe areas, motion, and light/dark/tinted appearances.
- Reconcile `src/ios/tokens.ts` with `src/glass/palette.ts`; replace duplicated or ad-hoc values with semantic tokens without changing the reference appearance in this phase.
- Separate the component inventory into:
  - **Primitives:** surfaces, rows, buttons, toggles, sliders, pickers, tabs, and scroll containers.
  - **Presenters:** toolbars, menus, context/edit menus, popovers, alerts, sheets, search, and navigation.
  - **Screens:** Dashboard, Workflows, Applications, and Glass Lab.
  - **Runtime:** `GlassRoot`, renderer lifecycle, appearance, capability detection, and fallback selection.
- Define accessibility and interaction states for each primitive: keyboard/focus, pressed, disabled, selected, reduced motion, and touch/pointer behavior.

**Exit gate:** a component/API map and token spec exist; screen behavior and design are unchanged.

### 2. Consolidate and share the flag system

- Add a root npm workspace and unique package names, then move only reusable performance primitives from `new-arch-implement-flag-system/src/perf/` into `packages/perf-core/`. Keep the lab's synthetic `SceneModel`, `SceneRenderer`, scenarios, and benchmark UI local to that app.
- Make one typed flag registry the source of truth for defaults, legacy mode, parsing, labels, capability requirements, and risk level. Reconcile `PerfFlags`, `SceneFlags`, and the separate Worker toggle.
- Preserve the flag syntax (`?perf=...` and `localStorage['liquid-gpu:perf']`) with deterministic precedence, unknown-flag handling, and tests. Expose requested and effective flag state separately so unsupported GPU or browser features are not reported as active.
- Compare helpers against existing showcase implementations before adopting them. In particular, reconcile `BindGroupCache` with `cacheDevice`, `GpuProfiler` with `FrameProfiler`, and layout/size observers with current renderer scheduling. Keep one canonical implementation for each responsibility.
- Wire the existing `tests/perf.test.ts` into a test command and add the required test dependency rather than leaving test source disconnected from the app scripts.

**Exit gate:** the shared package builds; flag parsing and helper tests pass; both apps still build; neither app imports the other's `src/` tree.

### 3. Add a flag-controlled showcase runtime

- Add a performance-flag provider/controller to the showcase and pass its effective snapshot through `GlassRoot`/the renderer registry. Keep the renderer independent of React UI state.
- Provide a development control surface in the existing Glass Lab to toggle flags, reset to defaults, and restore legacy behavior. Show unsupported/unavailable reasons and relevant metrics.
- Apply and validate one flag at a time against the actual `GlassRenderer`. Keep a clean full-redraw/baseline path for comparison and rollback.
- Suggested rollout order:

| Group | Flags / mechanisms | Guardrails |
|---|---|---|
| Correctness foundation | `dirtyTracking`, `frameSkip`, `damageCulling` | Include old and new bounds in damage; never skip active animation, luma feedback, resize, appearance, or device-loss invalidations. Compare output to the full-redraw path. |
| Layout and resource work | `layoutBatching`, `sizeHub`, `bindGroupCache`, `adaptiveCapture`, `containment` | Batch DOM reads before writes; evict cached GPU objects on replacement/destruction; use capture hysteresis and pixel caps; verify clipping and text sharpness. |
| Platform-specific | `webkitThrottle`, `scrollTimeline` | Use the WebKit guard only on affected engines and only after runtime jank confirmation; respect reduced motion and retain a non-scroll-timeline path. |
| Experimental | `renderBundles`, `workerRenderer`, `gpuProfiling` | Off by default. Require capability checks, bounded resource cleanup, and evidence from the showcase itself. Worker mode must prove compatibility with DOM capture and canvas ownership before it is offered. |

- The flag defaults in the shared registry should initially match the flag lab's documented safe/experimental policy. Promote any experimental default only after real-device measurements and equivalence checks.

**Exit gate:** each supported flag can be changed and reset without a reload, and disabling it restores the intended baseline behavior.

### 4. Independently validate engineering claims (blocking pre-merge gate)

This gate sits after the flag-controlled renderer/runtime is available for measurement and **before any rewritten showcase UI or components are merged onto the new architecture**. Until it passes, renderer work may remain isolated behind flags for evaluation, but no product UI migration or performance claim is approved.

- **Audit the evidence:** list every claimed improvement and trace it to the source report, raw results, benchmark code, commit, configuration, flag set, scenario, device/OS/GPU driver/browser, warm-up, and sample count. Recompute summary statistics from raw samples and verify units and denominators. Investigate stale, missing, inconsistent, or selectively reported data; mark claims unverified if the raw evidence or exact configuration cannot be recovered.
- **Reproduce independently:** from a clean commit, run the baseline and each optimization individually, then the intended combinations. Keep device, browser, viewport, DPR, scenario, and run conditions comparable; alternate or randomize A/B order. Document warm-up and run at least five measured runs per configuration on each target tier, increasing the sample count if variability makes the result inconclusive. Preserve raw run logs as CI artifacts and keep a concise, reproducible summary in the repository.
- **Test correctness, not just speed:** compare legacy/full-redraw and flagged output using a pixel-difference tolerance defined before the run. Exercise animation, resize, scrolling, menus/sheets, theme changes, fallback behavior, resource disposal, and device loss. Any visual, interaction, or lifecycle regression blocks rollout.
- **Measure the production target:** performance claims must reproduce on `ios-26-ui-showcase` and its actual `GlassRenderer`. The flag lab's synthetic `SceneRenderer` and `runEquivalence` can validate helpers or inspire scenarios, but cannot prove production UI correctness or speedup. Include both the supported WebGPU/HTML-in-Canvas path and the DOM fallback where applicable.
- **Report complete metrics and uncertainty:** include median/p95, run-to-run spread or confidence intervals, CPU encode, capture/upload, GPU pass time, skipped frames, draw/pass counts, and texture memory. Define pass thresholds before A/B testing; do not accept a claim based on FPS alone, one average, one run, or one browser.
- **Get independent sign-off:** an engineer who did not author the benchmark claim must rerun or audit the raw evidence, scripts, calculations, and intended UI diff. Correct or remove claims that fail reproduction; keep affected flags off or exclude them from product UI until resolved.

**Exit gate:** every performance claim is reproduced or explicitly marked unverified; correctness checks pass; material regressions are resolved; and an independent reviewer signs off. **Only after this gate passes may the component migration below begin or be merged.**

### 5. Rewrite components in vertical slices

Migrate a component together with its visual states, accessibility behavior, and both rendering paths; avoid a broad “replace everything” change. Suggested order:

1. **Foundation:** tokens, `Card`/`Group`/`Row`, button and toggle primitives.
2. **Navigation:** tabs, tab bar, toolbar, safe-area behavior, and screen transitions.
3. **Presentation:** menus, context/edit menus, popovers, alerts, and sheets.
4. **Input and routing:** search, picker, slider, scroll view, and navigation stack.
5. **Screens:** Dashboard, Workflows, Applications, then Glass Lab and diagnostics.

For each slice, migrate one component at a time; preserve its public API where practical, document intentional API changes, and check the same interaction in the WebGPU and DOM paths. Keep screen data and state shared so the fallback cannot drift from the primary showcase.

**Exit gate:** each slice has visual/interaction coverage in both paths before the next slice begins.

### 6. Verify, measure, and roll out

- **Unit tests:** flag parsing/defaults; dirty tracking; damage-region math and equivalence; batching order; WebKit guard transitions; cache eviction; adaptive capture sizing; cleanup/disposal.
- **Integration tests:** runtime flag changes; renderer creation/destruction; device loss; appearance changes; resize storms; menus/sheets during animation; fallback selection when WebGPU or HTML-in-Canvas is unavailable.
- **Visual checks:** all four screens in light/dark/tinted appearances, plus representative controls and presenters, at phone-sized and wider viewports.
- **Browser checks:** a supported Chromium/WebGPU path and Safari/iOS or another unsupported-capability path. Confirm no GPU-only flag breaks DOM fallback.
- **Performance checks:** compare identical scenes, viewport, browser, device, and warm-up. Report median/p95 CPU and GPU timings, upload time, draw/pass counts, skipped frames, and memory; also include frame pacing, dropped frames, high-percentile input-to-frame latency, and long tasks. Do not use the flag lab's synthetic renderer as the sole proof of a production win.
- **Accessibility checks:** keyboard operation, visible focus, labels/roles/states, reduced motion, and contrast in both renderers.

## Completion criteria

- UI component migration onto the new architecture is blocked until the independent pre-merge validation gate above passes and is signed off.
- The showcase retains its current screen flows and iOS 26 visual intent, with one documented token source and shared component behavior across WebGPU and DOM fallback.
- Both apps build, and shared performance helpers have automated tests.
- The optimization gap review is complete: the flag lab is not treated as exhaustive; effective alternatives are incorporated after validation, while rejected or unverified candidates have documented reasons/status.
- Performance and smoothness are judged against a documented baseline using frame pacing, dropped frames, high-percentile latency, CPU/GPU/upload costs, and memory—not average FPS alone.
- Runtime flags are typed, capability-aware, observable, reversible, and covered by tests; `legacy` remains a useful regression escape hatch.
- The delivered ecosystem has current architecture and design docs, component/API and accessibility guidance, a flag catalog, benchmark runbook/results and evidence links, decision records, and setup/test/troubleshooting instructions.
- Code remains modular, readable, consistently named, and free of duplicate GPU caches/profilers or unbounded resource lifetimes; complexity is added only when measured benefit justifies its maintenance cost.
- Optimizations are enabled by default only when they pass correctness checks and show a repeatable improvement on the actual showcase. `renderBundles`, `workerRenderer`, and timestamp profiling remain opt-in until their trade-offs are demonstrated.
