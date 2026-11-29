import { useState } from 'react';
import dirty from '../../../packages/perf-core/src/dirty.ts?raw';
import flags from '../../../packages/perf-core/src/registry.ts?raw';
import damage from '../../../packages/perf-core/src/damage.ts?raw';
import bindGroupCache from '../../../packages/perf-core/src/bind-group-cache.ts?raw';
import renderBundles from '../../../packages/perf-core/src/render-bundles.ts?raw';
import adaptive from '../../../packages/perf-core/src/adaptive-capture.ts?raw';
import profiler from '../../../packages/perf-core/src/gpu-profiler.ts?raw';
import layoutBatcher from '../../../packages/perf-core/src/layout-batcher.ts?raw';
import sizeHub from '../../../packages/perf-core/src/size-hub.ts?raw';
import webkit from '../../../packages/perf-core/src/webkit-guard.ts?raw';
import scrollTl from '../../../packages/perf-core/src/scroll-timeline.ts?raw';
import model from '../lab/model.ts?raw';
import renderer from '../lab/renderer.ts?raw';
import worker from '../lab/worker.ts?raw';
import bench from '../lab/bench.ts?raw';
import tests from '../../../packages/perf-core/tests/helpers.test.ts?raw';
import harness from '../../tests/bench/run.mjs?raw';

const FILES: { path: string; phase: string; src: string }[] = [
  { path: 'packages/core/src/dirty.ts', phase: 'فاز ۱', src: dirty },
  { path: 'packages/gpu/src/perf/damage.ts', phase: 'فاز ۱', src: damage },
  { path: 'packages/gpu/src/perf/flags.ts', phase: 'همه', src: flags },
  { path: 'packages/gpu/src/perf/layout-batcher.ts', phase: 'فاز ۲', src: layoutBatcher },
  { path: 'packages/gpu/src/perf/size-hub.ts', phase: 'فاز ۲', src: sizeHub },
  { path: 'packages/gpu/src/perf/webkit-guard.ts', phase: 'فاز ۲', src: webkit },
  { path: 'packages/gpu/src/perf/bind-group-cache.ts', phase: 'فاز ۳.۳', src: bindGroupCache },
  { path: 'packages/gpu/src/perf/render-bundles.ts', phase: 'فاز ۳.۲', src: renderBundles },
  { path: 'packages/gpu/src/perf/adaptive-capture.ts', phase: 'فاز ۳.۵', src: adaptive },
  { path: 'packages/gpu/src/perf/gpu-profiler.ts', phase: 'فاز ۳.۸', src: profiler },
  { path: 'packages/react/src/scroll/scroll-timeline.ts', phase: 'فاز ۳.۶', src: scrollTl },
  { path: 'lab/model.ts (setterهای Dirty + پروتکل Worker)', phase: 'فاز ۱ / ۳.۱', src: model },
  { path: 'lab/renderer.ts (Damage + Cache + Bundles + Timestamp)', phase: 'فاز ۱ / ۳', src: renderer },
  { path: 'lab/worker.ts', phase: 'فاز ۳.۱', src: worker },
  { path: 'lab/bench.ts', phase: 'بنچمارک', src: bench },
  { path: 'tests/perf.test.ts (vitest)', phase: 'تست', src: tests },
  { path: 'tests/bench/run.mjs (Headless harness)', phase: 'بنچمارک', src: harness },
];

const CHANGELOG = `## [perf] — Unreleased

### Phase 1 — Dirty flags + real frame skipping            (flags: dirtyTracking, frameSkip, damageCulling)
- NEW core/dirty.ts DirtyTracker: Uint8 bitmask per object (TRANSFORM, SIZE, CONTENT, STYLE, VISIBILITY, ORDER) + dense dirty list.
  Setters mark once when a value changes; the frame walks the list: O(dirty) instead of O(shapes × properties).
- Frame skip: frame() returns before createCommandEncoder when nothing is dirty (idle frame: 11 passes / 30 draws -> 0, ~0 CPU).
- Damage culling: persistent layer + final textures, damage = union(old, new bounds). Items outside it are never encoded.
  Measured (24 glass, 6 layers; SwiftShader): 1 moving glass -> 4 glass draws + 0 layer draws, 11 -> 1 passes, 8.3 -> 151.6 throughput FPS.
  Output verified pixel-identical to full redraw (maxChannelDiff 0 over 40 frames).
- WHY: the old frame() rebuilt every uniform and re-encoded every layer and glass on each call, even when one shape moved.
- NOT applied to upstream renderer.ts yet: glass-over-glass backdrop dependency (each group's backdrop is the composite
  *so far*). Safe subset for upstream = frame skip + skipping writeGroupUniforms for clean groups. Full culling needs a retained
  composite per z-boundary (snapshot of the longest clean z-prefix).

### Phase 2 — iOS Safari layout/compositing churn          (flags: layoutBatching, webkitThrottle)
- AUDIT: no getBoundingClientRect/offsetWidth inside the renderer rAF loop; ResizeObservers read borderBoxSize only.
  Real cause: Sheet.tsx assigns glass.rect = clip every frame -> CssGlass.apply writes width/height of a backdrop-filter element.
- NEW LayoutBatcher (FastDOM): all reads, then all writes; a read queued from a write is deferred a frame.
- NEW SizeObserverHub: one ResizeObserver, entries coalesced per rAF, epsilon filter, no layout reads in the callback.
- NEW webkit-guard: detectWebKit() (engine + backdrop-filter) and JankProbe: resize storm AND late frames => size writes every 2nd frame;
  releases after 20 calm frames.
  Measured (Blink, 24 glass + sheet): read-after-write/frame 26.3 -> 1; script 0.20 -> 0.068 ms. Safari numbers need a device.
- FOLLOW-UP (not done): stop resizing the sheet's glass at all (fixed-size glass, move by transform, clip by inset) — needs on-device visual check of the rim shadow.

### Phase 3
- 3.3 BindGroup/layout cache (flag bindGroupCache). Memoises getBindGroupLayout(). 24-39 createBindGroup per frame -> 0.
- 3.2 RenderBundles (flag renderBundles, OFF): scissor is set before executeBundles. Gain is small for 4-vertex quads (enc 0.18 -> 0.15 ms).
- 3.5 Adaptive capture (flag adaptiveCapture): 'backdrop' role layers capture at <= 1 device px / CSS px (the glass backdrop is half-res).
  DPR 3: upload 12.9 -> 10.6 ms, layer texture memory 23.8 -> 18.7 MB. No effect at DPR 1 (by design).
- 3.1 Worker + OffscreenCanvas (flag workerRenderer, OFF): packed dirty records (~10 floats per changed shape; 200 B/frame for 5 shapes).
  Main-thread time 0.16 -> 0.09 ms/frame. Cannot host HTML-in-Canvas capture (DOM-bound): lab scene only.
- 3.6 ScrollTimeline helper: only valid for native scrolling (ScrollView is JS-driven).
- 3.7 contain: layout style always, paint opt-in, size only when explicit.
- 3.8 GpuProfiler (timestamp-query) + classifyBottleneck: CPU encode vs upload vs GPU pass.

### Not changed
- Blur shader: already a single mip-level 4-tap box (+2 fill taps); a 2-pass Gaussian would add two full-screen passes.
- Tab-bar lens (adapted from robinWongM/liquid-glass, Apache-2.0) and any unlicensed code: untouched.
`;

export function Docs() {
  const [i, setI] = useState(0);
  const f = FILES[i]!;
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-white/10 bg-white/5 p-5 leading-8 text-slate-200">
        <h2 className="mb-2 text-lg font-bold text-white">پلن اجرایی</h2>
        <ol className="list-decimal space-y-1 pr-5">
          <li>بنچمارک خط پایه (رفتار قبلی) با GPUQuerySet برای شناخت گلوگاه — فاز ۳.۸ (تب «بنچمارک»).</li>
          <li>فاز ۱: <code>DirtyTracker</code> + setterهای صریح + Frame skip + Damage rect + تست هم‌ارزی بصری.</li>
          <li>فاز ۲: ممیزی علت، <code>LayoutBatcher</code> + <code>SizeObserverHub</code> + <code>JankProbe</code> برای WebKit.</li>
          <li>فاز ۳: کش BindGroup، RenderBundle، رزولوشن تطبیقی، Worker (همه پشت فلگ).</li>
          <li>هر فاز: تست Benchmark قبل/بعد روی ≥ ۲۰ شیشه (<code>tests/bench/run.mjs</code>) + CHANGELOG.</li>
        </ol>
        <p className="mt-3 text-sm text-slate-400">
          فلگ‌ها: <code dir="ltr">?perf=-dirtyTracking,+workerRenderer</code> یا <code dir="ltr">localStorage['liquid-gpu:perf']</code> (همان نحو؛ <code>legacy</code> = همه خاموش).
        </p>
      </div>
      <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-black/50 p-4 text-xs leading-6 text-slate-200" dir="ltr">{CHANGELOG}</pre>
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <div className="max-h-[560px] space-y-1 overflow-auto rounded-2xl border border-white/10 bg-white/[0.04] p-2">
          {FILES.map((x, k) => (
            <button key={x.path} onClick={() => setI(k)} className={`w-full rounded-lg px-3 py-2 text-right text-xs transition ${k === i ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-white/10'}`}>
              <span className="block font-mono" dir="ltr">{x.path}</span>
              <span className="text-[11px] opacity-70">{x.phase}</span>
            </button>
          ))}
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-xs text-slate-300" dir="ltr">{f.path}</span>
            <button
              className="rounded-full bg-white/10 px-3 py-1 text-xs hover:bg-white/20"
              onClick={() => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([f.src], { type: 'text/plain' }));
                a.download = f.path.split(' ')[0]!.split('/').pop()!;
                a.click();
              }}
            >
              دانلود
            </button>
          </div>
          <pre className="max-h-[520px] overflow-auto rounded-2xl border border-white/10 bg-black/50 p-4 text-xs leading-6 text-slate-200" dir="ltr">{f.src}</pre>
        </div>
      </div>
    </div>
  );
}
