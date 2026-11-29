/**
 * SceneDriver: one interface over "renderer on the main thread" and "renderer in a Worker", so scenarios and the
 * benchmark runner do not care where the GPU work happens.
 */
import { SceneModel, type SceneInit } from './model';
import { SceneRenderer, emptyMetrics, type FrameMetrics, type SceneFlags } from './renderer';
import RenderWorker from './worker?worker&inline';
import type { WorkerIn, WorkerOut } from './worker';

export interface DriverFrame {
  metrics: FrameMetrics;
  /** Main-thread ms spent producing this frame (scenario → render/post). The number the worker is meant to reduce. */
  mainMs: number;
  /** Bytes posted to the worker for this frame (0 on the main thread). */
  messageBytes: number;
}

export interface SceneDriver {
  readonly model: SceneModel;
  readonly kind: 'main' | 'worker';
  textureMemory: number;
  frame(): Promise<DriverFrame>;
  whenIdle(): Promise<void>;
  snapshot(): Promise<Uint8ClampedArray>;
  setFlags(f: SceneFlags): void;
  destroy(): void;
}

export async function createDriver(
  canvas: OffscreenCanvas | HTMLCanvasElement | null,
  init: SceneInit,
  flags: SceneFlags,
  worker: boolean,
): Promise<SceneDriver> {
  if (worker) return WorkerDriver.create(canvas, init, flags);
  const target = canvas ?? new OffscreenCanvas(Math.round(init.width * init.dpr), Math.round(init.height * init.dpr));
  const model = new SceneModel(init, flags.dirtyTracking);
  const renderer = await SceneRenderer.create(target, model, flags);
  return new MainDriver(model, renderer);
}

class MainDriver implements SceneDriver {
  readonly kind = 'main' as const;
  constructor(
    readonly model: SceneModel,
    private renderer: SceneRenderer,
  ) {}
  get textureMemory() {
    return this.renderer.textureMemory;
  }
  set textureMemory(_v: number) {}
  async frame(): Promise<DriverFrame> {
    const t = performance.now();
    const metrics = this.renderer.frame();
    return { metrics, mainMs: performance.now() - t, messageBytes: 0 };
  }
  whenIdle() {
    return this.renderer.whenIdle();
  }
  snapshot() {
    return this.renderer.snapshot();
  }
  setFlags(f: SceneFlags) {
    this.renderer.flags = f;
    this.model.tracking = f.dirtyTracking;
    this.renderer.invalidateAll();
  }
  destroy() {
    this.renderer.destroy();
  }
}

class WorkerDriver implements SceneDriver {
  readonly kind = 'worker' as const;
  textureMemory = 0;
  private seq = 0;
  private waiters = new Map<number, (m: WorkerOut) => void>();
  private constructor(
    readonly model: SceneModel,
    private worker: Worker,
    private flags: SceneFlags,
  ) {
    worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'error') console.error('[lab worker]', m.message);
      if ('seq' in m) this.waiters.get(m.seq)?.(m);
    };
  }
  static async create(canvas: OffscreenCanvas | HTMLCanvasElement | null, init: SceneInit, flags: SceneFlags): Promise<WorkerDriver> {
    const worker = new RenderWorker();
    const off =
      canvas instanceof HTMLCanvasElement
        ? canvas.transferControlToOffscreen()
        : (canvas ?? new OffscreenCanvas(Math.round(init.width * init.dpr), Math.round(init.height * init.dpr)));
    const driver = new WorkerDriver(new SceneModel(init, flags.dirtyTracking), worker, flags);
    const ready = new Promise<void>((resolve, reject) => {
      const onMsg = (e: MessageEvent<WorkerOut>) => {
        if (e.data.type === 'ready') {
          worker.removeEventListener('message', onMsg);
          resolve();
        } else if (e.data.type === 'error') {
          worker.removeEventListener('message', onMsg);
          reject(new Error(e.data.message));
        }
      };
      worker.addEventListener('message', onMsg);
    });
    const msg: WorkerIn = { type: 'init', canvas: off, init, flags };
    worker.postMessage(msg, [off]);
    await ready;
    return driver;
  }
  private request<T extends WorkerOut>(send: (seq: number) => void): Promise<T> {
    const seq = ++this.seq;
    return new Promise<T>((resolve) => {
      this.waiters.set(seq, (m) => {
        this.waiters.delete(seq);
        resolve(m as T);
      });
      send(seq);
    });
  }
  async frame(): Promise<DriverFrame> {
    const t = performance.now();
    const tracking = this.flags.dirtyTracking;
    // Dirty list + new values only (or, in legacy mode, the whole tree).
    const packed = tracking ? this.model.packDirty() : this.model.packAll();
    if (tracking) this.model.tracker.clearAll();
    const bytes = packed.byteLength;
    const mainMs = performance.now() - t;
    let postMs = 0;
    const res = await this.request<Extract<WorkerOut, { type: 'metrics' }>>((seq) => {
      const tt = performance.now();
      this.worker.postMessage({ type: 'frame', seq, packed } satisfies WorkerIn, [packed.buffer]);
      postMs = performance.now() - tt;
    });
    this.textureMemory = res.textureMemory;
    return { metrics: res.m, mainMs: mainMs + postMs, messageBytes: bytes };
  }
  async whenIdle() {
    await this.request<Extract<WorkerOut, { type: 'idle' }>>((seq) => this.worker.postMessage({ type: 'idle', seq } satisfies WorkerIn));
  }
  async snapshot() {
    const r = await this.request<Extract<WorkerOut, { type: 'snapshot' }>>((seq) => this.worker.postMessage({ type: 'snapshot', seq } satisfies WorkerIn));
    return r.pixels;
  }
  setFlags(f: SceneFlags) {
    this.flags = f;
    this.model.tracking = f.dirtyTracking;
    this.worker.postMessage({ type: 'flags', flags: f } satisfies WorkerIn);
  }
  destroy() {
    void this.request<Extract<WorkerOut, { type: 'destroyed' }>>((seq) => this.worker.postMessage({ type: 'destroy', seq } satisfies WorkerIn)).then(() => this.worker.terminate());
  }
}

export { emptyMetrics };
