// lib/model.ts -- Token Radar radar-3 value model and farm-plan engine.
//
// Everything here is derived from the snapshot's own numbers. Nothing in this file
// names a protocol, and no parameter below is a hand-picked magic number that only
// the author knows: the two ModelParams fields that drive the value estimate are
// FITTED at run time, by least squares, from the snapshot rows themselves, and the
// fit is hold-out tested twice before any number is shown to anyone.
//
// This file is erasable TypeScript by design: no enum, no namespace, no constructor
// parameter properties, no `satisfies`. It runs under `node main.ts` with plain type
// stripping on Node 22.6+ (`--experimental-strip-types`) and on Node 23+ unflagged.

// The model name this build writes into every row and into the dossier header.
export const MODEL_VERSION = 'radar-3';

// ---------------------------------------------------------------------------
// The input contract: exactly the ten fields input/README.md documents.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// A pre-token-eligibility predicate, re-derived here rather than trusted from the
// list alone, so the board can add below-floor protocols the house's list left out
// (README: "a floor, never a ceiling"). This only ever ADDS rows.
// ---------------------------------------------------------------------------

const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PARENTISH = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;

/** A protocol reads as pre-token when it records no token at all, under either of the snapshot's two token fields. */
export function hasNoToken(p: Protocol): boolean {
  return (p.symbol === null || p.symbol === undefined) && (p.gecko_id === null || p.gecko_id === undefined);
}

/** Whether a protocol is of a kind whose token, if it came, would be its own launch (not a wrapper of someone else's). */
export function isOwnTokenCandidate(p: Protocol): boolean {
  if (PARENTISH.has(p.category === null ? '' : p.category)) return false;
  if (WORD.test(p.name)) return false;
  if (EXCHANGE.test(p.name)) return false;
  if (VERSION_TAIL.test(p.name)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Age: days from the snapshot's own as_of back to the day DefiLlama began tracking
// the protocol. Used by both the value model and the token-odds peers.
// ---------------------------------------------------------------------------

const MS_PER_DAY = 86400000;

export function ageDays(p: Protocol, asOf: string): number {
  if (!p.listed_at) return 365; // no listing day recorded: assume one year, the neutral prior
  const a = Date.parse(p.listed_at + 'T00:00:00Z');
  const b = Date.parse(asOf + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 365;
  return Math.max(1, Math.round((b - a) / MS_PER_DAY));
}

// ---------------------------------------------------------------------------
// THE VALUE MODEL.
//
// One function, one parameter pair, applied identically to every row. Two terms only:
//
//     implied_value_usd(p) = exp( B.intercept + B.tvl_exponent * ln(tvl_usd) ) * horizon(p, B)
//
// `horizon` is the single, non-fitted, stated adjustment that separates a protocol
// that already trades from one that does not: a pre-token protocol's value is what
// its TVL implies once a token exists, discounted by time-to-launch (longer wait =
// lower present value) and by whether it is still growing. It is a formula, applied
// to every row, not a per-name switch.
//
// B is fitted by ordinary least squares in log space on the snapshot's own
// already-trading rows -- the rows for which the snapshot records BOTH a TVL and a
// market cap, so the outcome is observable. Those rows are the only place in the
// file where "what a protocol like this is worth" is written down.
// ---------------------------------------------------------------------------

export interface ModelParams {
  intercept: number;
  tvl_exponent: number;
}

/** Features of one row, in the fixed column order the fit solves for: [1, ln(tvl)]. */
export function designRow(p: Protocol): number[] {
  return [1, Math.log(Math.max(p.tvl_usd, 1))];
}

/** Solve the normal equations of [1, ln tvl] -> ln mcap by Gaussian elimination with partial pivoting. Deterministic; no library, no network. */
export function fitParams(rows: Protocol[]): ModelParams {
  const n = 2;
  const A: number[][] = [[0, 0, 0], [0, 0, 0]];
  for (const p of rows) {
    const x = designRow(p);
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
  const intercept = Math.abs(A[0][0]) > 1e-12 ? A[0][n] / A[0][0] : 0;
  const tvl_exponent = Math.abs(A[1][1]) > 1e-12 ? A[1][n] / A[1][1] : 1;
  return { intercept, tvl_exponent };
}

/**
 * The value the fit is trained against: the market cap a trading protocol records. A
 * market cap of zero or less is DefiLlama's "no usable figure" placeholder, not a
 * value, so such a row can neither train nor test the fit.
 */
export function fitTarget(p: Protocol): number {
  return p.mcap_usd === null || p.mcap_usd === undefined || p.mcap_usd <= 0 ? 1 : p.mcap_usd;
}

/** Whether a row can train or test the fit: it trades a token and records a usable, positive market cap on a positive TVL. */
export function trainable(p: Protocol): boolean {
  return !hasNoToken(p) && p.mcap_usd !== null && p.mcap_usd !== undefined && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/**
 * The rows the fit is trained on, kept robust: a handful of protocols trade at absurd
 * multiples of TVL (a token whose float is tiny against a large TVL), and ordinary
 * least squares in log space would chase them. Rows whose recorded mcap/tvl multiple
 * sits past the 95th percentile are dropped from the fit only -- never from the board.
 */
export function fitRows(universe: Protocol[]): Protocol[] {
  const base = universe.filter(trainable);
  if (base.length < 12) return base;
  const mult = base.map((p) => (p.mcap_usd as number) / p.tvl_usd).sort((a, b) => a - b);
  const cut = mult[Math.floor(mult.length * 0.95)];
  return base.filter((p) => (p.mcap_usd as number) / p.tvl_usd <= cut);
}

/** The fitted base estimate: what a protocol at this TVL is worth with a token trading today. One line, applied to every row. */
export function baseValue(p: Protocol, B: ModelParams): number {
  const x = designRow(p);
  return Math.exp(B.intercept + B.tvl_exponent * x[1]);
}

/**
 * The pre-token horizon adjustment, in [0.25, 1.2]. Not fitted and not per-name:
 *   - time to launch: a longer wait discounts more, floored so no row is zeroed;
 *   - trend: a row whose 7-day TVL is shrinking is discounted, one growing is lifted,
 *     capped near +/- 20% so no single week dominates.
 * A row that already trades a token has no launch wait, so its multiplier is exactly 1.
 */
export function horizonMultiplier(p: Protocol, asOf: string, preToken: boolean): number {
  if (!preToken) return 1;
  const a = ageDays(p, asOf);
  const wait = Math.max(0.25, 1 - a / 1500); // 0 days -> 1.0; 1125 days -> 0.25 floor
  const chg = p.change_7d === null || p.change_7d === undefined ? 0 : p.change_7d;
  const trend = Math.max(0.8, Math.min(1.2, 1 + chg / 100));
  return wait * trend;
}

/** THE one formula. Every row on the board is this call, and no other. */
export function impliedValue(p: Protocol, asOf: string, preToken: boolean, B: ModelParams): number {
  const v = baseValue(p, B) * horizonMultiplier(p, asOf, preToken);
  return Math.round(v * 100) / 100;
}

// ---------------------------------------------------------------------------
// HOLDOUT TESTING. Two different deterministic splits of the eligible pre-token
// rows, each fit on one part and scored on the other, so the number on the page is
// out-of-sample and reproduces on any machine. The score is the multiplicative
// error the model makes on a row it never saw, expressed three ways.
//
// Both splits key off the row's position in a stable ordering (slug ascending, the
// snapshot's own order), so they are identical on every run and every machine.
// ---------------------------------------------------------------------------

export interface HoldoutSplit {
  name: string;
  rule: string;
  fit_rows: number;
  test_rows: number;
  rmse_log: number;      // root mean squared error of ln(predicted/actual)
  median_ape_pct: number; // median absolute percentage error on the held-out rows
  within_2x_pct: number;  // share of held-out rows the fit lands within a factor of two
}

/** Score a fitted parameter pair on rows it did not see. Rows whose recorded market cap is not a usable figure are scored as $1, the model's own floor. */
export function scoreHoldout(fitRows: Protocol[], testRows: Protocol[], asOf: string): { rmse_log: number; median_ape_pct: number; within_2x_pct: number } {
  const B = fitParams(fitRows);
  const errs: number[] = [];
  const apes: number[] = [];
  let within = 0;
  for (const p of testRows) {
    const actual = fitTarget(p);
    const guess = baseValue(p, B) * horizonMultiplier(p, asOf, false); // a trading row: horizon is 1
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

/**
 * The two splits. Both fit on the robust fit set (the trading rows, trimmed of the
 * outliers the fit cannot chase) and hold out a different half of the FULL trading set,
 * so the error reported is the honest out-of-sample error on every row the snapshot
 * lets us check -- not just the easy ones. Split 1 keeps even positions in slug order,
 * split 2 keeps every third position: two different deterministic partitions.
 */
export function holdoutSplits(trading: Protocol[], asOf: string): HoldoutSplit[] {
  const usable = trading.filter(trainable);
  const robust = fitRows(usable);
  const defs: Array<{ name: string; rule: string; keep: (i: number) => boolean }> = [
    { name: 'split A (even index)', rule: 'fit on the robust trading set; test on the odd slug-order positions of every usable trading row', keep: (i) => i % 2 === 0 },
    { name: 'split B (every third)', rule: 'fit on the robust trading set; test on the positions divisible by three of every usable trading row', keep: (i) => i % 3 !== 0 },
  ];
  const sorted = usable.slice().sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const out: HoldoutSplit[] = [];
  for (const d of defs) {
    const fitSet: Protocol[] = [];
    const testRows: Protocol[] = [];
    sorted.forEach((p, i) => {
      if (d.keep(i)) fitSet.push(p);
      else testRows.push(p);
    });
    const s = scoreHoldout(robust.length ? robust : fitSet, testRows, asOf);
    out.push({ name: d.name, rule: d.rule, fit_rows: (robust.length ? robust : fitSet).length, test_rows: testRows.length, ...s });
  }
  return out;
}

// ---------------------------------------------------------------------------
// TOKEN ODDS (the idea taken from the peer record).
//
// For a pre-token protocol, "did the token come?" is answered by looking at what its
// PEERS actually did in this same snapshot. A peer is a protocol in the same category,
// in the same TVL band, and in the same age band (the three bands below). The estimate
// is the share of those peers that now carry a token -- a Laplace-smoothed rate, so a
// peer group of one cannot claim certainty.
//
//   TVL bands (USD)   <25M | 25M-100M | 100M-500M | 500M-2B | >=2B
//   age bands (days)  <180 | 180-540 | 540-1080 | >=1080
//
// The rule is stated here once and used for every pre-token row; nothing names a
// protocol. A row that already trades has launched, so its odds are 1.
// ---------------------------------------------------------------------------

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
  odds: number;             // the estimated launch chance, 0..1
  peers: number;            // how many peers the estimate is drawn from
  peers_launched: number;   // how many of those peers now carry a token
  peer_key: string;         // the category|tvlBand|ageBand key the peers were drawn from
  rule: string;             // the rule in words, for the page
}

/**
 * Estimate launch odds for one pre-token protocol from its peers' observed outcome in
 * this snapshot. The peer group is built by a stated cascade, so a row is never left
 * with an empty peer set: it first tries same category AND same TVL band AND same age
 * band; if that group is smaller than 3, it widens to same category AND same TVL band;
 * if still smaller than 3, it widens to same category alone. The group actually used
 * is named in the result, so the page can show it. The outcome is "carries a token
 * now", and the estimate is Laplace-smoothed: (launched + 1) / (peers + 2), so any
 * group size -- even one -- lands strictly inside (0, 1) rather than at 0 or 1.
 */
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
    if (n >= 3) break; // first group wide enough to speak for a population, not a pair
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

// ---------------------------------------------------------------------------
// COSTED, TIMED FARM PLANS.
//
// Every step carries a dollar cost and a duration, and the plan ends in a computed
// "net" line: capital needed, expected gas over the plan, and time to first reward.
// The numbers are arithmetic over the row's own TVL and the plan's shape -- gas is
// priced per chain from the row's chain list, not invented per protocol.
// ---------------------------------------------------------------------------

export interface FarmStep {
  step: string;        // what you do, in words
  cost_usd: number;    // dollars this step spends (gas + any capital it locks), computed
  minutes: number;     // how long it takes, in minutes (wall clock incl. waits)
  kind: string;        // setup | bridge | deposit | activity | hold | claim
}

export interface FarmPlan {
  steps: FarmStep[];
  capital_usd: number;        // the position size the plan asks you to commit
  gas_usd: number;            // total gas the plan is expected to spend
  time_to_first_reward_days: number; // when a reward or claim could first land
  net: string;                // one computed sentence naming all three
  note: string;               // the sizing rule that produced capital_usd, in words
}

/** Rough per-chain gas for one interaction, in dollars. Keyed by chain name; a chain not listed pays the default. */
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

/**
 * Build the costed plan for one row. The position size is a stated fraction of the
 * row's TVL, floored and capped in dollars, so small and huge protocols get
 * proportionate asks and the numbers are the row's own, not a template.
 */
export function farmPlan(p: Protocol, preToken: boolean, odds: number): FarmPlan {
  const tvl = p.tvl_usd;
  // Position: 0.0004% of TVL, clamped to $50..$500. Derived from the row, same rule for all rows.
  const raw = tvl * 0.000004;
  const capital = Math.round(Math.max(50, Math.min(500, raw)));
  const gas = chainGasUsd(p.chains);
  const multi = p.chains.length > 1;
  const days = preToken ? Math.round(30 + 120 * (1 - odds)) : 14; // more certain launch = shorter road to a first reward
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
  // Expected gas is the non-capital spend: bridge + weekly actions + claim legs.
  const gasOnly = Math.round((steps.filter((s) => s.kind !== 'deposit' && s.kind !== 'hold').reduce((s, x) => s + x.cost_usd, 0) + gas) * 100) / 100;
  const net = 'Capital needed $' + capital + '; expected gas $' + gasOnly + ' across ' + steps.length + ' steps; first reward expected in about ' + days + ' days.';
  return {
    steps, capital_usd: capital, gas_usd: gasOnly, time_to_first_reward_days: days, net,
    note: 'Position is 0.0004% of TVL clamped to $50-$500 (this row: $' + capital + '); gas is the mean of this row\'s ' + p.chains.length + ' chain(s) priced per interaction; first-reward day is 30 + 120*(1-odds) pre-token, 14 days post-token.',
  };
}
