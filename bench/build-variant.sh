#!/usr/bin/env bash
# Builds a MEASUREMENT-ONLY copy of the iOS showcase that can run on software WebGPU (SwiftShader).
#
# Why: the production GlassRenderer requests maxComputeInvocationsPerWorkgroup=512 for its average-luma kernel
# (a 32x16 workgroup mirroring an Apple Metal kernel). SwiftShader exposes 256, so requestDevice() fails and the
# showcase (correctly) falls back to the DOM renderer. bench/patches/luma-256.patch changes ONLY that kernel to a
# 16x16 workgroup (same 256x16 px tile per group, same dispatch count, different float summation order).
# The production source tree is never modified; everything else (renderer, scheduler, cache, scenes) is identical.
#
# usage: bench/build-variant.sh [out-dir]    (default: /tmp/showcase-variant)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-/tmp/showcase-variant}"
APP="$ROOT/ios-26-ui-showcase"
rm -rf "$OUT" && mkdir -p "$OUT"
cp -r "$APP/index.html" "$APP/package.json" "$APP/tsconfig.json" "$APP/vite.config.ts" "$APP/src" "$OUT/"
# npm workspaces hoist dependencies to the root node_modules (the app-local one only holds version conflicts)
ln -s "$ROOT/node_modules" "$OUT/node_modules"
patch -d "$OUT" -p1 < "$ROOT/bench/patches/luma-256.patch"
(cd "$OUT" && npx vite build --outDir dist >/dev/null)
echo "variant built: $OUT/dist/index.html (patch sha256: $(sha256sum "$ROOT/bench/patches/luma-256.patch" | cut -c1-16))"
