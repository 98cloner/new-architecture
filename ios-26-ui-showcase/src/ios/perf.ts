import {useDeferredValue, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties} from 'react';
import {compute, subscribeMetrics, workerStats, type MaskRes, type Metrics, type SeriesRes} from '../workers/client';
import {paintWorkletSupported, registerSquirclePaint, ticks} from '../worklets/worklets';

/** Live metrics, produced and paced by the Web Worker. Updates arrive a few times per second. */
export function useMetrics(enabled = true): Metrics & {history: number[]} {
  const [state, set] = useState<Metrics & {history: number[]}>({cpu: 42, rps: 1840, p95: 112, queue: 12, errors: 0.32, at: 0, history: []});
  useEffect(() => (enabled ? subscribeMetrics((m) => set((s) => ({...m, history: [...s.history.slice(-23), m.rps]}))) : undefined), [enabled]);
  return state;
}

/** Chart geometry computed in the worker. */
export function useSeries(seed: number, n: number, w: number, h: number, bias = 0.5): SeriesRes | null {
  const [res, set] = useState<SeriesRes | null>(null);
  useEffect(() => {
    let live = true;
    compute<SeriesRes>({type: 'series', seed, n, w, h, bias}).then((r) => live && set(r)).catch(() => {});
    return () => { live = false; };
  }, [seed, n, w, h, bias]);
  return res;
}

/** Ranks a catalogue in the worker; the query is deferred so typing never waits on a result. */
export function useRank(items: {id: string; text: string}[], query: string): string[] | null {
  const [ready, setReady] = useState(false), [ids, set] = useState<string[] | null>(null), deferred = useDeferredValue(query), serial = useRef(0);
  useEffect(() => { compute({type: 'index', items}).then(() => setReady(true)).catch(() => {}); }, [items]);
  useEffect(() => {
    if (!ready) return;
    const mine = ++serial.current;
    compute<string[]>({type: 'rank', query: deferred}).then((r) => { if (mine === serial.current) set(r); }).catch(() => {});
  }, [ready, deferred]);
  return ids;
}

const masks = new Map<string, Promise<MaskRes & {url: string}>>();
/** The library's supercircle coverage rasterised off-thread into a CSS mask. Returns a style once ready. */
export function useSupercircleMask(w: number, h: number, r: number): CSSProperties | undefined {
  const [url, set] = useState<string>();
  useEffect(() => {
    const dpr = Math.min(3, window.devicePixelRatio || 2), key = `${w}x${h}/${r}@${dpr}`;
    let p = masks.get(key);
    if (!p) {
      p = compute<MaskRes>({type: 'mask', w, h, r, dpr, curve: 'continuous'}).then((m) => ({...m, url: URL.createObjectURL(m.blob)}));
      masks.set(key, p);
    }
    let live = true;
    p.then((m) => live && set(m.url)).catch(() => {});
    return () => { live = false; };
  }, [w, h, r]);
  return url ? {maskImage: `url(${url})`, WebkitMaskImage: `url(${url})`, maskSize: '100% 100%', WebkitMaskSize: '100% 100%'} : undefined;
}

/** The measured cost of the last mask generations (for the Glass Lab report). */
export async function timeMask(w: number, h: number, r: number) {
  const m = await compute<MaskRes>({type: 'mask', w, h, r, dpr: Math.min(3, window.devicePixelRatio || 2), curve: 'continuous'});
  return {url: URL.createObjectURL(m.blob), took: m.took};
}

let paintState: 'idle' | 'ready' | 'unsupported' = 'idle';
const paintListeners = new Set<() => void>();
/** True once the `ios-squircle` paint worklet is registered. */
export function usePaintWorklet(): boolean {
  useEffect(() => {
    if (paintState !== 'idle') return;
    registerSquirclePaint().then((ok) => { paintState = ok ? 'ready' : 'unsupported'; paintListeners.forEach((l) => l()); });
  }, []);
  return useSyncExternalStore((l) => { paintListeners.add(l); return () => { paintListeners.delete(l); }; }, () => paintState === 'ready');
}
export const paintWorkletAvailable = paintWorkletSupported;

/**
 * Style for a surface with iOS continuous corners.
 *  - plain DOM (`dom`): the paint worklet mask when registered
 *  - inside a GlassRoot: native `corner-shape: squircle`, which survives HTML-in-Canvas snapshots (a `paint()` mask would not)
 */
export function squircle(ready: boolean, radius: number, dom: boolean): CSSProperties {
  if (dom && ready) return {'--squircle-radius': radius, maskImage: 'paint(ios-squircle)', WebkitMaskImage: 'paint(ios-squircle)'} as CSSProperties;
  return {borderRadius: radius, cornerShape: 'squircle'} as CSSProperties;
}

export const useTicksEnabled = () => useSyncExternalStore(ticks.subscribe, ticks.enabled);
export const useWorkerMessages = () => useSyncExternalStore(workerStats.subscribe, workerStats.messages);
