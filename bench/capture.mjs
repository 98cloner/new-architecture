#!/usr/bin/env node
/**
 * Visual capture + pixel equivalence for the REAL showcase.
 *
 *  --mode=baseline     captures whichever path is actually active: WebGPU canvas in hardware mode, or DOM fallback
 *                      in SwiftShader mode. Run once per mode to collect both. Written to --out (PNG) + manifest.json.
 *                        canvas path   : presented swap-chain texture read back inside the page (bench/instrument.js);
 *                                        Playwright/CDP screenshots of a SwiftShader WebGPU canvas are blank.
 *                        fallback path : CDP screenshots only when the production build actually selected the DOM fallback.
 *  --mode=equivalence  in ONE page session on Glass Lab: capture A (flags `a`), toggle at runtime to `b`, capture B,
 *                      toggle back to `a`, capture A2. Reports diff(A,A2) as the noise floor and diff(A,B).
 *                      Tolerance is fixed BEFORE the run: B passes iff maxChannelDiff(A,B) <= maxChannelDiff(A,A2) and
 *                      differingPixels(A,B) <= differingPixels(A,A2).
 *
 *   node bench/capture.mjs --mode=baseline --adapter=hardware --headed=1 --variant=ios-26-ui-showcase/dist --prod=ios-26-ui-showcase/dist --out=docs/evidence/captures/hardware
 *   node bench/capture.mjs --mode=equivalence --adapter=hardware --headed=1 --variant=ios-26-ui-showcase/dist --a="" --b="-bindGroupCache" --out=docs/evidence/equivalence
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertAdapterMode,
  assertRendererSupport,
  inspectRendererSupport,
  inspectWebGpuAdapter,
  parseBrowserOptions,
} from './browser-options.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const mode = arg('mode', 'baseline'), out = resolve(arg('out', 'docs/baseline'));
const DPR = Number(arg('dpr', 1));
const VIEWPORT = { width: 430, height: 932 };
if (!Number.isFinite(DPR) || DPR <= 0) throw new Error(`Invalid --dpr value: ${arg('dpr', 1)}`);
const browserConfig = parseBrowserOptions(arg);
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core');
const launchBrowser = () => chromium.launch(browserConfig.launchOptions);
const instrument = readFileSync(resolve(here, 'instrument.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });

async function serve(dir) {
  const html = readFileSync(resolve(dir, 'index.html'));
  const s = createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() };
}

const TAB_X = [72, 167, 262, 358], TAB_Y = 880, TABS = ['dashboard', 'workflows', 'applications', 'lab'];
const tab = async (p, i) => { await p.mouse.click(TAB_X[i], TAB_Y); await sleep(1500); };
const ready = (p) => p.waitForFunction(() => (window.__glass?.frames ?? 0) >= 5 && window.__glass.pending === 0, null, { timeout: 60000 });
async function settle(p) { // wait for the renderer to stop producing frames that change anything: pending 0 and a quiet period
  await p.waitForFunction(() => window.__glass.pending === 0, null, { timeout: 30000 }); await sleep(800);
}

/** Read back the next fully presented frame of the canvas path as RGBA. */
async function snapshot(p) {
  await p.evaluate(() => { window.__snap = undefined; window.__f0 = window.__glass.frames; window.__wantSnap = true; const c = document.querySelector('canvas'); c.setAttribute('data-bench-nudge', String((+c.getAttribute('data-bench-nudge') || 0) + 1)); });
  await p.waitForFunction(() => window.__glass.frames >= window.__f0 + 2 && window.__snap, null, { timeout: 8000 });
  await sleep(700);
  return p.evaluate(() => {
    window.__wantSnap = false;
    const s = window.__snap, bin = []; const CH = 0x8000;
    for (let i = 0; i < s.rgba.length; i += CH) bin.push(String.fromCharCode.apply(null, s.rgba.subarray(i, i + CH)));
    return { w: s.w, h: s.h, b64: btoa(bin.join('')) };
  }).then((r) => ({ w: r.w, h: r.h, rgba: Buffer.from(r.b64, 'base64') }));
}
const toPng = (p, s) => p.evaluate(async ({ w, h, b64 }) => {
  const bin = atob(b64), u = new Uint8ClampedArray(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.putImageData(new ImageData(u, w, h), 0, 0);
  const blob = await c.convertToBlob({ type: 'image/png' }), buf = new Uint8Array(await blob.arrayBuffer()); let o = ''; for (let i = 0; i < buf.length; i += 0x8000) o += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(o);
}, { w: s.w, h: s.h, b64: s.rgba.toString('base64') }).then((b) => Buffer.from(b, 'base64'));

export function diff(a, b) {
  if (a.w !== b.w || a.h !== b.h) throw new Error('size mismatch');
  let max = 0, n = 0, sum = 0; const px = a.w * a.h;
  for (let i = 0; i < px; i++) {
    let d = 0; for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(a.rgba[i * 4 + c] - b.rgba[i * 4 + c]));
    if (d) { n++; sum += d; if (d > max) max = d; }
  }
  return { maxChannelDiff: max, differingPixels: n, differingPct: (n / px) * 100, meanAbsDiffOfDiffering: n ? sum / n : 0, pixels: px };
}

const page = async (browser, scheme) => {
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR, colorScheme: scheme });
  const p = await ctx.newPage(); await p.addInitScript(instrument); return p;
};

const probeAdapter = async (browser, url, { requireRenderer = false } = {}) => {
  const p = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: DPR });
  await p.goto(url);
  const rendererSupport = await inspectRendererSupport(p);
  const adapter = await inspectWebGpuAdapter(p);
  await p.close();
  assertAdapterMode(browserConfig.adapterMode, adapter);
  if (requireRenderer) assertRendererSupport(rendererSupport);
  return { adapter, rendererSupport };
};

if (mode === 'baseline') {
  const manifest = { date: new Date().toISOString(), files: [] };
  const variant = await serve(resolve(arg('variant', '/tmp/showcase-variant/dist')));
  const prod = await serve(resolve(arg('prod', 'ios-26-ui-showcase/dist')));
  const browser = await launchBrowser();
  manifest.browser = browser.version();
  manifest.adapterMode = browserConfig.adapterMode;
  manifest.headed = browserConfig.headed;
  manifest.deviceScaleFactor = DPR;
  manifest.viewport = VIEWPORT;
  manifest.browserArgs = browserConfig.launchOptions.args;
  const probe = await probeAdapter(browser, variant.url, { requireRenderer: browserConfig.adapterMode === 'hardware' });
  manifest.adapter = probe.adapter;
  manifest.rendererSupport = probe.rendererSupport;
  for (const scheme of ['light', 'dark']) {
    if (browserConfig.adapterMode === 'hardware') {
      // The production WebGPU canvas path; the variant build is only needed for SwiftShader workgroup limits.
      let p = await page(browser, scheme);
      try {
        await p.goto(variant.url); await ready(p); await sleep(2500);
        for (let i = 0; i < TABS.length; i++) {
          if (i) await tab(p, i); await settle(p);
          const f = `canvas-${scheme}-${TABS[i]}.png`; writeFileSync(resolve(out, f), await toPng(p, await snapshot(p))); manifest.files.push(f);
        }
        // presenters on Glass Lab: Appearance menu open, then tinted material
        await p.getByRole('button', { name: 'Appearance' }).first().click({ timeout: 5000 }).catch(() => {}); await sleep(1200); await settle(p);
        var f = `canvas-${scheme}-lab-menu-open.png`; writeFileSync(resolve(out, f), await toPng(p, await snapshot(p))); manifest.files.push(f);
        const box = await p.getByText('Tinted', { exact: true }).first().boundingBox().catch(() => null);
        if (box) { await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await sleep(1500); await settle(p); f = `canvas-${scheme}-lab-tinted.png`; writeFileSync(resolve(out, f), await toPng(p, await snapshot(p))); manifest.files.push(f); }
      } catch (e) {
        manifest.canvasPathCapture = `FAILED: ${String(e.message).split('\n')[0]}`;
      }
      await p.context().close();
    } else {
      manifest.canvasPathCapture = 'Skipped in SwiftShader mode; this invocation is for DOM-fallback captures only.';
    }
    // In SwiftShader mode WebGPU device creation is expected to fail for the production workgroup size, so GlassRoot renders <Fallback/>.
    let p = await page(browser, scheme); await p.goto(prod.url); await sleep(2500);
    const hasCanvas = await p.evaluate(() => !!document.querySelector('canvas'));
    manifest.fallbackActiveByScheme ??= {};
    manifest.fallbackActiveByScheme[scheme] = !hasCanvas;
    manifest.fallbackActive = !hasCanvas;
    if (!hasCanvas) {
      for (let i = 0; i < TABS.length; i++) {
        if (i) await tab(p, i); await sleep(600);
        const cdp = await p.context().newCDPSession(p); const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        const fn = `fallback-${scheme}-${TABS[i]}.png`; writeFileSync(resolve(out, fn), Buffer.from(shot.data, 'base64')); manifest.files.push(fn);
      }
    } else {
      manifest.fallbackCapture = 'Skipped because WebGPU is active; run a separate capture with --adapter=swiftshader for the DOM fallback.';
    }
    await p.context().close();
  }
  await browser.close(); variant.close(); prod.close();
  writeFileSync(resolve(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  console.log('baseline captures:', manifest.files.length, 'fallbackActive:', manifest.fallbackActive);
} else if (mode === 'equivalence') {
  const a = arg('a', ''), b = arg('b', '-bindGroupCache');
  const variant = await serve(resolve(arg('variant', '/tmp/showcase-variant/dist')));
  const browser = await launchBrowser();
  const probe = await probeAdapter(browser, variant.url, { requireRenderer: true });
  const p = await page(browser, 'light'); const errors = [];
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  await p.goto(variant.url + (a ? `?perf=${encodeURIComponent(a)}` : '')); await ready(p); await sleep(2500); await tab(p, 3); await settle(p);
  const set = async (spec) => { await p.evaluate((s) => window.__perf.set(s), spec); await sleep(800); await settle(p); };
  const A = await snapshot(p);
  await set(b); const eff = await p.evaluate(() => window.__perf.snapshot()); const B = await snapshot(p);
  await set(a || 'default'); const A2 = await snapshot(p);
  const noise = diff(A, A2), ab = diff(A, B);
  const pass = ab.maxChannelDiff <= noise.maxChannelDiff && ab.differingPixels <= noise.differingPixels;
  const res = {
    a,
    b,
    adapterMode: browserConfig.adapterMode,
    adapter: probe.adapter,
    rendererSupport: probe.rendererSupport,
    browser: browser.version(),
    headed: browserConfig.headed,
    viewport: VIEWPORT,
    deviceScaleFactor: DPR,
    effectiveWhileB: eff,
    noiseFloor_A_vs_A2: noise,
    A_vs_B: ab,
    pass,
    errors,
    tolerance: 'maxChannelDiff(A,B) <= maxChannelDiff(A,A2) and differingPixels(A,B) <= differingPixels(A,A2)',
  };
  for (const [n, s] of [['A', A], ['B', B], ['A2', A2]]) writeFileSync(resolve(out, `equiv-${n}.png`), await toPng(p, s));
  writeFileSync(resolve(out, 'equivalence.json'), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
  await browser.close(); variant.close();
}
