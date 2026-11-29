# new-architecture

A draft workspace for evolving the iOS 26 Liquid Glass showcase and its WebGPU performance lab. The rewrite plan is in [REWRITE_PLAN.md](REWRITE_PLAN.md); the Phase 4 evidence and its limitations are documented in [`docs/evidence-report.md`](docs/evidence-report.md).

## Projects

- **`ios-26-ui-showcase/`** — the iOS 26-style showcase, with a WebGPU/HTML-in-Canvas renderer where supported and a DOM fallback.
- **`new-arch-implement-flag-system/`** — a separate benchmark lab for reversible performance flags and renderer experiments. Its synthetic renderer is a test harness, not a replacement for the showcase renderer.
- **`packages/perf-core/`** — shared, framework-neutral flag registry and performance helpers.
- **`reports/phase-4-evidence/`** — a compact HTML dashboard summarizing the Phase 4 validation results.

All projects are managed as npm workspaces with a single root lockfile.

## Status

- Phases 0–3 and the Phase 4 investigation are imported as a **draft** from the Claude-generated archive; the raw evidence and methodology are in `docs/`.
- **The Phase 4 validation gate has not passed. Phase 5 component migration has not started and remains blocked.** The current evidence comes from a SwiftShader software adapter; canvas-path pixel equivalence and an independent sign-off are still missing. See [`docs/decisions/0003-validation-gate-outcome.md`](docs/decisions/0003-validation-gate-outcome.md).
- The current Pages workflow builds from the root workspace. It has been validated locally, but still needs a GitHub Actions run before merge.

## Requirements and local development

Use Node.js 20.19+ or 22.12+ and npm. From the repository root:

```sh
npm ci
npm test
npm run typecheck
npm run build:all
```

To start an individual app:

```sh
npm run dev -w ios-26-ui-showcase
npm run dev -w new-arch-flag-lab
npm run dev -w @new-arch/phase4-report
```

For benchmark reproduction and limitations, see [`docs/performance-runbook.md`](docs/performance-runbook.md) and [`docs/evidence-report.md`](docs/evidence-report.md). Do not treat the stored measurements as proof of a user-visible speedup on real GPUs.

## Published pages

After the Pages workflow is merged to `main`, it publishes:

- [Demo index](https://98cloner.github.io/new-architecture/)
- [iOS 26 UI Showcase](https://98cloner.github.io/new-architecture/ios-26-ui-showcase/)
- [Flag System Lab](https://98cloner.github.io/new-architecture/new-arch-implement-flag-system/)
- [Phase 4 evidence dashboard](https://98cloner.github.io/new-architecture/phase-4-evidence/)
- [Rewrite plan](https://98cloner.github.io/new-architecture/REWRITE_PLAN.html)
- [Full evidence report](https://98cloner.github.io/new-architecture/evidence-report.html)
