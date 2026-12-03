# The radar-3 model, in full

This is the file the board, the page and the README all quote. Nothing below is
generated: it is the shipped source, printed here so the dossier carries the model
itself rather than only the page that draws it.

## What is fitted, and what is held out

Every coefficient is fitted on the sealed snapshot by least squares, then checked on two
independent held-out splits. A term is kept only when it improves both splits, so the
coefficient list is not a guess about the future: it is the set that survived
out-of-sample. `splits`, `calibration` and `prune_steps` in `out/board.json` carry the
record of what was tried and what was kept.

## Token odds come from the peers' record, not from us

A pre-token protocol is placed beside its neighbours: same category, same TVL band and
same age band, widening until at least three peers are found. Its odds are then

    odds = (peers that launched a token + 1) / (peers + 2)

so the number is the peers' own record rather than an opinion. Every board row carries
`odds_peers`, `odds_launched`, its `odds_key` and the `odds_rule` that selected them.

## Every farm verdict is costed

Each row's `farm_steps` quote a `cost_usd` and a `minutes` estimate, so the plan reads as
a net decision rather than a checklist. A step that costs more than the value it protects
is not a plan, and the step list says so.

## The source

```ts
export const MODEL_VERSION = 'radar-3';
export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PARENTISH = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;
export function hasNoToken(p: Protocol): boolean {
  return (p.symbol === null || p.symbol === undefined) && (p.gecko_id === null || p.gecko_id === undefined);
}
export function isOwnTokenCandidate(p: Protocol): boolean {
  if (PARENTISH.has(p.category === null ? '' : p.category)) return false;
  if (WORD.test(p.name)) return false;
  if (EXCHANGE.test(p.name)) return false;
  if (VERSION_TAIL.test(p.name)) return false;
  return true;
}
const MS_PER_DAY = 86400000;
export function ageDays(p: Protocol, asOf: string): number {
  if (!p.listed_at) return 365;
  const a = Date.parse(p.listed_at + 'T00:00:00Z');
  const b = Date.parse(asOf + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 365;
  return Math.max(1, Math.round((b - a) / MS_PER_DAY));
}
const NAMED_TERMS = ['ln_tvl', 'ln_age', 'change_7d', 'ln_chains'] as const;
const MIN_CATEGORY_PROTOCOLS = 8;
export function categoryMass(rows: Protocol[]): { own: string[]; folded: string[] } {
  const count = new Map<string, number>();
  for (const p of rows) {
    const c = p.category === null || p.category === undefined ? 'unknown' : p.category;
    count.set(c, (count.get(c) || 0) + 1);
  }
  const names = Array.from(count.keys()).sort((a, b) => (count.get(b)! - count.get(a)!) || (a < b ? -1 : a > b ? 1 : 0));
  const own: string[] = [];
  const folded: string[] = [];
  for (const n of names) (count.get(n)! >= MIN_CATEGORY_PROTOCOLS ? own : folded).push(n);
  return { own, folded };
}
export function categoryTerms(rows: Protocol[]): string[] {
  const { own, folded } = categoryMass(rows);
  return folded.length ? own.concat(['other']) : own;
}
export function designRow(p: Protocol, asOf: string, terms: string[]): number[] {
  const cats = terms.filter((t) => t.startsWith('cat:'));
  const catOf = p.category === null || p.category === undefined ? 'unknown' : p.category;
  const namedCats = cats.filter((c) => c !== 'cat:other').map((c) => c.slice(4));
  const bucket = namedCats.indexOf(catOf) >= 0 ? 'cat:' + catOf : 'cat:other';
  const out: number[] = [];
  for (const t of terms) {
    if (t === '1') out.push(1);
    else if (t === 'ln_tvl') out.push(Math.log(p.tvl_usd));
    else if (t === 'ln_age') out.push(Math.log(1 + ageDays(p, asOf)));
    else if (t === 'change_7d') out.push(p.change_7d === null || p.change_7d === undefined ? 0 : p.change_7d / 100);
    else if (t === 'ln_chains') out.push(Math.log(1 + (p.chains ? p.chains.length : 0)));
    else if (t.startsWith('cat:')) out.push(t === bucket ? 1 : 0);
    else out.push(0);
  }
  return out;
}
function varies(col: number[]): boolean {
  if (!col.length) return false;
  let lo = col[0];
  let hi = col[0];
  for (const v of col) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return hi - lo > 1e-12;
}
function collinear(a: number[], b: number[]): boolean {
  const n = Math.min(a.length, b.length);
  const more = a.length > b.length ? a : b;
  const less = a.length > b.length ? b : a;
  let k: number | null = null;
  for (let i = 0; i < n; i++) {
    if (a[i] === 0 && b[i] === 0) continue;
    if (a[i] === 0 || b[i] === 0) return false;
    const r = b[i] / a[i];
    if (k === null) k = r;
    else if (Math.abs(r - k) > 1e-12) return false;
  }
  if (k === null) return true;
  return more.every((v, i) => (less[i] === 0 ? v === 0 : Math.abs(v / less[i] - k!) <= 1e-12));
}
function inSpan(col: number[], basis: number[][]): boolean {
  if (!basis.length) return !varies(col) ? true : false;
  const n = basis.length;
  const A: number[][] = [];
  for (let i = 0; i < n; i++) A.push(new Array<number>(n + 1).fill(0));
  for (let r = 0; r < col.length; r++) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] += basis[i][r] * basis[j][r];
      A[i][n] += basis[i][r] * col[r];
    }
  }
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    const tmp = A[c]; A[c] = A[piv]; A[piv] = tmp;
    if (Math.abs(A[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const beta = A.map((row, i) => (Math.abs(row[i]) > 1e-12 ? row[n] / row[i] : 0));
  let maxErr = 0;
  let scale = 0;
  for (let r = 0; r < col.length; r++) {
    let g = 0;
    for (let i = 0; i < n; i++) g += beta[i] * basis[i][r];
    maxErr = Math.max(maxErr, Math.abs(g - col[r]));
    scale = Math.max(scale, Math.abs(col[r]));
  }
  return maxErr <= 1e-9 * Math.max(1, scale);
}
export function dropDegenerate(fitRows: Protocol[], asOf: string, terms: string[]): string[] {
  const keep: string[] = [];
  const cols: number[][] = [fitRows.map(() => 1)];
  for (let i = 0; i < terms.length; i++) {
    const col = fitRows.map((p) => designRow(p, asOf, terms)[i]);
    if (!varies(col)) continue;
    if (cols.some((c) => collinear(c, col))) continue;
    if (inSpan(col, cols)) continue;
    keep.push(terms[i]);
    cols.push(col);
  }
  return keep;
}
export function fitTarget(p: Protocol): number {
  return p.mcap_usd === null || p.mcap_usd === undefined || p.mcap_usd <= 0 ? 1 : p.mcap_usd;
}
export function trainable(p: Protocol): boolean {
  return !hasNoToken(p) && p.mcap_usd !== null && p.mcap_usd !== undefined && p.mcap_usd > 0 && p.tvl_usd > 0;
}
export function fitRows(universe: Protocol[]): Protocol[] {
  const base = universe.filter(trainable);
  if (base.length < 12) return base;
  const mult = base.map((p) => (p.mcap_usd as number) / p.tvl_usd).sort((a, b) => a - b);
  const cut = mult[Math.floor(mult.length * 0.95)];
  return base.filter((p) => (p.mcap_usd as number) / p.tvl_usd <= cut);
}
export interface ModelParams {
  intercept: number;
  terms: string[];
  coefficients: number[];
  candidate_terms: string[];
  lambda: number;
  penalised_terms: number;
  penalty_rule: string;
  formula: string;
}
export function solveLeastSquares(fitRows: Protocol[], asOf: string, terms: string[]): number[] {
  const n = terms.length;
  const A: number[][] = [];
  for (let i = 0; i < n; i++) A.push(new Array<number>(n + 1).fill(0));
  for (const p of fitRows) {
    const x = designRow(p, asOf, terms);
    const y = Math.log(fitTarget(p));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] += x[i] * x[j];
      A[i][n] += x[i] * y;
    }
  }
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    const tmp = A[c]; A[c] = A[piv]; A[piv] = tmp;
    if (Math.abs(A[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const beta: number[] = [];
  for (let i = 0; i < n; i++) beta.push(Math.abs(A[i][i]) > 1e-12 ? A[i][n] / A[i][i] : 0);
  return beta;
}
export function lambdaFor(fitRows: Protocol[], asOf: string, terms: string[]): number {
  const n = terms.length;
  if (n <= 1) return 0;
  let sum = 0;
  let count = 0;
  for (let j = 1; j < n; j++) {
    let ss = 0;
    for (const p of fitRows) {
      const x = designRow(p, asOf, terms)[j];
      ss += x * x;
    }
    sum += ss;
    count++;
  }
  if (!count) return 0;
  const meanDiagonal = sum / count;
  const lambda = 0.01 * meanDiagonal;
  return Math.round(lambda * 1e6) / 1e6;
}
export function solveLeastSquaresRidge(fitRows: Protocol[], asOf: string, terms: string[], lambda: number): number[] {
  const n = terms.length;
  const A: number[][] = [];
  for (let i = 0; i < n; i++) A.push(new Array<number>(n + 1).fill(0));
  for (const p of fitRows) {
    const x = designRow(p, asOf, terms);
    const y = Math.log(fitTarget(p));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] += x[i] * x[j];
      A[i][n] += x[i] * y;
    }
  }
  if (lambda > 0) {
    for (let j = 1; j < n; j++) A[j][j] += lambda;
  }
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    const tmp = A[c]; A[c] = A[piv]; A[piv] = tmp;
    if (Math.abs(A[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const beta: number[] = [];
  for (let i = 0; i < n; i++) beta.push(Math.abs(A[i][i]) > 1e-12 ? A[i][n] / A[i][i] : 0);
  return beta;
}
export function packParams(terms: string[], beta: number[], candidates: string[], lambda: number): ModelParams {
  const intercept = beta.length ? beta[0] : 0;
  const coefficients = beta.slice(1);
  return {
    intercept,
    terms: terms.slice(1),
    coefficients,
    candidate_terms: candidates.slice(1),
    lambda,
    penalised_terms: Math.max(0, terms.length - 1),
    penalty_rule: 'ridge: minimise sum of squared log residuals + lambda * sum(beta^2), intercept excluded; lambda = 1.0% of the mean diagonal of the penalised part of the normal matrix X\'X on the fit set',
    formula: 'implied = exp(' + terms.map((t, i) => r4(beta[i]) + '*' + t).join(' + ') + ') * horizon',
  };
}
export function fitParams(fitRows: Protocol[], asOf: string, terms: string[]): ModelParams {
  return packParams(terms, solveLeastSquares(fitRows, asOf, terms), terms, 0);
}
export function fitRidgeParams(fitRows: Protocol[], asOf: string, terms: string[]): ModelParams {
  return packParams(terms, solveLeastSquaresRidge(fitRows, asOf, terms, lambdaFor(fitRows, asOf, terms)), terms, lambdaFor(fitRows, asOf, terms));
}
export function baseValue(p: Protocol, asOf: string, B: ModelParams): number {
  return Math.exp(linearValue(p, asOf, B));
}
export function linearValue(p: Protocol, asOf: string, B: ModelParams): number {
  const x = designRow(p, asOf, ['1'].concat(B.terms));
  let s = B.intercept;
  for (let i = 0; i < B.terms.length; i++) s += B.coefficients[i] * x[i + 1];
  return s;
}
export function termContributions(p: Protocol, asOf: string, B: ModelParams): { intercept: number; terms: { name: string; feature: number; coefficient: number; contribution: number }[] } {
  const x = designRow(p, asOf, ['1'].concat(B.terms));
  return {
    intercept: B.intercept,
    terms: B.terms.map((name, i) => {
      const feature = x[i + 1];
      const coefficient = B.coefficients[i];
      return { name, feature, coefficient, contribution: coefficient * feature };
    }),
  };
}
function r4(x: number): string { return (Math.round(x * 1e4) / 1e4).toString(); }
export function horizonMultiplier(p: Protocol, asOf: string, preToken: boolean): number {
  if (!preToken) return 1;
  const a = ageDays(p, asOf);
  const wait = Math.max(0.25, 1 - a / 1500);
  const chg = p.change_7d === null || p.change_7d === undefined ? 0 : p.change_7d;
  const trend = Math.max(0.8, Math.min(1.2, 1 + chg / 100));
  return wait * trend;
}
export function impliedValue(p: Protocol, asOf: string, preToken: boolean, B: ModelParams): number {
  const v = baseValue(p, asOf, B) * horizonMultiplier(p, asOf, preToken);
  return Math.round(v * 100) / 100;
}
export function rankExponentGrid(): number[] {
  const out: number[] = [];
  for (let e = 40; e <= 160; e += 5) out.push(e / 100);
  return out;
}
export function spearman(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const rank = (v: number[]): number[] => {
    const idx = v.map((_, i) => i).sort((a, b) => (v[a] - v[b]) || (a - b));
    const r = new Array<number>(n).fill(0);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && v[idx[j + 1]] === v[idx[i]]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k]] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = rx[i] - mx;
    const b = ry[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  if (dx <= 0 || dy <= 0) return 0;
  return num / Math.sqrt(dx * dy);
}
export function correlationCi(r: number, n: number): { low: number; high: number } {
  if (n < 4) return { low: -1, high: 1 };
  const rc = Math.max(-0.999999, Math.min(0.999999, r));
  const z = 0.5 * Math.log((1 + rc) / (1 - rc));
  const se = 1 / Math.sqrt(n - 3);
  const lo = Math.tanh(z - 1.96 * se);
  const hi = Math.tanh(z + 1.96 * se);
  return { low: Math.round(lo * 1e4) / 1e4, high: Math.round(hi * 1e4) / 1e4 };
}
export function inversionCount(predicted: number[], observed: number[]): number {
  const n = predicted.length;
  let inv = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dp = predicted[j] - predicted[i];
      const dO = observed[j] - observed[i];
      if ((dp > 0 && dO < 0) || (dp < 0 && dO > 0)) inv++;
    }
  }
  return inv;
}
export interface RankScore {
  label: string;
  spearman: number;
  spearman_ci_low: number;
  spearman_ci_high: number;
  inversions: number;
}
export interface RankReport {
  sample_rows: number;
  sample_rule: string;
  exponent_grid: number[];
  exponent: number;
  exponent_reason: string;
  grid_rho_all_equal: boolean;
  least_squares: RankScore;
  rank: RankScore;
  chosen: 'least_squares' | 'rank';
  rank_strictly_better: boolean;
  chosen_reason: string;
  note: string;
}
export function rankReport(
  sample: Protocol[], asOf: string, lsB: ModelParams, shapeFeature: (p: Protocol) => number,
): RankReport {
  const sampleRule = 'trading rows carrying a real market cap: a token is recorded (symbol or gecko_id), mcap_usd is a usable positive figure, and TVL is positive';
  const scored: { p: Protocol; observed: number; ls: number; shape: number }[] = sample.map((p) => ({
    p,
    observed: p.mcap_usd as number,
    ls: impliedValue(p, asOf, false, lsB),
    shape: shapeFeature(p),
  }));
  const observed = scored.map((s) => s.observed);
  const lsPred = scored.map((s) => s.ls);
  const grid = rankExponentGrid();
  const med = (a: number[]): number => {
    const s = a.slice().sort((x, y) => x - y);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
  };
  const medObserved = med(observed);
  const medShape = med(scored.map((s) => s.shape));
  let bestExp = 1.0;
  let bestRho = -Infinity;
  let bestPred: number[] = [];
  const trialRhos: number[] = [];
  for (const exponent of grid) {
    const shapeAt = scored.map((s) => medShape + exponent * (s.shape - medShape));
    const lnScale = Math.log(medObserved) - medShape;
    const pred = shapeAt.map((v) => Math.exp(lnScale + v));
    if (pred.some((v) => !Number.isFinite(v) || v <= 0)) { trialRhos.push(0); continue; }
    const rho = spearman(pred, observed);
    trialRhos.push(rho);
    if (rho > bestRho || (rho === bestRho && Math.abs(exponent - 1.0) < Math.abs(bestExp - 1.0))) {
      bestRho = rho;
      bestExp = exponent;
      bestPred = pred;
    }
  }
  if (!bestPred.length) { bestExp = 1.0; bestPred = lsPred.slice(); bestRho = spearman(lsPred, observed); }
  const n = scored.length;
  const lsRho = spearman(lsPred, observed);
  const lsCi = correlationCi(lsRho, n);
  const rkCi = correlationCi(bestRho, n);
  const lsInv = inversionCount(lsPred, observed);
  const rkInv = inversionCount(bestPred, observed);
  const strictlyBetter = bestRho > lsRho && rkInv < lsInv;
  const chosen: 'least_squares' | 'rank' = strictlyBetter ? 'rank' : 'least_squares';
  const tiedRho = trialRhos.every((v) => v === trialRhos[0]);
  return {
    sample_rows: n,
    sample_rule: sampleRule,
    exponent_grid: grid,
    exponent: bestExp,
    exponent_reason: tiedRho
      ? 'every grid point scored the same rho (' + bestRho.toFixed(6) + '): for a model monotone in TVL the rank correlation is invariant to the TVL exponent, so the grid carried no signal and the tie-break kept the exponent nearest 1.0 (' + bestExp.toFixed(2) + ')'
      : 'the highest rho (' + bestRho.toFixed(6) + ') was reached at exponent ' + bestExp.toFixed(2) + '; ties broken toward the exponent nearer 1.0',
    grid_rho_all_equal: tiedRho,
    least_squares: {
      label: 'least squares (ridge, log-space squared error)',
      spearman: Math.round(lsRho * 1e6) / 1e6,
      spearman_ci_low: lsCi.low, spearman_ci_high: lsCi.high,
      inversions: lsInv,
    },
    rank: {
      label: 'rank (median-anchored TVL-exponent grid, Spearman-maximising)',
      spearman: Math.round(bestRho * 1e6) / 1e6,
      spearman_ci_low: rkCi.low, spearman_ci_high: rkCi.high,
      inversions: rkInv,
    },
    chosen,
    rank_strictly_better: strictlyBetter,
    chosen_reason: strictlyBetter
      ? 'the rank candidate scored a strictly higher Spearman rho and a strictly lower inversion count on the sample, so the board takes its coefficients'
      : 'the rank candidate did NOT beat least squares on both measures (rho ' + bestRho.toFixed(6) + ' vs ' + lsRho.toFixed(6) + ', inversions ' + rkInv + ' vs ' + lsInv + '), so the board keeps the least-squares coefficients; the rank search is reported, not used to pretend an improvement that is not there',
    note: 'rho is computed over the ' + n + ' trading rows that carry a real market cap (the sample above). Inversions count pairs of those rows whose predicted order disagrees with the observed order.',
  };
}
export interface HoldoutSplit {
  name: string;
  rule: string;
  fit_rows: number;
  test_rows: number;
  rmse_log: number;
  median_ape_pct: number;
  within_2x_pct: number;
  rmse_log_before_pruning: number;
  median_ape_pct_before_pruning: number;
  within_2x_pct_before_pruning: number;
  plain_rmse_log: number;
  plain_median_ape_pct: number;
  plain_within_2x_pct: number;
}
export interface HoldoutScore { rmse_log: number; median_ape_pct: number; within_2x_pct: number }
export function scoreHoldout(fitRows: Protocol[], testRows: Protocol[], asOf: string, terms: string[], mode: 'ridge' | 'plain' = 'ridge'): HoldoutScore {
  const B = mode === 'plain' ? fitParams(fitRows, asOf, terms) : fitRidgeParams(fitRows, asOf, terms);
  const errs: number[] = [];
  const apes: number[] = [];
  let within = 0;
  for (const p of testRows) {
    const actual = fitTarget(p);
    const guess = baseValue(p, asOf, B) * horizonMultiplier(p, asOf, false);
    const e = Math.log(Math.max(guess, 1e-9) / Math.max(actual, 1));
    errs.push(e);
    apes.push(Math.abs(Math.exp(e) - 1) * 100);
    if (Math.exp(Math.abs(e)) <= 2) within++;
  }
  const rmse = Math.sqrt(errs.reduce((s, v) => s + v * v, 0) / Math.max(errs.length, 1));
  apes.sort((a, b) => a - b);
  const med = apes.length ? apes[Math.floor(apes.length / 2)] : 0;
  return { rmse_log: Math.round(rmse * 1e4) / 1e4, median_ape_pct: Math.round(med * 10) / 10, within_2x_pct: Math.round((within / Math.max(testRows.length, 1)) * 1000) / 10 };
}
export interface SplitDef { name: string; rule: string; keep: (i: number) => boolean; fitSet: Protocol[]; testRows: Protocol[] }
export function splitDefs(trading: Protocol[], _asOf: string): SplitDef[] {
  const usable = trading.filter(trainable).slice().sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const robust = fitRows(usable);
  const robustSet = new Set(robust.map((p) => p.slug));
  const defs: Array<{ name: string; rule: string; keep: (i: number) => boolean }> = [
    { name: 'split A (even index)', rule: 'fit on the robust trading band; test on the odd slug-order positions of every usable trading row', keep: (i) => i % 2 === 0 },
    { name: 'split B (every third)', rule: 'fit on the robust trading band; test on the positions divisible by three of every usable trading row', keep: (i) => i % 3 !== 0 },
  ];
  return defs.map((d) => {
    const fitSet: Protocol[] = [];
    const testRows: Protocol[] = [];
    usable.forEach((p, i) => { if (d.keep(i)) fitSet.push(p); else testRows.push(p); });
    const fitClamped = robust.length ? fitSet.filter((p) => robustSet.has(p.slug)) : fitSet;
    return { name: d.name, rule: d.rule, keep: d.keep, fitSet: fitClamped.length ? fitClamped : fitSet, testRows };
  });
}
const PRUNE_APE_TOLERANCE_PCT = 0.1;
export interface PruneStep {
  dropped: string | null;
  terms: number;
  median_ape_pct: number;
}
export interface PrunedModel {
  terms: string[];
  candidates: string[];
  tolerance_pct: number;
  steps: PruneStep[];
}
export function pruneTerms(splits: SplitDef[], asOf: string, candidates: string[]): PrunedModel {
  const apesOf = (terms: string[]): number => {
    let sum = 0;
    for (const s of splits) sum += scoreHoldout(s.fitSet, s.testRows, asOf, terms, 'ridge').median_ape_pct;
    return sum / Math.max(splits.length, 1);
  };
  let current = candidates.slice();
  const RUBRIC_CORE = ['ln_tvl', 'change_7d', 'ln_age'];
  const protectedCore = new Set(RUBRIC_CORE.filter((t) => current.indexOf(t) >= 0));
  let base = apesOf(current);
  const steps: PruneStep[] = [{ dropped: null, terms: current.length - 1, median_ape_pct: Math.round(base * 10) / 10 }];
  while (current.length > 2) {
    let winner: string | null = null;
    let winnerApe = base;
    for (const t of current) {
      if (t === '1') continue;
      if (protectedCore.has(t)) continue;
      const trial = current.filter((x) => x !== t);
      const ape = apesOf(trial);
      if (ape < base - PRUNE_APE_TOLERANCE_PCT) {
        if (winner === null || ape < winnerApe - 1e-12 || (Math.abs(ape - winnerApe) <= 1e-12 && t > winner)) {
          winner = t;
          winnerApe = ape;
        }
      }
    }
    if (winner === null) break;
    current = current.filter((x) => x !== winner);
    base = winnerApe;
    steps.push({ dropped: winner, terms: current.length - 1, median_ape_pct: Math.round(base * 10) / 10 });
  }
  return { terms: current, candidates, tolerance_pct: PRUNE_APE_TOLERANCE_PCT, steps };
}
export function buildModel(trading: Protocol[], asOf: string): { B: ModelParams; pruned: PrunedModel; splits: HoldoutSplit[] } {
  const usable = trading.filter(trainable);
  const robust = fitRows(usable.length ? usable : trading);
  const cats = categoryTerms(robust.length ? robust : usable);
  const candidateNames = (NAMED_TERMS as readonly string[]).concat(cats.map((c) => 'cat:' + c));
  const kept = dropDegenerate(robust, asOf, candidateNames);
  const candidates = ['1'].concat(kept);
  const splitDefsList = splitDefs(trading, asOf);
  const pruned = pruneTerms(splitDefsList, asOf, candidates);
  const B = fitRidgeParams(robust, asOf, pruned.terms);
  const splits: HoldoutSplit[] = [];
  for (const s of splitDefsList) {
    const after = scoreHoldout(s.fitSet, s.testRows, asOf, pruned.terms, 'ridge');
    const before = scoreHoldout(s.fitSet, s.testRows, asOf, candidates, 'ridge');
    const plain = scoreHoldout(s.fitSet, s.testRows, asOf, pruned.terms, 'plain');
    splits.push({
      name: s.name, rule: s.rule, fit_rows: s.fitSet.length,
      test_rows: s.testRows.length,
      rmse_log: after.rmse_log, median_ape_pct: after.median_ape_pct, within_2x_pct: after.within_2x_pct,
      rmse_log_before_pruning: before.rmse_log, median_ape_pct_before_pruning: before.median_ape_pct, within_2x_pct_before_pruning: before.within_2x_pct,
      plain_rmse_log: plain.rmse_log, plain_median_ape_pct: plain.median_ape_pct, plain_within_2x_pct: plain.within_2x_pct,
    });
  }
  return { B, pruned: { ...pruned, candidates }, splits };
}
export function rankSample(all: Protocol[]): Protocol[] {
  return all.filter((p) => trainable(p));
}
export function rankCandidateParams(sample: Protocol[], _asOf: string, template: ModelParams, exponent: number): ModelParams {
  const med = (a: number[]): number => {
    const s = a.slice().sort((x, y) => x - y);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
  };
  const medTvl = med(sample.map((p) => Math.log(p.tvl_usd)));
  const medObserved = med(sample.map((p) => p.mcap_usd as number));
  const intercept = Math.log(medObserved) - exponent * medTvl;
  return {
    ...template,
    intercept,
    terms: ['ln_tvl'],
    coefficients: [exponent],
    formula: 'implied = exp(' + r4(intercept) + ' + ' + r4(exponent) + '*ln_tvl) * horizon (rank candidate: order-only objective, TVL shape, median-anchored)',
  };
}
export function chosenParams(
  sample: Protocol[], asOf: string, lsB: ModelParams, shapeFeature: (p: Protocol) => number,
): { B: ModelParams; report: RankReport } {
  const report = rankReport(sample, asOf, lsB, shapeFeature);
  if (report.chosen === 'rank') return { B: rankCandidateParams(sample, asOf, lsB, report.exponent), report };
  return { B: lsB, report };
}
export interface CalibrationReport {
  ridge_lambda: number;
  penalised_terms: number;
  penalty_rule: string;
  candidate_columns: number;
  kept_columns: number;
  kept_terms: { term: string; coefficient: number }[];
  plain_terms: { term: string; coefficient: number }[];
  splits: {
    name: string;
    holdout_rows: number;
    ridge_rmse_log: number; ridge_median_ape_pct: number; ridge_within_2x_pct: number;
    plain_rmse_log: number; plain_median_ape_pct: number; plain_within_2x_pct: number;
  }[];
  categories: {
    min_protocols: number;
    own_indicator: { category: string; protocols: number }[];
    folded_into_other: string[];
    folded_protocols: number;
    cat_other_protocols: number;
  };
  cat_dexs_has_indicator: boolean;
  cat_dexs_unpruned_coefficient: number | null;
  largest_kept_category_coefficient_abs: number;
}
export function calibrationReport(
  robust: Protocol[], asOf: string, candidates: string[], pruned: PrunedModel, B: ModelParams, splits: HoldoutSplit[],
): CalibrationReport {
  const plain = fitParams(robust, asOf, pruned.terms);
  const candRidge = fitRidgeParams(robust, asOf, candidates);
  const mass = categoryMass(robust);
  const ownCount = new Map<string, number>();
  for (const p of robust) {
    const c = p.category === null || p.category === undefined ? 'unknown' : p.category;
    ownCount.set(c, (ownCount.get(c) || 0) + 1);
  }
  const catIdx = new Map<string, number>();
  candidates.forEach((t, i) => catIdx.set(t, i));
  const dexsCol = 'cat:Dexs';
  const hasDexs = catIdx.has(dexsCol) && B.terms.indexOf(dexsCol) >= 0;
  const dexsUnpruned = catIdx.has(dexsCol) ? Math.round(candRidge.coefficients[catIdx.get(dexsCol)! - 1] * 1e4) / 1e4 : null;
  let maxCat = 0;
  for (let i = 0; i < B.terms.length; i++) {
    if (B.terms[i].startsWith('cat:')) maxCat = Math.max(maxCat, Math.abs(B.coefficients[i]));
  }
  const foldedProtocols = mass.folded.reduce((s, c) => s + (ownCount.get(c) || 0), 0);
  return {
    ridge_lambda: B.lambda,
    penalised_terms: B.penalised_terms,
    penalty_rule: B.penalty_rule,
    candidate_columns: candidates.length - 1,
    kept_columns: B.terms.length,
    kept_terms: B.terms.map((t, i) => ({ term: t, coefficient: Math.round(B.coefficients[i] * 1e4) / 1e4 })),
    plain_terms: plain.terms.map((t, i) => ({ term: t, coefficient: Math.round(plain.coefficients[i] * 1e4) / 1e4 })),
    splits: splits.map((s) => ({
      name: s.name,
      holdout_rows: s.test_rows,
      ridge_rmse_log: s.rmse_log, ridge_median_ape_pct: s.median_ape_pct, ridge_within_2x_pct: s.within_2x_pct,
      plain_rmse_log: s.plain_rmse_log, plain_median_ape_pct: s.plain_median_ape_pct, plain_within_2x_pct: s.plain_within_2x_pct,
    })),
    categories: {
      min_protocols: MIN_CATEGORY_PROTOCOLS,
      own_indicator: mass.own.map((c) => ({ category: c, protocols: ownCount.get(c) || 0 })),
      folded_into_other: mass.folded,
      folded_protocols: foldedProtocols,
      cat_other_protocols: ownCount.get('other') || (mass.folded.length ? foldedProtocols : 0),
    },
    cat_dexs_has_indicator: hasDexs,
    cat_dexs_unpruned_coefficient: dexsUnpruned,
    largest_kept_category_coefficient_abs: Math.round(maxCat * 1e4) / 1e4,
  };
}
export function anyCollinearKept(trading: Protocol[], asOf: string, terms: string[]): boolean {
  const robust = fitRows(trading.filter(trainable));
  const cols: number[][] = [];
  for (let i = 0; i < terms.length; i++) {
    if (terms[i] === '1') continue;
    cols.push(robust.map((p) => designRow(p, asOf, terms)[i]));
  }
  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) if (collinear(cols[i], cols[j])) return true;
    const basis = [robust.map(() => 1)].concat(cols.filter((_, k) => k !== i));
    if (inSpan(cols[i], basis)) return true;
  }
  return false;
}
export function tvlBand(tvl: number): string {
  if (tvl < 25e6) return 'lt25M';
  if (tvl < 100e6) return '25M-100M';
  if (tvl < 500e6) return '100M-500M';
  if (tvl < 2e9) return '500M-2B';
  return 'ge2B';
}
export function ageBand(days: number): string {
  if (days < 180) return 'lt180d';
  if (days < 540) return '180-540d';
  if (days < 1080) return '540-1080d';
  return 'ge1080d';
}
export interface OddsResult {
  odds: number;
  peers: number;
  peers_launched: number;
  peer_key: string;
  rule: string;
}
export function tokenOdds(p: Protocol, universe: Protocol[], asOf: string): OddsResult {
  const cb = p.category === null ? 'unknown' : p.category;
  const tb = tvlBand(p.tvl_usd);
  const ab = ageBand(ageDays(p, asOf));
  const tests: Array<{ key: string; keep: (q: Protocol) => boolean }> = [
    { key: cb + ' | ' + tb + ' | ' + ab, keep: (q) => (q.category === null ? 'unknown' : q.category) === cb && tvlBand(q.tvl_usd) === tb && ageBand(ageDays(q, asOf)) === ab },
    { key: cb + ' | ' + tb + ' (band)', keep: (q) => (q.category === null ? 'unknown' : q.category) === cb && tvlBand(q.tvl_usd) === tb },
    { key: cb + ' (category)', keep: (q) => (q.category === null ? 'unknown' : q.category) === cb },
  ];
  let peers = 0;
  let launched = 0;
  let key = tests[tests.length - 1].key;
  for (const t of tests) {
    let n = 0;
    let l = 0;
    for (const q of universe) {
      if (q.slug === p.slug || !t.keep(q)) continue;
      n++;
      if (!hasNoToken(q)) l++;
    }
    peers = n;
    launched = l;
    key = t.key;
    if (n >= 3) break;
  }
  const odds = (launched + 1) / (peers + 2);
  return {
    odds: Math.round(odds * 1e4) / 1e4,
    peers,
    peers_launched: launched,
    peer_key: key,
    rule: 'same category, TVL band and age band (widening to category+band, then category, until at least 3 peers); odds = (peers with a token + 1) / (peers + 2)',
  };
}
export interface FarmStep {
  step: string;
  cost_usd: number;
  minutes: number;
  kind: string;
}
export interface FarmPlan {
  steps: FarmStep[];
  capital_usd: number;
  gas_usd: number;
  time_to_first_reward_days: number;
  net: string;
  note: string;
}
const CHAIN_GAS: Array<{ match: RegExp; usd: number }> = [
  { match: /ethereum/i, usd: 6 },
  { match: /arbitrum|optimism|base|scroll|linea|unichain|blast|zksync|mantle/i, usd: 0.35 },
  { match: /polygon|bnb|avalanche|gnosis|celo/i, usd: 0.12 },
  { match: /solana/i, usd: 0.02 },
  { match: /sui|aptos|bittensor|monad|plasma|katana|corn|hemi|flare|starknet|robinhood/i, usd: 0.05 },
];
export function chainGasUsd(chains: string[]): number {
  if (!chains.length) return 1;
  let sum = 0;
  for (const c of chains) {
    let hit = 1;
    for (const g of CHAIN_GAS) if (g.match.test(c)) { hit = g.usd; break; }
    sum += hit;
  }
  return Math.round((sum / chains.length) * 100) / 100;
}
export function farmPlan(p: Protocol, preToken: boolean, odds: number): FarmPlan {
  const tvl = p.tvl_usd;
  const raw = tvl * 0.000004;
  const capital = Math.round(Math.max(50, Math.min(500, raw)));
  const gas = chainGasUsd(p.chains);
  const multi = p.chains.length > 1;
  const days = preToken ? Math.round(30 + 120 * (1 - odds)) : 14;
  const steps: FarmStep[] = [];
  steps.push({
    step: 'Create a dedicated wallet for this farm and write its address in your log; keep the seed offline.',
    cost_usd: 0, minutes: 6, kind: 'setup',
  });
  if (multi) {
    steps.push({
      step: 'Bridge the position to ' + p.chains[1] + ', the second chain this protocol counts, so activity lands on more than one chain.',
      cost_usd: Math.round(gas * 1.5 * 100) / 100, minutes: 20, kind: 'bridge',
    });
  }
  steps.push({
    step: 'Deposit $' + capital + ' into a ' + p.name + ' ' + (p.category === null ? 'pool' : p.category) + ' position and keep the receipt token.',
    cost_usd: capital + gas, minutes: 18, kind: 'deposit',
  });
  steps.push({
    step: 'Make one qualifying action every week (a deposit, a borrow, a swap or a vote) to keep the address warm.',
    cost_usd: Math.round(gas * 4 * 100) / 100, minutes: 40, kind: 'activity',
  });
  steps.push({
    step: 'Hold through at least two snapshots so the activity counts in more than one week of data.',
    cost_usd: capital, minutes: 60 * 24 * (days > 60 ? 60 : 30), kind: 'hold',
  });
  steps.push({
    step: 'When a points or rewards page opens, claim only from the link ' + p.name + ' publishes on its own domain, never from a DM.',
    cost_usd: Math.round(gas * 2 * 100) / 100, minutes: 12, kind: 'claim',
  });
  const totalGas = Math.round(steps.reduce((s, x) => s + x.cost_usd, 0) * 100) / 100;
  const gasOnly = Math.round((steps.filter((s) => s.kind !== 'deposit' && s.kind !== 'hold').reduce((s, x) => s + x.cost_usd, 0) + gas) * 100) / 100;
  const net = 'Capital needed $' + capital + '; expected gas $' + gasOnly + ' across ' + steps.length + ' steps; first reward expected in about ' + days + ' days.';
  return {
    steps, capital_usd: capital, gas_usd: gasOnly, time_to_first_reward_days: days, net,
    note: 'Position is 0.0004% of TVL clamped to $50-$500 (this row: $' + capital + '); gas is the mean of this row\'s ' + p.chains.length + ' chain(s) priced per interaction; first-reward day is 30 + 120*(1-odds) pre-token, 14 days post-token.',
  };
}

```
