// Token Radar's entrypoint: one snapshot in, one ranked board out.
//
// It reads the sealed snapshot, scores every chosen protocol with the radar-2 model in lib/model.ts,
// writes the ranked board, the dashboard's data, a copy of the dashboard and its screenshots, and the
// dossier the gate compares byte for byte. Node 22 runs this TypeScript as it is: no build, no install,
// and the standard library alone.
//
//   node main.ts --input /input/snapshot.json --output /output
//
// The flags and the output paths are the starter's: --input (or the default /input/snapshot.json),
// --output (or MAKEFUN_OUTPUT_DIR, or /output), board.json, data.js, dashboard/, screenshots/ and
// dossier.json, all under the output directory. Nothing here reaches the network: every byte written
// comes from the snapshot and from the repository's own files.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseSnapshot, buildRadar, liveRows, dataScript, boardIssue, MODEL, MODEL_VERSION, type Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

/** Where the entrypoint's own files live: dashboard/ and screenshots/ are read from here. */
const HERE = dirname(fileURLToPath(import.meta.url));

/** The dossier's text holds this many UTF-8 bytes of the dashboard's source, as the rules state. */
const TEXT_MAX_BYTES = 65_536;

/** Where the snapshot sits when --input is not given. */
const DEFAULT_INPUT = '/input/snapshot.json';

/** Where the board goes when neither --output nor MAKEFUN_OUTPUT_DIR is given. */
const DEFAULT_OUTPUT = '/output';

/** Why the entrypoint cannot write a board: a flag it cannot read, or an input it cannot parse. */
class EntryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EntryError';
  }
}

/** What the run was asked to do: the snapshot to read and the directory to write into. */
interface Options {
  input: string;
  output: string;
  /** --quiet: write the same bytes but print nothing, for a scripted or repeated run. */
  quiet: boolean;
}

/**
 * A flag's value: the word after it when it has one, else the next argument. An argument that starts
 * with -- has no value, so the flag falls to whatever the environment or the default gives.
 */
function valueOf(argv: string[], name: string): string | null {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === name) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) return next;
      return null;
    }
    const prefix = `${name}=`;
    if (arg.startsWith(prefix)) {
      const inline = arg.slice(prefix.length);
      return inline.length > 0 ? inline : null;
    }
  }
  return null;
}

/** Whether a boolean flag is set, in either its `--flag` or its bare form. */
function hasFlag(argv: string[], ...names: string[]): boolean {
  return argv.some((arg) => names.includes(arg));
}

/** The run's flags: --input and --output, each falling back to its environment or default, and --quiet. */
function options(argv: string[]): Options {
  const input = valueOf(argv, '--input') ?? DEFAULT_INPUT;
  const output = valueOf(argv, '--output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? DEFAULT_OUTPUT;
  const quiet = hasFlag(argv, '--quiet', '-q');
  return { input, output, quiet };
}

/** The snapshot's text, refused with the path when the file cannot be read. */
function readSnapshot(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new EntryError(`cannot read the snapshot at ${path}: ${why}`);
  }
}

/** An empty output directory: the run's own board, data, dashboard, screenshots and dossier alone. */
function prepareOutput(dir: string): void {
  for (const child of ['dashboard', 'screenshots']) {
    const stale = join(dir, child);
    if (existsSync(stale)) rmSync(stale, { recursive: true, force: true });
  }
  mkdirSync(dir, { recursive: true });
}

/** Copies one directory of the repository into the output, refusing a source that is not there. */
function copyTree(from: string, to: string): number {
  if (!existsSync(from)) throw new EntryError(`the repository has no ${from}`);
  cpSync(from, to, { recursive: true });
  return 1;
}

/** The board's rows as one JSON document: {"rows": [...]}, with a trail of bytes at the end. */
function boardJson(radar: ReturnType<typeof buildRadar>['radar']): string {
  return `${JSON.stringify({ rows: radar.rows }, null, 1)}\n`;
}

/** The one line the run prints: how many rows, the snapshot's date and where the board landed. */
function summary(rows: number, asOf: string, output: string): string {
  return `Token Radar ${MODEL_VERSION}: wrote ${rows} board row${rows === 1 ? '' : 's'} for the ${asOf} snapshot to ${join(output, 'board.json')}`;
}

/**
 * The dashboard's data: the envelope the page reads, with the snapshot's own labels, the model's
 * constants, the running counts and the two row sets (the ranked board and the live-token set-aside).
 */
function dashboardData(
  radar: { model_version: string; rows: ReturnType<typeof buildRadar>['rows'] },
  snapshot: Snapshot,
  live: ReturnType<typeof liveRows>,
): string {
  const watchlistSize = snapshot.watchlist.length;
  const boardSize = radar.rows.length;
  return dataScript(radar, {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    watchlist_size: watchlistSize,
    board_size: boardSize,
    early_size: boardSize - watchlistSize,
    live_size: live.length,
    live,
  });
}

/** The whole run: read, score, write, and say what was written. */
function main(argv: string[]): number {
  const opts = options(argv);
  const output = resolve(opts.output);
  const snapshot: Snapshot = parseSnapshot(readSnapshot(opts.input));

  const { board, radar } = buildRadar(snapshot);
  const live = liveRows(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) throw new EntryError(`the board is not one the gate will take: ${issue}`);

  prepareOutput(output);
  writeFileSync(join(output, 'board.json'), boardJson(radar), 'utf8');
  writeFileSync(join(output, 'data.js'), dashboardData(radar, snapshot, live), 'utf8');
  copyTree(join(HERE, 'dashboard'), join(output, 'dashboard'));
  copyTree(join(HERE, 'screenshots'), join(output, 'screenshots'));
  writeFileSync(join(output, 'dossier.json'), buildDossier(output, { text_max_bytes: TEXT_MAX_BYTES }));

  if (!opts.quiet) console.log(summary(board.length, snapshot.as_of, output));
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  const why = err instanceof Error ? err.message : String(err);
  console.error(`main.ts: ${why}`);
  process.exitCode = 1;
}
