/**
 * Page instrumentation injected BEFORE app scripts (Playwright addInitScript). It only observes: it wraps WebGPU
 * prototype methods to count calls, and (on request) copies the presented canvas texture back for pixel comparison.
 * The app is identical in every A/B arm; instrumentation overhead is therefore common to both arms.
 *
 * Counters (window.__bench):
 *   bindGroups     createBindGroup calls that reached the browser (i.e. AFTER the app's own cache)
 *   textures/liveTexBytes/peakTexBytes  estimated texture memory (format bytes x size x mips; ignores driver padding)
 *   renderPasses/computePasses/draws/submits/writeBuffers/captures(drawElementImageToTexture)
 */
(() => {
  const B = (window.__bench = {
    bindGroups: 0, textures: 0, liveTexBytes: 0, peakTexBytes: 0, renderPasses: 0, computePasses: 0,
    draws: 0, submits: 0, writeBuffers: 0, captures: 0, encoders: 0,
  });
  if (!('gpu' in navigator)) return;
  const BPP = { r8unorm: 1, rg8unorm: 2, rgba8unorm: 4, 'rgba8unorm-srgb': 4, bgra8unorm: 4, r16float: 2, rg16float: 4, rgba16float: 8, r32float: 4, rg32float: 8, rgba32float: 16, depth24plus: 4, depth32float: 4, 'depth24plus-stencil8': 4 };
  const wrap = (proto, name, fn) => {
    if (!proto || !proto[name]) return;
    const orig = proto[name];
    proto[name] = function (...a) { return fn.call(this, orig, a); };
  };
  const sizes = new WeakMap();
  wrap(GPUDevice.prototype, 'createBindGroup', function (o, a) { B.bindGroups++; return o.apply(this, a); });
  wrap(GPUDevice.prototype, 'createCommandEncoder', function (o, a) { B.encoders++; return o.apply(this, a); });
  wrap(GPUDevice.prototype, 'createTexture', function (o, a) {
    const t = o.apply(this, a), d = a[0];
    const s = Array.isArray(d.size) ? d.size : [d.size.width, d.size.height ?? 1, d.size.depthOrArrayLayers ?? 1];
    const mips = d.mipLevelCount ?? 1;
    let bytes = (BPP[d.format] ?? 4) * s[0] * (s[1] ?? 1) * (s[2] ?? 1);
    if (mips > 1) bytes *= 4 / 3;
    sizes.set(t, bytes);
    B.textures++; B.liveTexBytes += bytes; B.peakTexBytes = Math.max(B.peakTexBytes, B.liveTexBytes);
    return t;
  });
  wrap(GPUTexture.prototype, 'destroy', function (o, a) {
    const b = sizes.get(this);
    if (b) { B.liveTexBytes -= b; sizes.delete(this); }
    return o.apply(this, a);
  });
  wrap(GPUCommandEncoder.prototype, 'beginRenderPass', function (o, a) { B.renderPasses++; return o.apply(this, a); });
  wrap(GPUCommandEncoder.prototype, 'beginComputePass', function (o, a) { B.computePasses++; return o.apply(this, a); });
  for (const m of ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect'])
    wrap(GPURenderPassEncoder.prototype, m, function (o, a) { B.draws++; return o.apply(this, a); });
  wrap(GPUQueue.prototype, 'writeBuffer', function (o, a) { B.writeBuffers++; return o.apply(this, a); });
  wrap(GPUQueue.prototype, 'drawElementImageToTexture', function (o, a) { B.captures++; return o.apply(this, a); });

  // ---- presented-frame readback (correctness checks) -------------------------------------------------------------
  let device = null, lastTex = null, lastCfg = null, seq = 0;
  // Dawn aborts every later mapAsync ("A valid external Instance reference no longer exists") once the GPUAdapter is
  // garbage-collected. The showcase renderer does not retain its adapter, so we do it here (default ON; disable with
  // window.__noRetainAdapter = true before load) to make readback and the renderer's own timestamp profiler work.
  wrap(GPUAdapter.prototype, 'requestDevice', async function (o, a) { if (!window.__noRetainAdapter) (window.__keepAdapter ??= []).push(this); device = await o.apply(this, a); return device; });
  wrap(GPUCanvasContext.prototype, 'configure', function (o, a) { lastCfg = a[0]; return o.call(this, { ...a[0], usage: (a[0].usage ?? 0x10) | 0x01 /* COPY_SRC */ }); });
  wrap(GPUCanvasContext.prototype, 'getCurrentTexture', function (o, a) { return (lastTex = o.apply(this, a)); });
  const submit = GPUQueue.prototype.submit;
  GPUQueue.prototype.submit = function (bufs) {
    B.submits++;
    const r = submit.call(this, bufs);
    if (window.__wantSnap && lastTex && device) {
      const t = lastTex, w = t.width, h = t.height, bpr = Math.ceil((w * 4) / 256) * 256, my = ++seq;
      const buf = device.createBuffer({ size: bpr * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = device.createCommandEncoder();
      enc.copyTextureToBuffer({ texture: t }, { buffer: buf, bytesPerRow: bpr }, [w, h]);
      submit.call(this, [enc.finish()]);
      buf.mapAsync(GPUMapMode.READ).then(() => {
        if (my < (window.__snap?.seq ?? 0)) { buf.destroy(); return; }
        const src = new Uint8Array(buf.getMappedRange()), out = new Uint8Array(w * h * 4);
        const bgra = (lastCfg?.format ?? t.format).startsWith('bgra');
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const i = y * bpr + x * 4, o = (y * w + x) * 4;
          out[o] = src[i + (bgra ? 2 : 0)]; out[o + 1] = src[i + 1]; out[o + 2] = src[i + (bgra ? 0 : 2)]; out[o + 3] = src[i + 3];
        }
        window.__snap = { seq: my, w, h, rgba: out };
        buf.unmap(); buf.destroy();
      }).catch((e) => { window.__snapError = String(e); });
    } else if (window.__wantSnap) window.__snapSkip = { tex: !!lastTex, dev: !!device };
    return r;
  };
})();
