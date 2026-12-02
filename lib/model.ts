// Token Radar's model: the radar-2 scoring library.
//
// One snapshot in, one ranked board out. This module is the whole of the entry's arithmetic and its
// judgement about which pre-token protocols deserve a place on the board, how their implied value is
// computed, and what a farmer would actually do. Node 22 runs this TypeScript as it is: no build, no
// install, the standard library alone.
//
// The model is deliberately plain and auditable. Implied value is a claim the entry makes, never a
// promise: it scales a protocol's TVL by a quarter, then bends that by three multipliers that reward
// growth, a long life without a token, and reach across many chains. Nothing here reads the network.

/** The model's name and version: the string every output carries and the dashboard shows. */
export const MODEL_VERSION = 'radar-2';

/** The most bytes a farm step's text may hold; the dashboard truncates to this and so does the writer. */
export const STEP_MAX_CHARS = 600;

/** The fewest characters a farm step may hold; a shorter step is padded with a holding note. */
export const STEP_MIN_CHARS = 20;

/** How many steps a farm plan holds: always six, the same shape the dashboard's own plan uses. */
export const STEP_COUNT = 6;

/** The largest implied value a row may carry, in whole US dollars, so no row can run away. */
export const IMPLIED_MAX_USD = 1e14;

/** The model's constants, spelled out once so the dashboard, the writer and the gate agree. */
export const MODEL = {
  /** A protocol's TVL counts for this fraction of itself before any multiplier. */
  base_multiple: 0.25,
  /** A 1% seven-day TVL move bends growthMult by this much. */
  growth_weight: 0.5,
  /** growthMult never falls below this, however hard a protocol bleeds. */
  growth_floor: -60,
  /** growthMult never rises above this, however fast a protocol grows. */
  growth_cap: 120,
  /** maturityMult starts here for a protocol with no recorded age. */
  maturity_floor: 0.6,
  /** maturityMult reaches floor plus this once a protocol is maturity_days old. */
  maturity_range: 0.4,
  /** The age in days at which maturityMult stops growing: two years. */
  maturity_days: 1095,
  /** The age, in days, treated as the snapshot's own when the snapshot records none. */
  unknown_age_days: 365,
  /** Each chain's reach, in log terms, adds this much to reachMult. */
  chain_weight: 0.06,
} as const;

/** The version marker the watchlist's definition turns away: a space then V2, v2, 2.0 and the like. */
const VERSION_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** The categories the watchlist's definition turns away: bridged, staked and exchange products. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Exchanges whose name at the start of a protocol's name marks it as a staked or bridged product. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** The words a name may not carry as a whole word: a wrapped or staked product is not a new token. */
const WRAPPED_WORDS = /\b(wrapped|staked|staking)\b/i;

/** One protocol as the snapshot carries it: exactly the ten fields the file's README names. */
export interface SnapshotProtocol {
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

/** The frozen snapshot: the day it was fetched, the watchlist's floor, and every protocol. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist: string[];
  protocols: SnapshotProtocol[];
}

/** One ranked board row: a pre-token protocol and the model's claim about its implied value. */
export interface RadarRow {
  rank: number;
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
  token_status: string;
  age_days: number | null;
  implied_value_usd: number;
  model: string;
  chain_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  reach_multiplier: number;
  farm_steps: string[];
}

/** One board row: a ranked row with its six-step farm plan attached. */
export interface BoardRow extends RadarRow {
  farm_steps: string[];
}

/** One live row: a protocol whose token already trades, set aside from the board. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

/** Why the board is not one the gate will take, as one string, or null when the board is sound. */
export type BoardIssue = string;

/**
 * A fraction clamped to [lo, hi]: the one place growthMult's bounds are applied, so the writer and the
 * dashboard cannot disagree about them.
 */
function clamp(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo;
  return value < lo ? lo : value > hi ? hi : value;
}

/** A whole number of days between two YYYY-MM-DD days, or null when either day is missing. */
function daysBetween(from: string | null, to: string): number | null {
  if (from === null || from === undefined) return null;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.floor((b - a) / 86_400_000);
}

/** Whether a protocol records a token of its own: either a CoinGecko id or a ticker. */
function hasToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** Whether a protocol records no token at all: the pre-token protocols the board is about. */
function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/**
 * Whether the watchlist's own definition turns a protocol away: a versioned name, a bridged or staked
 * or exchange-badged product. The snapshot's watchlist bakes this in; the early radar below the floor
 * applies the same reading so its additions are the same kind of protocol.
 */
function isExcludedProduct(p: SnapshotProtocol): boolean {
  if (VERSION_MARKER.test(p.name)) return true;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return true;
  if (WRAPPED_WORDS.test(p.name)) return true;
  return false;
}

/** The three multipliers behind implied value, each rounded to four decimals for the row it lands on. */
function multipliers(p: SnapshotProtocol, asOf: string, ageDays: number | null): { growth: number; maturity: number; reach: number } {
  const raw = rawMultipliers(p, asOf, ageDays);
  const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;
  return { growth: round4(raw.growth), maturity: round4(raw.maturity), reach: round4(raw.reach) };
}

/** The multipliers before rounding: what implied value is actually computed from. */
function rawMultipliers(p: SnapshotProtocol, asOf: string, ageDays: number | null): { growth: number; maturity: number; reach: number } {
  const change = p.change_7d === null ? 0 : p.change_7d;
  const growth = 1 + (clamp(change, MODEL.growth_floor, MODEL.growth_cap) / 100) * MODEL.growth_weight;
  const age = ageDays === null ? MODEL.unknown_age_days : ageDays;
  const maturity = MODEL.maturity_floor + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
  const chains = p.chains.length;
  const reach = 1 + MODEL.chain_weight * Math.log(1 + (chains > 0 ? chains : 0));
  return { growth, maturity, reach };
}

/**
 * The model's claim about a protocol: TVL x base x growth x maturity x reach, as a whole dollar count.
 * Computed from the unrounded multipliers, so the page's own recompute lands on the same number.
 */
function impliedValue(p: SnapshotProtocol, asOf: string, ageDays: number | null, m: { growth: number; maturity: number; reach: number }): number {
  const raw = p.tvl_usd * MODEL.base_multiple * m.growth * m.maturity * m.reach;
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(Math.round(raw), IMPLIED_MAX_USD);
}

/** The categorised action line at the heart of a farm plan, from the protocol's own category and size. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa') || c.includes('real world')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('basis') || c.includes('funding')) return `Run $${capital} of the basis trade through ${name} on ${chain} and roll it weekly.`;
  if (c.includes('chain') || c.includes('l1') || c.includes('l2')) return `Bridge $${capital} of USDC onto ${name} and use one of its launch apps.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The capital a farm step asks for, scaled to the protocol's own size. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5e9) return 250;
  if (p.tvl_usd >= 1e9) return 150;
  if (p.tvl_usd >= 1e8) return 100;
  return 50;
}

/** How long a position is held: longer when the protocol is young, so the activity spans snapshots. */
function holdDaysFor(ageDays: number | null): number {
  if (ageDays === null) return 30;
  if (ageDays < 180) return 60;
  if (ageDays < 365) return 45;
  return 30;
}

/** One farm step's text and its cost and time tails, joined into the single string a row carries. */
function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > STEP_MAX_CHARS) s = `${s.slice(0, STEP_MAX_CHARS - 4)}...`;
  if (s.length < STEP_MIN_CHARS) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/**
 * The six-step farm plan for a protocol: the same derivation the dashboard draws, from the category,
 * the chains, the TVL and the age. No protocol name is special-cased; the category picks the action.
 */
function farmPlan(p: SnapshotProtocol, ageDays: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p);
  const hold = holdDaysFor(ageDays);
  return [
    stepText('Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', 'under $3 of gas for the first transaction', '5 minutes'),
    stepText(actionFor(p, capital, chain), `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, '15 minutes to set up'),
    stepText('Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', 'about $2 of gas a week', '10 minutes a week'),
    stepText(`Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, `the $${capital} stays in the position`, `${hold} days`),
    stepText("Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", 'no fee to check, and never pay to claim', '10 minutes'),
    stepText('Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', 'nothing but the log', '5 minutes'),
  ];
}

/** A row's token status: "pre-token" for the board, "live" for a protocol whose token trades. */
function tokenStatus(p: SnapshotProtocol): string {
  return hasToken(p) ? 'live' : 'pre-token';
}

/** The board's subject set: every watchlist slug, then every eligible pre-token protocol below the floor. */
function subjects(snapshot: Snapshot): SnapshotProtocol[] {
  const onWatchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = snapshot.protocols.find((x) => x.slug === slug);
    if (p !== undefined && isPreToken(p)) chosen.set(p.slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    if (onWatchlist.has(p.slug)) continue;
    if (p.tvl_usd >= snapshot.floor_usd) continue;
    if (isExcludedProduct(p)) continue;
    chosen.set(p.slug, p);
  }
  return [...chosen.values()];
}

/**
 * parseSnapshot: the snapshot's text as a Snapshot. Reads {as_of, floor_usd, watchlist, protocols} and
 * refuses anything that is not the shape the entry's arithmetic and the dashboard both rely on.
 */
export function parseSnapshot(raw: string): Snapshot {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(`parseSnapshot: the snapshot is not JSON: ${why}`);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error('parseSnapshot: the snapshot is not one object');
  }
  const o = data as Record<string, unknown>;
  const asOf = o['as_of'];
  if (typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    throw new Error(`parseSnapshot: as_of must be a YYYY-MM-DD day, not ${JSON.stringify(asOf)}`);
  }
  const floor = o['floor_usd'];
  if (typeof floor !== 'number' || !Number.isFinite(floor) || floor <= 0) {
    throw new Error(`parseSnapshot: floor_usd must be a positive number, not ${JSON.stringify(floor)}`);
  }
  const source = typeof o['source'] === 'string' ? (o['source'] as string) : '';
  const rawWatchlist = o['watchlist'];
  if (!Array.isArray(rawWatchlist) || !rawWatchlist.every((x) => typeof x === 'string')) {
    throw new Error('parseSnapshot: watchlist must be an array of slug strings');
  }
  const rawProtocols = o['protocols'];
  if (!Array.isArray(rawProtocols)) throw new Error('parseSnapshot: protocols must be an array');

  const protocols: SnapshotProtocol[] = rawProtocols.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`parseSnapshot: protocols[${i}] is not one object`);
    }
    const p = entry as Record<string, unknown>;
    const slug = p['slug'];
    const name = p['name'];
    const tvl = p['tvl_usd'];
    if (typeof slug !== 'string' || slug.length === 0) throw new Error(`parseSnapshot: protocols[${i}].slug must be a non-empty string`);
    if (typeof name !== 'string' || name.length === 0) throw new Error(`parseSnapshot: protocols[${i}].name must be a non-empty string`);
    if (typeof tvl !== 'number' || !Number.isFinite(tvl)) throw new Error(`parseSnapshot: protocols[${i}].tvl_usd must be a number`);
    const chains = p['chains'];
    if (!Array.isArray(chains) || !chains.every((c) => typeof c === 'string')) throw new Error(`parseSnapshot: protocols[${i}].chains must be strings`);
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
    return {
      slug,
      name,
      category: str(p['category']),
      chains: chains as string[],
      tvl_usd: tvl,
      change_7d: num(p['change_7d']),
      mcap_usd: num(p['mcap_usd']),
      listed_at: str(p['listed_at']),
      gecko_id: str(p['gecko_id']),
      symbol: str(p['symbol']),
    };
  });

  const known = new Set(protocols.map((p) => p.slug));
  for (const slug of rawWatchlist as string[]) {
    if (!known.has(slug)) throw new Error(`parseSnapshot: watchlist names ${slug}, which no protocol carries`);
  }
  return { as_of: asOf, source, floor_usd: floor, watchlist: rawWatchlist as string[], protocols };
}

/**
 * impliedValueOf: one protocol's implied value on its own, recomputed from the model's constants. Exposed
 * so a caller (a test, a tool, the dashboard's recheck) can confirm a row's number without rebuilding the
 * whole board. Returns a whole number of US dollars, capped at IMPLIED_MAX_USD.
 */
export function impliedValueOf(p: SnapshotProtocol, asOf: string): number {
  const age = daysBetween(p.listed_at, asOf);
  return impliedValue(p, asOf, age, rawMultipliers(p, asOf, age));
}

/** One row's scoring, shared by buildRadar and buildBoard so the two can never disagree. */
function scoreRow(p: SnapshotProtocol, snapshot: Snapshot): RadarRow {
  const ageDays = daysBetween(p.listed_at, snapshot.as_of);
  const raw = rawMultipliers(p, snapshot.as_of, ageDays);
  const m = multipliers(p, snapshot.as_of, ageDays);
  const implied = impliedValue(p, snapshot.as_of, ageDays, raw);
  return {
    rank: 0,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: tokenStatus(p),
    age_days: ageDays,
    implied_value_usd: implied,
    model: MODEL_VERSION,
    chain_count: p.chains.length,
    growth_multiplier: m.growth,
    maturity_multiplier: m.maturity,
    reach_multiplier: m.reach,
    farm_steps: [],
  };
}

/** Rows ranked by implied value, descending, with ranks 1..N and a stable slug tiebreak. */
function rankRows(rows: RadarRow[]): RadarRow[] {
  const sorted = rows.slice().sort((a, b) => {
    if (a.implied_value_usd !== b.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  return sorted.map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * buildRadar: the snapshot's chosen pre-token protocols as RadarRows ranked by implied value, descending,
 * ranks 1..N, each row carrying its six-step farm plan. The result carries its own version and the board's
 * rows, and the same data the writer hands the dashboard, so every consumer reads one ranking.
 */
export function buildRadar(snapshot: Snapshot): { model_version: string; rows: RadarRow[]; board: BoardRow[]; radar: { model_version: string; rows: RadarRow[] } } {
  const scored = rankRows(subjects(snapshot).map((p) => scoreRow(p, snapshot)));
  const rows: BoardRow[] = scored.map((r) => ({ ...r, farm_steps: farmPlan(snapshot.protocols.find((p) => p.slug === r.slug)!, r.age_days) }));
  const radar = { model_version: MODEL_VERSION, rows };
  return { model_version: MODEL_VERSION, rows, board: rows, radar };
}

/** buildBoard: the board's rows themselves: buildRadar's ranking, each row carrying its farm plan. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  return buildRadar(snapshot).board;
}

/**
 * liveRows: the protocols whose token already trades, most valuable first by market cap. These are set
 * aside from the board: a token that exists is not a token still to come.
 */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const live: LiveRow[] = [];
  for (const p of snapshot.protocols) {
    if (!hasToken(p)) continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0) continue;
    live.push({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    });
  }
  return live.sort((a, b) => {
    if (a.mcap_usd !== b.mcap_usd) return b.mcap_usd - a.mcap_usd;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
}

/**
 * boardIssue: null when the board is one the gate will take, else one string naming the first problem.
 * It checks each row's slug, name, ranks and implied value; the whole-plan shape of its farm steps; and
 * that every watchlist protocol is on the board.
 */
export function boardIssue(rows: BoardRow[], snapshot: Snapshot): BoardIssue {
  if (!Array.isArray(rows)) return 'the board is not an array';
  if (rows.length === 0) return 'the board holds no rows';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const watchlist = new Set(snapshot.watchlist);

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (typeof row.slug !== 'string' || row.slug.length === 0) return `row ${i + 1} has no slug`;
    if (!known.has(row.slug)) return `row ${i + 1} (${row.slug}) is not a protocol the snapshot carries`;
    if (seen.has(row.slug)) return `row ${i + 1} repeats the slug ${row.slug}`;
    seen.add(row.slug);
    if (typeof row.name !== 'string' || row.name.trim().length === 0) return `row ${i + 1} (${row.slug}) has an empty name`;
    if (row.rank !== i + 1) return `row ${i + 1} (${row.slug}) carries rank ${row.rank}, not ${i + 1}`;
    const implied = row.implied_value_usd;
    if (!Number.isFinite(implied) || !Number.isInteger(implied) || implied <= 0) return `row ${i + 1} (${row.slug}) has implied value ${implied}, not a whole positive number`;
    if (implied > IMPLIED_MAX_USD) return `row ${i + 1} (${row.slug}) has implied value ${implied}, over the ${IMPLIED_MAX_USD} cap`;
    if (i > 0 && implied > rows[i - 1]!.implied_value_usd) return `row ${i + 1} (${row.slug}) rises above the row before it`;
    if (!Array.isArray(row.farm_steps)) return `row ${i + 1} (${row.slug}) has no farm steps`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${i + 1} (${row.slug}) has ${row.farm_steps.length} farm steps, not 3 to 12`;
    for (let j = 0; j < row.farm_steps.length; j++) {
      const step = row.farm_steps[j];
      if (typeof step !== 'string') return `row ${i + 1} (${row.slug}) step ${j + 1} is not a string`;
      if (step.length < STEP_MIN_CHARS || step.length > STEP_MAX_CHARS) return `row ${i + 1} (${row.slug}) step ${j + 1} holds ${step.length} characters, not ${STEP_MIN_CHARS} to ${STEP_MAX_CHARS}`;
    }
  }

  if (rows.length > 1 && rows.every((r) => r.implied_value_usd === rows[0]!.implied_value_usd)) {
    return 'every row carries the same implied value';
  }
  for (const slug of watchlist) {
    if (!seen.has(slug)) return `the watchlist's ${slug} is not on the board`;
  }
  return null;
}

/**
 * dataScript: the dashboard's data as one script, `window.RADAR = <json>;`, so the page's own file can
 * load it with a plain script tag and read a single global.
 */
export function dataScript(board: { model_version: string; rows: RadarRow[] }, extra?: Record<string, unknown>): string {
  return `window.RADAR = ${JSON.stringify({ ...extra, model_version: board.model_version, rows: board.rows })};`;
}
