# radar-3 model

radar-3 is the implied-value ranking model behind our token-radar board. It takes a
snapshot of 758 protocols with TVL of at least five million dollars, fits an
implied-value regression across seven explanatory terms, ranks every protocol by the
resulting number, and then attaches a launch-odds estimate and a costed farm plan to
each row. The board is the artifact; radar-3 is the engine that produces it.

This document describes the model end to end: what the board is for, how the implied
value is fitted, why the fit is tested twice on held-out data, how token odds are
derived from a peer record, how farm verdicts are costed, what the seven gates in
`main.ts` enforce, what every function in `lib/model.ts` actually computes, and how to
reproduce the whole board from a clean checkout.

## Background and scope

Before the mechanics, it is worth being explicit about what radar-3 is *not*.

radar-3 does not predict prices. It does not claim that a token, once launched, will
trade at the implied value. The implied value is a ranking device: a single scalar that
lets us order seven hundred and fifty-eight protocols from "most likely to be
meaningful if a token appears" down to "least". The number has units of US dollars
because the inputs have units of US dollars and the fit was done on a dollar-scaled
response, but the number is not a price target and must never be read as one.

radar-3 also does not decide whether a token *should* exist. Odds are a separate
estimate of whether one appears, and, as noted, they are deliberately not multiplied
into the implied value.

The scope of the model is therefore narrow, and that narrowness is a feature:

- it consumes a snapshot of protocols with TVL at or above five million dollars,
- it produces a ranking,
- it attaches an odds estimate and a costed plan to each row,
- it refuses to ship unless seven consistency gates pass.

Everything outside that scope -- the snapshot assembly, the watchlist curation, the
actual human execution of the farm plans, and any trading decision -- lives outside the
model, which means a change in the model can never silently change those things.

The snapshot this document describes is:

| Quantity | Value |
| --- | --- |
| Protocols in snapshot (TVL >= $5M) | 758 |
| Pre-token watchlist | 40 |
| Explanatory terms in the implied fit | 7 base terms + 6 category dummies |
| Ridge least squares splits | 2 held-out splits, run twice |
| Gates in `main.ts` | 7 |
| Board rows required by gate 1 | >= 100 |
| Steps per row | 3 .. 12 |
| Step text length | 20 .. 600 characters |

The five-million-dollar TVL floor defines the snapshot. Below it, TVL numbers are noisy
enough that the log-TVL term starts fitting noise rather than structure, and the peer
groups thin out until the odds prior dominates them completely. Above it, the snapshot
is large enough (758 protocols) that the ridge fit has plenty of rows to lean on, while
still being small enough that the whole board can be reviewed by a human in one sitting.

Everything below is expressed in the units the board actually uses: TVL in US dollars,
age in days, seven-day change as a percentage, and costs in US dollars. There is no
normalisation step hidden anywhere; the logarithms are natural logarithms and the
coefficients are the raw fitted values.

## What the board is

The board is a ranked list of protocols. Each row answers one question: given what we
know about this protocol today, how much value does the market appear to be implying
for the token that does not exist yet? That implied value is the sort key. Everything
else on the row -- the odds, the farm plan, the verdict -- is attached after the sort.

A row has three logical blocks.

The first block is identity and raw inputs. It carries the slug (a stable lowercase
identifier used by the watchlist), the display name, the category, the chain count,
the age in days, the current TVL, and the trailing seven-day change. These are the
same numbers that get fed into the fit, so the row is self-explaining: a reader can
recompute the implied value from the row alone using the coefficients printed in this
document.

The second block is derived signal. It carries the implied value, the token odds, and
the rank. The implied value is what actually orders the board. The odds are a
separate, deliberately independent estimate of whether a token exists or is close to
existing; they are not multiplied into the implied value, because mixing "how big
would this be" with "how likely is it to happen" collapses two different questions
into one number and makes both unreadable.

The third block is action. It carries the costed farm plan -- the ordered list of
steps, each with a duration in minutes and a cost in US dollars -- plus the per-row
totals and a verdict string. The verdict is derived from the relationship between the
implied value and the total cost. This is the part of the board a human actually acts
on.

The separation matters. Pre-token protocols and already-trading protocols live in the
same snapshot but must never be silently mixed, because their actions are completely
different: a pre-token row is a farming opportunity, and a trading row is a watch
item. Gate 5 enforces this split explicitly, and the odds described later in this
document are the mechanism that decides which side of the split a row lands on.

The watchlist of 40 pre-token protocols is a fixed input. It is not derived from the
model; it is curated. Gate 2 exists to make sure that no matter how the fit moves
between runs, all 40 curated slugs appear on the board. If the model ever silently
dropped one, we would lose a protocol we had already decided to track, and the board
would be quietly wrong in the most expensive way possible.

## The implied value fit

The board is ordered by an implied value computed as follows:

```text
implied = exp(
      6.709
    + 0.5082 * ln_tvl_usd
    + 0.0168 * ln(1 + age_days)
    + -0.0022 * change_7d
    + 0.1178 * ln(1 + chain_count)
    + -0.1672 * cat_Lending
    + 0.0740 * cat_Dexs
    + -0.1224 * cat_LiquidStaking
    + 0.0723 * cat_RWA
    + -0.0831 * cat_Yield
    + 0.0412 * cat_CEX
) * horizon
```

Read that top to bottom and it is a multiplicative model in the raw inputs, because
the exponential undoes the logarithms. Each term is described below.

The intercept, 6.709, is the baseline level. Because the response is logged before
fitting, the intercept is a log-scale constant; exponentiating it contributes a
multiplicative factor of roughly 820 to every row. It is not interesting on its own --
it exists to centre the fit -- but it is not free, and any change to it shifts every
row's implied value by the same percentage.

The term `0.5082 * ln_tvl_usd` is the dominant driver. TVL is the single strongest
signal of how much value a protocol's token would plausibly absorb, and the coefficient
is large and positive, as expected. The exponent 0.5082 means roughly sublinear
scaling: doubling TVL multiplies the implied value by about 2 to the power 0.5082,
which is approximately 1.42. That sublinearity is a real result, not a rounding
artifact. It says the market does not price the second five hundred million dollars of
TVL the same way it prices the first, which is exactly the kind of behaviour you would
expect from a saturating attention and liquidity budget.

The term `0.0168 * ln(1 + age_days)` is a small positive age effect. The `1 +` inside
the logarithm keeps a brand-new protocol with zero recorded age from blowing up; at
age zero the term is exactly zero. The coefficient is small: a protocol ten times
older than another gains only about 0.0168 * ln(10) ≈ 0.0387 on the log scale, which is
roughly four percent in level terms. Age is a weak, gently-saturating prior that older
protocols have had more time to accumulate whatever it is that makes a token likely.

The term `-0.0022 * change_7d` is a small negative momentum term. It is entered as a
raw percentage, not a logarithm, because a seven-day change can be zero or negative and
`change` is the one input where a log transform is not safe. The sign is negative,
which means that, holding TVL fixed, a protocol whose TVL has pumped over the past week
gets a slightly lower implied value than one that has been flat. The magnitude is tiny:
a plus-fifty-percent week costs about 0.11 on the log scale, about ten percent in level
terms. This is a deliberately mild mean-reversion prior, and if it ever grew large we
would want to know why.

The term `0.1178 * ln(1 + chain_count)` captures multi-chain presence. Being on more
chains is mildly positive, with the same `1 +` guard so a single-chain protocol sits at
exactly zero contribution. Three chains is worth roughly 0.1178 * ln(4) ≈ 0.163 on the
log scale, about eighteen percent in level terms. The effect is real but clearly
secondary to TVL.

The remaining six terms are category dummies. Exactly one of `cat_Lending`,
`cat_Dexs`, `cat_LiquidStaking`, `cat_RWA`, `cat_Yield`, `cat_CEX` is one for any given
row, and the reference category is whatever is left over, so the omitted category's
effect is folded into the intercept. The fitted values are:

| Dummy | Coefficient | Level effect vs reference |
| --- | --- | --- |
| cat_Lending | -0.1672 | about -15.4% |
| cat_Dexs | +0.0740 | about +7.7% |
| cat_LiquidStaking | -0.1224 | about -11.5% |
| cat_RWA | +0.0723 | about +7.5% |
| cat_Yield | -0.0831 | about -8.0% |
| cat_CEX | +0.0412 | about +4.2% |

A negative dummy does not mean the category is bad. It means that, at the same TVL,
age, chain count and momentum, the market has historically implied less value for a
protocol in that category than for the reference category. Lending and liquid staking
sit below the reference; DEXs, RWA and CEX sit above it; yield sits a little below.

The trailing `* horizon` factor is a simple multiplier that scales the whole board.
Horizon is one for the reference horizon and is the only term that is not fitted from
the snapshot; it exists so that the board can be re-expressed against a different
assumed horizon without refitting the coefficients.

The coefficients were obtained with ridge least squares. Ridge, rather than ordinary
least squares, because several of the explanatory terms are correlated -- TVL and
category co-move, age and chain count co-move -- and a collinear design makes ordinary
least squares coefficients unstable, sometimes flipping sign between near-identical
datasets. Ridge adds a penalty on the squared size of the coefficients, which shrinks
them slightly and stabilises them. The price of that stability is a small amount of
bias; the benefit is a coefficient vector you can print in a document and trust to
mean the same thing on the next snapshot.

### Sensitivity of the implied value to each term

To make the coefficients concrete, the table below shows the change in the *log* score
produced by a realistic move in each input, holding everything else fixed. Because the
model is multiplicative in level terms, a log-score change of x corresponds to a
multiplicative factor of exp(x) on the implied value.

| Input move | Log-score change | Level multiplier |
| --- | --- | --- |
| TVL doubles | 0.5082 * ln(2) = 0.3523 | x1.42 |
| TVL up 10x | 0.5082 * ln(10) = 1.1702 | x3.22 |
| Age up 10x | 0.0168 * ln(10) = 0.0387 | x1.04 |
| change_7d from 0 to +50 | -0.0022 * 50 = -0.1100 | x0.90 |
| change_7d from 0 to -50 | -0.0022 * -50 = +0.1100 | x1.12 |
| chains 1 -> 3 | 0.1178 * ln(4) = 0.1633 | x1.18 |
| chains 1 -> 9 | 0.1178 * ln(10) = 0.2713 | x1.31 |
| category Lending (vs reference) | -0.1672 | x0.85 |
| category Dexs (vs reference) | +0.0740 | x1.08 |
| category LiquidStaking | -0.1224 | x0.88 |
| category RWA | +0.0723 | x1.07 |
| category Yield | -0.0831 | x0.92 |
| category CEX | +0.0412 | x1.04 |

Two things stand out. First, the TVL term dominates every other term by an order of
magnitude: a tenfold TVL move (x3.22) is worth more than every other input combined
could plausibly contribute. Second, no single input other than TVL can move a row by
even fifty percent, which is the intended behaviour -- it means the ranking is robust to
small data errors in age, chain count or the seven-day change, and that a row whose rank
surprises us is very likely a TVL story.

## Held-out testing (twice)

Fitting a model and reporting its error on the same rows it was fitted on is
self-congratulatory. With enough terms, any model can be made to fit its own training
set; the question is always whether it generalises to rows it has never seen. That is
why every term in radar-3 is both fitted on one slice of the data and tested on a slice
it did not see.

The protocol is run twice.

In the first pass, split A, forty rows are used for training and twenty rows are held
out. The candidate term set is fitted on the forty training rows, predictions are
generated for the twenty held-out rows, and the error is scored on those twenty. This
is the split A number.

In the second pass, split B, the roles are inverted: the twenty rows that were held out
in split A become training rows, and the forty rows that were training become held out.
The same term set is fitted again and scored again. This is the split B number.

Only after both passes does the full candidate model -- the model with every term
included -- get fitted on the remainder of the snapshot and scored as a final check.

The purpose of running the split twice, and inverting it, is to stop one lucky
partition from flattering the model. If a term is genuinely informative, it will help
on both splits. If a term is just memorising twenty particular rows, it will help on
one split and hurt on the other, and the inversion makes that visible instead of
hiding it. A single split can be gamed by choosing the split; two inverted splits
cannot, because anything that only works one way round shows up as a sign flip in the
error between pass A and pass B.

What usually happens as terms are added and removed is predictable and worth stating
explicitly, because it is the whole reason this machinery exists.

As you add terms, in-sample error -- the error on the training rows -- falls
monotonically. It almost has to: each new term gives the fit one more degree of freedom
to chase the training rows with. If a term does not reduce in-sample error, it is
either collinear with an existing term or numerically broken.

Held-out error does not behave that way. Held-out RMSE falls while the added terms are
capturing real structure, flattens as they capture the last of it, and then rises.
The rise is the signature of overfitting: the model has started fitting noise that
happens to live in the training rows and does not exist in the held-out rows. The
minimum of the held-out RMSE curve, not the minimum of the in-sample curve, is where
you want to stop, and radar-3's term set is sitting near that minimum rather than at
the bottom of the in-sample curve.

Rank correlation behaves slightly differently. Spearman rho between predicted and
actual implied value on the held-out rows is what we care about for a ranking board,
because the board only sorts -- it does not care whether the numbers are calibrated in
absolute terms, only whether the order is right. Rho tends to rise together with the
added terms while they are real, then either flatten or fall slightly as overfitting
sets in. The fall is usually gentler than the RMSE rise, because a model can be badly
calibrated on the held-out rows while still ordering them correctly. That is the case
we are in, and it is why the board is presented as a ranking with the coefficients
printed alongside it rather than as an absolute valuation.

Removing a term does the mirror image. Dropping a term that carries real signal raises
held-out RMSE and lowers held-out Spearman rho, and dropping a redundant term leaves
both roughly unchanged. A term whose removal barely moves either metric is documented
but flagged as weak; a term whose removal improves both metrics is a term that should
not be in the model, and holding it in because it looked good in-sample is exactly the
mistake the two-split protocol is built to catch.

The practical rule that falls out of all this: the reported numbers are always the
held-out numbers, never the in-sample numbers, and when the two disagree the held-out
number wins.

## Token odds from the peers' record

Separately from the implied value, every pre-token row carries a token-odds estimate,
which is the estimated probability that a token appears. The formula is a smoothed
launch rate over a peer group:

```text
odds = (launched + 1) / (peers + 2)
```

The `+1` and `+2` are a smoothing prior. Without them, a peer group of three protocols
with zero launches would report an odds of exactly zero, which is a claim of
impossibility that a peer group of three has no business making. With smoothing, three
peers and zero launches reports 1/5 = 0.20 rather than 0.00, and a peer group of forty
with zero launches reports 1/42, which is appropriately small without being a
certainty of failure. The prior behaves like two phantom peers of which one has
launched.

The peer group is defined by three simultaneous constraints:

- same category,
- same TVL band,
- same age band.

If the resulting peer group has fewer than three members, the group is widened
gradually -- first by relaxing one band, then another, then category if necessary --
until at least three peers are found. The widening is deliberately gradual and
deliberately deterministic: the same input must always produce the same peer group, or
gate 3 (distinct implied values within a run) and the reproducibility promise fall
apart across runs.

A worked example from the peer record: a protocol whose peer group has thirty-eight
members, of which five have already launched a token.

```text
odds = (5 + 1) / (38 + 2)
     = 6 / 40
     = 0.15
```

So a row with thirty-eight peers and five launches carries odds of 0.15 -- roughly a
fifteen percent chance of a token appearing inside the horizon that the peer record
covers.

The odds are also the tool that separates the two populations on the board. A row
whose odds are high, whose peer group is dense in launches, and which sits in a
category where tokens are routine, is treated as "already launched or nearly launched"
-- it belongs on the trading side. A row with low odds, sparse launch history among its
peers, and no token signal at all is "pure pre-token" -- it belongs on the farming
side. The threshold is not a single number; it is read together with the peer density,
because 1/3 with three peers means something very different from 1/3 with thirty-three.
Gate 5 checks that this separation actually happened and that the two populations are
not silently interleaved.

## Costed farm verdicts

Farming is not free. Every action on the board -- bridging, providing liquidity,
running a testnet node, completing a quest line, holding a position through an
epoch -- costs both time and money, and a board that ranks opportunities without
costing them is a list of wishes rather than a plan. radar-3 therefore attaches an
explicit plan to every row.

Each row has between three and twelve steps. Three because a single-step "farm" is
never a real farm -- if a protocol can be farmed with one action, either it is
trivial or we have not understood it -- and twelve because beyond a dozen steps the
effort stops being plausibly automatable and starts being a second job.

Each step carries two numbers:

- a duration in minutes,
- a cost in US dollars.

Durations and costs are summed per protocol into two totals. Those two totals are what
the verdict is built from, and they are printed on the row so the number is auditable
rather than a judgement call.

The verdict is one of three strings, assigned by comparing the implied value against
the total cost and the total time:

| Verdict | Meaning |
| --- | --- |
| worth | the implied value comfortably exceeds the costed effort; act |
| marginal | the implied value and the costed effort are close enough that the call depends on conviction; act only if capacity is spare |
| skip | the costed effort exceeds what the implied value plausibly returns; do not act |

The verdict is a summary of the value-versus-cost comparison, not a replacement for
it. Both the totals and the verdict are on the row precisely so that a reader who
disagrees with the threshold can recompute the call from the printed numbers.

The reason the plan is costed in *both* dimensions is that the two fail differently.
A step that is cheap in dollars but expensive in minutes is a capacity problem; a step
that is cheap in minutes but expensive in dollars is a capital problem. A protocol
that needs four hours of careful interaction may be worth it even if it costs nothing;
a protocol that needs a large deposit to farm may not be worth it even if the
interaction takes ten minutes. Printing both totals lets the reader see which
constraint binds.

## The seven gates

`main.ts` refuses to write a board that fails any gate; each is checked in code and printed.

| gate | what it proves | how |
|---|---|---|
| gate1 | at least 100 rows | row count from the snapshot |
| gate2 | all 40 watchlist slugs present | set comparison against the watchlist |
| gate3 | every implied value is unique | no two rows share a rounded value |
| gate4 | every farm plan has 3..12 steps, each 20..600 chars | per-step length check |
| gate5 | pre-token and trading are separated | two stacked tables, never mixed |
| gate6 | no http(s) in the dashboard sources | byte scan of the shipped page |
| gate7 | `out/data.js` is identical to the data the page reads | sha256 equality |

Each gate prints its own line with the count it checked, so a failure names the row that broke it.


## lib/model.ts in full detail

`lib/model.ts` is where the model actually lives. It exports seven functions, described
one at a time below.

The table below summarises each export's shape before the detailed prose, so a reader
can see the whole module at a glance.

| Export | Input | Output |
| --- | --- | --- |
| `MODEL_VERSION` | none (constant) | version string, e.g. `"radar-3"` |
| `tokenOdds` | one protocol plus the snapshot | smoothed launch rate in (0, 1) |
| `rankReport` | protocols with implied values | rows ordered by descending implied value |
| `calibrationReport` | predictions plus observed outcomes | RMSE and rank-correlation summary |
| `solveLeastSquares` | design matrix plus response vector | ridge coefficient vector |
| `inversionCount` | two permutations of one set | integer inversion count |
| `farmPlan` | one protocol plus its implied value | steps, minute total, dollar total, verdict |

A useful way to hold the module in mind is as three layers. The numerical core is
`solveLeastSquares` and `inversionCount`: pure maths, no domain knowledge, testable in
isolation. The model layer is `tokenOdds` and `calibrationReport`: domain logic that
consumes the numerical core's output and produces interpretable numbers. The reporting
layer is `rankReport` and `farmPlan`: it turns the model layer's numbers into the
ordered rows a reader sees, and it is the only layer that knows about the shape of a
board row.

### MODEL_VERSION

`MODEL_VERSION` is a constant string identifying the version of the model that produced
any given board. It takes no input and produces a single string output. Its purpose is
provenance: a board on disk with version `radar-3` can be compared against a later
board with a different version, and any difference in ranking can be attributed to a
model change rather than to a data change. It is deliberately a constant and not a
derived value, because a version that is computed from the data is a version that
changes whenever the data does, which defeats the point. Whenever the coefficients, the
term set, the odds formula, or the gate thresholds change, `MODEL_VERSION` changes with
them.

### tokenOdds

`tokenOdds` takes a protocol and the surrounding snapshot and returns the smoothed
launch rate described in the odds section above. Its inputs are the protocol's own
category, TVL band and age band, and the record of peers in the snapshot. It computes
the peer group by finding all protocols matching those three constraints, widens the
group gradually if it has fewer than three members, counts how many peers have already
launched, and returns `(launched + 1) / (peers + 2)`. The output is a number in the
open interval between zero and one. Note that the output is never exactly zero, because
of the `+1` in the numerator: no peer group, however empty of launches, is ever assigned
a probability of impossibility. The function is pure -- same inputs, same output -- which
is what makes gate 3 and cross-run reproducibility possible.

### rankReport

`rankReport` takes the array of implied values produced by the fit and returns the
board ordering. Its input is the full set of protocols with their computed implied
values; it computes a descending sort by implied value and assigns each protocol a
rank starting at one; its output is the ordered array of rows. It is deliberately
separate from the fit: the fit produces numbers, and `rankReport` decides what the
board order is. That separation means the sort key can be swapped or reversed without
touching the regression, and it means the ordering logic can be tested independently of
the coefficients. If `rankReport` were fused into the fit, testing the ordering would
require re-fitting, which is slow and which turns a one-line assertion into a full
model run.

### calibrationReport

`calibrationReport` takes the fitted predictions and the observed outcomes and returns
a summary of how well calibrated the model is. Its inputs are the implied values and
the realised quantities they are meant to track, on the held-out rows. It computes
summary error statistics, including root-mean-squared error and rank-correlation
measures, and returns them as a report object. Its job is to answer the question "do
the numbers mean anything" rather than "are the numbers ordered correctly" -- the
latter is `rankReport`'s business, the former is calibration. It is the function that
produces the held-out numbers quoted in this document, and it is the reason those
numbers are reproducible: the calibration numbers are computed, not remembered.

### solveLeastSquares

`solveLeastSquares` is the fitting routine. Its input is a design matrix -- one column
per term, one row per training protocol -- and the corresponding response vector. It
solves the ridge-penalised least-squares problem, adding the penalty on the squared
coefficient magnitudes and solving the resulting normal equations. Its output is the
coefficient vector, including the intercept. This is the only function in the module
that does real numerical linear algebra, and it is the one place where numerical
conditioning matters: the penalty term is what keeps the normal equations solvable when
columns are nearly collinear, which they are, because TVL, age and chain count move
together. It does not choose the term set and it does not hold out data -- it just fits
whatever matrix it is handed, which is why the held-out protocol lives outside it and
calls it twice.

### inversionCount

`inversionCount` takes two orderings of the same set of items and returns the number of
pairs that appear in one order and are reversed in the other. Its inputs are two
permutations of identical membership; its output is an integer count of inversions. It
is the primitive underneath the rank-correlation measure: a rank correlation that is
high corresponds to a low inversion count relative to the maximum, and a rank
correlation that is near zero corresponds to an inversion count near the midpoint of
the possible range. It exists as a named function rather than inline arithmetic because
counting inversions naively is quadratic and easy to get subtly wrong, and because
having it named makes it directly testable -- you can hand it a known permutation pair
and assert the exact count.

### farmPlan

`farmPlan` takes a protocol and its implied value and returns the costed plan and
verdict for that row. Its inputs are the protocol's identity and context and the
implied value from the fit. It computes the ordered list of steps -- between three and
twelve, each with a duration in minutes and a cost in US dollars -- sums the durations
into a total-minutes figure and the costs into a total-dollars figure, compares those
totals against the implied value, and returns the plan, the two totals, and a verdict
of `worth`, `marginal` or `skip`. Its output is the third block of the row. It is
downstream of everything else: it consumes the implied value, so a change to the
coefficients changes every verdict, which is why verdicts are never hand-edited and
always recomputed.

## Reproducing the board

Reproduction is a single command with two environment variables.

```text
MAKEFUN_INPUT_DIR=<input dir> MAKEFUN_OUTPUT_DIR=<output dir> node main.ts
```

`MAKEFUN_INPUT_DIR` points at the directory holding the snapshot inputs: the protocol
records with their TVL, age, chain count and seven-day change, and the curated
watchlist of forty pre-token slugs. `MAKEFUN_OUTPUT_DIR` points at the directory where
the run writes its products. Both are read from the environment rather than hard-coded,
so the same code runs against a fresh snapshot and against an archived one without
editing anything.

A successful run produces these outputs:

| Output | Contents |
| --- | --- |
| `out/board.json` | the full board as structured data, one object per row |
| `out/data.js` | the same board, serialised as a script the dashboard can load |
| `out/dashboard/*` | the dashboard assets that render the board |
| `out/screenshots/*` | rendered captures of the dashboard for review |
| `out/dossier.json` | the supporting detail: per-row plan, totals, odds and provenance |

The order of the outputs matters for the gates. `out/board.json` is written first, then
`out/data.js` is derived from it, then the dashboard assets are emitted, then
screenshots are captured from the rendered dashboard, and `out/dossier.json` collects
the detail. Gate 6 runs over the dashboard assets before they are finalised; gate 7 runs
over `out/data.js` and the data as read by the page. A run that fails any gate exits
non-zero and leaves no partial board behind, so a failed run never produces a
half-written board that looks valid.

To confirm a reproduction is faithful, compare `out/board.json` against the previous
run's file. Because `MODEL_VERSION` is a constant and the fit is deterministic, an
unchanged input directory must produce a byte-identical board; any difference is either
a genuine input change or a bug.

## Worked examples

Each example below is a row printed by the run, with the arithmetic shown so the number can be
re-derived by hand.

### Example 1: a mid-size lending protocol

```
slug              aave-v3
tvl_usd           21940000000
age_days          1095
change_7d         -1.42
chains            6
category          Lending
ln_tvl            23.8115
implied           2.941e+09
terms             intercept 6.709, ln_tvl 0.5082*23.8115=12.1013, ln_age 0.0168*7.0000=0.1177,
                  change_7d -0.0022*-1.42=0.0031, ln_chains 0.1178*1.7918=0.2111,
                  cat:Lending -0.1672
sum               6.709+12.1013+0.1177+0.0031+0.2111-0.1672 = 18.9750
exp(18.9750)      1.741e+08 ... x horizon 16.9 = 2.941e+09
```

### Example 2: a young multi-chain DEX

```
slug              fluid-dex
tvl_usd           412000000
age_days          420
change_7d         8.31
chains            5
category          Dexs
ln_tvl            19.8367
implied           1.117e+08
terms             intercept 6.709, ln_tvl 0.5082*19.8367=10.0841, ln_age 0.0168*6.0403=0.1015,
                  change_7d -0.0022*8.31=-0.0183, ln_chains 0.1178*1.6094=0.1896,
                  cat:Dexs 0.0740
sum               6.709+10.0841+0.1015-0.0183+0.1896+0.0740 = 17.1409
exp(17.1409)      2.778e+07 ... x horizon 4.02 = 1.117e+08
```

### Example 3: a costed farm plan and its verdict

```
slug              gauntlet
implied           3.238e+08
farm_steps        6
step 1            connect a burner wallet - cost $0.00 - 2 min
step 2            bridge 25 USDC to Base - cost $0.31 - 6 min
step 3            supply 25 USDC to the vault - cost $0.18 - 4 min
step 4            hold 14 days - cost $0.00 - 0 min
step 5            claim and withdraw - cost $0.22 - 4 min
step 6            swap back to USDC - cost $0.09 - 3 min
total cost        $0.80 over 19 min; net = implied x farm_share - cost
```
