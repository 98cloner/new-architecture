import { useSyncExternalStore } from 'react';
import { STORAGE_KEY } from '@new-arch/perf-core';
import { glassSupported, type RendererPerf } from '../glass';
import { createFlagStore, type FlagSnapshot } from './flagStore';

/** Browser singleton: reads `?perf=` and localStorage['liquid-gpu:perf'] once, detects capabilities, exposes `window.__perf`. */
const w = window as unknown as { __perf?: unknown; __perfFlags?: FlagSnapshot; __glassProfile?: boolean };
let url: string | null = null, stored: string | null = null;
try { url = new URLSearchParams(location.search).get('perf'); } catch { /* no location */ }
try { stored = localStorage.getItem(STORAGE_KEY); } catch { /* storage blocked */ }

export const flagStore = createFlagStore({
  url, stored,
  capabilities: {
    webgpu: 'gpu' in navigator,
    'html-in-canvas': glassSupported(),
    webkit: /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent),
    'scroll-timeline': typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: scroll()') === true,
    'offscreen-canvas': typeof OffscreenCanvas !== 'undefined',
  },
});
// timestamp-query is a property of the adapter: detect it asynchronously and re-resolve.
navigator.gpu?.requestAdapter().then((a) => { if (a) flagStore.setCapabilities({ 'timestamp-query': a.features.has('timestamp-query') }); }, () => {});

// gpuProfiling drives the renderer's existing FrameProfiler hook (window.__glassProfile). Never clobber an externally set `true`.
let ownedProfile = false;
const sync = () => {
  const s = flagStore.getSnapshot();
  w.__perfFlags = s;
  if (s.effective.gpuProfiling) { w.__glassProfile = true; ownedProfile = true; } else if (ownedProfile) { w.__glassProfile = false; ownedProfile = false; }
};
flagStore.subscribe(sync); sync();
w.__perf = { set: (spec: string) => flagStore.set(spec), reset: () => flagStore.reset(), legacy: () => flagStore.legacy(), snapshot: () => flagStore.getSnapshot() };

export const usePerfFlags = (): FlagSnapshot => useSyncExternalStore(flagStore.subscribe, flagStore.getSnapshot);
/** The slice of the effective snapshot the renderer understands. The renderer never sees React state or the store. */
export const rendererPerf = (s: FlagSnapshot): RendererPerf => ({ bindGroupCache: s.effective.bindGroupCache });
