/**
 * Frame-cause attribution: a diagnostic that counts WHY the renderer was asked to draw and WHY it kept asking.
 * Off by default (one boolean check per call). Enable with `?glassReasons=1` (console: `__glassReasonsReport()`)
 * or `?glassReasons=overlay` (small on-screen readout; tap it to copy the report as JSON).
 * It never changes rendering behaviour; it only increments counters on `window.__glassReasons`.
 */
type Counts = Record<string, number>;

/** Build tag so a pasted report can be matched to the exact counters that produced it. Bump when the counter set changes. */
export const REASONS_BUILD = 'reasons-5';

const w = (typeof window === 'undefined' ? {} : window) as unknown as {__glassReasons?: Counts; __glassReasonsAt?: number; __glassReasonsReport?: () => unknown; __glassReasonsReset?: () => void};

let mode: string | null = null;
try { mode = new URLSearchParams(location.search).get('glassReasons') ?? localStorage.getItem('liquid-gpu:glassReasons'); } catch { /* no location or storage */ }
const on = typeof window !== 'undefined' && (mode === '1' || mode === 'overlay');

export const reasonsOn = on;

const samples: Record<string, number[]> = {};
/** Record a duration (ms) under `name`; the report gives n, avg, p95 and max. No-op when disabled. */
export const timeMs: (name: string, ms: number) => void = on
  ? (name, ms) => { const a = (samples[name] ??= []); if (a.length < 4000) a.push(ms); }
  : () => {};
const summarize = () => Object.fromEntries(Object.entries(samples).map(([k, a]) => {
  const v = [...a].sort((x, y) => x - y), n = v.length;
  return [k, {n, avgMs: +(v.reduce((x, y) => x + y, 0) / Math.max(1, n)).toFixed(1), p95Ms: +(v[Math.min(n - 1, Math.floor(n * 0.95))] ?? 0).toFixed(1), maxMs: +(v[n - 1] ?? 0).toFixed(1)}];
}));

/** Count one occurrence of `reason`. Use string literals so the disabled path allocates nothing. */
export const why: (reason: string) => void = on
  ? (reason) => { const c = (w.__glassReasons ??= {}); c[reason] = (c[reason] ?? 0) + 1; }
  : () => {};

if (on) {
  const start = () => { w.__glassReasons = {}; w.__glassReasonsAt = performance.now(); for (const k of Object.keys(samples)) delete samples[k]; };
  start();
  w.__glassReasonsReset = start;
  /** Counts plus per-second rates since the last reset, sorted by rate. */
  w.__glassReasonsReport = () => {
    const s = Math.max(0.001, (performance.now() - (w.__glassReasonsAt ?? 0)) / 1000), c = w.__glassReasons ?? {};
    return {build: 'reasons-5', seconds: +s.toFixed(1), timing: summarize(), perSecond: Object.fromEntries(Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / s).toFixed(2)])), counts: {...c}};
  };
  if (mode === 'overlay') {
    // Lives outside the glass canvas so reading it never triggers a repaint of the content being measured.
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;left:4px;top:4px;z-index:2147483647;margin:0;padding:6px;font:10px/1.25 ui-monospace,monospace;color:#0f0;background:rgba(0,0,0,.75);max-width:92vw;white-space:pre-wrap;pointer-events:auto';
    box.addEventListener('click', () => {
      const json = JSON.stringify((w.__glassReasonsReport as () => unknown)(), null, 1);
      navigator.clipboard?.writeText(json).catch(() => {});
      w.__glassReasonsReset?.();
    });
    const tick = () => {
      const r = (w.__glassReasonsReport as () => {seconds: number; perSecond: Record<string, number>})();
      const t = (r as unknown as {timing: Record<string, {avgMs: number; p95Ms: number; gpuDoneMs?: {avgMs?: number; p95Ms?: number}}>}).timing, rm = t.renderMs, pg = t.paintGapMs, gd = t.gpuDoneMs;
      box.textContent = `glass reasons r5 (${r.seconds}s)  tap: copy+reset\n` + (rm ? `render avg ${rm.avgMs} p95 ${rm.p95Ms} ms; gap avg ${pg?.avgMs} ms; gpu done avg ${gd?.avgMs} p95 ${gd?.p95Ms} ms\n` : '') + Object.entries(r.perSecond).slice(0, 14).map(([k, v]) => `${v.toFixed(1).padStart(6)}/s ${k}`).join('\n');
    };
    const attach = () => { document.body.append(box); setInterval(tick, 1000); };
    if (document.body) attach(); else addEventListener('DOMContentLoaded', attach);
  }
}
