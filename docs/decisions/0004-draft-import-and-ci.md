# ADR 0004: Import Phase 0–4 work as a draft; keep Phase 5 blocked

**Status:** accepted for draft review. **Context:** a Claude-generated archive contains the workspace refactor, benchmark harness, raw evidence, documentation, and a Phase 4 report. Its own validation gate is not passed.

**Decision:** import the archive's project and report dashboard into this branch without starting Phase 5. Keep the documented validation result visible. Use one root npm workspace and one root lockfile; build and test all workspaces in CI. Upgrade Vitest to the first verified patched 4.x release that remains compatible with the supported Node range. Publish the Phase 4 dashboard and full Markdown report through Pages when this branch is eventually merged.

**Validation in this draft:** 65 unit tests pass; shared-core typecheck and all three app builds pass; `npm audit` reports no known vulnerabilities for the root workspace lockfile. The benchmark harness distinguishes hardware from SwiftShader modes, records adapter/DPR and renderer-support details, and rejects software, fallback, missing, or unverifiable adapters in hardware mode. The GitHub Actions workflow has not yet run on this branch.

**Consequences:** this does not clear the Phase 4 gate. The included performance measurements were made on SwiftShader, canvas-path pixel equivalence is unavailable, and the archive's author did not have independent sign-off. Phase 5 remains blocked until the gate's correctness, target-device measurement, and independent-review requirements are met.
