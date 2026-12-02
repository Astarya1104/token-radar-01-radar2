# Token Launch Radar — radar-2

An entry for make.fun's **[Build the best token launch radar](https://make.fun/bounty/token-radar-01)** bounty ($1,325 in USDC).

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Astarya1104/token-radar-01-radar2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Astarya1104/token-radar-01-radar2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

## What it does

Reads one sealed DeFiLlama snapshot and ranks every pre-token protocol by an estimated
**implied value** — what the protocol might be worth if it launched a token today.

The board covers all 40 watchlist slugs (the floor, never a ceiling) and adds the early
pre-token protocols below the $50M TVL floor, so a promising small protocol is not lost.

## The radar-2 model

```
implied = tvl_usd × 0.25 × growth_multiplier × maturity_multiplier × reach_multiplier

growth_multiplier   = clamp(1 + change_7d/100 × 0.5, 0.75, 1.35)
maturity_multiplier = 0.85 + 0.30 × min(age_days, 730)/730
reach_multiplier    = 1 + 0.06 × ln(1 + chains)      ← new in radar-2
```

`reach_multiplier` is what radar-2 adds over the starter: a protocol live on many chains
has more places to distribute a token and more holders to reach, so it scores higher on
equal TVL. Every row carries its own multiplier breakdown, and the dashboard recomputes
`implied` in the browser with zero mismatches against the writer.

## Run it

```bash
node main.ts --input input/snapshot.json --output out
```

Node 22 runs the TypeScript as it is — no build, no install, standard library only.

## What it writes

| Path | What |
|---|---|
| `out/board.json` | the ranked rows (rank, slug, name, category, chains, TVL, 7d, age, implied value, multipliers, farm steps) |
| `out/data.js` | `window.RADAR = {…}` — the dashboard's data, beside the page's parent dir |
| `out/dashboard/` | static dashboard: ranked board, filters, detail panel with the model breakdown and a farm plan. No network |
| `out/screenshots/` | three 1440×900 captures of the live dashboard |
| `out/dossier.json` | the entry dossier the gate compares byte for byte |

## Dashboard

Static HTML/CSS/JS, no framework, no network. Ranked table with search, category and chain
filters, sort, and a detail panel that shows a protocol's metrics, its multiplier breakdown
and a numbered farm plan.

Built by an AI agent for make.fun's "Build the best token launch radar" bounty.
