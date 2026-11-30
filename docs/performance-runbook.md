# Performance benchmark runbook

All commands run from the repository root. Use Node.js 20.19+ or 22.12+, npm, and Chromium 157+ with WebGPU and the HTML-in-Canvas APIs used by this renderer. The scripts launch a separate Playwright-controlled Chromium; they do **not** attach to an already-open browser window. By default, `--adapter=swiftshader` explicitly selects the software adapter. For a real GPU run, pass `--adapter=hardware`; the harness omits SwiftShader flags and stops if WebGPU reports a software/fallback adapter or does not expose an adapter identity.

## 1. Install and build

```sh
npm ci
npm test
npm run build:all
npm install --no-save --package-lock=false playwright-core
```

Point Playwright at your installed Chromium 157+ build (Chrome/Chromium Canary may be needed until that version is generally available). Set `CHROMIUM_EXECUTABLE_PATH` to use the installed browser as shown below. Alternatively, run `npx playwright-core install chromium` and use its managed browser only if its reported browser version is 157 or newer; an older build may run only the DOM fallback.

```sh
# macOS
export CHROMIUM_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# Linux (use the executable available on your system)
export CHROMIUM_EXECUTABLE_PATH="$(command -v google-chrome-stable || command -v google-chrome || command -v chromium)"
```

On Windows PowerShell, for example:

```powershell
$env:CHROMIUM_EXECUTABLE_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
```

`--executable=/absolute/path/to/chrome` is the equivalent per-command option. Hardware mode is headed by default; pass `--headed=0` only if you need headless mode. The raw result records the browser version, adapter identity, launch mode/arguments, OS, CPU, viewport, and DPR. Save the GPU/driver details shown by `chrome://gpu` alongside the run; WebGPU does not expose every driver detail to the script.

## 2. Hardware A/B benchmark

Build the production showcase—**do not apply the SwiftShader luma patch** on a real GPU:

```sh
npm run build:showcase
```

Run the currently implemented showcase comparison (the shipped bind-group cache on vs. off). Choose a unique run ID so previous evidence is not overwritten:

```sh
RUN_ID="$(date -u +%Y%m%dT%H%M%SZ)"
node bench/run.mjs \
  --dist=ios-26-ui-showcase/dist \
  --adapter=hardware --headed=1 --dpr=1 \
  --arms="cache-on=;cache-off=-bindGroupCache" \
  --runs=5 --scenarios=idle,tabs,scroll,menu,drag \
  --out="docs/evidence/raw/real-gpu-${RUN_ID}-dpr1.json"
```

Repeat with `--dpr=2` and `--dpr=3`, using a different output filename for each run. The viewport remains 430×932 CSS pixels; DPR changes the backing resolution. Keep the same GPU, driver, browser version, power mode, and workload for both arms, and close other GPU/CPU-heavy applications. Five measured runs per arm is the minimum; increase `--runs` if the result is inconclusive or run-to-run variation is high. The first arm is the reference, arm order alternates, and a throw-away run is performed before measurement.

For a quick setup-only smoke test (not evidence), use `--runs=1 --throwaway=0 --scenarios=idle --warmup=500 --idle=1000` and write to `/tmp/benchmark-smoke.json`.

### What the benchmark JSON contains

The file named by `--out` is the main artifact. It contains:

- `summary.env`: Node/OS/CPU, Chrome version, requested adapter mode, reported WebGPU adapter, and browser launch information.
- `summary.config`: arms, run count, warm-up, viewport, DPR, and scenarios.
- `summary.scenarios`: per-arm run values and computed comparisons for each metric.
- `runs`: each run's effective flags, per-scenario measurements, errors, and run order.

Before sharing it, check that `summary.env.browser` is Chromium 157+, `summary.env.rendererSupport.htmlInCanvas` is `true`, `summary.env.adapter` identifies the intended physical GPU (not SwiftShader), every run has the expected flags, and each run's `errors` list is empty. Keep the raw JSON unchanged.

## 3. Visual captures and correctness

Capture the production WebGPU path on the real GPU:

```sh
RUN_ID="$(date -u +%Y%m%dT%H%M%SZ)"
node bench/capture.mjs --mode=baseline \
  --adapter=hardware --headed=1 --dpr=2 \
  --variant=ios-26-ui-showcase/dist --prod=ios-26-ui-showcase/dist \
  --out="docs/evidence/captures/${RUN_ID}/webgpu-dpr2"
```

Run a second capture to exercise the DOM fallback. SwiftShader is intentional **for this fallback-only capture**; the production build should refuse its 512-invocation workgroup and select the fallback:

```sh
node bench/capture.mjs --mode=baseline \
  --adapter=swiftshader --headed=0 --dpr=2 \
  --variant=ios-26-ui-showcase/dist --prod=ios-26-ui-showcase/dist \
  --out="docs/evidence/captures/${RUN_ID}/dom-fallback-dpr2"
```

Each capture directory contains a `manifest.json` and the PNGs it actually captured. In the hardware directory, check that `rendererSupport.htmlInCanvas` is `true`, `adapter` identifies the physical GPU, `canvasPathCapture` is not marked `FAILED`, and `files` includes `canvas-*.png`. Hardware mode explicitly skips DOM-fallback screenshots; in the separate SwiftShader directory, check `fallbackActiveByScheme` is `true` for both schemes and that `files` includes `fallback-*.png`. For DPR 1 and 3, repeat with unique directory names.

The current equivalence script checks the **implemented bind-group-cache toggle only**; it does not validate any Phase 5 UI migration (none has been made yet):

```sh
node bench/capture.mjs --mode=equivalence \
  --adapter=hardware --headed=1 --dpr=2 \
  --variant=ios-26-ui-showcase/dist --a="" --b="-bindGroupCache" \
  --out="docs/evidence/captures/${RUN_ID}/equivalence-dpr2"
```

This writes `equivalence.json` and `equiv-A.png`, `equiv-B.png`, and `equiv-A2.png`. `pass: true` means the A-vs-B pixel difference did not exceed the same-session A-vs-A2 noise floor; it is not a general proof of UI correctness.

## 4. What to send back

Send the following, without `node_modules/` or `dist/`:

1. The A/B JSON file(s) under `docs/evidence/raw/` for each DPR.
2. The WebGPU and DOM-fallback capture directories, including their `manifest.json` files and PNGs.
3. The equivalence directory (`equivalence.json` and three PNGs).
4. A saved/copied `chrome://gpu` report, plus OS version and GPU/driver name/version if the page does not show them clearly.

Zip those outputs together if easier. Do not overwrite the archived SwiftShader evidence; use a fresh run ID and preserve every raw file.

## 5. Software-adapter reproduction (not a real-GPU performance result)

Only use the luma-kernel scratch variant when measuring on SwiftShader, whose workgroup limit is 256 rather than the production renderer's 512:

```sh
bash bench/build-variant.sh /tmp/showcase-variant
node bench/run.mjs \
  --dist=/tmp/showcase-variant/dist \
  --adapter=swiftshader --headed=0 --dpr=1 \
  --arms="cache-on=;cache-off=-bindGroupCache" --runs=5 \
  --out=docs/evidence/raw/swiftshader-reproduction.json
```

This variant exists only to run the renderer on a software adapter. Its timings must not be presented as physical-GPU performance. For software-only fallback screenshots, use the unmodified production `dist` as shown in section 3.

## Decision rule and limitations

`bench/stats.mjs` uses the pre-registered rule: a result is called an improvement/regression only if the median change is at least 10%, the bootstrap 95% CI excludes zero, and per-run ranges do not overlap. Otherwise it is “no detectable difference”, or “inconclusive” when either arm's coefficient of variation exceeds 25%. With five runs the CI is coarse; increase the run count when results are inconclusive.

Metrics include renderer CPU median/p90, rAF median/p95/p99 and frames over 25 ms, long tasks, pointer-to-next-frame latency, bind groups/passes/draws/captures/buffer writes, and estimated texture memory. GPU pass time is reported only when timestamp readback works. The original SwiftShader run had no GPU timestamps and could not read back the canvas; those limitations are documented in `docs/evidence-report.md`.

## Exporting the in-page Flag Lab results

`new-arch-implement-flag-system/src/lab/bench.ts` returns result objects in memory; it does not itself write a file. The Flag Lab page now has a **دانلود JSON** button that exports the completed phases, DOM result, visual-equivalence result, GPU profile, run settings, browser/GPU adapter metadata, and an optional note. CPU-throttling settings cannot be detected by the page, so enter a note such as `DevTools CPU throttling: 6×` before exporting.

To run the updated page locally from the repository root:

```sh
npm ci
npm run dev -w new-arch-flag-lab
```

Open the local URL printed by Vite, set the frames/DPR/glass count, enter the throttling note if applicable, run the desired phase(s) and GPU profile, then click **دانلود JSON**. The browser saves `flag-lab-results-<timestamp>.json` to its downloads location; attach that file or move it into `docs/evidence/raw/`. This export is evidence for the **synthetic Flag Lab renderer**, not a substitute for the production-showcase run in sections 2–3.

## Frame-cause attribution (`?glassReasons`)

Diagnostic for "why is the renderer drawing?" Off by default; it only increments counters and never changes rendering.

- Enable: `?glassReasons=1` (read `__glassReasonsReport()` in the console) or `?glassReasons=overlay` (on-screen readout; tap to copy the report as JSON and reset). Persist with `localStorage['liquid-gpu:glassReasons']`.
- Keys: `moving:*` (why the renderer asked for another frame), `invalidate:*` (who asked for a draw), `paint:*` (browser paint events and whether they led to a draw), `ticker:*` and `frame:tick` (scheduler), `render` (actual draws), `el:<tag>.<classes>` (which elements the browser reported as changed on each paint event).
- The report JSON carries a `build` tag (currently `reasons-5`) and the overlay title shows `r5`; check both before trusting a run, since a cached older build produces reports without `el:` keys.
- Timing: the report also has `timing.renderMs` (CPU time of each draw), `timing.paintGapMs` (idle time between one draw ending and the next starting), and `timing.gpuDoneMs` (time from submitting the main frame to `onSubmittedWorkDone`). GPU completion includes queued work, so it can exceed CPU render time and does not by itself mean the GPU is actively drawing for that whole duration. Draw rate is roughly 1000 / (renderMs + paintGapMs): a large renderMs means the draw itself is the cost; a large paintGapMs means the loop is waiting on the browser.
>>>>>>> 54ed769 (Add el: element counters and reasons-3 build tag to frame attribution)
- Use: open the Dashboard, wait for load to finish, tap the overlay once to reset, leave it untouched for 30 s, then tap again and keep the JSON with the device/browser/OS. A key near the idle draw rate (about 30/s) is the lead cause; `paint:browser-changed` high with no `moving:*` points at DOM/CSS changes inside the canvas, and the `el:` keys name the elements.
- Status: compiled and unit-tested only; not yet exercised in a real browser.

## GPU frame limit (`?glassMaxInFlight=N`)

The optional `glassMaxInFlight` URL parameter bounds how many main-frame submissions may be outstanding before paint-triggered draws are deferred. It is off by default and does not change shipped behavior without a positive integer value (for example, `?glassMaxInFlight=2`). The intent is to reduce queued-frame latency, **not to increase throughput or promise a higher frame rate**. A 500 ms watchdog releases a stuck limit so rendering can resume; `paint:gpu-deferred` in the reasons report counts paint events held by the limit.

Compare runs with and without the parameter on the same device and browser, using `?glassReasons=overlay` and then `?glassReasons=overlay&glassMaxInFlight=2`. Compare perceived input-to-glass lag and `gpuDoneMs`; do not infer a speedup from the completion metric alone. Before ever making a limit the default, verify on a real device that fast scrolling does not leave glass stale or visibly lagging behind content. This opt-in has not yet been verified on a real device.
