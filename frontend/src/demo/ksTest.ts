/**
 * Two-sample Kolmogorov-Smirnov test: "do these two lists of results look alike?"
 * Exact p-value, the same as scipy.stats.ks_2samp for small samples.
 */
export function ks2samp(a: number[], b: number[]): { statistic: number; pvalue: number } {
  const x = [...a].sort((p, q) => p - q);
  const y = [...b].sort((p, q) => p - q);
  const m = x.length;
  const n = y.length;
  let i = 0;
  let j = 0;
  let gap = 0; // largest |i/m - j/n|, kept as a whole number: |i*n - j*m|
  while (i < m && j < n) {
    const v = Math.min(x[i], y[j]);
    while (i < m && x[i] <= v) i++;
    while (j < n && y[j] <= v) j++;
    gap = Math.max(gap, Math.abs(i * n - j * m));
  }
  // Share of all equally likely orderings whose gap stays below the one we saw.
  let row: number[] = [];
  for (let p = 0; p <= m; p++) {
    const next: number[] = [];
    for (let q = 0; q <= n; q++) {
      if (Math.abs(p * n - q * m) >= gap) next.push(0);
      else if (p === 0 && q === 0) next.push(1);
      else next.push(((p ? row[q] * p : 0) + (q ? next[q - 1] * q : 0)) / (p + q));
    }
    row = next;
  }
  return { statistic: gap / (m * n), pvalue: gap === 0 ? 1 : Math.min(1, Math.max(0, 1 - row[n])) };
}
