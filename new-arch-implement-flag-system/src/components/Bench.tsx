import { useRef, useState } from 'react';
import { DEFAULT_SCENE, PHASES, runEquivalence, runPhase, runProfile, type PhaseSpec, type ProfileReport, type RunResult } from '../lab/bench';
import { runDomBench, type DomBenchResult } from '../lab/dom-bench';
import type { SceneInit } from '../lab/model';
import reference from '../data/reference.json';

interface RunSetup {
  frames: number;
  warmup: number;
  scene: SceneInit;
}

interface PhaseRows {
  phase: { id: string; title: string; note?: string };
  rows: { scenario: { id: string; label?: string }; before: RunResult; after: RunResult }[];
  runSetup?: RunSetup;
}

const SCENARIO_LABEL: Record<string, string> = {
  idle: 'بی‌حرکت',
  one: '۱ شیشه حرکت می‌کند',
  five: '۵ شیشه',
  all: 'همهٔ شیشه‌ها',
  recapture: 'بازکپچر ۳ لایه',
};

const x = (b: number, a: number, lowerBetter: boolean) => {
  if (!isFinite(a) || !isFinite(b) || a === 0 || b === 0) return '';
  const r = lowerBetter ? b / a : a / b;
  return r >= 1.05 ? `×${r >= 100 ? r.toFixed(0) : r.toFixed(1)} بهتر` : r <= 0.95 ? `×${(1 / r).toFixed(1)} بدتر` : '≈ بدون تغییر';
};

function Cell({ b, a, d = 2, lower, unit = '' }: { b: number; a: number; d?: number; lower: boolean; unit?: string }) {
  const verdict = x(b, a, lower);
  const good = verdict.includes('بهتر');
  const bad = verdict.includes('بدتر');
  return (
    <td className="px-3 py-2 align-top" dir="ltr">
      <div className="font-mono text-[13px] text-slate-200">
        {b.toFixed(d)}
        {unit} <span className="text-slate-500">→</span> {a.toFixed(d)}
        {unit}
      </div>
      <div className={`text-[11px] ${good ? 'text-emerald-300' : bad ? 'text-rose-300' : 'text-slate-500'}`} dir="rtl">
        {verdict}
      </div>
    </td>
  );
}

function PhaseTable({ data, glassCount = 24 }: { data: PhaseRows; glassCount?: number }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.04]">
      <div className="border-b border-white/10 px-4 py-3">
        <h3 className="font-semibold text-white">{data.phase.title}</h3>
        {data.phase.note && <p className="text-xs text-slate-400">{data.phase.note}</p>}
      </div>
      <table className="w-full min-w-[920px] text-right text-sm">
        <thead className="text-xs text-slate-400">
          <tr>
            <th className="px-3 py-2 font-medium">سناریو</th>
            <th className="px-3 py-2 font-medium">Throughput FPS</th>
            <th className="px-3 py-2 font-medium">Encode ms</th>
            <th className="px-3 py-2 font-medium">Main-thread ms</th>
            <th className="px-3 py-2 font-medium">Glass draws</th>
            <th className="px-3 py-2 font-medium">Layer draws</th>
            <th className="px-3 py-2 font-medium">GPU passes</th>
            <th className="px-3 py-2 font-medium">BindGroup/frame</th>
            <th className="px-3 py-2 font-medium">Upload ms</th>
            <th className="px-3 py-2 font-medium">Texture MB</th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map(({ scenario, before, after }) => (
            <tr key={scenario.id} className="border-t border-white/5">
              <td className="px-3 py-2 text-slate-200">{scenario.id === 'all' ? `همهٔ ${glassCount} شیشه` : SCENARIO_LABEL[scenario.id] ?? scenario.id}</td>
              <Cell b={before.fps} a={after.fps} d={1} lower={false} />
              <Cell b={before.encodeMs} a={after.encodeMs} lower />
              <Cell b={before.mainMs} a={after.mainMs} lower />
              <Cell b={before.glassDraws} a={after.glassDraws} d={1} lower />
              <Cell b={before.layerDraws} a={after.layerDraws} d={1} lower />
              <Cell b={before.passes} a={after.passes} d={1} lower />
              <Cell b={before.bindGroupsCreated} a={after.bindGroupsCreated} d={1} lower />
              <Cell b={before.uploadMs} a={after.uploadMs} lower />
              <Cell b={before.textureMB} a={after.textureMB} d={1} lower />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DomTable({ rows }: { rows: DomBenchResult[] }) {
  const l = rows.find((r) => r.mode === 'legacy');
  const b = rows.find((r) => r.mode === 'batched');
  if (!l || !b) return null;
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.04]">
      <div className="border-b border-white/10 px-4 py-3">
        <h3 className="font-semibold text-white">فاز ۲ — Layout thrash (۲۴ شیشهٔ backdrop-filter + Sheet در حال تغییر اندازه)</h3>
        <p className="text-xs text-slate-400">«Read-after-write» = تعداد خواندن Layout بعد از نوشتن در هر فریم (هرکدام روی WebKit یک Layout هم‌زمان اجباری است). در Blink هزینهٔ هر Layout کوچک است؛ اثر روی Safari بزرگ‌تر خواهد بود و باید روی دستگاه سنجیده شود.</p>
      </div>
      <table className="w-full text-right text-sm">
        <thead className="text-xs text-slate-400">
          <tr>
            <th className="px-3 py-2 font-medium">معیار</th>
            <th className="px-3 py-2 font-medium">قبل → بعد</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t border-white/5"><td className="px-3 py-2 text-slate-200">Read-after-write در هر فریم</td><Cell b={l.forcedLayouts} a={b.forcedLayouts} d={1} lower /></tr>
          <tr className="border-t border-white/5"><td className="px-3 py-2 text-slate-200">زمان اسکریپت در هر فریم (ms)</td><Cell b={l.scriptMs} a={b.scriptMs} d={3} lower /></tr>
          <tr className="border-t border-white/5"><td className="px-3 py-2 text-slate-200">p95 زمان اسکریپت (ms)</td><Cell b={l.scriptP95} a={b.scriptP95} d={3} lower /></tr>
        </tbody>
      </table>
    </div>
  );
}

function Profile({ p }: { p: ProfileReport }) {
  const total = p.cpuEncodeMs + p.uploadMs + p.gpuMs || 1;
  const bar = (label: string, v: number, color: string) => (
    <div>
      <div className="mb-1 flex justify-between text-xs text-slate-300" dir="ltr"><span>{label}</span><span>{v.toFixed(2)} ms</span></div>
      <div className="h-2 overflow-hidden rounded bg-white/10"><div className={`h-full ${color}`} style={{ width: `${Math.max(1, (v / total) * 100)}%` }} /></div>
    </div>
  );
  return (
    <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <h3 className="font-semibold text-white">فاز ۳.۸ — گلوگاه واقعی کجاست؟ (خط پایه، همهٔ شیشه‌ها متحرک)</h3>
      {bar('CPU encode', p.cpuEncodeMs, 'bg-sky-400')}
      {bar('Texture upload (HTML-in-Canvas stand-in)', p.uploadMs, 'bg-amber-400')}
      {bar(`GPU passes (timestamp-query${p.gpuTimestamps ? '' : ' — موجود نیست'})`, p.gpuMs, 'bg-fuchsia-400')}
      {Object.entries(p.passMs).length > 0 && (
        <div className="text-xs text-slate-400" dir="ltr">{Object.entries(p.passMs).map(([k, v]) => `${k}: ${v.toFixed(2)}ms`).join('  ·  ')}</div>
      )}
      <p className="text-sm text-slate-200">حکم: <b className="text-white">{p.verdict}</b></p>
    </div>
  );
}

export function Bench() {
  const [frames, setFrames] = useState(60);
  const [dpr, setDpr] = useState(2);
  const [glass, setGlass] = useState(24);
  const [present, setPresent] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [live, setLive] = useState<Record<string, PhaseRows>>({});
  const [dom, setDom] = useState<DomBenchResult[] | null>(null);
  const [eq, setEq] = useState<{ maxChannelDiff: number; differingPct: number; pixels: number } | null>(null);
  const [eqSetup, setEqSetup] = useState<RunSetup | null>(null);
  const [prof, setProf] = useState<ProfileReport | null>(null);
  const [profileSetup, setProfileSetup] = useState<RunSetup | null>(null);
  const [runNotes, setRunNotes] = useState('');
  const domHost = useRef<HTMLDivElement>(null);
  const ref = reference as unknown as {
    env1: Record<string, string | number>;
    env3: Record<string, string | number>;
    phases: PhaseRows[];
    adaptiveDpr3: PhaseRows;
    equivalence: { maxChannelDiff: number; differingPct: number; pixels: number };
    dom: DomBenchResult[];
    profile: ProfileReport;
  };

  const selectedSetup = (): RunSetup => ({
    frames,
    warmup: Math.max(4, Math.round(frames / 6)),
    scene: { ...DEFAULT_SCENE, dpr, glassCount: glass, present },
  });
  const opts = () => ({ ...selectedSetup(), onProgress: setBusy });
  const hasResults = Object.keys(live).length > 0 || !!dom || !!eq || !!prof;

  const downloadResults = async () => {
    let adapter: Record<string, unknown> | null = null;
    try {
      const gpuAdapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      if (gpuAdapter) {
        const info = gpuAdapter.info ?? {};
        adapter = {
          description: info.description ?? '',
          vendor: info.vendor ?? '',
          architecture: info.architecture ?? '',
          device: info.device ?? '',
          isFallbackAdapter: gpuAdapter.isFallbackAdapter ?? null,
          features: [...gpuAdapter.features].sort(),
        };
      }
    } catch (e) {
      adapter = { error: String((e as Error).message ?? e) };
    }

    const exportedAt = new Date();
    const payload = {
      schemaVersion: 1,
      source: 'new-arch-implement-flag-system/src/lab/bench.ts',
      exportedAt: exportedAt.toISOString(),
      environment: {
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        language: navigator.language,
        hardwareConcurrency: navigator.hardwareConcurrency ?? null,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        devicePixelRatio: window.devicePixelRatio,
        adapter,
      },
      configAtExport: selectedSetup(),
      notes: runNotes.trim() || null,
      throttlingNote: 'CPU/GPU throttling is not detectable by this page; record it in notes.',
      results: {
        phases: live,
        dom: dom ? { setup: { frames: 90, scene: { width: 430, height: 932, glassCount: 24 } }, rows: dom } : null,
        visualEquivalence: eq ? { setup: eqSetup, result: eq } : null,
        gpuProfile: prof ? { setup: profileSetup, result: prof } : null,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `flag-lab-results-${exportedAt.toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const guard = async (label: string, fn: () => Promise<void>) => {
    if (busy) return;
    setError('');
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setError(`${(e as Error).message}\n— اگر آداپتور نرم‌افزاری دارید «Present روی Canvas» را خاموش کنید.`);
    }
    setBusy('');
  };
  const doPhase = (p: PhaseSpec) => guard(p.title, async () => {
    const runSetup = selectedSetup();
    const r = await runPhase(p, { ...runSetup, onProgress: setBusy });
    setLive((s) => ({ ...s, [p.id]: { phase: p, rows: r.rows, runSetup } }));
  });

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center gap-4 text-sm text-slate-300">
          <label className="flex items-center gap-2">فریم‌ها<select className="rounded bg-black/40 px-2 py-1" value={frames} onChange={(e) => setFrames(+e.target.value)}>{[30, 60, 120, 240].map((n) => <option key={n}>{n}</option>)}</select></label>
          <label className="flex items-center gap-2">DPR<select className="rounded bg-black/40 px-2 py-1" value={dpr} onChange={(e) => setDpr(+e.target.value)}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</select></label>
          <label className="flex items-center gap-2">شیشه‌ها<select className="rounded bg-black/40 px-2 py-1" value={glass} onChange={(e) => setGlass(+e.target.value)}>{[20, 24, 48].map((n) => <option key={n}>{n}</option>)}</select></label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-sky-500" checked={present} onChange={(e) => setPresent(e.target.checked)} />Present روی Canvas</label>
          <label className="flex min-w-[260px] flex-1 items-center gap-2">یادداشت اجرا<input className="min-w-0 flex-1 rounded bg-black/40 px-2 py-1 text-slate-100 placeholder:text-slate-500" value={runNotes} onChange={(e) => setRunNotes(e.target.value)} placeholder="مثلاً CPU throttling: 6×" /></label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {PHASES.map((p) => (
            <button key={p.id} disabled={!!busy} onClick={() => doPhase(p)} className="rounded-full bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-500 disabled:opacity-40">{p.title.split('—')[0]!.trim()}</button>
          ))}
          <button disabled={!!busy} onClick={() => guard('اجرای همه', async () => {
            const runSetup = selectedSetup();
            const runOptions = { ...runSetup, onProgress: setBusy };
            for (const p of PHASES) {
              const r = await runPhase(p, runOptions);
              setLive((s) => ({ ...s, [p.id]: { phase: p, rows: r.rows, runSetup } }));
            }
          })} className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40">اجرای همه</button>
          <button disabled={!!busy} onClick={() => guard('هم‌ارزی بصری', async () => {
            const setup = selectedSetup();
            setEq(await runEquivalence({ ...setup, onProgress: setBusy }));
            setEqSetup(setup);
          })} className="rounded-full bg-white/10 px-4 py-2 text-sm text-slate-100 hover:bg-white/20 disabled:opacity-40">هم‌ارزی بصری</button>
          <button disabled={!!busy} onClick={() => guard('فاز ۲ DOM', async () => { const h = domHost.current!; const l = await runDomBench(h, 'legacy'); const b = await runDomBench(h, 'batched'); setDom([l, b]); })} className="rounded-full bg-white/10 px-4 py-2 text-sm text-slate-100 hover:bg-white/20 disabled:opacity-40">فاز ۲ (DOM)</button>
          <button disabled={!!busy} onClick={() => guard('پروفایل GPU', async () => {
            const setup = selectedSetup();
            setProf(await runProfile({ ...setup, onProgress: setBusy }));
            setProfileSetup(setup);
          })} className="rounded-full bg-white/10 px-4 py-2 text-sm text-slate-100 hover:bg-white/20 disabled:opacity-40">پروفایل GPUQuerySet</button>
          <button disabled={!!busy || !hasResults} onClick={() => void downloadResults()} className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">دانلود JSON</button>
        </div>
        {busy && <p className="mt-3 animate-pulse text-sm text-amber-300">در حال اجرا: {busy}…</p>}
        {error && <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-rose-500/10 p-3 text-xs text-rose-200" dir="auto">{error}</pre>}
        <div ref={domHost} style={{ position: 'fixed', left: -10000, top: 0 }} aria-hidden />
      </div>

      {(Object.keys(live).length > 0 || dom || eq || prof) && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-white">نتایج اجرای شما روی این دستگاه</h2>
          {PHASES.filter((p) => live[p.id]).map((p) => <PhaseTable key={p.id} data={live[p.id]!} glassCount={live[p.id]!.runSetup?.scene.glassCount ?? glass} />)}
          {dom && <DomTable rows={dom} />}
          {eq && <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-slate-200">هم‌ارزی بصری: بیشینه اختلاف کانال = <b>{eq.maxChannelDiff}</b>، پیکسل‌های متفاوت = <b>{eq.differingPct.toFixed(3)}%</b> از {eq.pixels.toLocaleString()} پیکسل.</div>}
          {prof && <Profile p={prof} />}
        </section>
      )}

      <section className="space-y-4">
        <div className="rounded-2xl border border-amber-400/20 bg-amber-500/5 p-4 text-sm leading-8 text-amber-100">
          <h2 className="mb-1 text-lg font-bold text-white">اجرای مرجع (اندازه‌گیری‌شده در محیط ساخت)</h2>
          Headless Chromium + <b dir="ltr">{String(ref.env1.adapter)}</b> (WebGPU نرم‌افزاری، بدون GPU واقعی)، صحنهٔ ۴۳۰×۹۳۲ با ۲۴ شیشه و ۶ لایه، DPR=1، ۴۰ فریم + ۸ گرم‌کردن (مگر ذکر شود).
          در این آداپتور هزینهٔ <b>Fragment Shader</b> روی CPU اجرا می‌شود؛ پس «FPS» بیشتر نشان‌دهندهٔ کاهش کار GPU/Raster است و «Encode ms» (زمان CPU واقعی JS) قابل‌اتکاتر است. اعداد روی GPU واقعی را از تب‌های بالا بگیرید.
        </div>
        {ref.phases.map((p) => <PhaseTable key={p.phase.id} data={p} />)}
        <PhaseTable data={{ ...ref.adaptiveDpr3, phase: { ...ref.adaptiveDpr3.phase, title: `${ref.adaptiveDpr3.phase.title} (DPR=3)` } }} />
        <DomTable rows={ref.dom} />
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-slate-200">
          هم‌ارزی بصری (Damage-culling در برابر Full-redraw، ۴۰ فریم حرکت ۵ شیشه): بیشینه اختلاف کانال = <b>{ref.equivalence.maxChannelDiff}</b>، پیکسل‌های متفاوت = <b>{ref.equivalence.differingPct}%</b>.
        </div>
        {ref.profile && !('error' in ref.profile) && <Profile p={ref.profile} />}
      </section>
    </div>
  );
}
