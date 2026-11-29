# ADR 0003: Phase 4 gate not passed; stop before UI migration

**Status:** accepted. **Decision:** do not start Phase 5 and do not enable any further flag. Reasons (details in `docs/evidence-report.md`): only a software-rasterised tier was available; canvas-path pixel equivalence and GPU pass timing could not be measured; the lab's claims are single-run and cannot be recomputed from the committed data; no independent reviewer. Reproduced: bind-group call-count reduction, runtime reversibility, DOM-fallback engagement. Not reproduced as a user-visible speedup: anything else.
**To unblock:** run `bench/run.mjs` and `bench/capture.mjs --mode=equivalence` on real GPUs (DPR 2-3, desktop + mobile tiers), have a second engineer rerun and sign off, then reconsider per flag.
