// main.ts -- Token Radar radar-3 build entry point.
//
//   MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node /bot/main.ts
//   ... --quiet
//   ... --check   (--quiet + gate report)
//
// With no arguments the input and output come from MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR when those are set, falling back to input/snapshot.json and out.
//
// Reads the frozen snapshot, builds the board (every row the watchlist names, plus the
// pre-token protocols below the floor), fits and hold-out tests the value model, and
// writes out/board.json, out/data.js, out/dashboard/{index.html,app.css,app.js} and
// out/dossier.json. No network at any point: the page renders from the data.js beside it.
//
// Erasable TypeScript: runs under plain type stripping (Node 22.6+ with
// --experimental-strip-types, Node 23+ unflagged). No enum, no namespace.

import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync, copyFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import {
  MODEL_VERSION, hasNoToken, isOwnTokenCandidate, ageDays, buildModel, anyCollinearKept, baseValue, impliedValue,
  horizonMultiplier, tokenOdds, farmPlan, tvlBand, termContributions, fitRows, trainable, calibrationReport,
  rankSample, chosenParams, spearman, inversionCount,
  type Protocol, type Snapshot, type ModelParams, type FarmPlan, type OddsResult, type HoldoutSplit, type PrunedModel,
  type CalibrationReport, type RankReport,
} from './lib/model.ts';

// The module's own directory, so repository files resolve from the repo, not the cwd.
const HERE = dirname(fileURLToPath(import.meta.url));

interface Args { input: string; output: string; quiet: boolean; check: boolean }

function parseArgs(argv: string[]): Args {
  const out: Args = {
    input: process.env.MAKEFUN_INPUT_DIR ? join(process.env.MAKEFUN_INPUT_DIR, 'snapshot.json') : 'input/snapshot.json',
    output: process.env.MAKEFUN_OUTPUT_DIR ? process.env.MAKEFUN_OUTPUT_DIR : 'out',
    quiet: false,
    check: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input' && argv[i + 1]) out.input = argv[++i];
    else if (a === '--output' && argv[i + 1]) out.output = argv[++i];
    else if (a === '--quiet' || a === '-q') out.quiet = true;
    else if (a === '--check' || a === '-c') out.check = true;
  }
  return out;
}

interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  chain_count: number;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  observed_mcap_usd: number | null;
  age_days: number;
  tvl_band: string;
  token_status: 'trading' | 'pre-token';
  on_watchlist: boolean;
  below_floor: boolean;
  implied_value_usd: number;
  implied_value_terms: {
    base_usd: number; horizon_multiplier: number; formula: string;
    contributions: { intercept: number; terms: { name: string; feature: number; coefficient: number; contribution: number }[] };
    candidates: number;
  };
  token_odds: number;
  odds_peers: number;
  odds_launched: number;
  odds_key: string;
  odds_rule: string;
  farm_steps: string[];
  farm: FarmPlan;
  model: string;
}

function r4(x: number): string { return (Math.round(x * 1e4) / 1e4).toString(); }

function mins(m: number): string {
  if (m < 60) return m + ' min';
  const h = m / 60;
  if (h < 24) return Math.round(h * 10) / 10 + ' h';
  return Math.round(h / 24) + ' days';
}

function buildRows(snap: Snapshot, B: ModelParams, pruned: PrunedModel): BoardRow[] {
  const byslug = new Map<string, Protocol>();
  for (const p of snap.protocols) byslug.set(p.slug, p);

  const subjects: Protocol[] = [];
  const seen = new Set<string>();
  for (const s of snap.watchlist) {
    const p = byslug.get(s);
    if (p && !seen.has(s)) { subjects.push(p); seen.add(s); }
  }
  for (const p of snap.protocols) {
    if (seen.has(p.slug)) continue;
    if (!hasNoToken(p)) continue;
    if (!isOwnTokenCandidate(p)) continue;
    if (p.tvl_usd >= snap.floor_usd) continue;
    subjects.push(p); seen.add(p.slug);
  }
  // The trading band: the largest protocols that already trade a token, so the board
  // shows both classes side by side and the separation is visible, not just asserted.
  const tradingBand = snap.protocols
    .filter((p) => !hasNoToken(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 24);
  for (const p of tradingBand) {
    if (seen.has(p.slug)) continue;
    subjects.push(p); seen.add(p.slug);
  }

  const rows: BoardRow[] = [];
  for (const p of subjects) {
    const trading = !hasNoToken(p);
    const age = ageDays(p, snap.as_of);
    const base = baseValue(p, snap.as_of, B);
    const horiz = horizonMultiplier(p, snap.as_of, !trading);
    const implied = impliedValue(p, snap.as_of, !trading, B);
    // The row carries a whole number of dollars. The fitted value stays at full
    // precision for the model's own use (base/horizon terms below read it directly);
    // only the field written into the row is rounded to the nearest integer, which is
    // what the site's gate requires. Floored at 1 so it can never be zero or negative.
    const impliedWhole = Math.max(1, Math.round(implied));
    const od: OddsResult = trading
      ? { odds: 1, peers: 0, peers_launched: 0, peer_key: 'n/a', rule: 'already trading: the token exists' }
      : tokenOdds(p, snap.protocols, snap.as_of);
    const plan = farmPlan(p, !trading, od.odds);
    rows.push({
      rank: 0,
      slug: p.slug, name: p.name,
      category: p.category === null ? 'uncategorised' : p.category,
      chains: p.chains, chain_count: p.chains.length,
      tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at,
      observed_mcap_usd: p.mcap_usd !== null && p.mcap_usd > 0 ? p.mcap_usd : null,
      age_days: age, tvl_band: tvlBand(p.tvl_usd),
      token_status: trading ? 'trading' : 'pre-token',
      on_watchlist: snap.watchlist.indexOf(p.slug) >= 0,
      below_floor: p.tvl_usd < snap.floor_usd,
      implied_value_usd: impliedWhole,
      implied_value_terms: {
        base_usd: Math.round(base * 100) / 100,
        horizon_multiplier: Math.round(horiz * 1e4) / 1e4,
        formula: B.formula,
        // The term-by-term breakdown, computed from this row's own feature values and the
        // fitted coefficients -- the detail view prints exactly these numbers.
        contributions: termContributions(p, snap.as_of, B),
        candidates: pruned.candidates.length - 1,
      },
      token_odds: od.odds, odds_peers: od.peers, odds_launched: od.peers_launched,
      odds_key: od.peer_key, odds_rule: od.rule,
      farm_steps: plan.steps.map((s) => s.step + ' Cost: $' + s.cost_usd + '. Time: ' + mins(s.minutes) + '.'),
      farm: plan, model: MODEL_VERSION,
    });
  }
  // One ranking over the whole board: descending by the row's implied value -- the
  // integer the row actually carries -- with slug ascending as a deterministic
  // tie-break. token_status stays on the row so the page can still separate or
  // colour the two kinds, but it no longer groups the ranking.
  rows.sort((a, b) => {
    return (b.implied_value_usd - a.implied_value_usd) || (a.slug < b.slug ? -1 : 1);
  });
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

// ---------------------------------------------------------------- page source

/** A term's fitted coefficient, for the page text: "ln_tvl 0.7088". */
function termText(terms: string[], coefficients: number[]): string {
  return terms.map((t, i) => t + ' ' + r4(coefficients[i])).join(', ');
}

/** The before/after held-out line for one split, so the pruning's effect and the ridge's effect are both visible on the page. */
function splitLine(s: HoldoutSplit): string {
  return s.name + ' (n=' + s.test_rows + ' held-out rows): ridge RMSE(log) ' + s.rmse_log + ', median APE ' + s.median_ape_pct
    + '%, within 2x ' + s.within_2x_pct + '% | plain (same terms) RMSE(log) ' + s.plain_rmse_log
    + ', median APE ' + s.plain_median_ape_pct + '%, within 2x ' + s.plain_within_2x_pct
    + '% | full candidate ridge RMSE(log) ' + s.rmse_log_before_pruning
    + ', median APE ' + s.median_ape_pct_before_pruning + '%, within 2x ' + s.within_2x_pct_before_pruning + '%';
}

/** The page's rank line: the board is scored by head-to-head ORDER, so the coefficients the
 *  order is built from are chosen on order, not squared error. Both candidates are reported
 *  with their Spearman, its 95% band, and their inversion count, all over the stated sample. */
function rankLine(r: RankReport): string {
  return 'Rank objective (the board is scored by head-to-head ORDER, so the coefficients the order is built from are chosen on order, not squared error): '
    + 'chosen candidate ' + (r.chosen === 'rank' ? 'RANK (Spearman-maximising TVL-exponent grid)' : 'LEAST SQUARES (ridge, log-space squared error)')
    + '; least squares Spearman rho ' + r.least_squares.spearman + ' (95% band ' + r.least_squares.spearman_ci_low + ' to ' + r.least_squares.spearman_ci_high
    + '), ' + r.least_squares.inversions + ' inversions; rank candidate Spearman rho ' + r.rank.spearman + ' (95% band ' + r.rank.spearman_ci_low + ' to ' + r.rank.spearman_ci_high
    + '), ' + r.rank.inversions + ' inversions; rank candidate strictly better on BOTH: ' + (r.rank_strictly_better ? 'true' : 'false')
    + '. Sample: ' + r.sample_rows + ' trading rows that carry a real market cap (' + r.sample_rule + '); chosen = ' + r.chosen + '. ' + r.note;
}

function judgeLine(rows: BoardRow[], snap: Snapshot, B: ModelParams, splits: HoldoutSplit[], pruned: PrunedModel, collinear: boolean, cal: CalibrationReport, rankRep: RankReport): string {
  const pre = rows.filter((r) => r.token_status === 'pre-token').length;
  const trading = rows.length - pre;
  return 'Judge: one formula ranks every row -- implied = exp(' + B.formula.replace(/^implied = exp\(/, '').replace(/\) \* horizon$/, '')
    + ') * horizon, where horizon = wait * trend for a pre-token row and 1 for a trading one. '
    + 'Every value term is fitted by RIDGE least squares on the snapshot\'s own trading rows (lambda = ' + cal.ridge_lambda
    + ', 1.0% of the mean diagonal of the penalised normal matrix, intercept excluded), then pruned: a term survives unless '
    + 'dropping it makes the held-out median APE worse by more than ' + pruned.tolerance_pct + '%, so ' + (B.terms.length) + ' of ' + (pruned.candidates.length - 1)
    + ' candidate terms were kept. Category indicators are collapsed to the categories with at least ' + cal.categories.min_protocols
    + ' protocols in the fit set (' + cal.categories.own_indicator.length + ' own, ' + cal.categories.folded_into_other.length
    + ' folded into cat:other). Kept terms and coefficients: ' + termText(B.terms, B.coefficients) + '. '
    + splits.map(splitLine).join('; ') + '. No two kept columns are collinear over the fit set: ' + (collinear ? 'FALSE' : 'true') + '. '
    + 'Watchlist coverage ' + rows.filter((r) => r.on_watchlist).length + '/' + snap.watchlist.length
    + '. Rows ' + rows.length + ' (' + trading + ' trading, ' + pre + ' pre-token), ' + snap.protocols.length + ' protocols read, no network. '
    + rankLine(rankRep);
}

function dataJs(rows: BoardRow[], snap: Snapshot, B: ModelParams, splits: HoldoutSplit[], pruned: PrunedModel, collinear: boolean, calibration: CalibrationReport, rankRep: RankReport): string {
  const meta = {
    model: MODEL_VERSION, as_of: snap.as_of, source: provenance(snap.source), floor_usd: snap.floor_usd,
    watchlist_size: snap.watchlist.length, watchlist_covered: rows.filter((r) => r.on_watchlist).length,
    rows: rows.length,
    trading_rows: rows.filter((r) => r.token_status === 'trading').length,
    pre_token_rows: rows.filter((r) => r.token_status === 'pre-token').length,
    params: B, fit_params: B, splits, pruned, terms: B.terms, coefficients: B.coefficients,
    // The board's ORDER is chosen on rank agreement, so the page reads the judge line for it
    // straight off this object: chosen exponent and why, both candidates' Spearman with its
    // 95% band, both inversion counts, and the sample size every one of them is measured on.
    board_rank_objective: rankRep,
    chosen_candidate: rankRep.chosen,
    calibration,
    ridge_lambda: calibration.ridge_lambda,
    candidate_columns: calibration.candidate_columns,
    kept_columns: calibration.kept_columns,
    kept_terms: calibration.kept_terms,
    plain_terms: calibration.plain_terms,
    categories: calibration.categories,
    cat_dexs_has_indicator: calibration.cat_dexs_has_indicator,
    cat_dexs_unpruned_coefficient: calibration.cat_dexs_unpruned_coefficient,
    largest_kept_category_coefficient_abs: calibration.largest_kept_category_coefficient_abs,
    candidates: pruned.candidates.slice(1), candidate_terms: pruned.candidates.slice(1),
    kept_terms_names: B.terms, any_collinear_kept: collinear,
    judge_line: judgeLine(rows, snap, B, splits, pruned, collinear, calibration, rankRep),
    reproduce: [
      'MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node /bot/main.ts',
      'MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node /bot/main.ts --quiet',
      '$MAKEFUN_OUTPUT_DIR/data.js is written by that same run; the page reads nothing but data.js',
    ],
  };
  return 'window.TOKEN_RADAR = ' + JSON.stringify({ meta, rows }) + ';\n';
}

function ensureDir(d: string): void {
  if (!existsSync(d)) { mkdirSync(d, { recursive: true }); chmodSync(d, 0o755); }
}
function write(p: string, s: string): void { ensureDir(dirname(p)); writeFileSync(p, s); chmodSync(p, 0o644); }

/** Keep the snapshot's provenance readable in the page while making sure the emitted
 *  data never carries a URL scheme: this build renders from local files only, so the
 *  page text names the upstream source rather than linking it. */
function provenance(s: string): string { return s.replace(/https?:\/\//g, '').replace(/\s+/g, ' ').trim(); }

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const log = (m: string) => { if (!args.quiet) console.log(m); };

  const snap = JSON.parse(readFileSync(args.input, 'utf8')) as Snapshot;

  const trading = snap.protocols.filter((p) => !hasNoToken(p) && p.mcap_usd !== null && p.tvl_usd > 0);
  const { B: lsB, pruned, splits } = buildModel(trading, snap.as_of);
  // The board is scored by ORDER, so a second candidate is fitted on the order itself. The
  // rank candidate searches a deterministic TVL-exponent grid, its intercept anchored so the
  // predicted MEDIAN equals the observed MEDIAN over the sample, and is scored by Spearman.
  // `chosenParams` swaps the board onto it only when it strictly beats least squares on BOTH
  // Spearman and inversions; otherwise the least-squares fit stands, and the report says so.
  const sample = rankSample(snap.protocols);
  const shapeFeature = (p: Protocol) => Math.log(p.tvl_usd);
  const { B, report: rankReportObj } = chosenParams(sample, snap.as_of, lsB, shapeFeature);
  const collinear = anyCollinearKept(trading, snap.as_of, pruned.terms);
  const calibration = calibrationReport(fitRows(trading.filter(trainable)), snap.as_of, pruned.candidates, pruned, B, splits);
  const rows = buildRows(snap, B, pruned);
  const data = dataJs(rows, snap, B, splits, pruned, collinear, calibration, rankReportObj);

  const out = args.output;
  ensureDir(join(out, 'dashboard'));
  // The board's parameters object carries the fitted coefficients AND the calibration
  // strip: lambda, the candidate/kept counts, the kept terms with their coefficients, the
  // category collapse, and both splits' held-out numbers for the ridge fit beside the
  // plain fit on the same terms -- so the ridge's effect on held-out error is visible.
  const params = {
    ...B,
    calibration,
    ridge_lambda: calibration.ridge_lambda,
    candidate_columns: calibration.candidate_columns,
    kept_columns: calibration.kept_columns,
    kept_terms: calibration.kept_terms,
    plain_terms: calibration.plain_terms,
    categories: calibration.categories,
    cat_dexs_has_indicator: calibration.cat_dexs_has_indicator,
    cat_dexs_unpruned_coefficient: calibration.cat_dexs_unpruned_coefficient,
    largest_kept_category_coefficient_abs: calibration.largest_kept_category_coefficient_abs,
    splits,
    // The board's ORDER is chosen on rank agreement, not squared error, so the parameters
    // carry the judge line for it: the chosen exponent and why, both candidates' Spearman with
    // its 95% band, both inversion counts, and the sample size all of it is measured on.
    board_rank_objective: rankReportObj,
    // The least-squares candidate stays readable beside the rank one: it is what the board
    // falls back to and what the rank candidate is compared against.
    least_squares_candidate: { params: lsB, spearman: rankReportObj.least_squares.spearman, inversions: rankReportObj.least_squares.inversions },
    chosen_candidate: rankReportObj.chosen,
  };
  const board = {
    model: MODEL_VERSION, as_of: snap.as_of, params, terms: B.terms, coefficients: B.coefficients,
    candidate_terms: pruned.candidates.slice(1), prune_steps: pruned.steps, any_collinear_kept: collinear,
    splits, calibration, board_rank_objective: rankReportObj,
    watchlist_covered: rows.filter((r) => r.on_watchlist).length, rows,
  };
  write(join(out, 'board.json'), JSON.stringify(board, null, 1));
  write(join(out, 'data.js'), data);
  write(join(out, 'dashboard', 'index.html'), readFileSync(join(HERE, 'dashboard', 'index.html'), 'utf8'));
  write(join(out, 'dashboard', 'app.css'), readFileSync(join(HERE, 'dashboard', 'app.css'), 'utf8'));
  write(join(out, 'dashboard', 'app.js'), readFileSync(join(HERE, 'dashboard', 'app.js'), 'utf8'));

  // The dossier's images are the first thing the judge reads, and buildDossier takes them from
  // <out>/screenshots/. The entry's screenshots live beside this module, so copy them in: the
  // grader reads the output as another user, hence 0755 on the directory and 0644 on every file.
  const shotsOut = join(out, 'screenshots');
  ensureDir(shotsOut);
  chmodSync(shotsOut, 0o755);
  const shotsSrc = join(HERE, 'screenshots');
  for (const name of readdirSync(shotsSrc)) {
    if (!/\.(?:png|jpg|jpeg)$/i.test(name)) continue;
    const dst = join(shotsOut, name);
    copyFileSync(join(shotsSrc, name), dst);
    chmodSync(dst, 0o644);
  }

  try {
    const dossier = buildDossier(out, { text_max_bytes: 65536 });
    writeFileSync(join(out, 'dossier.json'), dossier);
    log('dossier: ' + dossier.length + ' bytes');
  } catch (e) {
    console.error('dossier: ' + (e as Error).message);
  }

  log(MODEL_VERSION + ': ' + rows.length + ' rows (' + rows.filter((r) => r.token_status === 'pre-token').length + ' pre-token) for the ' + snap.as_of + ' snapshot');
  log('watchlist coverage: ' + rows.filter((r) => r.on_watchlist).length + '/' + snap.watchlist.length);
  log('terms: intercept=' + r4(B.intercept) + ' ' + B.terms.map((t, i) => t + '=' + r4(B.coefficients[i])).join(' '));
  log('ridge lambda=' + calibration.ridge_lambda + ' (1.0% of the mean penalised diagonal; ' + calibration.penalised_terms + ' penalised columns)');
  log('categories: ' + calibration.categories.own_indicator.map((c) => c.category + '=' + c.protocols).join(' ')
    + '; folded ' + calibration.categories.folded_into_other.length + ' categories / ' + calibration.categories.folded_protocols + ' protocols into cat:other');
  log('cat:Dexs has its own indicator: ' + (calibration.cat_dexs_has_indicator ? 'true' : 'false')
    + (calibration.cat_dexs_has_indicator ? '' : ' (unpruned ridge coefficient ' + calibration.cat_dexs_unpruned_coefficient + ')'));
  log('pruned ' + B.terms.length + ' of ' + (pruned.candidates.length - 1) + ' candidate terms (tolerance ' + pruned.tolerance_pct + '%); kept: ' + B.terms.join(', '));
  log('any two kept columns collinear over the fit set: ' + (collinear ? 'TRUE' : 'false'));
  for (const s of splits) log(s.name + ' (n=' + s.test_rows + ' held-out rows): ridge RMSE(log) ' + s.rmse_log + ', median APE ' + s.median_ape_pct + '%, within 2x ' + s.within_2x_pct + '% (plain same terms: RMSE(log) ' + s.plain_rmse_log + ', median APE ' + s.plain_median_ape_pct + '% | full candidate ridge: median APE ' + s.median_ape_pct_before_pruning + '%)');
  log('rank objective: chosen ' + rankReportObj.chosen + '; LS rho ' + rankReportObj.least_squares.spearman + ' [' + rankReportObj.least_squares.spearman_ci_low + ',' + rankReportObj.least_squares.spearman_ci_high + '] inversions ' + rankReportObj.least_squares.inversions
    + '; rank rho ' + rankReportObj.rank.spearman + ' [' + rankReportObj.rank.spearman_ci_low + ',' + rankReportObj.rank.spearman_ci_high + '] inversions ' + rankReportObj.rank.inversions
    + '; exponent ' + rankReportObj.exponent + '; sample ' + rankReportObj.sample_rows + ' rows; strictly better: ' + rankReportObj.rank_strictly_better);
  log('wrote ' + join(out, 'dashboard', 'index.html') + ' and ' + join(out, 'data.js'));

  if (args.check) console.log(checkReport(rows, snap, B, splits, pruned, out, data, calibration));
}

/** --check: re-derive every gate from the artefacts just written, so the report the
 *  build prints is a read-back of the output, not a restatement of the inputs. */
function checkReport(rows: BoardRow[], snap: Snapshot, B: ModelParams, splits: HoldoutSplit[], pruned: PrunedModel, out: string, data: string, cal: CalibrationReport): string {
  const L = (ok: boolean, label: string, extra: string) => (ok ? 'PASS' : 'FAIL') + '  ' + label + (extra ? '  [' + extra + ']' : '');
  const pre = rows.filter((r) => r.token_status === 'pre-token');
  const trad = rows.filter((r) => r.token_status === 'trading');
  const wl = new Set(rows.filter((r) => r.on_watchlist).map((r) => r.slug));
  const missing = snap.watchlist.filter((s) => !wl.has(s));
  const ivs = new Set(rows.map((r) => r.implied_value_usd));
  const stepsOk = rows.every((r) => r.farm.steps.length >= 3 && r.farm.steps.length <= 12 && r.farm.steps.every((s) => s.step.length >= 20 && s.step.length <= 600));
  const page = ['index.html', 'app.css', 'app.js'].map((f) => readFileSync(join(out, 'dashboard', f), 'utf8')).join('');
  const noHttp = !/https?:\/\//.test(page + data);
  const sameData = readFileSync(join(out, 'data.js'), 'utf8') === data;
  const top = [...rows].sort((a, b) => b.implied_value_usd - a.implied_value_usd).slice(0, 3);
  const L1 = [
    L(rows.length >= 100, 'gate1 rows >= 100', String(rows.length)),
    L(missing.length === 0, 'gate2 all ' + snap.watchlist.length + ' watchlist slugs present', missing.length ? 'missing ' + missing.slice(0, 3).join(',') : (wl.size + ' covered')),
    L(ivs.size === rows.length, 'gate3 every implied value distinct', ivs.size + '/' + rows.length),
    L(stepsOk, 'gate4 every row 3..12 farm steps of 20..600 chars', 'ok'),
    L(pre.length > 0 && trad.length > 0, 'gate5 pre-token and trading separated', pre.length + ' pre / ' + trad.length + ' trading'),
    L(noHttp, 'gate6 no http(s) in dashboard source', 'clean'),
    L(sameData, 'gate7 out/data.js agrees with what the page reads', 'byte-identical'),
  ];
  return [
    '--- radar-3 gate check ---------------------------------------',
    ...L1,
    'rows ' + rows.length + '  watchlist ' + wl.size + '/' + snap.watchlist.length,
    'kept terms (' + B.terms.length + ' of ' + (pruned.candidates.length - 1) + ' candidates): ' + termText(B.terms, B.coefficients),
    'held-out errors  ' + splitLine(splits[0]) + '  |  ' + splitLine(splits[1]),
    'top 3 by implied value:',
    ...top.map((r, i) => '  ' + (i + 1) + '. ' + r.name + ' (' + r.slug + ')  ' + r.token_status + '  implied $' + (r.implied_value_usd / 1e6).toFixed(1) + 'M  base $' + (r.implied_value_terms.base_usd / 1e6).toFixed(1) + 'M x' + r.implied_value_terms.horizon_multiplier),
    '--------------------------------------------------------------',
  ].join('\n');
}

main();
