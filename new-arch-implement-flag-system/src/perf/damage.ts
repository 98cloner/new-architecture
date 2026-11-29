/**
 * Damage-region bookkeeping for retained-mode compositing (Phase 1 "real frame skip").
 *
 * The compositor keeps a persistent scene texture. When something changes only the *damage rectangle* (union of the
 * old and new bounds of every dirty item) is repainted. Every item whose bounds do not intersect the rectangle is
 * dropped from the render queue entirely — it records no GPU command at all.
 */

/** [x0, y0, x1, y1] in CSS px. */
export type Bounds = [number, number, number, number];

export const EMPTY_BOUNDS = (): Bounds => [Infinity, Infinity, -Infinity, -Infinity];

export const isEmptyBounds = (b: Bounds): boolean => b[2] <= b[0] || b[3] <= b[1];

export function unionInto(a: Bounds, b: Bounds): Bounds {
  if (b[0] < a[0]) a[0] = b[0];
  if (b[1] < a[1]) a[1] = b[1];
  if (b[2] > a[2]) a[2] = b[2];
  if (b[3] > a[3]) a[3] = b[3];
  return a;
}

export const boundsIntersect = (a: Bounds, b: Bounds): boolean => !(a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3]);

export function clampBounds(b: Bounds, w: number, h: number): Bounds {
  return [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(w, b[2]), Math.min(h, b[3])];
}

/** Axis-aligned bounds of a rect (x, y, w, h) after a 2D affine matrix [a b c d e f]. */
export function transformedBounds(m: { a: number; b: number; c: number; d: number; e: number; f: number }, w: number, h: number): Bounds {
  const xs = [m.e, m.a * w + m.e, m.c * h + m.e, m.a * w + m.c * h + m.e];
  const ys = [m.f, m.b * w + m.f, m.d * h + m.f, m.b * w + m.d * h + m.f];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function intersectBounds(a: Bounds, b: Bounds): Bounds {
  return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
}

/** CSS-px bounds → integer device-px scissor rect clamped to the target. */
export function toScissor(b: Bounds, dpr: number, targetW: number, targetH: number, pad = 1): { x: number; y: number; w: number; h: number } | null {
  const x = Math.max(0, Math.floor(b[0] * dpr) - pad);
  const y = Math.max(0, Math.floor(b[1] * dpr) - pad);
  const ex = Math.min(targetW, Math.ceil(b[2] * dpr) + pad);
  const ey = Math.min(targetH, Math.ceil(b[3] * dpr) + pad);
  return ex > x && ey > y ? { x, y, w: ex - x, h: ey - y } : null;
}

export class DamageRegion {
  readonly bounds: Bounds = EMPTY_BOUNDS();
  private _full = false;
  add(b: Bounds | null | undefined): void {
    if (b && !isEmptyBounds(b)) unionInto(this.bounds, b);
  }
  /** Force a full repaint (resize, appearance change, first frame). */
  addFull(): void {
    this._full = true;
  }
  get full(): boolean {
    return this._full;
  }
  get empty(): boolean {
    return !this._full && isEmptyBounds(this.bounds);
  }
  reset(): void {
    this.bounds[0] = this.bounds[1] = Infinity;
    this.bounds[2] = this.bounds[3] = -Infinity;
    this._full = false;
  }
}
