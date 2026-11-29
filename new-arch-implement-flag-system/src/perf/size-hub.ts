/**
 * SizeObserverHub — ONE ResizeObserver for every sheet / glass / layer (Phase 2).
 *
 * Before: each `useLocalRect`, `Glass`, layer, slider … created its own ResizeObserver and re-measured with
 * offsetWidth / getBoundingClientRect inside the callback. In WebKit each observer delivery runs in the rendering
 * update, and a read after any write from a sibling callback forces a synchronous layout.
 *
 * Now: the RO callback only *records* `borderBoxSize` (no layout read — the browser already computed it). Records are
 * coalesced per element and flushed once per animation frame, in the LayoutBatcher's read phase; subscribers get a
 * size only when it changed by more than `epsilon`. Subscribers must perform writes through `layout.write`.
 */
import { layout, type LayoutBatcher } from './layout-batcher';

export interface SizeInfo {
  width: number;
  height: number;
}

export type SizeCallback = (size: SizeInfo, el: Element) => void;

interface Entry {
  last: SizeInfo | null;
  pending: SizeInfo | null;
  subs: Set<SizeCallback>;
}

export class SizeObserverHub {
  private ro: ResizeObserver | null = null;
  private entries = new Map<Element, Entry>();
  private dirty = new Set<Element>();
  private flushQueued = false;
  readonly stats = { roCallbacks: 0, deliveries: 0, coalesced: 0 };

  constructor(
    private readonly batcher: LayoutBatcher = layout,
    /** Minimum change (CSS px) that triggers a delivery. Sub-pixel jitter is dropped. */
    private readonly epsilon = 0.01,
    /** Extra frames to wait before delivering (debounce). 0 = deliver in the next rAF read phase. */
    private readonly debounceFrames = 0,
  ) {}

  observe(el: Element, cb: SizeCallback): () => void {
    this.ro ??= new ResizeObserver((records) => this.onRecords(records));
    let e = this.entries.get(el);
    if (!e) {
      e = { last: null, pending: null, subs: new Set() };
      this.entries.set(el, e);
      this.ro.observe(el, { box: 'border-box' });
    } else if (e.last) {
      // Late subscriber: replay the known size (in the next read phase) so it never misses the initial value.
      const known = e.last;
      this.batcher.read(() => e!.subs.has(cb) && cb(known, el));
    }
    e.subs.add(cb);
    return () => {
      const cur = this.entries.get(el);
      if (!cur) return;
      cur.subs.delete(cb);
      if (cur.subs.size === 0) {
        this.ro?.unobserve(el);
        this.entries.delete(el);
        this.dirty.delete(el);
      }
    };
  }

  private onRecords(records: ResizeObserverEntry[]): void {
    this.stats.roCallbacks++;
    for (const r of records) {
      const e = this.entries.get(r.target);
      if (!e) continue;
      const bb = r.borderBoxSize?.[0];
      // No layout read here: borderBoxSize is delivered by the observer. The fallback read is only for very old engines.
      const size: SizeInfo = bb ? { width: bb.inlineSize, height: bb.blockSize } : { width: r.contentRect.width, height: r.contentRect.height };
      if (e.pending) this.stats.coalesced++;
      e.pending = size;
      this.dirty.add(r.target);
    }
    this.queueFlush();
  }

  private queueFlush(frames = this.debounceFrames): void {
    if (this.flushQueued) return;
    this.flushQueued = true;
    const go = () => {
      if (frames-- > 0) {
        this.batcher.read(go);
        return;
      }
      this.flushQueued = false;
      this.flush();
    };
    this.batcher.read(go);
  }

  /** Deliver coalesced sizes. Public for tests. */
  flush(): void {
    const targets = [...this.dirty];
    this.dirty.clear();
    for (const el of targets) {
      const e = this.entries.get(el);
      if (!e?.pending) continue;
      const next = e.pending;
      e.pending = null;
      const prev = e.last;
      if (prev && Math.abs(prev.width - next.width) <= this.epsilon && Math.abs(prev.height - next.height) <= this.epsilon) continue;
      e.last = next;
      this.stats.deliveries++;
      for (const cb of [...e.subs]) cb(next, el);
    }
  }

  disconnect(): void {
    this.ro?.disconnect();
    this.ro = null;
    this.entries.clear();
    this.dirty.clear();
  }
}

export const sizeHub = new SizeObserverHub();
