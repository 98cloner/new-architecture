#!/usr/bin/env node
/**
 * Headless benchmark harness: loads the Lab, runs every phase (Before/After) on a scene with ≥ 20 glass shapes,
 * the visual-equivalence check and the DOM/WebKit layout benchmark, writes JSON + prints a table.
 *
 *   LAB_URL=http://localhost:5199/ PLAYWRIGHT=/path/to/playwright-core node tests/bench/run.mjs --frames=40 --dpr=1 --out=results.json
 *
 * Software adapter (SwiftShader) note: `present:false` is used because presenting to a canvas breaks async fences on
 * that adapter; on real GPUs run the Lab page itself (Benchmarks tab) for presented numbers.
 */
import { writeFileSync } from 'node:fs';
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split('=')[1];
const url = process.env.LAB_URL ?? 'http://localhost:5199/';
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core');
const frames = +arg('frames', 40);
const warmup = +arg('warmup', 8);
const dpr = +arg('dpr', 1);
const glass = +arg('glass', 24);
const only = arg('phases', 'p1,p3-3,p3-2,p3-5,p3-1').split(',');
const out = arg('out', 'bench-results.json');

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--enable-webgpu-developer-features'],
});
const page = await browser.newPage({ viewport: { width: 500, height: 1000 } });
page.on('pageerror', (e) => console.error('[pageerror]', e.message.slice(0, 400)));
await page.goto(url);
await page.waitForFunction(() => window.__lab, null, { timeout: 30000 });
const env = await page.evaluate(async () => {
  const a = await navigator.gpu.requestAdapter();
  return { ua: navigator.userAgent, adapter: a?.info?.description ?? 'unknown', arch: a?.info?.architecture ?? '' };
});
const results = { env: { ...env, dpr, glass, frames, warmup, scene: '430x932 css px' }, phases: [], equivalence: null, dom: [] };

for (const id of only) {
  const phase = await page.evaluate(
    async ({ id, frames, warmup, dpr, glass }) => {
      const L = window.__lab;
      const spec = L.PHASES.find((p) => p.id === id);
      const scene = { ...L.DEFAULT_SCENE, dpr, glassCount: glass, present: false };
      const r = await L.runPhase(spec, { frames, warmup, scene });
      return { id, title: spec.title, rows: r.rows.map((x) => ({ scenario: x.scenario.id, before: x.before, after: x.after })) };
    },
    { id, frames, warmup, dpr, glass },
  );
  results.phases.push(phase);
  console.log(`\n== ${phase.title}`);
  for (const r of phase.rows) {
    const f = (x) => `fps ${x.fps.toFixed(1)}  enc ${x.encodeMs.toFixed(2)}ms  main ${x.mainMs.toFixed(2)}ms  up ${x.uploadMs.toFixed(2)}ms  draws L${x.layerDraws.toFixed(0)}/G${x.glassDraws.toFixed(1)}  passes ${x.passes.toFixed(1)}  skip ${x.skippedPct.toFixed(0)}%  bg+${x.bindGroupsCreated.toFixed(1)}  tex ${x.textureMB.toFixed(1)}MB`;
    console.log(`${r.scenario.padEnd(10)} before: ${f(r.before)}\n${''.padEnd(10)} after : ${f(r.after)}`);
  }
}

results.profile = await page.evaluate(async ({ dpr, glass }) => {
  const L = window.__lab;
  return L.runProfile({ frames: 20, warmup: 5, scene: { ...L.DEFAULT_SCENE, dpr, glassCount: glass, present: false } });
}, { dpr, glass }).catch((e) => ({ error: String(e) }));
console.log('\nbottleneck profile (baseline flags, timestamp-query):', results.profile);

results.equivalence = await page.evaluate(async ({ dpr, glass }) => {
  const L = window.__lab;
  return L.runEquivalence({ frames: 0, warmup: 0, scene: { ...L.DEFAULT_SCENE, dpr, glassCount: glass, present: false } });
}, { dpr, glass });
console.log('\nequivalence (damage-culled vs full redraw):', results.equivalence);

for (const mode of ['legacy', 'batched']) {
  const r = await page.evaluate(async (mode) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const res = await window.__lab.runDomBench(host, mode, 90);
    host.remove();
    return res;
  }, mode);
  results.dom.push(r);
}
console.log('\nDOM / layout benchmark:', results.dom);
writeFileSync(out, JSON.stringify(results, null, 2));
console.log('\nwrote', out);
await browser.close();
