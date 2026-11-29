# ADR 0001: root npm workspace and `@new-arch/perf-core`

**Status:** accepted (implemented). **Context:** the plan asks for one shared flag registry and helpers without apps importing each other's `src/`.
**Decision:** root workspace (`packages/*`, both apps, and the Phase 4 evidence dashboard) with unique names (`ios-26-ui-showcase`, `new-arch-flag-lab`, `@new-arch/perf-core`, and `@new-arch/phase4-report`); helper files moved with `git mv`; one typed registry replaces `PerfFlags`/`SceneFlags`/Worker toggle at the type level (`SceneFlags` is now `Pick<PerfFlags, ...>`); the old `flags.ts` API is kept as a compatibility layer; helper tests split into `packages/perf-core/tests`.
**Alternatives rejected:** copying helpers into the showcase (duplication); importing across apps (forbidden by the plan).
**Consequences:** per-app lockfiles are replaced by one root `package-lock.json`. The draft Pages workflow now installs, tests, typechecks, and builds from the root workspace; it has been validated locally but has not yet run in GitHub Actions. The lab UI's Worker checkbox is still separate UI state (not yet bound to the `workerRenderer` flag).
