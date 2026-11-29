# Feature-flag catalog

Source of truth: `packages/perf-core/src/registry.ts` (FLAGS). Syntax: `?perf=-name,+name,name,legacy|none,all,default`, or `localStorage['liquid-gpu:perf']`; precedence defaults < storage < URL, tokens apply left to right, unknown names are reported (`unknown`) not thrown. `all` turns on every flag including experimental ones; check `effective` to see what is really active.
"Showcase default" is the shipped behaviour. **Validation = Phase 4 on the real GlassRenderer.** No flag has passed the gate.

| Flag | Risk | Requires | Lab default | Showcase default | Showcase support | Validation |
|---|---|---|---|---|---|---|
| bindGroupCache | medium | webgpu | on | **on** (already shipped) | wired: `DeviceCache.setBindGroupCache` | Call-count reduction reproduced (2 vs 87 bind groups/frame idle). No CPU/pacing benefit detected. Pixel equivalence unverified. Rollback: `-bindGroupCache` at runtime. |
| gpuProfiling | low | webgpu, timestamp-query | off | off | wired to `window.__glassProfile` (FrameProfiler) | Recording works; GPU timestamps returned no data in the test env |
| dirtyTracking | medium | - | on | off | not implemented | unverified |
| frameSkip | medium | - | on | off | not implemented (scheduler already paints only requesting canvases) | unverified |
| damageCulling | high | webgpu | on | off | not implemented (glass-on-glass backdrops read the live composite) | unverified |
| layoutBatching | low | - | on | off | not integrated (renderer has per-frame layout memo) | unverified |
| adaptiveCapture | medium | webgpu, html-in-canvas | on | off | not integrated | unverified |
| containment | low | - | on | off | not integrated | unverified |
| webkitThrottle | medium | webkit | on | off | not integrated | unverified |
| scrollTimeline | low | scroll-timeline | on | off | not applicable (JS scroll) | unverified |
| renderBundles | high | webgpu | off | off | not implemented | unverified |
| workerRenderer | high | webgpu, offscreen-canvas | off | off | not possible with HTML-in-Canvas capture | unverified |

`legacy` in the showcase also switches the bind-group cache off (it is the only wired optimisation); `default` restores shipped behaviour.
The lab defaults are the lab's own policy, not evidence of benefit (see `docs/evidence-report.md`).

## Optimisation-discovery candidates (plan section "Ongoing optimization discovery")
All **unverified**; none implemented.

| Candidate | Bottleneck / hypothesis | Observation so far | Next measurement |
|---|---|---|---|
| Redundant frames while idle | ~30 renderer frames/s at 12 ms CPU on the "idle" Dashboard; hypothesis: some are visually identical | Measured frame rate only; cause (live metrics/animations) not traced | Count frames whose presented output is unchanged (needs working readback) |
| ~77 render passes per frame | Pass count per frame may dominate CPU | Counts recorded; per-pass cost not attributed (FrameProfiler stage CPU is in raw logs) | Stage CPU breakdown from `__glassProfileReport()` on a real GPU |
| Adapter lifetime | `GlassRenderer.create` does not retain its `GPUAdapter` (the lab does) | Retention did **not** fix the mapAsync abort in this env | Re-test on a real GPU |
