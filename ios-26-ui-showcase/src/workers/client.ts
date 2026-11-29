import ComputeWorker from './compute.worker?worker&inline';
import type {MaskRes, Metrics, Req, Res, SeriesRes} from './compute.worker';
export type {Metrics, SeriesRes, MaskRes};

type Distribute<T> = T extends unknown ? Omit<T, 'id'> : never;
let worker: Worker | null = null, nextId = 1, messages = 0;
const pending = new Map<number, {ok: (v: unknown) => void; fail: (e: Error) => void}>();
const metricSubs = new Set<(m: Metrics) => void>();
const stats = new Set<() => void>();

function boot(): Worker | null {
  if (worker || typeof Worker === 'undefined') return worker;
  worker = new ComputeWorker();
  worker.onmessage = (e: MessageEvent<Res>) => {
    messages++;
    const m = e.data;
    if (m.type === 'metrics') metricSubs.forEach((f) => f(m.data));
    else {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.type === 'error') p?.fail(new Error(m.message)); else p?.ok(m.data);
    }
    stats.forEach((f) => f());
  };
  return worker;
}

/** Posts a request to the compute worker and resolves with its reply. */
export function compute<T>(req: Distribute<Req>, transfer: Transferable[] = []): Promise<T> {
  const w = boot();
  if (!w) return Promise.reject(new Error('Web Workers are unavailable'));
  const id = nextId++;
  return new Promise<T>((ok, fail) => {
    pending.set(id, {ok: ok as (v: unknown) => void, fail});
    w.postMessage({...req, id}, transfer);
  });
}

/** Subscribes to the worker's live metrics stream; the stream runs while anyone listens. */
export function subscribeMetrics(fn: (m: Metrics) => void, every = 1400) {
  metricSubs.add(fn);
  if (metricSubs.size === 1) compute({type: 'start', every}).catch(() => {});
  return () => {
    metricSubs.delete(fn);
    if (!metricSubs.size) compute({type: 'stop'}).catch(() => {});
  };
}

export const workerStats = {
  supported: typeof Worker !== 'undefined',
  messages: () => messages,
  subscribe: (fn: () => void) => { stats.add(fn); return () => { stats.delete(fn); }; },
};
