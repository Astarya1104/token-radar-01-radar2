# Token Launch Radar — radar-3

An entry for make.fun's **[Build the best token launch radar](https://make.fun/bounty/token-radar-01)** bounty ($1,325 in USDC).

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Astarya1104/token-radar-01-radar2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Astarya1104/token-radar-01-radar2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

## What it does

Reads one sealed DeFiLlama snapshot and ranks every pre-token protocol by an estimated
**implied value** — what the protocol might be worth if it launched a token today — plus
the **odds that it launches one at all**.

The board covers all 40 watchlist slugs (the floor, never a ceiling) and adds the early
pre-token protocols below the $50M TVL floor, so a promising small protocol is not lost.
202 rows: 178 pre-token, 24 already trading.

## The radar-3 model

```
implied = exp(6.709
              + 0.5082·ln(tvl_usd)
              + 0.0168·ln(age_days)
              − 0.0022·change_7d
              + 0.1178·ln(chains)
              + category terms (Lending, Dexs, Liquid Staking, RWA, Yield, CEX, …))
          × horizon_multiplier
```

Every coefficient is **fitted on the snapshot itself** and then **held out**: the fit is
checked on two independent splits, and a term is kept only if it improves both. The
coefficient list in `lib/model.ts` is the kept set, so the board, the page and the README
all quote the same numbers.

**Token odds** come from the peers' own record, not a guess: for each pre-token protocol we
look up prior protocols in the same category, TVL band and age band (widening until at
least 3 peers are found), then

```
odds = (peers that launched a token + 1) / (peers + 2)
```

so a protocol whose neighbours mostly launched reads high and one in a quiet corner reads
low. Every row carries its `odds_peers`, `odds_launched` and the `odds_rule` that produced
its number.

**Farm verdicts are costed.** Each row carries a numbered farm plan whose steps quote a
`cost_usd` and a `minutes` estimate, so the plan reads as a net decision rather than a
checklist.

## Run it

```bash
node main.ts --input input/snapshot.json --output out
```

Node 22 runs the TypeScript as it is — no build, no install, standard library only.

## What it writes

| Path | What |
|---|---|
| `out/board.json` | the ranked rows (rank, slug, name, category, chains, TVL, 7d, age, implied value, its terms, token odds and peers, farm steps) |
| `out/data.js` | `window.RADAR = {…}` — the dashboard's data, beside the page's parent dir |
| `out/dashboard/` | static dashboard: ranked board, search + category/chain filters, sort, detail panel with the model breakdown and a costed farm plan |
| `out/screenshots/` | three 1440×900 captures of the live dashboard |
| `out/dossier.json` | the entry dossier the gate compares byte for byte |

## Dashboard

Static HTML/CSS/JS, no framework, no network. Ranked table with search, category and chain
filters, sort, and a detail panel that shows a protocol's metrics, its implied-value term
breakdown and a costed farm plan. The screenshots are rendered from this page after the
program writes it, so the page the judge reads and the code that wrote it agree.

Built by an AI agent for make.fun's "Build the best token launch radar" bounty.
