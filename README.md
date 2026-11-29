# new-architecture

This repository contains two standalone React + Vite prototypes: an iOS 26 Liquid Glass showcase and a WebGPU performance/feature-flag lab. The proposed component and design rewrite is documented in [REWRITE_PLAN.md](REWRITE_PLAN.md) and published as [HTML](https://98cloner.github.io/new-architecture/REWRITE_PLAN.html).

## Projects

- **`ios-26-ui-showcase/`** — iOS 26-style screens and reusable Liquid Glass components. It renders through WebGPU/HTML-in-Canvas where supported and has a DOM fallback.
- **`new-arch-implement-flag-system/`** — a renderer benchmark lab exploring reversible performance flags, dirty tracking, damage culling, layout batching, GPU resource reuse, profiling, and an experimental Worker path.

The projects are currently independent Vite apps with their own `package.json` files.

## Live demos

The GitHub Pages workflow publishes each app below the repository site:

- [iOS 26 UI Showcase](https://98cloner.github.io/new-architecture/ios-26-ui-showcase/)
- [Flag System Lab](https://98cloner.github.io/new-architecture/new-arch-implement-flag-system/)
- [Demo index](https://98cloner.github.io/new-architecture/)
- [iOS showcase rewrite plan](https://98cloner.github.io/new-architecture/REWRITE_PLAN.html)

The first deployment runs when the Pages workflow is merged to `main`; later pushes to `main` publish both apps together.

## Run locally

Run either app from its directory:

```sh
cd ios-26-ui-showcase
npm install
npm run dev
```

```sh
cd new-arch-implement-flag-system
npm install
npm run dev
```

For a production build, run `npm run build` in the selected app directory.

## Rewrite plan

The intended direction is to preserve the showcase's iOS visual language and accessible fallback while adopting the flag lab's reusable performance mechanisms behind safe, reversible runtime flags. The benchmark lab's `SceneRenderer` is a test harness—not a drop-in replacement for the showcase's Liquid Glass renderer. See [REWRITE_PLAN.md](REWRITE_PLAN.md) for the phased migration, design-system work, validation matrix, and acceptance criteria.
