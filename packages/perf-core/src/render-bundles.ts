/// <reference types="@webgpu/types" />
/**
 * GPURenderBundle cache (Phase 3.2).
 *
 * A glass shape / layer whose pipeline, bind group and vertex count do not change between frames needs the same
 * three commands every frame (setPipeline, setBindGroup, draw). A bundle records them once; the frame then issues a
 * single `executeBundles`. Uniform *contents* may still change — that is a queue.writeBuffer, not a command.
 *
 * Constraints encoded here (spec): bundles cannot hold `setScissorRect` / `setViewport`, and after `executeBundles`
 * the pass resets that state — so callers set the scissor *before every* executeBundles call.
 *
 * Honest cost model: for a 4-vertex quad the saving is a few JS→GPU-process commands per item. It pays off when many
 * stable items are drawn per frame (≥ ~20 glass panels); the Benchmark Lab measures it, and the flag is OFF by default.
 */
import { resourceId } from './bind-group-cache';

export interface BundleSpec {
  pipeline: GPURenderPipeline;
  bindGroup: GPUBindGroup;
  vertexCount: number;
  instanceCount?: number;
}

export class RenderBundleCache {
  private map = new Map<string, GPURenderBundle>();
  readonly stats = { hits: 0, builds: 0 };

  constructor(
    private readonly device: GPUDevice,
    private readonly colorFormats: GPUTextureFormat[],
    public enabled = true,
  ) {}

  /** Returns a bundle for the spec, building it on first use; `null` when disabled. */
  get(spec: BundleSpec): GPURenderBundle | null {
    if (!this.enabled) return null;
    const key = `${resourceId(spec.pipeline)}|${resourceId(spec.bindGroup)}|${spec.vertexCount}|${spec.instanceCount ?? 1}`;
    const hit = this.map.get(key);
    if (hit) {
      this.stats.hits++;
      return hit;
    }
    const enc = this.device.createRenderBundleEncoder({ colorFormats: this.colorFormats, label: 'liquid-static-bundle' });
    enc.setPipeline(spec.pipeline);
    enc.setBindGroup(0, spec.bindGroup);
    enc.draw(spec.vertexCount, spec.instanceCount ?? 1);
    const bundle = enc.finish();
    this.map.set(key, bundle);
    this.stats.builds++;
    return bundle;
  }

  /** Bundles are keyed by bind-group identity, so evicting the bind group naturally orphans its bundle. */
  prune(max = 512): void {
    if (this.map.size <= max) return;
    const drop = this.map.size - max;
    let i = 0;
    for (const k of this.map.keys()) {
      if (i++ >= drop) break;
      this.map.delete(k);
    }
  }

  clear(): void {
    this.map.clear();
  }
}
