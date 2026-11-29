# ADR 0002: showcase flag defaults are the shipped behaviour

**Status:** accepted. **Context:** the plan says shared defaults should initially match the lab's policy, but also that optimisations are enabled by default only after passing correctness checks and showing a repeatable improvement on the actual showcase; the task brief says unverified optimisations stay off.
**Decision:** the registry keeps `labDefault` for the lab, and the showcase uses `SHOWCASE_DEFAULTS = legacy + bindGroupCache` (that cache already shipped; turning it off would be a behaviour change). Everything else is off, and flags with no showcase mechanism are reported as `not-implemented` rather than shown active. `requested` and `effective` are separate.
**Rejected:** adopting lab defaults (would claim unverified optimisations); removing the shipped cache (no evidence it is useless: it removes 4-43x of bind-group creations even though CPU benefit was not detectable here).
