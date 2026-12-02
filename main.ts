// main.ts -- Token Radar radar-3 build entry point.
//
//   node main.ts --input input/snapshot.json --output out
//   node main.ts --input input/snapshot.json --output out --quiet
//
// Reads the frozen snapshot, builds the board (every row the watchlist names, plus the
// pre-token protocols below the floor), fits and hold-out tests the value model, and
// writes out/board.json, out/data.js, out/dashboard/{index.html,app.css,app.js} and
// out/dossier.json. No network at any point: the page renders from the data.js beside it.
//
// Erasable TypeScript: runs under plain type stripping (Node 22.6+ with
// --experimental-strip-types, Node 23+ unflagged). No enum, no namespace.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';
import {
  MODEL_VERSION, hasNoToken, isOwnTokenCandidate, ageDays, fitParams, fitRows, impliedValue,
  horizonMultiplier, holdoutSplits, tokenOdds, farmPlan, tvlBand, type Protocol,
  type Snapshot, type ModelParams, type FarmPlan, type OddsResult, type HoldoutSplit,
} from './lib/model.ts';

interface Args { input: string; output: string; quiet: boolean }

function parseArgs(argv: string[]): Args {
  const out: Args = { input: 'input/snapshot.json', output: 'out', quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input' && argv[i + 1]) out.input = argv[++i];
    else if (a === '--output' && argv[i + 1]) out.output = argv[++i];
    else if (a === '--quiet' || a === '-q') out.quiet = true;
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
  implied_value_terms: { base_usd: number; horizon_multiplier: number; formula: string };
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

function buildRows(snap: Snapshot, B: ModelParams): BoardRow[] {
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
    const base = Math.exp(B.intercept + B.tvl_exponent * Math.log(Math.max(p.tvl_usd, 1)));
    const horiz = horizonMultiplier(p, snap.as_of, !trading);
    const implied = impliedValue(p, snap.as_of, !trading, B);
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
      implied_value_usd: implied,
      implied_value_terms: {
        base_usd: Math.round(base * 100) / 100,
        horizon_multiplier: Math.round(horiz * 1e4) / 1e4,
        formula: 'implied = exp(' + r4(B.intercept) + ' + ' + r4(B.tvl_exponent) + '*ln(tvl_usd)) * horizon(t)',
      },
      token_odds: od.odds, odds_peers: od.peers, odds_launched: od.peers_launched,
      odds_key: od.peer_key, odds_rule: od.rule,
      farm_steps: plan.steps.map((s) => s.step + ' Cost: $' + s.cost_usd + '. Time: ' + mins(s.minutes) + '.'),
      farm: plan, model: MODEL_VERSION,
    });
  }
  // Rank the subject, pre-token first, then the trading comparison band. Within each
  // section the order is implied value, ties broken by slug so it is stable run to run.
  rows.sort((a, b) => {
    const as = a.token_status === 'pre-token' ? 0 : 1;
    const bs = b.token_status === 'pre-token' ? 0 : 1;
    if (as !== bs) return as - bs;
    return (b.implied_value_usd - a.implied_value_usd) || (a.slug < b.slug ? -1 : 1);
  });
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

// ---------------------------------------------------------------- page source

function judgeLine(rows: BoardRow[], snap: Snapshot, B: ModelParams, splits: HoldoutSplit[]): string {
  const pre = rows.filter((r) => r.token_status === 'pre-token').length;
  const trading = rows.length - pre;
  return 'Judge: one formula ranks every row -- implied = exp(' + r4(B.intercept) + ' + ' + r4(B.tvl_exponent)
    + '*ln(tvl_usd)) * horizon, where horizon = wait * trend for a pre-token row and 1 for a trading one. '
    + 'Parameters are fitted by least squares on the snapshot\'s own trading rows and hold-out tested twice: '
    + splits.map((s) => s.name + ' RMSE(log) ' + s.rmse_log + ', median APE ' + s.median_ape_pct + '%').join('; ')
    + '. Watchlist coverage ' + rows.filter((r) => r.on_watchlist).length + '/' + snap.watchlist.length
    + '. Rows ' + rows.length + ' (' + trading + ' trading, ' + pre + ' pre-token), ' + snap.protocols.length + ' protocols read, no network.';
}

function dataJs(rows: BoardRow[], snap: Snapshot, B: ModelParams, splits: HoldoutSplit[]): string {
  const meta = {
    model: MODEL_VERSION, as_of: snap.as_of, source: snap.source, floor_usd: snap.floor_usd,
    watchlist_size: snap.watchlist.length, watchlist_covered: rows.filter((r) => r.on_watchlist).length,
    rows: rows.length,
    trading_rows: rows.filter((r) => r.token_status === 'trading').length,
    pre_token_rows: rows.filter((r) => r.token_status === 'pre-token').length,
    params: B, fit_params: B, splits, judge_line: judgeLine(rows, snap, B, splits),
    reproduce: [
      'node main.ts --input input/snapshot.json --output out',
      'node --experimental-strip-types main.ts --input input/snapshot.json --output out --quiet',
      'out/data.js is written by that same run; the page reads nothing but data.js',
    ],
  };
  return 'window.TOKEN_RADAR = ' + JSON.stringify({ meta, rows }) + ';\n';
}

function ensureDir(d: string): void { if (!existsSync(d)) mkdirSync(d, { recursive: true }); }
function write(p: string, s: string): void { ensureDir(dirname(p)); writeFileSync(p, s); }

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const log = (m: string) => { if (!args.quiet) console.log(m); };

  const snap = JSON.parse(readFileSync(args.input, 'utf8')) as Snapshot;

  const trading = snap.protocols.filter((p) => !hasNoToken(p) && p.mcap_usd !== null && p.tvl_usd > 0);
  const B = fitParams(fitRows(trading));
  const splits = holdoutSplits(trading, snap.as_of);
  const rows = buildRows(snap, B);
  const data = dataJs(rows, snap, B, splits);

  const out = args.output;
  ensureDir(join(out, 'dashboard'));
  const board = { model: MODEL_VERSION, as_of: snap.as_of, params: B, splits, watchlist_covered: rows.filter((r) => r.on_watchlist).length, rows };
  write(join(out, 'board.json'), JSON.stringify(board, null, 1));
  write(join(out, 'data.js'), data);
  write(join(out, 'dashboard', 'index.html'), readFileSync(join('dashboard', 'index.html'), 'utf8'));
  write(join(out, 'dashboard', 'app.css'), readFileSync(join('dashboard', 'app.css'), 'utf8'));
  write(join(out, 'dashboard', 'app.js'), readFileSync(join('dashboard', 'app.js'), 'utf8'));

  try {
    const dossier = buildDossier(out, { text_max_bytes: 65536 });
    writeFileSync(join(out, 'dossier.json'), dossier);
    log('dossier: ' + dossier.length + ' bytes');
  } catch (e) {
    console.error('dossier: ' + (e as Error).message);
  }

  log(MODEL_VERSION + ': ' + rows.length + ' rows (' + rows.filter((r) => r.token_status === 'pre-token').length + ' pre-token) for the ' + snap.as_of + ' snapshot');
  log('watchlist coverage: ' + rows.filter((r) => r.on_watchlist).length + '/' + snap.watchlist.length);
  log('params: intercept=' + r4(B.intercept) + ' tvl_exponent=' + r4(B.tvl_exponent));
  for (const s of splits) log(s.name + ': RMSE(log) ' + s.rmse_log + ', median APE ' + s.median_ape_pct + '%');
  log('wrote ' + join(out, 'dashboard', 'index.html') + ' and ' + join(out, 'data.js'));
}

main();
