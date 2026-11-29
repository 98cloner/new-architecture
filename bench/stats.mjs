/** Small, dependency-free statistics helpers used by the benchmark runner and its tests. */
export const sorted = (a) => [...a].sort((x, y) => x - y);
export const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
/** Linear-interpolated quantile, q in [0,1]. */
export function quantile(a, q) {
  if (!a.length) return NaN;
  const s = sorted(a), pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const median = (a) => quantile(a, 0.5);
export const iqr = (a) => quantile(a, 0.75) - quantile(a, 0.25);
export const stdev = (a) => {
  if (a.length < 2) return NaN;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
};
/** Coefficient of variation (stdev / |mean|); NaN when the mean is 0. */
export const cv = (a) => stdev(a) / Math.abs(mean(a));

/** Deterministic PRNG so bootstrap CIs are reproducible. */
export function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Percentile-bootstrap CI for median(b) - median(a) over per-run values. With n=5 per arm the CI is coarse; it is
 * reported for transparency, not as a significance test.
 */
export function bootstrapDiffCI(a, b, { iters = 4000, alpha = 0.05, seed = 1 } = {}) {
  const rnd = mulberry32(seed), resample = (x) => x.map(() => x[Math.floor(rnd() * x.length)]);
  const diffs = [];
  for (let i = 0; i < iters; i++) diffs.push(median(resample(b)) - median(resample(a)));
  return [quantile(diffs, alpha / 2), quantile(diffs, 1 - alpha / 2)];
}

export const summarize = (v) => ({ n: v.length, median: median(v), min: Math.min(...v), max: Math.max(...v), iqr: iqr(v), cv: cv(v) });

/**
 * Pre-registered decision rule (docs/performance-runbook.md), lower-is-better metrics. B "improves" on A only if ALL:
 *  (1) |median(B)-median(A)| / median(A) >= minEffect;  (2) the bootstrap CI of the median difference excludes 0;
 *  (3) the arms' [min,max] run ranges do not overlap.  If not met and either arm's CV > maxCv: "inconclusive".
 *  Otherwise "no detectable difference". Mirror image for "regresses".
 */
export function decide(a, b, { minEffect = 0.1, maxCv = 0.25, seed = 1 } = {}) {
  const A = summarize(a), B = summarize(b), [lo, hi] = bootstrapDiffCI(a, b, { seed });
  const relChange = A.median === 0 ? (B.median === 0 ? 0 : Infinity) : (B.median - A.median) / A.median;
  const disjoint = B.max < A.min || B.min > A.max;
  let verdict = 'no detectable difference';
  if (Math.abs(relChange) >= minEffect && (lo > 0 || hi < 0) && disjoint) verdict = relChange < 0 ? 'improves' : 'regresses';
  else if (A.cv > maxCv || B.cv > maxCv) verdict = 'inconclusive (high run-to-run variability)';
  return { A, B, relChange, ci95: [lo, hi], rangesOverlap: !disjoint, verdict };
}
