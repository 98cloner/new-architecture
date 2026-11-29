import { useEffect, useRef, useState } from 'react';
import { createDriver, type SceneDriver } from '../lab/driver';
import { CONFIGS } from '../lab/bench';
import { SCENARIOS } from '../lab/scenarios';
import type { SceneFlags } from '../lab/renderer';

const W = 390;
const H = 640;

interface Stats {
  fps: number;
  enc: number;
  main: number;
  skipped: number;
  glass: number;
  layers: number;
  culled: number;
  passes: number;
  bg: number;
  tex: number;
}

const FLAG_LABELS: Record<keyof SceneFlags, string> = {
  dirtyTracking: 'Dirty tracking',
  frameSkip: 'Frame skip',
  damageCulling: 'Damage culling',
  bindGroupCache: 'BindGroup cache',
  renderBundles: 'RenderBundle (آزمایشی)',
  adaptiveCapture: 'کپچر تطبیقی',
  gpuProfiling: 'GPU timestamps',
};

export function LiveLab() {
  const host = useRef<HTMLDivElement>(null);
  const driverRef = useRef<SceneDriver | null>(null);
  const [flags, setFlags] = useState<SceneFlags>({ ...CONFIGS.all.flags });
  const [worker, setWorker] = useState(false);
  const [scenarioId, setScenarioId] = useState('one');
  const [glassCount, setGlassCount] = useState(24);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const flagsRef = useRef(flags);
  const scenarioRef = useRef(scenarioId);
  const pinned = useRef<{ idx: number; x: number; y: number } | null>(null);

  useEffect(() => {
    flagsRef.current = flags;
    driverRef.current?.setFlags(flags);
  }, [flags]);
  useEffect(() => {
    scenarioRef.current = scenarioId;
  }, [scenarioId]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (!('gpu' in navigator)) {
      setError('WebGPU در این مرورگر موجود نیست. برای آزمایشگاه زنده Chrome/Edge جدید لازم است (ماژول‌های perf مستقل از آن‌اند).');
      return;
    }
    setError('');
    let alive = true;
    const canvas = document.createElement('canvas');
    canvas.style.cssText = `width:100%;max-width:${W}px;aspect-ratio:${W}/${H};border-radius:28px;touch-action:none;display:block;margin:auto;background:#0b1020`;
    el.appendChild(canvas);
    const init = { width: W, height: H, dpr: Math.min(2, window.devicePixelRatio || 1), glassCount, layerCount: 6, present: true };
    let driver: SceneDriver | null = null;

    createDriver(canvas, init, flagsRef.current, worker)
      .then(async (d) => {
        if (!alive) {
          d.destroy();
          return;
        }
        driver = d;
        driverRef.current = d;
        const acc = { n: 0, enc: 0, main: 0, skipped: 0, glass: 0, layers: 0, culled: 0, passes: 0, bg: 0, t: performance.now() };
        let i = 0;
        const next = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
        while (alive) {
          await next();
          if (!alive) break;
          SCENARIOS.find((s) => s.id === scenarioRef.current)?.step(d.model, i++);
          const p = pinned.current;
          const g = p && d.model.glass[p.idx];
          if (p && g) {
            g.cx = p.x;
            g.cy = p.y;
          }
          const fr = await d.frame();
          const m = fr.metrics;
          acc.n++;
          acc.enc += m.cpuMs;
          acc.main += fr.mainMs;
          acc.skipped += m.skipped ? 1 : 0;
          acc.glass += m.glassDraws;
          acc.layers += m.layerDraws;
          acc.culled += m.culled;
          acc.passes += m.passes;
          acc.bg += m.bindGroupsCreated;
          const now = performance.now();
          if (now - acc.t > 500) {
            setStats({
              fps: (acc.n * 1000) / (now - acc.t),
              enc: acc.enc / acc.n,
              main: acc.main / acc.n,
              skipped: (acc.skipped / acc.n) * 100,
              glass: acc.glass / acc.n,
              layers: acc.layers / acc.n,
              culled: acc.culled / acc.n,
              passes: acc.passes / acc.n,
              bg: acc.bg / acc.n,
              tex: d.textureMemory / 1048576,
            });
            Object.assign(acc, { n: 0, enc: 0, main: 0, skipped: 0, glass: 0, layers: 0, culled: 0, passes: 0, bg: 0, t: now });
          }
        }
      })
      .catch((e) => alive && setError(String(e?.message ?? e)));

    const toScene = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
    };
    const down = (e: PointerEvent) => {
      const d = driverRef.current;
      if (!d) return;
      const { x, y } = toScene(e);
      let best = -1;
      let bd = 70;
      d.model.glass.forEach((g, k) => {
        const dist = Math.hypot(g.cx - x, g.cy - y);
        if (dist < bd) {
          bd = dist;
          best = k;
        }
      });
      if (best >= 0) {
        canvas.setPointerCapture(e.pointerId);
        pinned.current = { idx: best, x, y };
        d.model.glass[best]!.press = 1;
      }
    };
    const move = (e: PointerEvent) => {
      if (!pinned.current) return;
      const { x, y } = toScene(e);
      pinned.current.x = x;
      pinned.current.y = y;
    };
    const up = () => {
      const p = pinned.current;
      if (p) driverRef.current?.model.glass[p.idx] && (driverRef.current.model.glass[p.idx]!.press = 0);
      pinned.current = null;
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    return () => {
      alive = false;
      driverRef.current = null;
      pinned.current = null;
      driver?.destroy();
      canvas.remove();
    };
  }, [worker, glassCount]);

  const stat = (label: string, v: string, hint?: string) => (
    <div className="rounded-xl bg-black/30 px-3 py-2" title={hint}>
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="font-mono text-base text-white" dir="ltr">
        {v}
      </div>
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,430px)_1fr]">
      <div>
        <div ref={host} className="rounded-[32px] border border-white/10 bg-black/40 p-2" />
        <p className="mt-2 text-center text-xs text-slate-400">روی یک شیشه بکشید تا فقط همان «کثیف» شود.</p>
        {error && <div className="mt-3 rounded-xl bg-rose-500/10 p-3 text-sm leading-7 text-rose-200" dir="auto">{error}</div>}
      </div>
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {stat('FPS (rAF)', stats ? stats.fps.toFixed(0) : '–')}
          {stat('Encode ms', stats ? stats.enc.toFixed(2) : '–', 'زمان CPU داخل frame()')}
          {stat('Main-thread ms', stats ? stats.main.toFixed(2) : '–', 'در حالت Worker فقط بسته‌بندی + postMessage')}
          {stat('Frame skip %', stats ? stats.skipped.toFixed(0) : '–')}
          {stat('Texture MB', stats ? stats.tex.toFixed(1) : '–')}
          {stat('Glass draws', stats ? `${stats.glass.toFixed(1)}/${glassCount}` : '–')}
          {stat('Layer draws', stats ? stats.layers.toFixed(1) : '–')}
          {stat('Culled items', stats ? stats.culled.toFixed(1) : '–', 'آیتم‌هایی که وارد Encoder نشدند')}
          {stat('GPU passes', stats ? stats.passes.toFixed(1) : '–')}
          {stat('BindGroup new/frame', stats ? stats.bg.toFixed(1) : '–')}
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <h3 className="mb-3 font-semibold text-white">سناریو</h3>
          <div className="flex flex-wrap gap-2">
            {SCENARIOS.map((s) => (
              <button key={s.id} onClick={() => setScenarioId(s.id)} className={`rounded-full px-3 py-1.5 text-sm transition ${scenarioId === s.id ? 'bg-sky-500 text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'}`}>
                {s.label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm leading-7 text-slate-400">{SCENARIOS.find((s) => s.id === scenarioId)?.description}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold text-white">Feature Flags (قابل‌خاموش‌شدن)</h3>
            <div className="flex gap-2 text-xs">
              <button className="rounded-full bg-white/10 px-3 py-1 hover:bg-white/20" onClick={() => setFlags({ ...CONFIGS.baseline.flags })}>رفتار قبلی</button>
              <button className="rounded-full bg-white/10 px-3 py-1 hover:bg-white/20" onClick={() => setFlags({ ...CONFIGS.all.flags })}>پیش‌فرض جدید</button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(FLAG_LABELS) as (keyof SceneFlags)[]).map((k) => (
              <label key={k} className="flex cursor-pointer items-center gap-3 rounded-xl bg-black/25 px-3 py-2 text-sm text-slate-200">
                <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={flags[k]} onChange={(e) => setFlags({ ...flags, [k]: e.target.checked })} />
                <span dir="ltr">{FLAG_LABELS[k]}</span>
              </label>
            ))}
            <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-black/25 px-3 py-2 text-sm text-slate-200">
              <input type="checkbox" className="h-4 w-4 accent-sky-500" checked={worker} onChange={(e) => setWorker(e.target.checked)} />
              <span dir="ltr">Worker + OffscreenCanvas (آزمایشی)</span>
            </label>
          </div>
          <div className="mt-3 flex items-center gap-3 text-sm text-slate-300">
            تعداد شیشه‌ها:
            {[12, 24, 48].map((n) => (
              <button key={n} onClick={() => setGlassCount(n)} className={`rounded-full px-3 py-1 ${glassCount === n ? 'bg-sky-500 text-white' : 'bg-white/10 hover:bg-white/20'}`}>{n}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
