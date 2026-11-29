# Component map (Phase 1 inventory, derived from `src/glass/index.ts` and the scenes)

This is an inventory of what the scenes use today, **not** an audited public-API or accessibility review. Accessibility states per primitive (focus, pressed, disabled, selected, reduced motion) are **not yet audited**; behaviour is unchanged.

| Layer | Components |
|---|---|
| Primitives | `Glass`, `GlassContainer`, `Button` (variants prominent/clear, sizes mini-large, circle), `Toggle`, `Slider`, `Picker`, `TabView`/`Tab`, `ScrollView`, `Vibrant`, ios `Card`/`Group`/`Row`/`Section`/`Fit` |
| Presenters | `TopBar`/`ToolbarGroup`/`ToolbarItem`, `Menu`/`MenuItem`/`MenuSection`/`MenuDivider`, `ContextMenu`, `EditMenu`, popover/`ConfirmationDialog`, `Sheet` (medium/large detents), `Alert`, search, navigation |
| Screens | `Dashboard`, `Workflows`, `Applications`, `GlassLab` (`src/scenes/`) |
| Runtime | `GlassRoot` (now with optional `perf` prop), `glassSupported`, `GlassRenderer`, `AppearanceProvider`, `Fallback` |

Intentional API change in this work: `GlassRoot` gained an optional `perf?: RendererPerf` prop (omitted = shipped behaviour). Nothing else changed.
Fallback: `src/Fallback.tsx` is a parallel DOM implementation of the four screens (not yet sharing component code with the glass versions); drift risk remains.
