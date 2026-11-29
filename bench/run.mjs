#!/usr/bin/env node
/**
 * A/B benchmark of the REAL showcase GlassRenderer (not the flag lab's synthetic renderer).
 *
 *   node bench/run.mjs --dist=ios-26-ui-showcase/dist --adapter=hardware --headed=1 --dpr=2 \
 *     --arms="cache-on=;cache-off=-bindGroupCache" --runs=5 \
 *     --out=docs/evidence/raw/hardware-dpr2.json
 *
 * Use --adapter=swiftshader for software-adapter reproduction; hardware mode refuses a detected software adapter.
 *
 * Method (see docs/performance-runbook.md):
 *  - every (arm, run) is a FRESH browser + page (no cross-run cache/JIT carry-over) at 430x932, DPR 1;
 *  - arm order alternates per run (A,B / B,A / ...) to cancel drift; one unmeasured throw-away run precedes the set;
 *  - each page warms up (renderer ready, WARMUP_MS idle) before scenarios run sequentially in a fixed order;
 *  - per scenario we record frame pacing (rAF deltas), long tasks, pointer->next-frame latency, renderer frame CPU
 *    (FrameProfiler), GPU-API counters (bind groups, passes, draws, captures, buffer writes) and texture memory;
 *  - raw per-run records are written to --out; summaries use bench/stats.mjs `decide` (pre-registered rule).
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { execSync } from 'node:child_process';
import { decide, median, quantile } from './stats.mjs';
import {
  assertAdapterMode,
  assertRendererSupport,
  inspectRendererSupport,
  inspectWebGpuAdapter,
  parseBrowserOptions,
} from './browser-options.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const dist = resolve(arg('dist', '/tmp/showcase-variant/dist'));
const arms = arg('arms', 'baseline=').split(';').map((s) => { const [name, ...q] = s.split('='); return { name, query: q.join('=') }; });
const RUNS = +arg('runs', 5), WARMUP_MS = +arg('warmup', 3000), IDLE_MS = +arg('idle', 4000);
const DPR = Number(arg('dpr', 1));
const VIEWPORT = { width: 430, height: 932 };
const scenarios = arg('scenarios', 'idle,tabs,scroll,menu,drag').split(',');
const out = arg('out', 'bench-result.json');
const THROWAWAY = arg('throwaway', '1') === '1';
if (!Number.isFinite(DPR) || DPR <= 0) throw new Error(`Invalid --dpr value: ${arg('dpr', 1)}`);
if (!Number.isInteger(RUNS) || RUNS < 1) throw new Error(`--runs must be a positive integer; received ${RUNS}`);
const browserConfig = parseBrowserOptions(arg);
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core');
const launchBrowser = () => chromium.launch(browserConfig.launchOptions);
const instrument = readFileSync(resolve(here, 'instrument.js'), 'utf8');
const html = readFileSync(resolve(dist, 'index.html'));
const server = createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- in-page collector ---------------------------------------------------------------------------------------------
const COLLECT = () => {
  window.__startCollect = () => {
    const c = (window.__col = { deltas: [], long: [], lat: [], lastIn: 0, run: true, last: performance.now(), t0: performance.now(), b0: { ...window.__bench }, g0: { ...(window.__glass ?? {}) } });
    try { c.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) c.long.push(e.duration); }); c.po.observe({ type: 'longtask' }); } catch { /* unsupported */ }
    c.onIn = (e) => { c.lastIn = e.timeStamp; };
    addEventListener('pointermove', c.onIn, true);
    const tick = (t) => { if (!c.run) return; c.deltas.push(t - c.last); c.last = t; if (c.lastIn) { c.lat.push(t - c.lastIn); c.lastIn = 0; } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    window.__glassProfileReset?.();
  };
  window.__endCollect = () => {
    const c = window.__col; c.run = false; c.po?.disconnect(); removeEventListener('pointermove', c.onIn, true);
    const dur = performance.now() - c.t0, b = window.__bench, g = window.__glass ?? {};
    const d = {}; for (const k of Object.keys(b)) d[k] = b[k] - c.b0[k];
    const gd = {}; for (const k of ['frames', 'snapshotsDrawn', 'reblurs']) gd[k] = (g[k] ?? 0) - (c.g0[k] ?? 0);
    return { durMs: dur, deltas: c.deltas.slice(1), long: c.long, lat: c.lat, counters: d, glass: gd, peakTexBytes: b.peakTexBytes, liveTexBytes: b.liveTexBytes, profile: window.__glassProfileReport?.() ?? null };
  };
};

function reduce(raw) {
  const f = raw.glass.frames || NaN, secs = raw.durMs / 1000, d = raw.deltas;
  const cpu = raw.profile?.cpu ?? {};
  return {
    durationS: +secs.toFixed(2), rafFrames: d.length, rafFps: d.length / secs, rafMedianMs: median(d), rafP95Ms: quantile(d, 0.95), rafP99Ms: quantile(d, 0.99),
    droppedOver25ms: d.filter((x) => x > 25).length, longTaskCount: raw.long.length, longTaskTotalMs: raw.long.reduce((a, b) => a + b, 0),
    inputSamples: raw.lat.length, inputToFrameP50Ms: raw.lat.length ? quantile(raw.lat, 0.5) : null, inputToFrameP95Ms: raw.lat.length ? quantile(raw.lat, 0.95) : null,
    glassFrames: raw.glass.frames, glassFps: raw.glass.frames / secs, snapshotsDrawn: raw.glass.snapshotsDrawn, reblursPerFrame: raw.glass.reblurs / f,
    rendererCpuMedianMs: cpu.median ?? null, rendererCpuP90Ms: cpu.p90 ?? null, profiledFrames: raw.profile?.frames ?? 0,
    gpuSpanMedianMs: raw.profile?.gpuSpan?.median ?? null, timedFrames: raw.profile?.timedFrames ?? 0,
    bindGroupsPerFrame: raw.counters.bindGroups / f, renderPassesPerFrame: raw.counters.renderPasses / f, computePassesPerFrame: raw.counters.computePasses / f,
    drawsPerFrame: raw.counters.draws / f, capturesPerFrame: raw.counters.captures / f, writeBuffersPerFrame: raw.counters.writeBuffers / f, submitsPerFrame: raw.counters.submits / f,
    peakTexMB: raw.peakTexBytes / 1048576, liveTexMB: raw.liveTexBytes / 1048576,
  };
}

// ---- scenarios (drive the real UI) ---------------------------------------------------------------------------------
const TAB_X = [72, 167, 262, 358], TAB_Y = 880;
const tab = async (p, i) => { await p.mouse.click(TAB_X[i], TAB_Y); await sleep(1100); };
async function swipe(p, x, y0, y1, steps = 14) {
  await p.mouse.move(x, y0); await p.mouse.down();
  for (let i = 1; i <= steps; i++) { await p.mouse.move(x, y0 + ((y1 - y0) * i) / steps); await sleep(16); }
  await p.mouse.up();
}
const DRIVE = {
  idle: async () => sleep(IDLE_MS),
  tabs: async (p) => { for (const i of [1, 2, 3, 0, 2, 0]) await tab(p, i); },
  scroll: async (p) => { await tab(p, 0); for (let i = 0; i < 3; i++) { await swipe(p, 215, 700, 300); await sleep(500); await swipe(p, 215, 300, 700); await sleep(500); } },
  menu: async (p) => {
    await tab(p, 3);
    const open = async () => { await p.getByRole('button', { name: 'Appearance' }).first().click({ timeout: 4000 }); await sleep(900); };
    // Menu items live in an animating presenter: click at the element's centre instead of waiting for "stable".
    const pick = async (text) => {
      const box = await p.getByText(text, { exact: true }).first().boundingBox({ timeout: 4000 });
      if (!box) throw new Error(`menu item ${text} not found`);
      await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    await open(); await pick('Dark'); await sleep(1200);
    await open(); await pick('Automatic'); await sleep(1200);
  },
  drag: async (p) => {
    await tab(p, 3);
    const box = await p.locator('.touch-none').first().boundingBox();
    if (!box) throw new Error('no draggable glass found');
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await p.mouse.move(cx, cy); await p.mouse.down();
    for (let i = 0; i <= 40; i++) { await p.mouse.move(cx + Math.sin(i / 6) * 60, cy + Math.cos(i / 6) * 25); await sleep(16); }
    await p.mouse.up(); await sleep(700);
  },
};

async function oneRun(arm, runIndex) {
  const browser = await launchBrowser();
  const rec = { arm: arm.name, query: arm.query, run: runIndex, scenarios: {}, errors: [], loadavg: os.loadavg()[0] };
  try {
    const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: DPR });
    await page.addInitScript(instrument);
    await page.addInitScript(COLLECT);
    await page.addInitScript(() => { window.__glassProfile = true; });
    page.on('pageerror', (e) => rec.errors.push('pageerror: ' + e.message.slice(0, 200)));
    await page.goto(base + (arm.query ? `?perf=${encodeURIComponent(arm.query)}` : ''));
    await page.waitForFunction(() => (window.__glass?.frames ?? 0) >= 5 && window.__glass.pending === 0, null, { timeout: 60000 });
    rec.flags = await page.evaluate(() => window.__perfFlags ?? null);
    await sleep(WARMUP_MS);
    for (const s of scenarios) {
      try {
        await page.evaluate(() => window.__startCollect());
        await DRIVE[s](page);
        rec.scenarios[s] = reduce(await page.evaluate(() => window.__endCollect()));
      } catch (e) { rec.errors.push(`${s}: ${String(e.message).slice(0, 200)}`); await page.evaluate(() => window.__endCollect?.()).catch(() => {}); }
    }
  } catch (e) { rec.errors.push('run: ' + String(e.message).slice(0, 300)); }
  await browser.close();
  return rec;
}

// ---- schedule & summary --------------------------------------------------------------------------------------------
const env = { node: process.version, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, totalMemMB: Math.round(os.totalmem() / 1048576), platform: `${os.platform()} ${os.release()}`, date: new Date().toISOString() };
try { env.commit = execSync('git rev-parse --short HEAD', { cwd: here }).toString().trim(); env.dirty = execSync('git status --porcelain', { cwd: here }).toString().trim().length > 0; } catch { /* not a git checkout */ }
const probe = await launchBrowser();
env.browser = probe.version();
env.adapterMode = browserConfig.adapterMode;
env.headless = !browserConfig.headed;
env.browserArgs = browserConfig.launchOptions.args;
const pp = await probe.newPage({ viewport: VIEWPORT, deviceScaleFactor: DPR });
await pp.goto(base);
env.rendererSupport = await inspectRendererSupport(pp);
env.adapter = await inspectWebGpuAdapter(pp);
await pp.close();
await probe.close();
try {
  assertRendererSupport(env.rendererSupport);
  assertAdapterMode(browserConfig.adapterMode, env.adapter);
} catch (error) {
  server.close();
  throw error;
}

if (THROWAWAY) { console.error('throw-away warm-up run'); await oneRun(arms[0], -1); }
const runs = [];
for (let r = 0; r < RUNS; r++) {
  const order = r % 2 === 0 ? arms : [...arms].reverse();
  for (const arm of order) { console.error(`run ${r + 1}/${RUNS} arm=${arm.name}`); const rec = await oneRun(arm, r); rec.position = order.indexOf(arm); runs.push(rec); }
}
server.close();

const METRICS = ['rendererCpuMedianMs', 'rendererCpuP90Ms', 'rafMedianMs', 'rafP95Ms', 'longTaskTotalMs', 'inputToFrameP95Ms', 'bindGroupsPerFrame', 'renderPassesPerFrame', 'drawsPerFrame', 'capturesPerFrame', 'writeBuffersPerFrame', 'peakTexMB', 'glassFps'];
const summary = {
  env,
  config: {
    dist,
    arms,
    runs: RUNS,
    warmupMs: WARMUP_MS,
    idleMs: IDLE_MS,
    scenarios,
    throwaway: THROWAWAY,
    viewport: VIEWPORT,
    deviceScaleFactor: DPR,
    adapterMode: browserConfig.adapterMode,
    headed: browserConfig.headed,
    executablePath: browserConfig.executablePath || null,
    browserArgs: browserConfig.launchOptions.args,
  },
  scenarios: {},
};
for (const s of scenarios) {
  summary.scenarios[s] = {};
  for (const m of METRICS) {
    const per = Object.fromEntries(arms.map((a) => [a.name, runs.filter((r) => r.arm === a.name && r.scenarios[s]?.[m] != null && Number.isFinite(r.scenarios[s][m])).map((r) => r.scenarios[s][m])]));
    const entry = { perArm: per };
    for (const a of arms.slice(1)) if (per[arms[0].name].length >= 3 && per[a.name].length >= 3) entry[`${a.name}_vs_${arms[0].name}`] = decide(per[arms[0].name], per[a.name]);
    summary.scenarios[s][m] = entry;
  }
}
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(resolve(out), JSON.stringify({ summary, runs }, null, 1));
const errs = runs.flatMap((r) => r.errors.map((e) => `${r.arm}#${r.run}: ${e}`));
console.log(`wrote ${out}; runs=${runs.length}; errors=${errs.length}`); errs.slice(0, 12).forEach((e) => console.log('  ', e));
