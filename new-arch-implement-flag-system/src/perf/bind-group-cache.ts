/// <reference types="@webgpu/types" />
/**
 * BindGroup + BindGroupLayout cache (Phase 3.3).
 *
 * Audit of the original renderer: `frame()` called `device.createBindGroup()` for every glass group on every frame,
 * `updateBackdrop()` created one per backdrop update and `blit()` one per blit. Bind groups are cheap-ish objects but
 * creation validates every resource and allocates on the GPU process side — pure waste when the resources did not
 * change.
 *
 * Key = layout id + the ids of the bound resources (e.g. `uniformBufferId + textureViewId + samplerId`). An entry lives
 * until one of its resources is `evict`ed (texture re-allocated on resize, buffer destroyed).
 *
 * `getBindGroupLayout(i)` on an `layout: 'auto'` pipeline returns a *new* JS object every call, which would make every
 * key unique; `LayoutCache` memoises it per (pipeline, index).
 */

let nextResourceId = 1;
const ids = new WeakMap<object, number>();

/** Stable numeric id for any GPU object (buffer, texture view, sampler, layout …). */
export function resourceId(o: object): number {
  let id = ids.get(o);
  if (id === undefined) {
    id = nextResourceId++;
    ids.set(o, id);
  }
  return id;
}

const layouts = new WeakMap<GPURenderPipeline | GPUComputePipeline, GPUBindGroupLayout[]>();

/** Memoised `pipeline.getBindGroupLayout(index)` so layout identity (and so cache keys) is stable. */
export function cachedBindGroupLayout(pipeline: GPURenderPipeline | GPUComputePipeline, index: number): GPUBindGroupLayout {
  let arr = layouts.get(pipeline);
  if (!arr) layouts.set(pipeline, (arr = []));
  return (arr[index] ??= pipeline.getBindGroupLayout(index));
}

/** A resource bound at consecutive binding slots 0..n-1 (the renderer's convention). */
export type Bindable = GPUBuffer | GPUTextureView | GPUSampler;

export interface BindGroupCacheStats {
  hits: number;
  misses: number;
  evictions: number;
  live: number;
}

export class BindGroupCache {
  private map = new Map<string, { group: GPUBindGroup; deps: number[] }>();
  private byResource = new Map<number, Set<string>>();
  readonly stats: BindGroupCacheStats = { hits: 0, misses: 0, evictions: 0, live: 0 };

  /** `enabled=false` makes every call create a fresh group — the legacy behaviour, for A/B benchmarks. */
  constructor(
    private readonly device: GPUDevice,
    public enabled = true,
  ) {}

  get(layout: GPUBindGroupLayout, resources: readonly Bindable[], label?: string): GPUBindGroup {
    if (!this.enabled) {
      this.stats.misses++;
      return this.create(layout, resources, label);
    }
    const deps = resources.map(resourceId);
    const key = `${resourceId(layout)}|${deps.join(',')}`;
    const hit = this.map.get(key);
    if (hit) {
      this.stats.hits++;
      return hit.group;
    }
    this.stats.misses++;
    const group = this.create(layout, resources, label);
    this.map.set(key, { group, deps });
    for (const d of deps) {
      let s = this.byResource.get(d);
      if (!s) this.byResource.set(d, (s = new Set()));
      s.add(key);
    }
    this.stats.live = this.map.size;
    return group;
  }

  /** Drop every group that references `resource` (call when a texture/buffer is destroyed or replaced). */
  evict(resource: object): void {
    const id = ids.get(resource);
    if (id === undefined) return;
    const keys = this.byResource.get(id);
    if (!keys) return;
    for (const k of keys) {
      if (this.map.delete(k)) this.stats.evictions++;
    }
    this.byResource.delete(id);
    this.stats.live = this.map.size;
  }

  clear(): void {
    this.map.clear();
    this.byResource.clear();
    this.stats.live = 0;
  }

  resetStats(): void {
    this.stats.hits = this.stats.misses = this.stats.evictions = 0;
  }

  private create(layout: GPUBindGroupLayout, resources: readonly Bindable[], label?: string): GPUBindGroup {
    return this.device.createBindGroup({
      label,
      layout,
      entries: resources.map((r, binding) => ({
        binding,
        resource: isBuffer(r) ? { buffer: r } : (r as GPUTextureView | GPUSampler),
      })),
    });
  }
}

const isBuffer = (r: Bindable): r is GPUBuffer => typeof GPUBuffer !== 'undefined' && r instanceof GPUBuffer;
