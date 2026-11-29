/**
 * SceneModel — CPU-side scene state with *explicit setters* that mark dirty bits (Phase 1).
 *
 * The same model class runs on the main thread and, as a replica, inside the render Worker (Phase 3.1). The main
 * thread only ships `packDirty()` records (a handful of floats per changed object) — never the whole tree.
 */
import { DirtyFlag, DirtyTracker, type DirtyBits } from '@new-arch/perf-core';
import type { Bounds } from '@new-arch/perf-core';

export type CaptureRole = 'sharp' | 'backdrop';

/** floats per packed record: kind, index, bits, a, b, c, d, radius, press, opacity */
export const PACK_STRIDE = 10;

abstract class Tracked {
  handle = -1;
  index = 0;
  /** bounds currently on screen (what the previous frame drew) — part of the next damage rect. */
  drawn: Bounds | null = null;
  bounds: Bounds = [0, 0, 0, 0];
  constructor(protected readonly model: SceneModel) {}
  protected mark(bits: DirtyBits): void {
    if (this.model.tracking) this.model.tracker.mark(this.handle, bits);
  }
}

export class GlassState extends Tracked {
  readonly kind = 0;
  private _cx = 0;
  private _cy = 0;
  private _w = 0;
  private _h = 0;
  private _radius = 0;
  private _press = 0;
  private _opacity = 1;
  get cx() {
    return this._cx;
  }
  set cx(v: number) {
    if (v !== this._cx) {
      this._cx = v;
      this.mark(DirtyFlag.TRANSFORM);
    }
  }
  get cy() {
    return this._cy;
  }
  set cy(v: number) {
    if (v !== this._cy) {
      this._cy = v;
      this.mark(DirtyFlag.TRANSFORM);
    }
  }
  get w() {
    return this._w;
  }
  set w(v: number) {
    if (v !== this._w) {
      this._w = v;
      this.mark(DirtyFlag.SIZE);
    }
  }
  get h() {
    return this._h;
  }
  set h(v: number) {
    if (v !== this._h) {
      this._h = v;
      this.mark(DirtyFlag.SIZE);
    }
  }
  get radius() {
    return this._radius;
  }
  set radius(v: number) {
    if (v !== this._radius) {
      this._radius = v;
      this.mark(DirtyFlag.STYLE);
    }
  }
  get press() {
    return this._press;
  }
  set press(v: number) {
    if (v !== this._press) {
      this._press = v;
      this.mark(DirtyFlag.STYLE);
    }
  }
  get opacity() {
    return this._opacity;
  }
  set opacity(v: number) {
    if (v !== this._opacity) {
      this._opacity = v;
      this.mark(DirtyFlag.STYLE);
    }
  }
  computeBounds(): Bounds {
    const s = 1 + 0.04 * this._press;
    const reach = 8 + 3 * 14 + 4;
    const hw = (this._w / 2) * s + reach;
    const hh = (this._h / 2) * s + reach;
    this.bounds = [this._cx - hw, this._cy - hh, this._cx + hw, this._cy + hh + 8];
    return this.bounds;
  }
}

export class LayerState extends Tracked {
  readonly kind = 1;
  role: CaptureRole = 'sharp';
  /** Bumped when the element's pixels change (HTML-in-Canvas `onpaint` for this element). */
  contentVersion = 0;
  private _x = 0;
  private _y = 0;
  private _w = 0;
  private _h = 0;
  private _radius = 0;
  private _opacity = 1;
  get x() {
    return this._x;
  }
  set x(v: number) {
    if (v !== this._x) {
      this._x = v;
      this.mark(DirtyFlag.TRANSFORM);
    }
  }
  get y() {
    return this._y;
  }
  set y(v: number) {
    if (v !== this._y) {
      this._y = v;
      this.mark(DirtyFlag.TRANSFORM);
    }
  }
  get w() {
    return this._w;
  }
  set w(v: number) {
    if (v !== this._w) {
      this._w = v;
      this.mark(DirtyFlag.SIZE | DirtyFlag.CONTENT);
    }
  }
  get h() {
    return this._h;
  }
  set h(v: number) {
    if (v !== this._h) {
      this._h = v;
      this.mark(DirtyFlag.SIZE | DirtyFlag.CONTENT);
    }
  }
  get radius() {
    return this._radius;
  }
  set radius(v: number) {
    if (v !== this._radius) {
      this._radius = v;
      this.mark(DirtyFlag.STYLE);
    }
  }
  get opacity() {
    return this._opacity;
  }
  set opacity(v: number) {
    if (v !== this._opacity) {
      this._opacity = v;
      this.mark(DirtyFlag.STYLE);
    }
  }
  /** The element's pixels changed (text edit, image decode …). */
  invalidateContent(): void {
    this.contentVersion++;
    this.mark(DirtyFlag.CONTENT);
  }
  computeBounds(): Bounds {
    this.bounds = [this._x, this._y, this._x + this._w, this._y + this._h];
    return this.bounds;
  }
}

export interface SceneInit {
  width: number;
  height: number;
  dpr: number;
  glassCount: number;
  layerCount: number;
  /** false = never touch the canvas swapchain (benchmarks on adapters whose present path breaks async fences). */
  present?: boolean;
}

export class SceneModel {
  readonly glass: GlassState[] = [];
  readonly layers: LayerState[] = [];
  readonly byHandle: (GlassState | LayerState | undefined)[] = [];
  readonly tracker: DirtyTracker;

  constructor(
    readonly init: SceneInit,
    /** false = legacy mode: setters do not mark, the renderer diffs everything every frame. */
    public tracking: boolean,
    onDirty?: () => void,
  ) {
    this.tracker = new DirtyTracker({ onDirty });
    const { width: W, height: H } = init;
    for (let i = 0; i < init.layerCount; i++) {
      const l = new LayerState(this);
      l.index = i;
      l.handle = this.tracker.register();
      this.byHandle[l.handle] = l;
      if (i === 0) {
        l.w = W;
        l.h = H;
      } else {
        const cw = W * 0.86;
        const ch = Math.max(120, H * 0.17);
        l.w = cw;
        l.h = ch;
        l.x = (W - cw) / 2;
        l.y = 40 + ((i - 1) * (H - 80 - ch)) / Math.max(1, init.layerCount - 2);
        l.radius = 26;
        l.role = i % 2 === 0 ? 'backdrop' : 'sharp';
      }
      l.computeBounds();
      this.layers.push(l);
    }
    // Glass pills on a grid, drawn over the cards.
    const cols = Math.max(1, Math.ceil(Math.sqrt((init.glassCount * W) / H)));
    const rows = Math.ceil(init.glassCount / cols);
    const cellW = W / cols;
    const cellH = H / rows;
    for (let i = 0; i < init.glassCount; i++) {
      const g = new GlassState(this);
      g.index = i;
      g.handle = this.tracker.register();
      this.byHandle[g.handle] = g;
      const c = i % cols;
      const r = Math.floor(i / cols);
      g.cx = cellW * (c + 0.5);
      g.cy = cellH * (r + 0.5);
      g.w = Math.min(cellW * 0.72, 150);
      g.h = Math.min(cellH * 0.5, 56);
      g.radius = g.h / 2;
      g.computeBounds();
      this.glass.push(g);
    }
  }

  /** Dirty list → packed Float32 records (the only thing the main thread sends to the worker per frame). */
  packDirty(): Float32Array {
    const out: number[] = [];
    this.tracker.forEachDirty((h, bits) => {
      const it = this.byHandle[h];
      if (it) this.packOne(out, it, bits);
    });
    return Float32Array.from(out);
  }

  /** Legacy: the whole tree, every frame. */
  packAll(): Float32Array {
    const out: number[] = [];
    for (const l of this.layers) this.packOne(out, l, DirtyFlag.ALL);
    for (const g of this.glass) this.packOne(out, g, DirtyFlag.ALL);
    return Float32Array.from(out);
  }

  private packOne(out: number[], it: GlassState | LayerState, bits: number): void {
    if (it.kind === 0) out.push(0, it.index, bits, it.cx, it.cy, it.w, it.h, it.radius, it.press, it.opacity);
    else out.push(1, it.index, bits, it.x, it.y, it.w, it.h, it.radius, it.contentVersion, it.opacity);
  }

  /** Apply packed records through the normal setters (so the replica marks its own dirty bits). */
  applyPacked(p: Float32Array): void {
    for (let o = 0; o + PACK_STRIDE <= p.length; o += PACK_STRIDE) {
      const kind = p[o]!;
      const idx = p[o + 1]!;
      if (kind === 0) {
        const g = this.glass[idx];
        if (!g) continue;
        g.cx = p[o + 3]!;
        g.cy = p[o + 4]!;
        g.w = p[o + 5]!;
        g.h = p[o + 6]!;
        g.radius = p[o + 7]!;
        g.press = p[o + 8]!;
        g.opacity = p[o + 9]!;
      } else {
        const l = this.layers[idx];
        if (!l) continue;
        l.x = p[o + 3]!;
        l.y = p[o + 4]!;
        l.w = p[o + 5]!;
        l.h = p[o + 6]!;
        l.radius = p[o + 7]!;
        l.opacity = p[o + 9]!;
        if (p[o + 8]! !== l.contentVersion) l.invalidateContent();
        l.contentVersion = p[o + 8]!;
      }
    }
  }
}
