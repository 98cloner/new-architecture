/**
 * LayoutBatcher — FastDOM-style read/write phases (Phase 2).
 *
 * Layout thrashing = interleaving DOM reads (offsetWidth, getBoundingClientRect, getComputedStyle) with DOM/style
 * writes. Each read after a write forces a *synchronous* style recalc + layout. WebKit is the least forgiving.
 *
 * Contract: within one animation frame ALL queued reads run first, then ALL queued writes. A read scheduled from
 * inside a write is deferred to the next frame (never run after a write in the same frame); a write scheduled from
 * inside a read runs in this frame's write phase. So the browser performs at most one layout per frame.
 */
export type Task = () => void;

export interface BatcherEnv {
  raf: (cb: () => void) => number;
  caf: (id: number) => void;
}

const defaultEnv = (): BatcherEnv => ({
  raf: (cb) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : (setTimeout(cb, 16) as unknown as number)),
  caf: (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)),
});

export class LayoutBatcher {
  private reads: Task[] = [];
  private writes: Task[] = [];
  private nextReads: Task[] = [];
  private scheduled = 0;
  private flushing: 'idle' | 'read' | 'write' = 'idle';
  /** Counters for tests / the lab. */
  readonly stats = { flushes: 0, reads: 0, writes: 0, deferredReads: 0 };

  constructor(private readonly env: BatcherEnv = defaultEnv()) {}

  read(fn: Task): void {
    if (this.flushing === 'write') {
      this.nextReads.push(fn);
      this.stats.deferredReads++;
    } else this.reads.push(fn);
    this.schedule();
  }

  write(fn: Task): void {
    this.writes.push(fn);
    this.schedule();
  }

  /** Promise helper: resolves with the value read in the next read phase. */
  measure<T>(fn: () => T): Promise<T> {
    return new Promise<T>((resolve, reject) =>
      this.read(() => {
        try {
          resolve(fn());
        } catch (e) {
          reject(e);
        }
      }),
    );
  }

  /** Run a write that must be visible to the next frame's reads. */
  mutate<T>(fn: () => T): Promise<T> {
    return new Promise<T>((resolve, reject) =>
      this.write(() => {
        try {
          resolve(fn());
        } catch (e) {
          reject(e);
        }
      }),
    );
  }

  get pending(): boolean {
    return this.reads.length + this.writes.length + this.nextReads.length > 0;
  }

  /** Synchronous flush (tests, or teardown). */
  flush(): void {
    if (this.flushing !== 'idle') return;
    if (this.scheduled) {
      this.env.caf(this.scheduled);
      this.scheduled = 0;
    }
    this.run();
  }

  private schedule(): void {
    if (this.scheduled || this.flushing !== 'idle') return;
    this.scheduled = this.env.raf(() => {
      this.scheduled = 0;
      this.run();
    });
  }

  private run(): void {
    this.stats.flushes++;
    this.flushing = 'read';
    // Reads may enqueue more reads (same phase) and writes (later phase).
    for (let i = 0; i < this.reads.length; i++) {
      this.stats.reads++;
      safe(this.reads[i]!);
    }
    this.reads.length = 0;
    this.flushing = 'write';
    for (let i = 0; i < this.writes.length; i++) {
      this.stats.writes++;
      safe(this.writes[i]!);
    }
    this.writes.length = 0;
    this.flushing = 'idle';
    if (this.nextReads.length) {
      this.reads = this.nextReads;
      this.nextReads = [];
    }
    if (this.pending) this.schedule();
  }
}

function safe(fn: Task): void {
  try {
    fn();
  } catch (e) {
    console.error('[liquid-gpu] layout task failed', e);
  }
}

/** Page-wide instance used by components. */
export const layout = new LayoutBatcher();
