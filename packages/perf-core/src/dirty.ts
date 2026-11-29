/**
 * DirtyTracker — retained-mode dirty flags (Phase 1).
 *
 * Problem it replaces: every frame the renderer re-read every property of every layer / glass shape and compared it
 * with last frame's value (O(shapes × properties) per frame, even when nothing moved).
 *
 * Model: each tracked object owns a small integer handle. Its *setters* call `mark(handle, bits)` only when a value
 * really changed (the equality check runs once, at write time, on the single property that was written). The frame
 * loop then iterates the dirty list — O(dirty), not O(all) — and skips everything else.
 *
 * Framework-free, no DOM. Lives in @liquid-gpu/core (packages/core/src/dirty.ts).
 */

export const DirtyFlag = {
  NONE: 0,
  /** Position / matrix changed (cheap: one uniform write, no re-capture). */
  TRANSFORM: 1 << 0,
  /** Box size changed (texture / uniform layout / bounds may change). */
  SIZE: 1 << 1,
  /** The pixels of the element changed (needs a new HTML-in-Canvas capture). */
  CONTENT: 1 << 2,
  /** Opacity, radius, tint, press, glow … (uniform write only). */
  STYLE: 1 << 3,
  /** visible / display toggled. */
  VISIBILITY: 1 << 4,
  /** z-order changed (items must be re-sorted). */
  ORDER: 1 << 5,
  ALL: 0x3f,
} as const;

export type DirtyBits = number;

export interface DirtyTrackerOptions {
  /** Fired once when the tracker goes from clean to dirty (use it to schedule exactly one frame). */
  onDirty?: () => void;
}

export class DirtyTracker {
  private flags = new Uint8Array(64);
  private alive = new Uint8Array(64);
  private list: number[] = [];
  private freeIds: number[] = [];
  private nextId = 0;
  private liveCount = 0;
  /** Bumped on every mark(); lets callers cheaply detect "anything happened since I last looked". */
  version = 0;
  /** Lifetime counters (diagnostics / benchmarks). */
  readonly stats = { marks: 0, redundantMarks: 0, drained: 0 };

  constructor(private readonly opts: DirtyTrackerOptions = {}) {}

  /** Allocate a handle. New objects start fully dirty (they have never been drawn). */
  register(initial: DirtyBits = DirtyFlag.ALL): number {
    const id = this.freeIds.pop() ?? this.nextId++;
    if (id >= this.flags.length) this.grow(id + 1);
    this.alive[id] = 1;
    this.flags[id] = 0;
    this.liveCount++;
    if (initial) this.mark(id, initial);
    return id;
  }

  unregister(id: number): void {
    if (!this.alive[id]) return;
    this.alive[id] = 0;
    this.flags[id] = 0; // stale list entries are skipped (alive/flags check) when drained
    this.freeIds.push(id);
    this.liveCount--;
  }

  /** OR `bits` into the object's flags. O(1). */
  mark(id: number, bits: DirtyBits): void {
    if (!bits || !this.alive[id]) return;
    const prev = this.flags[id]!;
    this.stats.marks++;
    if ((prev & bits) === bits) {
      this.stats.redundantMarks++;
      return;
    }
    if (prev === 0) {
      const wasClean = this.list.length === 0;
      this.list.push(id);
      this.flags[id] = prev | bits;
      this.version++;
      if (wasClean) this.opts.onDirty?.();
      return;
    }
    this.flags[id] = prev | bits;
    this.version++;
  }

  /** Mark every live object (global change: appearance, DPR, device loss). O(n) but rare. */
  markAll(bits: DirtyBits): void {
    for (let id = 0; id < this.nextId; id++) if (this.alive[id]) this.mark(id, bits);
  }

  flagsOf(id: number): DirtyBits {
    return this.flags[id] ?? 0;
  }

  isDirty(id: number, mask: DirtyBits = DirtyFlag.ALL): boolean {
    return ((this.flags[id] ?? 0) & mask) !== 0;
  }

  get anyDirty(): boolean {
    return this.list.length > 0;
  }

  get dirtyCount(): number {
    return this.list.length;
  }

  get size(): number {
    return this.liveCount;
  }

  /** Visit dirty objects without clearing. O(dirty). */
  forEachDirty(cb: (id: number, bits: DirtyBits) => void): void {
    for (const id of this.list) {
      const b = this.flags[id]!;
      if (b && this.alive[id]) cb(id, b);
    }
  }

  /** Clear one object's flags (the id stays in the list until `endFrame`, where it is skipped). */
  clear(id: number): void {
    this.flags[id] = 0;
  }

  /** Visit dirty objects and clear them. Marks made *during* the walk survive to the next frame. */
  drain(cb: (id: number, bits: DirtyBits) => void): number {
    const current = this.list;
    this.list = [];
    let n = 0;
    for (const id of current) {
      const b = this.flags[id]!;
      if (!b || !this.alive[id]) continue;
      this.flags[id] = 0;
      cb(id, b);
      n++;
    }
    this.stats.drained += n;
    return n;
  }

  /** Drop all flags without visiting (after a full redraw). */
  clearAll(): void {
    for (const id of this.list) this.flags[id] = 0;
    this.list.length = 0;
  }

  private grow(min: number): void {
    let n = this.flags.length;
    while (n < min) n *= 2;
    const f = new Uint8Array(n);
    f.set(this.flags);
    this.flags = f;
    const a = new Uint8Array(n);
    a.set(this.alive);
    this.alive = a;
  }
}

// ------------------------------------------------------------------------------------------------ write-time diff helpers
// Run once per *setter call* (not once per frame per property).

export interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** TRANSFORM for a moved origin, SIZE for a resized box; 0 if identical. */
export function rectDirtyBits(a: RectLike | undefined, b: RectLike | undefined): DirtyBits {
  if (a === b) return 0;
  if (!a || !b) return DirtyFlag.TRANSFORM | DirtyFlag.SIZE;
  let bits = 0;
  if (a.x !== b.x || a.y !== b.y) bits |= DirtyFlag.TRANSFORM;
  if (a.width !== b.width || a.height !== b.height) bits |= DirtyFlag.SIZE;
  return bits;
}

export function matrixEquals(a: DOMMatrixReadOnly | undefined, b: DOMMatrixReadOnly | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.a === b.a && a.b === b.b && a.c === b.c && a.d === b.d && a.e === b.e && a.f === b.f && a.is2D === b.is2D;
}

export function shallowEquals(a: object | null | undefined, b: object | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a) as (keyof typeof a)[];
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== (b as typeof a)[k]) return false;
  return true;
}
