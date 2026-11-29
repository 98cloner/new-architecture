import evidence from './evidence.json';

type Row = {
  scenario: string;
  metric: string;
  on: number;
  onRange: number[];
  off: number;
  offRange: number[];
  rel: number;
  verdict: string;
};

const rows = evidence.rows as Row[];
const format = (value: number) => (Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(2));
const tone = (verdict: string) =>
  verdict === 'regresses'
    ? 'text-rose-600'
    : verdict === 'improves'
      ? 'text-emerald-600'
      : verdict.startsWith('inconclusive')
        ? 'text-amber-600'
        : 'text-slate-500';

const gate = [
  ['Every claim reproduced or marked unverified', 'Done: nine claims audited; none reproduced as a user-visible speedup on the production renderer.'],
  ['Correctness checks (pixel / interaction / fallback)', 'Incomplete: DOM fallback verified; canvas-path pixel equivalence was not measurable on the available adapter.'],
  ['Runs per configuration (at least five per tier)', 'Met for the single software-rasterised tier; no real-GPU, mobile, or Safari tier.'],
  ['Independent reviewer sign-off', 'Missing.'],
];

export default function App() {
  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6 text-slate-800">
      <header>
        <p className="text-sm font-medium text-slate-500">new-architecture · REWRITE_PLAN execution report</p>
        <h1 className="mt-1 text-3xl font-bold">Phase 4 validation gate: not passed</h1>
        <p className="mt-2 rounded-xl bg-rose-50 p-4 text-rose-900">
          UI migration (Phase 5) was not started. Only the pre-existing bind-group cache is on by default; every other optimisation flag is off, and most are not implemented by the showcase renderer.
          No UI components were migrated or redesigned. The runtime work adds an optional <code>perf</code> prop on <code>GlassRoot</code>.
        </p>
      </header>

      <section>
        <h2 className="text-xl font-semibold">Gate checklist</h2>
        <ul className="mt-2 divide-y rounded-xl border">
          {gate.map(([requirement, result]) => (
            <li key={requirement} className="grid gap-1 p-3 sm:grid-cols-2">
              <span className="font-medium">{requirement}</span>
              <span className="text-slate-600">{result}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-xl font-semibold">
          A/B on a GlassRenderer measurement variant (16×16 luma kernel): bind-group cache ON (shipped) vs OFF
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {evidence.runs} measured runs per arm, fresh browser each, alternating order, after one throw-away run. Chrome {evidence.env.browser}, adapter {evidence.env.adapter?.description} (software rasteriser), 430×932 at DPR 1, 2-vCPU VM.
          Median [min–max] across runs. Verdict by the pre-registered rule (at least 10% change, bootstrap CI excludes 0, non-overlapping ranges).
          The unmodified production luma kernel remains unchanged; measurements use only the documented scratch variant.
        </p>
        <div className="mt-3 overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="p-2">Scenario</th>
                <th className="p-2">Metric</th>
                <th className="p-2">ON</th>
                <th className="p-2">OFF</th>
                <th className="p-2">Change</th>
                <th className="p-2">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.scenario}-${row.metric}`} className="border-t">
                  <td className="p-2">{row.scenario}</td>
                  <td className="p-2 font-mono text-xs">{row.metric}</td>
                  <td className="p-2">
                    {format(row.on)} <span className="text-slate-400">[{format(row.onRange[0])}–{format(row.onRange[1])}]</span>
                  </td>
                  <td className="p-2">
                    {format(row.off)} <span className="text-slate-400">[{format(row.offRange[0])}–{format(row.offRange[1])}]</span>
                  </td>
                  <td className="p-2">{(row.rel * 100).toFixed(1)}%</td>
                  <td className={`p-2 ${tone(row.verdict)}`}>{row.verdict}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
          <li><b>Reproduced from the archived runs:</b> the cache reduces bind groups created per frame by about 4× to 43×.</li>
          <li><b>No user-visible speedup demonstrated:</b> renderer CPU differences stayed within 5% in these runs; frame pacing and pass counts were effectively unchanged. Long-task comparisons were inconclusive.</li>
          <li><b>Runtime reversibility:</b> toggled and reset without reload; unsupported flags are reported as requested-but-not-effective.</li>
        </ul>
      </section>

      <section>
        <h2 className="text-xl font-semibold">Limitations</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>The unmodified production renderer cannot create a device on SwiftShader (it needs 512 invocations per workgroup); measurements use a scratch variant with only the luma kernel changed to 16×16. The DOM fallback engaged correctly on the unmodified build.</li>
          <li>No real GPU, other DPRs, mobile, or Safari were tested. GPU pass timing returned no data, and canvas-path screenshots/readback were unavailable, so pixel equivalence remains unverified.</li>
          <li>The lab&apos;s reference data is single-run, aggregated only, and shows 39% disagreement between identical configurations. Its synthetic renderer (11 passes, about 0.3 ms) is much smaller than the showcase frame (66–91 passes, 12–47 ms).</li>
          <li>The benchmark author and reviewer were the same person: independent sign-off is missing. This draft includes root-workspace CI changes, but GitHub Actions has not yet run against the branch.</li>
        </ul>
        <p className="mt-3 text-sm text-slate-600">
          <a href="../evidence-report.html">Read the full evidence report</a> ·{' '}
          <a href="https://github.com/98cloner/new-architecture/tree/main/docs">Source docs, runbook, ADRs, and raw data</a>.
        </p>
      </section>
    </main>
  );
}
