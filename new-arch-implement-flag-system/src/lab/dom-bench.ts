/**
 * Phase 2 benchmark (DOM level, WebKit-style layout thrash).
 *
 * 24 `backdrop-filter` glass boxes + a "sheet" box whose size changes every frame (what Sheet.tsx does while it
 * presents). Per frame the consumers need the new sizes:
 *
 *   legacy   : every glass has its own ResizeObserver; its callback and the frame loop interleave
 *              write (style.width/height) → read (getBoundingClientRect/offsetHeight)  = forced layout per element.
 *   batched  : one SizeObserverHub (coalesced per rAF) + LayoutBatcher: all reads first, then all writes,
 *              and (WebKit guard) box-size writes committed every 2nd frame while a resize storm is detected.
 *
 * Reported: script time per frame (forced layouts show up as script time), p95, and layout reads/writes counts.
 */
import { LayoutBatcher } from '../perf/layout-batcher';
import { SizeObserverHub } from '../perf/size-hub';
import { JankProbe } from '../perf/webkit-guard';

export interface DomBenchResult {
  mode: 'legacy' | 'batched';
  frames: number;
  scriptMs: number;
  scriptP95: number;
  forcedLayouts: number;
  sizeWrites: number;
  roDeliveries: number;
}

const N = 24;

function build(host: HTMLElement) {
  host.innerHTML = '';
  host.style.cssText = 'position:relative;width:430px;height:932px;overflow:hidden;background:linear-gradient(135deg,#0ea5e9,#a855f7,#f97316)';
  const els: HTMLDivElement[] = [];
  for (let i = 0; i < N; i++) {
    const e = document.createElement('div');
    e.style.cssText = `position:absolute;left:${(i % 4) * 104 + 8}px;top:${Math.floor(i / 4) * 140 + 8}px;width:96px;height:60px;border-radius:30px;backdrop-filter:blur(10px) saturate(1.2);-webkit-backdrop-filter:blur(10px) saturate(1.2);background:rgba(255,255,255,.14)`;
    host.appendChild(e);
    els.push(e);
  }
  const sheet = document.createElement('div');
  sheet.style.cssText = 'position:absolute;left:0;top:500px;width:430px;height:100px;border-radius:30px 30px 0 0;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);background:rgba(255,255,255,.2)';
  host.appendChild(sheet);
  els.push(sheet);
  return els;
}

const p95 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * 0.95))] ?? 0;
const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));

export async function runDomBench(host: HTMLElement, mode: 'legacy' | 'batched', frames = 90): Promise<DomBenchResult> {
  const els = build(host);
  const sheet = els[els.length - 1]!;
  const times: number[] = [];
  let forced = 0;
  let writes = 0;
  let deliveries = 0;
  const size = (i: number) => 100 + ((i * 7) % 380); // sheet height per frame

  if (mode === 'legacy') {
    const ros: ResizeObserver[] = [];
    const sink = new Map<Element, number>();
    for (const el of els) {
      const ro = new ResizeObserver(() => {
        deliveries++;
        // the old pattern: measure with a layout read, then write something derived from it
        const r = el.getBoundingClientRect();
        el.style.setProperty('--w', `${r.width}`);
        const again = el.offsetHeight; // read after write → forced layout
        forced += 1;
        sink.set(el, again);
      });
      ro.observe(el);
      ros.push(ro);
    }
    await nextFrame();
    for (let f = 0; f < frames; f++) {
      await nextFrame();
      const t = performance.now();
      sheet.style.height = `${size(f)}px`; // write
      writes++;
      for (const el of els) {
        const r = el.getBoundingClientRect(); // read after write → forced layout
        forced++;
        el.style.opacity = r.width > 0 ? '1' : '0.99'; // write between reads
        sink.set(el, r.height);
      }
      times.push(performance.now() - t);
    }
    ros.forEach((r) => r.disconnect());
  } else {
    const batcher = new LayoutBatcher();
    const hub = new SizeObserverHub(batcher);
    const probe = new JankProbe();
    const sizes = new Map<Element, number>();
    const offs = els.map((el) =>
      hub.observe(el, (s) => {
        deliveries++;
        sizes.set(el, s.height); // no layout read: size comes from the observer entry
        batcher.write(() => el.style.setProperty('--w', `${s.width}`));
      }),
    );
    await nextFrame();
    for (let f = 0; f < frames; f++) {
      const ts = await nextFrame();
      const t = performance.now();
      // READ phase first (nothing written yet this frame) …
      batcher.read(() => {
        for (const el of els) sizes.set(el, el.offsetHeight);
        forced += 1; // at most one layout per frame for all reads together
      });
      // … then the WRITE phase.
      batcher.write(() => {
        const mode = probe.tick(ts, true);
        if (mode === 'normal' || probe.allowSizeWrite(f)) {
          sheet.style.height = `${size(f)}px`;
          writes++;
        }
        for (const el of els) el.style.opacity = '1';
      });
      batcher.flush();
      times.push(performance.now() - t);
    }
    offs.forEach((o) => o());
    hub.disconnect();
  }
  host.innerHTML = '';
  const n = times.length;
  return {
    mode,
    frames: n,
    scriptMs: times.reduce((a, b) => a + b, 0) / n,
    scriptP95: p95(times),
    forcedLayouts: forced / n,
    sizeWrites: writes / n,
    roDeliveries: deliveries / n,
  };
}
