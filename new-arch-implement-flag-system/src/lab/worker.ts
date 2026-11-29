/// <reference lib="webworker" />
/**
 * Render Worker (Phase 3.1, experimental, flag `workerRenderer`).
 * Owns the GPUDevice, command encoder, pipelines and the OffscreenCanvas. The main thread only sends packed dirty
 * records (see SceneModel.packDirty) — never the tree.
 */
import { SceneModel, type SceneInit } from './model';
import { SceneRenderer, type FrameMetrics, type SceneFlags } from './renderer';

export type WorkerIn =
  | { type: 'init'; canvas: OffscreenCanvas; init: SceneInit; flags: SceneFlags }
  | { type: 'frame'; seq: number; packed: Float32Array }
  | { type: 'flags'; flags: SceneFlags }
  | { type: 'idle'; seq: number }
  | { type: 'snapshot'; seq: number }
  | { type: 'destroy'; seq: number };

export type WorkerOut =
  | { type: 'ready' }
  | { type: 'metrics'; seq: number; m: FrameMetrics; textureMemory: number }
  | { type: 'idle'; seq: number }
  | { type: 'snapshot'; seq: number; pixels: Uint8ClampedArray }
  | { type: 'destroyed'; seq: number }
  | { type: 'error'; message: string };

let renderer: SceneRenderer | null = null;
let model: SceneModel | null = null;
const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  try {
    switch (msg.type) {
      case 'init': {
        model = new SceneModel(msg.init, msg.flags.dirtyTracking);
        renderer = await SceneRenderer.create(msg.canvas, model, msg.flags);
        post({ type: 'ready' });
        break;
      }
      case 'flags': {
        if (renderer && model) {
          renderer.flags = msg.flags;
          model.tracking = msg.flags.dirtyTracking;
          renderer.invalidateAll();
        }
        break;
      }
      case 'frame': {
        if (!renderer || !model) return;
        model.applyPacked(msg.packed);
        const m = renderer.frame();
        post({ type: 'metrics', seq: msg.seq, m, textureMemory: renderer.textureMemory });
        break;
      }
      case 'idle': {
        await renderer?.whenIdle();
        post({ type: 'idle', seq: msg.seq });
        break;
      }
      case 'snapshot': {
        if (!renderer) return;
        const pixels = await renderer.snapshot();
        post({ type: 'snapshot', seq: msg.seq, pixels }, [pixels.buffer]);
        break;
      }
      case 'destroy': {
        // Drain the queue before tearing the device down (destroying with work in flight can take the GPU process
        // down on software adapters), then acknowledge so the main thread can terminate the worker.
        await renderer?.whenIdle().catch(() => {});
        renderer?.destroy();
        renderer = null;
        post({ type: 'destroyed', seq: msg.seq });
        break;
      }
    }
  } catch (err) {
    post({ type: 'error', message: String((err as Error)?.stack ?? err) });
  }
};
