/// <reference types="@webgpu/types" />
/**
 * SceneRenderer — the Benchmark Lab's WebGPU compositor. Runs unchanged on the main thread or inside a Worker.
 *
 * It re-implements the repo's "capture once + compositor move" structure (layer textures → half-res mip backdrop →
 * glass) and exposes every optimisation as a flag, so each phase can be A/B-ed on the same scene:
 *
 *   dirtyTracking   walk the dirty list instead of re-deriving + re-uploading every shape every frame
 *   frameSkip       return before creating a GPUCommandEncoder when nothing is dirty
 *   damageCulling   persistent textures + damage rectangle: items outside never reach the encoder
 *   bindGroupCache  BindGroup cache keyed by resource ids
 *   renderBundles   pre-recorded bundles, one executeBundles per pass
 *   adaptiveCapture capture texture resolution follows on-screen size / role
 *   gpuProfiling    timestamp queries around each pass
 */
import { BindGroupCache, cachedBindGroupLayout } from '../perf/bind-group-cache';
import { RenderBundleCache } from '../perf/render-bundles';
import { captureSize, DEFAULT_CAPTURE_POLICY, textureBytes } from '../perf/adaptive-capture';
import { DamageRegion, boundsIntersect, toScissor, type Bounds } from '../perf/damage';
import { DirtyFlag } from '../perf/dirty';
import { GpuProfiler } from '../perf/gpu-profiler';
import { CLEAR_WGSL, DOWN_WGSL, GLASS_WGSL, LAYER_WGSL } from './shaders';
import type { GlassState, LayerState, SceneModel } from './model';

export interface SceneFlags {
  dirtyTracking: boolean;
  frameSkip: boolean;
  damageCulling: boolean;
  bindGroupCache: boolean;
  renderBundles: boolean;
  adaptiveCapture: boolean;
  gpuProfiling: boolean;
}

export const LEGACY_SCENE_FLAGS: SceneFlags = {
  dirtyTracking: false,
  frameSkip: false,
  damageCulling: false,
  bindGroupCache: false,
  renderBundles: false,
  adaptiveCapture: false,
  gpuProfiling: false,
};

export interface FrameMetrics {
  skipped: boolean;
  /** CPU ms: dirty walk + uploads + encoding + submit. */
  cpuMs: number;
  /** Part of cpuMs spent capturing / uploading layer textures. */
  uploadMs: number;
  layerDraws: number;
  glassDraws: number;
  passes: number;
  /** Items that were NOT encoded because they were outside the damage rect. */
  culled: number;
  bindGroupsCreated: number;
  bindGroupHits: number;
  /** device pixels repainted in the glass stage. */
  damagePx: number;
  /** device-side pass time (needs timestamp-query), 0 when unavailable. */
  gpuMs: number;
  /** per-pass GPU ms (labels: layers / backdrop / glass), timestamp-query only. */
  passMs?: Record<string, number>;
}

export const emptyMetrics = (): FrameMetrics => ({
  skipped: false,
  cpuMs: 0,
  uploadMs: 0,
  layerDraws: 0,
  glassDraws: 0,
  passes: 0,
  culled: 0,
  bindGroupsCreated: 0,
  bindGroupHits: 0,
  damagePx: 0,
  gpuMs: 0,
});

type Canvas2D = OffscreenCanvas;

interface LayerGpu {
  texture: GPUTexture | null;
  view: GPUTextureView | null;
  ubo: GPUBuffer;
  texW: number;
  texH: number;
  scale: number;
  capturedVersion: number;
  capturedW: number;
  capturedH: number;
  captured: boolean;
  data: Float32Array<ArrayBuffer>;
}

interface GlassGpu {
  ubo: GPUBuffer;
  data: Float32Array<ArrayBuffer>;
}

const BLEND: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
};

export class SceneRenderer {
  readonly bindGroups: BindGroupCache;
  readonly bundles: RenderBundleCache;
  readonly damage = new DamageRegion();
  readonly profiler: GpuProfiler | null = null;
  /** Total layer texture memory currently allocated (bytes). */
  textureMemory = 0;

  private ctx: GPUCanvasContext;
  private format: GPUTextureFormat;
  private sampler: GPUSampler;
  private layerPipe: GPURenderPipeline;
  private glassPipe: GPURenderPipeline;
  private downPipe: GPURenderPipeline;
  private clearPipe: GPURenderPipeline;
  private globalUbo: GPUBuffer;
  private layerGpu = new Map<LayerState, LayerGpu>();
  private glassGpu = new Map<GlassState, GlassGpu>();
  private layersTex!: GPUTexture;
  private layersView!: GPUTextureView;
  private finalTex!: GPUTexture;
  private finalView!: GPUTextureView;
  private backdrop!: GPUTexture;
  private backdropAll!: GPUTextureView;
  private backdropLevels: GPUTextureView[] = [];
  private devW: number;
  private devH: number;
  private needFull = true;
  private scratch: Canvas2D;
  private scratchCtx: OffscreenCanvasRenderingContext2D;
  private frameNo = 0;

  static async create(canvas: OffscreenCanvas | HTMLCanvasElement, model: SceneModel, flags: SceneFlags): Promise<SceneRenderer> {
    if (!('gpu' in navigator) || !navigator.gpu) throw new Error('WebGPU is not available in this context');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No WebGPU adapter');
    const wantTs = flags.gpuProfiling && adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({ requiredFeatures: wantTs ? ['timestamp-query'] : [] });
    const r = new SceneRenderer(canvas, device, model, flags);
    r.adapter = adapter; // keep the adapter (and its instance) alive for the renderer's lifetime
    return r;
  }
  adapter: GPUAdapter | null = null;

  private constructor(
    readonly canvas: OffscreenCanvas | HTMLCanvasElement,
    readonly device: GPUDevice,
    readonly model: SceneModel,
    public flags: SceneFlags,
  ) {
    const { width, height, dpr } = model.init;
    this.devW = Math.round(width * dpr);
    this.devH = Math.round(height * dpr);
    canvas.width = this.devW;
    canvas.height = this.devH;
    this.ctx = canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device, format: this.format, alphaMode: 'premultiplied', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.bindGroups = new BindGroupCache(device, flags.bindGroupCache);
    this.bundles = new RenderBundleCache(device, [this.format], flags.renderBundles);
    if (GpuProfiler.supported(device)) this.profiler = new GpuProfiler(device);

    const mk = (code: string, label: string, targets: GPUColorTargetState[], strip: boolean) => {
      const module = device.createShaderModule({ code, label });
      return device.createRenderPipeline({
        label,
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets },
        primitive: strip ? { topology: 'triangle-strip' } : undefined,
      });
    };
    this.layerPipe = mk(LAYER_WGSL, 'lab-layer', [{ format: this.format, blend: BLEND }], true);
    this.glassPipe = mk(GLASS_WGSL, 'lab-glass', [{ format: this.format, blend: BLEND }], true);
    this.downPipe = mk(DOWN_WGSL, 'lab-down', [{ format: 'rgba8unorm' }], false);
    this.clearPipe = mk(CLEAR_WGSL, 'lab-clear', [{ format: this.format }], false);
    this.globalUbo = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    this.scratch = new OffscreenCanvas(8, 8);
    this.scratchCtx = this.scratch.getContext('2d', { willReadFrequently: false })!;
    this.allocTargets();
    for (const l of model.layers) this.layerGpu.set(l, this.newLayerGpu());
    for (const g of model.glass) this.glassGpu.set(g, { ubo: device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), data: new Float32Array(16) });
  }

  private newLayerGpu(): LayerGpu {
    return {
      texture: null,
      view: null,
      ubo: this.device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      texW: 0,
      texH: 0,
      scale: 0,
      capturedVersion: -1,
      capturedW: 0,
      capturedH: 0,
      captured: false,
      data: new Float32Array(8),
    };
  }

  // ------------------------------------------------------------------------------------------------ targets
  private allocTargets(): void {
    const d = this.device;
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;
    this.layersTex = d.createTexture({ label: 'lab-layers', size: [this.devW, this.devH], format: this.format, usage });
    this.layersView = this.layersTex.createView();
    this.finalTex = d.createTexture({ label: 'lab-final', size: [this.devW, this.devH], format: this.format, usage });
    this.finalView = this.finalTex.createView();
    const bw = Math.max(1, Math.ceil(this.devW * 0.5));
    const bh = Math.max(1, Math.ceil(this.devH * 0.5));
    const levels = Math.min(9, Math.floor(Math.log2(Math.max(bw, bh))) + 1);
    this.backdrop = d.createTexture({ label: 'lab-backdrop', size: [bw, bh], mipLevelCount: levels, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    this.backdropLevels = [];
    for (let i = 0; i < levels; i++) this.backdropLevels.push(this.backdrop.createView({ baseMipLevel: i, mipLevelCount: 1 }));
    this.backdropAll = this.backdrop.createView();
    const { width, height, dpr } = this.model.init;
    d.queue.writeBuffer(this.globalUbo, 0, new Float32Array([width, height, dpr, 0, bw, bh, levels, 0.5]));
  }

  // ------------------------------------------------------------------------------------------------ capture
  /** Stand-in for `drawElementImageToTexture`: rasterise the element with Canvas2D and upload it. */
  private capture(l: LayerState, gpu: LayerGpu): void {
    const dpr = this.model.init.dpr;
    let scale = dpr;
    if (this.flags.adaptiveCapture) {
      const policy = { ...DEFAULT_CAPTURE_POLICY, maxDimension: this.device.limits.maxTextureDimension2D };
      // 'backdrop' layers are only seen through the half-resolution glass backdrop: 1 device px / CSS px is already
      // twice the sampling density. 'sharp' layers keep full DPR unless they exceed the pixel budget.
      const cap = l.role === 'backdrop' ? Math.min(dpr, 1) : dpr;
      scale = Math.min(cap, captureSize(l.w, l.h, dpr, policy, gpu.scale).scale);
      if (gpu.scale > 0 && Math.abs(scale - gpu.scale) / gpu.scale <= policy.hysteresis) scale = gpu.scale;
    }
    const w = Math.max(1, Math.round(l.w * scale));
    const h = Math.max(1, Math.round(l.h * scale));
    if (!gpu.texture || gpu.texW !== w || gpu.texH !== h) {
      if (gpu.texture) {
        this.bindGroups.evict(gpu.view!);
        this.textureMemory -= textureBytes(gpu.texW, gpu.texH);
        gpu.texture.destroy();
      }
      gpu.texture = this.device.createTexture({
        label: `lab-layer-${l.index}`,
        size: [w, h],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      gpu.view = gpu.texture.createView();
      gpu.texW = w;
      gpu.texH = h;
      gpu.scale = scale;
      this.textureMemory += textureBytes(w, h);
    }
    if (this.scratch.width !== w || this.scratch.height !== h) {
      this.scratch.width = w;
      this.scratch.height = h;
    }
    paintLayer(this.scratchCtx, w, h, scale, l.index, l.contentVersion);
    this.device.queue.copyExternalImageToTexture({ source: this.scratch, flipY: false }, { texture: gpu.texture }, [w, h]);
    gpu.capturedVersion = l.contentVersion;
    gpu.capturedW = l.w;
    gpu.capturedH = l.h;
    gpu.captured = true;
  }

  // ------------------------------------------------------------------------------------------------ uniforms
  private writeLayer(l: LayerState, gpu: LayerGpu): void {
    const d = gpu.data;
    d[0] = l.x;
    d[1] = l.y;
    d[2] = l.w;
    d[3] = l.h;
    d[4] = l.opacity;
    d[5] = l.radius;
    this.device.queue.writeBuffer(gpu.ubo, 0, d);
  }

  private writeGlass(g: GlassState, gpu: GlassGpu): void {
    const d = gpu.data;
    d[0] = g.cx;
    d[1] = g.cy;
    d[2] = g.w / 2;
    d[3] = g.h / 2;
    d[4] = g.radius;
    d[5] = g.press;
    d[6] = g.opacity;
    d[7] = 10; // blur radius (pt)
    d[8] = 0.1;
    d[9] = 0.2;
    d[10] = 0.5;
    d[11] = 0.06 * (1 + g.index % 3);
    const b = g.computeBounds();
    d[12] = b[0];
    d[13] = b[1];
    d[14] = b[2];
    d[15] = b[3];
    this.device.queue.writeBuffer(gpu.ubo, 0, d);
  }

  /** Legacy per-property diff, the thing Phase 1 removes: every frame, every property of every shape. */
  private legacyPrev = new Map<GlassState, number[]>();
  private legacyDiff(g: GlassState): boolean {
    let prev = this.legacyPrev.get(g);
    const cur = [g.cx, g.cy, g.w, g.h, g.radius, g.press, g.opacity, g.index, g.cx + g.w, g.cy + g.h, g.w * g.h, g.press * g.radius, g.opacity * g.w, g.cx * g.cy];
    if (!prev) {
      this.legacyPrev.set(g, cur);
      return true;
    }
    let changed = false;
    for (let i = 0; i < cur.length; i++) {
      if (cur[i] !== prev[i]) {
        changed = true;
        prev[i] = cur[i]!;
      }
    }
    return changed;
  }

  // ------------------------------------------------------------------------------------------------ frame
  invalidateAll(): void {
    this.needFull = true;
  }

  frame(): FrameMetrics {
    const t0 = performance.now();
    const f = this.flags;
    const m = emptyMetrics();
    const model = this.model;
    const bgBefore = { ...this.bindGroups.stats };
    this.bindGroups.enabled = f.bindGroupCache;
    this.bundles.enabled = f.renderBundles;
    const layerDamage = this.damage; // layers → backdrop region
    layerDamage.reset();
    const glassDamage: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
    const addGlassDamage = (b: Bounds | null) => {
      if (!b) return;
      glassDamage[0] = Math.min(glassDamage[0], b[0]);
      glassDamage[1] = Math.min(glassDamage[1], b[1]);
      glassDamage[2] = Math.max(glassDamage[2], b[2]);
      glassDamage[3] = Math.max(glassDamage[3], b[3]);
    };
    const toCapture: LayerState[] = [];
    let touched = 0;

    if (f.dirtyTracking) {
      // O(dirty): only objects whose setters fired are visited.
      model.tracker.drain((h, bits) => {
        const it = model.byHandle[h];
        if (!it) return;
        touched++;
        if (it.kind === 1) {
          const gpu = this.layerGpu.get(it)!;
          if (bits & (DirtyFlag.CONTENT | DirtyFlag.SIZE) || !gpu.captured) toCapture.push(it);
          layerDamage.add(it.drawn);
          layerDamage.add(it.computeBounds());
          this.writeLayer(it, gpu);
        } else {
          addGlassDamage(it.drawn);
          addGlassDamage(it.computeBounds());
          this.writeGlass(it, this.glassGpu.get(it)!);
        }
      });
    } else {
      // Legacy: diff every property of every shape and rewrite every uniform, every frame.
      layerDamage.addFull();
      for (const l of model.layers) {
        const gpu = this.layerGpu.get(l)!;
        if (!gpu.captured || gpu.capturedVersion !== l.contentVersion || gpu.capturedW !== l.w || gpu.capturedH !== l.h) toCapture.push(l);
        this.writeLayer(l, gpu);
        l.computeBounds();
        touched++;
      }
      for (const g of model.glass) {
        this.legacyDiff(g);
        this.writeGlass(g, this.glassGpu.get(g)!);
        touched++;
      }
    }

    // Capture / upload.
    const tu = performance.now();
    for (const l of toCapture) {
      this.capture(l, this.layerGpu.get(l)!);
      layerDamage.add(l.bounds);
    }
    m.uploadMs = performance.now() - tu;

    if (this.needFull) {
      layerDamage.addFull();
      this.needFull = false;
    }

    const nothing = layerDamage.empty && glassDamage[2] <= glassDamage[0];
    if (nothing && f.frameSkip) {
      m.skipped = true;
      m.culled = model.layers.length + model.glass.length;
      m.cpuMs = performance.now() - t0;
      return m;
    }

    const fullRedraw = !f.damageCulling || layerDamage.full || nothing;
    const W = model.init.width;
    const H = model.init.height;
    const dpr = model.init.dpr;
    const full: Bounds = [0, 0, W, H];
    const layerRegion: Bounds | null = fullRedraw ? full : layerDamage.empty ? null : ([...layerDamage.bounds] as Bounds);
    // Glass stage repaints the union of both damage sources.
    let glassRegion: Bounds | null = fullRedraw ? full : null;
    if (!fullRedraw) {
      const u: Bounds = [glassDamage[0], glassDamage[1], glassDamage[2], glassDamage[3]];
      if (layerRegion) {
        u[0] = Math.min(u[0], layerRegion[0]);
        u[1] = Math.min(u[1], layerRegion[1]);
        u[2] = Math.max(u[2], layerRegion[2]);
        u[3] = Math.max(u[3], layerRegion[3]);
      }
      glassRegion = u[2] > u[0] ? u : null;
    }

    const device = this.device;
    const prof = f.gpuProfiling ? this.profiler : null;
    prof?.beginFrame();
    const enc = device.createCommandEncoder({ label: 'lab-frame' });

    // ---- 1. layers → layersTex (only the layer damage region) + backdrop mips
    if (layerRegion) {
      const sc = toScissor(layerRegion, dpr, this.devW, this.devH, 2);
      if (sc) {
        const partial = !fullRedraw;
        const pass = enc.beginRenderPass({
          colorAttachments: [{ view: this.layersView, loadOp: partial ? 'load' : 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
          timestampWrites: prof?.pass('layers'),
        });
        pass.setScissorRect(sc.x, sc.y, sc.w, sc.h);
        if (partial) {
          pass.setPipeline(this.clearPipe);
          pass.draw(3);
        }
        const bundleList: GPURenderBundle[] = [];
        for (const l of model.layers) {
          const gpu = this.layerGpu.get(l)!;
          if (!gpu.captured || l.opacity <= 0) continue;
          if (partial && !boundsIntersect(l.bounds, layerRegion)) {
            m.culled++;
            continue;
          }
          const bg = this.bindGroups.get(cachedBindGroupLayout(this.layerPipe, 0), [this.globalUbo, gpu.ubo, gpu.view!, this.sampler], 'lab-layer-bg');
          const bundle = this.bundles.get({ pipeline: this.layerPipe, bindGroup: bg, vertexCount: 4 });
          if (bundle) bundleList.push(bundle);
          else {
            pass.setPipeline(this.layerPipe);
            pass.setBindGroup(0, bg);
            pass.draw(4);
          }
          m.layerDraws++;
          l.drawn = l.bounds;
        }
        if (bundleList.length) {
          pass.setScissorRect(sc.x, sc.y, sc.w, sc.h);
          pass.executeBundles(bundleList);
        }
        pass.end();
        m.passes++;
        this.updateBackdrop(enc, layerRegion, fullRedraw, prof, m);
      }
    }

    // ---- 2. glass stage → finalTex, then present
    if (glassRegion) {
      const sc = toScissor(glassRegion, dpr, this.devW, this.devH, 2);
      if (sc) {
        // Restore the damaged area from the layer composite, then draw only the glass that intersects it.
        enc.copyTextureToTexture({ texture: this.layersTex, origin: { x: sc.x, y: sc.y } }, { texture: this.finalTex, origin: { x: sc.x, y: sc.y } }, { width: sc.w, height: sc.h });
        m.damagePx = sc.w * sc.h;
        const draw: GlassState[] = [];
        for (const g of model.glass) {
          if (g.opacity <= 0) continue;
          if (!fullRedraw && !boundsIntersect(g.bounds, glassRegion)) {
            m.culled++;
            continue;
          }
          draw.push(g);
        }
        if (draw.length) {
          const pass = enc.beginRenderPass({
            colorAttachments: [{ view: this.finalView, loadOp: 'load', storeOp: 'store' }],
            timestampWrites: prof?.pass('glass'),
          });
          pass.setScissorRect(sc.x, sc.y, sc.w, sc.h);
          const bundleList: GPURenderBundle[] = [];
          for (const g of draw) {
            const gpu = this.glassGpu.get(g)!;
            const bg = this.bindGroups.get(cachedBindGroupLayout(this.glassPipe, 0), [this.globalUbo, gpu.ubo, this.backdropAll, this.sampler], 'lab-glass-bg');
            const bundle = this.bundles.get({ pipeline: this.glassPipe, bindGroup: bg, vertexCount: 4 });
            if (bundle) bundleList.push(bundle);
            else {
              pass.setPipeline(this.glassPipe);
              pass.setBindGroup(0, bg);
              pass.draw(4);
            }
            m.glassDraws++;
            g.drawn = g.bounds;
          }
          if (bundleList.length) {
            pass.setScissorRect(sc.x, sc.y, sc.w, sc.h);
            pass.executeBundles(bundleList);
          }
          pass.end();
          m.passes++;
        }
        // Items that were fully inside the region but are now removed need no bookkeeping; those outside keep `drawn`.
        if (model.init.present !== false) enc.copyTextureToTexture({ texture: this.finalTex }, { texture: this.ctx.getCurrentTexture() }, { width: this.devW, height: this.devH });
      }
    }

    if (prof) prof.resolve(enc);
    device.queue.submit([enc.finish()]);
    if (prof) void prof.collect();
    m.gpuMs = prof?.totalMs ?? 0;
    if (prof) m.passMs = Object.fromEntries(prof.last);
    this.frameNo++;
    m.bindGroupsCreated = this.bindGroups.stats.misses - bgBefore.misses;
    m.bindGroupHits = this.bindGroups.stats.hits - bgBefore.hits;
    this.bundles.prune();
    void touched;
    m.cpuMs = performance.now() - t0;
    return m;
  }

  private updateBackdrop(enc: GPUCommandEncoder, region: Bounds, full: boolean, prof: GpuProfiler | null, m: FrameMetrics): void {
    const levels = this.backdropLevels.length;
    const dpr = this.model.init.dpr;
    const layout = cachedBindGroupLayout(this.downPipe, 0);
    for (let i = 0; i < levels; i++) {
      const src = i === 0 ? this.layersView : this.backdropLevels[i - 1]!;
      const bg = this.bindGroups.get(layout, [src, this.sampler], 'lab-down-bg');
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: this.backdropLevels[i]!, loadOp: full ? 'clear' : 'load', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
        timestampWrites: i === 0 ? prof?.pass('backdrop') : undefined,
      });
      if (!full) {
        // Damage rect in this level's texels (+2 texel pad per level for the bilinear/box footprint).
        const k = 0.5 * dpr / 2 ** i;
        const pad = 2;
        const tw = Math.max(1, Math.ceil((this.devW * 0.5) / 2 ** i));
        const th = Math.max(1, Math.ceil((this.devH * 0.5) / 2 ** i));
        const x0 = Math.max(0, Math.floor(region[0] * k) - pad);
        const y0 = Math.max(0, Math.floor(region[1] * k) - pad);
        const x1 = Math.min(tw, Math.ceil(region[2] * k) + pad);
        const y1 = Math.min(th, Math.ceil(region[3] * k) + pad);
        if (x1 > x0 && y1 > y0) pass.setScissorRect(x0, y0, x1 - x0, y1 - y0);
        else pass.setScissorRect(0, 0, 1, 1);
      }
      pass.setPipeline(this.downPipe);
      pass.setBindGroup(0, bg);
      pass.draw(3);
      pass.end();
      m.passes++;
    }
  }

  private fence: GPUBuffer | null = null;
  /**
   * Resolves when all submitted GPU work has finished. `queue.onSubmittedWorkDone()` is used when it works; some
   * Chromium builds reject it on OffscreenCanvas-only pages ("external Instance reference"), so a 4-byte
   * copy + mapAsync fence (which orders after prior submissions) is the fallback.
   */
  async whenIdle(): Promise<void> {
    if (!this.fenceFallback) {
      try {
        await this.device.queue.onSubmittedWorkDone();
        return;
      } catch {
        this.fenceFallback = true;
      }
    }
    this.fence ??= this.device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const src = this.device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_SRC });
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(src, 0, this.fence, 0, 4);
    this.device.queue.submit([enc.finish()]);
    await this.fence.mapAsync(GPUMapMode.READ);
    this.fence.unmap();
    src.destroy();
  }
  private fenceFallback = false;

  /** Read back the presented image (for the visual-equivalence test). */
  async snapshot(): Promise<Uint8ClampedArray> {
    const bytesPerRow = Math.ceil((this.devW * 4) / 256) * 256;
    const buf = this.device.createBuffer({ size: bytesPerRow * this.devH, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = this.device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: this.finalTex }, { buffer: buf, bytesPerRow }, { width: this.devW, height: this.devH });
    this.device.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buf.getMappedRange());
    const out = new Uint8ClampedArray(this.devW * this.devH * 4);
    const bgra = this.format === 'bgra8unorm';
    for (let y = 0; y < this.devH; y++) {
      for (let x = 0; x < this.devW; x++) {
        const s = y * bytesPerRow + x * 4;
        const o = (y * this.devW + x) * 4;
        out[o] = src[bgra ? s + 2 : s]!;
        out[o + 1] = src[s + 1]!;
        out[o + 2] = src[bgra ? s : s + 2]!;
        out[o + 3] = src[s + 3]!;
      }
    }
    buf.unmap();
    buf.destroy();
    return out;
  }

  destroy(): void {
    for (const g of this.layerGpu.values()) {
      g.texture?.destroy();
      g.ubo.destroy();
    }
    for (const g of this.glassGpu.values()) g.ubo.destroy();
    this.layersTex.destroy();
    this.finalTex.destroy();
    this.backdrop.destroy();
    this.globalUbo.destroy();
    this.profiler?.destroy();
    this.bindGroups.clear();
    this.bundles.clear();
    this.device.destroy();
  }
}

// ------------------------------------------------------------------------------------------------ fake "HTML" content
/** Deterministic colourful content (cards with blocks/text lines) — what HTML-in-Canvas would have captured. */
export function paintLayer(c: OffscreenCanvasRenderingContext2D, w: number, h: number, scale: number, index: number, version: number): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, w, h);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  const cw = w / scale;
  const ch = h / scale;
  if (index === 0) {
    const g = c.createLinearGradient(0, 0, cw, ch);
    g.addColorStop(0, '#0ea5e9');
    g.addColorStop(0.5, '#a855f7');
    g.addColorStop(1, '#f97316');
    c.fillStyle = g;
    c.fillRect(0, 0, cw, ch);
    for (let i = 0; i < 28; i++) {
      c.fillStyle = `hsla(${(i * 47 + version * 9) % 360},90%,60%,0.55)`;
      c.beginPath();
      c.arc(((i * 97) % cw), ((i * 181) % ch), 26 + ((i * 13) % 60), 0, Math.PI * 2);
      c.fill();
    }
    return;
  }
  c.fillStyle = `hsl(${(index * 62 + version * 17) % 360},70%,${index % 2 ? 94 : 22}%)`;
  c.fillRect(0, 0, cw, ch);
  c.fillStyle = index % 2 ? '#111827' : '#f9fafb';
  c.font = '600 18px system-ui, sans-serif';
  c.fillText(`Card ${index} · v${version}`, 18, 32);
  for (let i = 0; i < 5; i++) {
    c.globalAlpha = 0.35;
    c.fillRect(18, 52 + i * 18, cw * (0.9 - i * 0.12), 8);
  }
  c.globalAlpha = 1;
}
