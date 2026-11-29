/**
 * Off-main-thread compute for the showcase.
 *  - `series`  : chart geometry (smooth SVG line + area path) from a seeded random walk
 *  - `index`   : stores a searchable catalogue; `rank` scores it for a query
 *  - `mask`    : the library's supercircle coverage rasterised to a PNG mask (OffscreenCanvas)
 *  - `start`   : a live metrics stream that ticks without touching the UI thread
 */
import {supercircleCoverage, type CornerCurve} from '../glass/supercircle';

export type SeriesReq = {type: 'series'; id: number; seed: number; n: number; w: number; h: number; bias?: number};
export type IndexReq = {type: 'index'; id: number; items: {id: string; text: string}[]};
export type RankReq = {type: 'rank'; id: number; query: string};
export type MaskReq = {type: 'mask'; id: number; w: number; h: number; r: number; dpr: number; curve: CornerCurve};
export type StreamReq = {type: 'start'; id: number; every: number} | {type: 'stop'; id: number};
export type Req = SeriesReq | IndexReq | RankReq | MaskReq | StreamReq;

export type SeriesRes = {values: number[]; line: string; area: string; last: number; took: number};
export type MaskRes = {blob: Blob; took: number};
export type Metrics = {cpu: number; rps: number; p95: number; queue: number; errors: number; at: number};
export type Res =
  | {type: 'result'; id: number; data: unknown}
  | {type: 'metrics'; data: Metrics}
  | {type: 'error'; id: number; message: string};

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Req>) => void) | null;
  postMessage(message: Res, transfer?: Transferable[]): void;
};

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function series({seed, n, w, h, bias = 0.5}: SeriesReq): SeriesRes {
  const t0 = performance.now(), rnd = mulberry(seed), values: number[] = [];
  let v = 0.35 + rnd() * 0.3;
  for (let i = 0; i < n; i++) {
    v += (rnd() - 0.5) * 0.18 + (bias - v) * 0.06 + Math.sin(i / 3.2) * 0.012;
    v = Math.min(0.96, Math.max(0.06, v));
    values.push(v);
  }
  const pts = values.map((y, i) => [(i / (n - 1)) * w, h - y * h] as const);
  // Catmull-Rom → cubic Bézier for a smooth continuous line
  let line = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    line += `C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return {values, line, area: `${line}L${w} ${h}L0 ${h}Z`, last: values[n - 1], took: performance.now() - t0};
}

let catalogue: {id: string; text: string}[] = [];
function score(text: string, q: string) {
  const t = text.toLowerCase();
  if (t.startsWith(q)) return 3;
  if (t.includes(` ${q}`)) return 2.5;
  if (t.includes(q)) return 2;
  let i = 0;
  for (const c of t) if (c === q[i]) i++;
  return i === q.length ? 1 : 0;
}
function rank(q: string) {
  const query = q.trim().toLowerCase();
  if (!query) return catalogue.map((c) => c.id);
  return catalogue.map((c) => [c.id, score(c.text, query)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

async function mask({w, h, r, dpr, curve}: MaskReq): Promise<MaskRes> {
  const t0 = performance.now(), W = Math.ceil(w * dpr), H = Math.ceil(h * dpr), c = supercircleCoverage(W, H, r * dpr, curve);
  const px = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < c.length; i++) { px[4 * i] = px[4 * i + 1] = px[4 * i + 2] = 255; px[4 * i + 3] = c[i]; }
  const canvas = new OffscreenCanvas(W, H);
  canvas.getContext('2d')!.putImageData(new ImageData(px, W, H), 0, 0);
  return {blob: await canvas.convertToBlob({type: 'image/png'}), took: performance.now() - t0};
}

let timer: ReturnType<typeof setInterval> | undefined, phase = 0;
function start(every: number) {
  clearInterval(timer);
  const rnd = mulberry(7);
  timer = setInterval(() => {
    phase += 0.35;
    const wave = (a: number, f: number) => 0.5 + 0.5 * Math.sin(phase * f + a);
    scope.postMessage({type: 'metrics', data: {
      cpu: Math.round(28 + wave(0, 0.8) * 44 + rnd() * 6),
      rps: Math.round(1180 + wave(1, 0.6) * 1320 + rnd() * 90),
      p95: Math.round(86 + wave(2, 0.5) * 120 + rnd() * 14),
      queue: Math.round(wave(3, 0.7) * 38 + rnd() * 4),
      errors: +(0.1 + wave(4, 0.4) * 0.9 + rnd() * 0.08).toFixed(2),
      at: Date.now(),
    }});
  }, every);
}

scope.onmessage = async (e) => {
  const m = e.data;
  try {
    switch (m.type) {
      case 'series': scope.postMessage({type: 'result', id: m.id, data: series(m)}); break;
      case 'index': catalogue = m.items; scope.postMessage({type: 'result', id: m.id, data: true}); break;
      case 'rank': scope.postMessage({type: 'result', id: m.id, data: rank(m.query)}); break;
      case 'mask': scope.postMessage({type: 'result', id: m.id, data: await mask(m)}); break;
      case 'start': start(m.every); scope.postMessage({type: 'result', id: m.id, data: true}); break;
      case 'stop': clearInterval(timer); scope.postMessage({type: 'result', id: m.id, data: true}); break;
    }
  } catch (err) {
    scope.postMessage({type: 'error', id: m.id, message: String(err)});
  }
};
