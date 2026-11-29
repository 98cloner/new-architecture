/// <reference types="@webgpu/types" />
/**
 * GPUQuerySet timestamp profiler (Phase 3.8).
 *
 * Answers "where is the frame time actually going?" by splitting it into
 *   - CPU encode          (performance.now around encoder creation + finish + submit, measured by the caller)
 *   - HTML-in-Canvas /    (CPU upload time measured by the caller around drawElementImageToTexture / copyExternalImage)
 *     texture upload
 *   - GPU pass durations  (this class: timestampWrites on each render pass, resolved into a ring of read-back buffers)
 *
 * Requires the `timestamp-query` device feature (request it in `adapter.requestDevice({requiredFeatures})`).
 * Browsers quantise timestamps (≈100 µs) unless started with "WebGPU developer features"; sub-100 µs passes read 0.
 */
export interface GpuPassTiming {
  label: string;
  ms: number;
}

interface Slot {
  buffer: GPUBuffer;
  labels: string[];
  pending: boolean;
}

export class GpuProfiler {
  static supported(device: GPUDevice): boolean {
    return device.features.has('timestamp-query');
  }

  private readonly querySet: GPUQuerySet;
  private readonly resolveBuf: GPUBuffer;
  private readonly slots: Slot[] = [];
  private labels: string[] = [];
  private cursor = 0;
  private slotIdx = 0;
  /** Smoothed average per label (ms). */
  readonly average = new Map<string, number>();
  readonly last = new Map<string, number>();

  constructor(
    device: GPUDevice,
    private readonly capacity = 64,
    ring = 3,
  ) {
    if (!GpuProfiler.supported(device)) throw new Error('timestamp-query feature not enabled on this device');
    this.querySet = device.createQuerySet({ type: 'timestamp', count: capacity * 2 });
    this.resolveBuf = device.createBuffer({ size: capacity * 2 * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    for (let i = 0; i < ring; i++) {
      this.slots.push({
        buffer: device.createBuffer({ size: capacity * 2 * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
        labels: [],
        pending: false,
      });
    }
  }

  /** Begin a frame's worth of timings. */
  beginFrame(): void {
    this.cursor = 0;
    this.labels = [];
  }

  /** `timestampWrites` for a render pass descriptor (undefined when the capacity is exhausted). */
  pass(label: string): GPURenderPassTimestampWrites | undefined {
    if (this.cursor >= this.capacity) return undefined;
    const i = this.cursor++;
    this.labels.push(label);
    return { querySet: this.querySet, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 };
  }

  /** Record the resolve + copy before `encoder.finish()`. Returns false when the ring is full (skip this frame). */
  resolve(encoder: GPUCommandEncoder): boolean {
    const slot = this.slots[this.slotIdx]!;
    if (slot.pending || this.cursor === 0) return false;
    const n = this.cursor * 2;
    encoder.resolveQuerySet(this.querySet, 0, n, this.resolveBuf, 0);
    encoder.copyBufferToBuffer(this.resolveBuf, 0, slot.buffer, 0, n * 8);
    slot.labels = this.labels.slice();
    slot.pending = true;
    this.slotIdx = (this.slotIdx + 1) % this.slots.length;
    return true;
  }

  /** Call after `queue.submit`. Non-blocking: results land in `last` / `average` a few frames later. */
  async collect(): Promise<GpuPassTiming[]> {
    const out: GpuPassTiming[] = [];
    for (const slot of this.slots) {
      if (!slot.pending) continue;
      try {
        await slot.buffer.mapAsync(GPUMapMode.READ);
      } catch {
        slot.pending = false;
        continue;
      }
      const t = new BigUint64Array(slot.buffer.getMappedRange().slice(0));
      slot.buffer.unmap();
      slot.pending = false;
      slot.labels.forEach((label, i) => {
        const ns = Number(t[i * 2 + 1]! - t[i * 2]!);
        const ms = ns > 0 ? ns / 1e6 : 0;
        out.push({ label, ms });
        this.last.set(label, ms);
        const prev = this.average.get(label);
        this.average.set(label, prev === undefined ? ms : prev * 0.9 + ms * 0.1);
      });
    }
    return out;
  }

  /** Sum of the latest per-label timings (ms). */
  get totalMs(): number {
    let s = 0;
    for (const v of this.last.values()) s += v;
    return s;
  }

  destroy(): void {
    this.querySet.destroy();
    this.resolveBuf.destroy();
    for (const s of this.slots) s.buffer.destroy();
  }
}

/** Split of one frame into the three suspects of the task description. */
export interface BottleneckReport {
  cpuEncodeMs: number;
  uploadMs: number;
  gpuMs: number;
  verdict: 'cpu-encode' | 'texture-upload' | 'fragment-shader' | 'balanced';
}

export function classifyBottleneck(cpuEncodeMs: number, uploadMs: number, gpuMs: number): BottleneckReport {
  const total = cpuEncodeMs + uploadMs + gpuMs || 1;
  const max = Math.max(cpuEncodeMs, uploadMs, gpuMs);
  let verdict: BottleneckReport['verdict'] = 'balanced';
  if (max / total > 0.5) verdict = max === cpuEncodeMs ? 'cpu-encode' : max === uploadMs ? 'texture-upload' : 'fragment-shader';
  return { cpuEncodeMs, uploadMs, gpuMs, verdict };
}
