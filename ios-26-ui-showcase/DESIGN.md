# Design tokens (Phase 1 documentation; no appearance change)

Documents what the code does today. `src/ios/tokens.ts` comments refer to "the repo's DESIGN.md"; that file did not exist before this one, so earlier comments pointed at nothing.

| Group | Source | Values |
|---|---|---|
| System colours, label levels (`--lg-*`) | `src/glass/palette.ts` `paletteVars(scheme)` | light/dark palettes; 12 system tints (`SYSTEM_COLORS`) |
| Grouped surfaces (`--ios-bg`, `--ios-surface`, `--ios-surface-2`, `--ios-separator`, `--ios-fill`, `--ios-fill-2`) | `src/ios/tokens.ts` `SURFACES` | light: #f2f2f7 / #fff / #f2f2f7; dark: #000 / #1c1c1e / #2c2c2e (+ separator/fill alphas) |
| Type ramp | `tokens.ts` `type` | largeTitle 28/34 bold, title 22/26, headline 17/22 semibold, body 17/22, callout 15/20, footnote 13/18, caption 12/16, eyebrow 13/16 |
| Radii | `tokens.ts` `RADIUS` | card 26, control 18, icon 13.5 (continuous corners via `supercircle.ts`) |
| Spacing | convention | 16 px page margin, 8 px grid |
| Safe area | `tokens.ts` `SAFE` | `[62, 0, 34, 0]` (top, right, bottom, left) |
| Appearance | `src/ios/appearance.tsx` | scheme auto/light/dark x material regular/tinted (`IOS26_5`, `IOS26_5_TINTED`) |
| Motion | `src/glass/motion/spring.ts` | spring-based; reduced-motion handling **not audited here** |

**Reconciliation status:** two token files remain (`palette.ts` for colour/labels, `tokens.ts` for surfaces/type/radii). They are layered, not duplicated (`tokenVars` merges them), so no code was merged in this phase. A single semantic-token module is a Phase 1 follow-up that must be visually verified on both renderers; canvas-path verification is not possible in the current test environment.
