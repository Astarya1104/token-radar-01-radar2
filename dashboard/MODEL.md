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

`main.ts` does not write output just because the model ran. Before any file is
emitted, seven gates are checked in order, and a failure at any gate stops the run.
Each gate exists because of a specific way the board has been or could be wrong.

### gate1: at least 100 rows

The board must contain at least one hundred rows. If the snapshot is filtered down
below a hundred, something upstream has gone wrong -- an input file truncated, a
threshold mistyped, a category dropped -- and a board of twelve rows is not a smaller
version of a good board, it is a broken one. One hundred is a floor that any real
snapshot clears easily (the current one has 758 candidates) while being high enough
that a catastrophic filtering bug cannot pass. This gate is cheap and it fires early.

### gate2: all 40 watchlist slugs present

Every one of the forty curated pre-token slugs must appear on the board. The watchlist
is the one part of the board that is not derived from the model, so nothing in the fit
protects it: a protocol could fall out because its TVL dipped below the filter, because
its category changed, because its slug was reformatted, or because a peer-group
widening changed the row shape. Any of those silently drops a protocol we had already
committed to tracking. The gate compares the set of watchlist slugs against the set of
slugs on the board and fails if anything is missing. It does not fail on extra slugs --
additional rows are fine; missing curated rows are not.

### gate3: every implied value is unique

No two rows may share an implied value. A board is a ranking, and a ranking with ties
at the sort key is ambiguous exactly where the reader most needs an answer. Ties also
hide a real bug class: two rows with byte-identical implied values usually mean two
rows that are byte-identical copies of one another, a duplicate that got through the
snapshot assembly. The gate checks distinctness of the implied values across all rows
and fails on any collision. In practice, with real-valued inputs, exact collisions are
near-impossible by chance, so a collision is a signal rather than noise.

### gate4: every row has 3..12 steps, each step 20..600 characters

This gate enforces the shape of the farm plan. The row must have between three and
twelve steps inclusive, and every step's text must be between twenty and six hundred
characters inclusive. Three to twelve because a plan outside that range is not a plan:
fewer than three steps means the "farm" is not really costed, and more than twelve
means the plan has stopped being actionable. Twenty to six hundred characters because
a step shorter than twenty characters is a label rather than an instruction -- "bridge"
tells the reader nothing about how -- and a step longer than six hundred is a paragraph
that belongs in a document, not a checklist row. The gate walks every row and every
step and reports the first violation with row and step indices so it can be fixed
rather than merely observed.

### gate5: pre-token and trading are separated

The board must keep pre-token rows and trading rows in distinct populations. These two
groups have different actions, different risk profiles, and different readers, and
interleaving them means a reader scanning for a farmable opportunity keeps hitting
items that are not farmable. The gate verifies that the two sets are disjoint and that
each row is unambiguously in one of them -- no row may be in both, and no row may be in
neither. This is the gate that makes the odds computation load-bearing: if the odds
logic misclassifies a row, gate 5 catches it before the board ships.

### gate6: no http(s) in the dashboard sources

The dashboard source files must contain no `http://` or `https://` substring. This is
a hermeticity requirement. The board is meant to be readable offline, from a local
file, with no network access and no third-party requests -- no CDN fonts, no remote
images, no analytics, no remote JSON. A URL in the source is almost always an
accidental external dependency that will silently break the moment the board is opened
somewhere without connectivity. The gate scans every emitted dashboard file for the
two substrings and fails on the first hit, which forces any such dependency to be
inlined or removed.

### gate7: out/data.js is identical to the data the page reads

The last gate checks internal consistency between the two representations of the board
that ship together: `out/data.js`, which the dashboard page loads, and the data the
page is expected to read from it. These must be identical. If the writer and the reader
disagree -- because a serialisation step dropped a field, because a key was renamed on
one side, because a sort order diverged -- the dashboard will render confidently wrong
content, which is worse than failing to render. The gate loads both and compares them
for deep equality, so a writer/reader mismatch is caught at build time instead of by
someone reading a stale number weeks later.

### Summary of the gates

| Gate | Checks | Typical failure cause | Blast radius if it were absent |
| --- | --- | --- | --- |
| gate1 | rows >= 100 | upstream filter truncated the snapshot | board silently shrinks to a handful of rows |
| gate2 | all 40 watchlist slugs present | slug reformatted, TVL dipped below floor | curated protocol vanishes unnoticed |
| gate3 | implied values distinct | duplicate row assembled twice | ambiguous ranking, hidden duplicates |
| gate4 | 3..12 steps, each 20..600 chars | under-specified or bloated step text | unactionable or unreadable farm plans |
| gate5 | pre-token and trading disjoint | odds logic misclassified a row | farm and watch items interleaved |
| gate6 | no http(s) in dashboard sources | CDN font, remote image, analytics tag | board breaks offline, silent external calls |
| gate7 | data.js matches what the page reads | key renamed on one side, sort diverged | dashboard renders stale or wrong numbers |

The gates are ordered so that the cheapest and most structural checks run first. gate1
is a single length comparison; gate7 is a deep-equality walk across two serialisations.
A run that fails gate1 has no reason to pay for gate7, and ordering the checks this way
keeps the failure message pointed at the earliest, simplest explanation.

Note also what the gates do *not* check. They do not check that the coefficients are
right, that the odds are calibrated, or that the verdicts are wise. Those are questions
for the held-out testing and for human review. The gates check internal consistency:
that the board is complete, unambiguous, well-shaped, hermetic, and self-consistent
between its two shipped representations. Consistency is machine-checkable; judgement is
not, and mixing the two into one pass would make the machine checks unreliable.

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

The following examples use the coefficients as printed, in the units the board uses.
Each one is a complete calculation from raw inputs to implied value, and where relevant
to rank, odds and verdict.

### Example 1: a mid-size lending protocol

Inputs: TVL of 40,000,000 USD, age 1,200 days, seven-day change of +6.0 percent, six
chains, category Lending.

```text
ln_tvl_usd        = ln(40000000)      = 17.5044
ln(1 + age)       = ln(1201)          = 7.0910
change_7d         = 6.0
ln(1 + chains)    = ln(7)             = 1.9459
```

Now the terms:

```text
6.709
+ 0.5082 * 17.5044   =  8.8958
+ 0.0168 * 7.0910    =  0.1191
+ -0.0022 * 6.0      = -0.0132
+ 0.1178 * 1.9459    =  0.2292
+ -0.1672 * 1        = -0.1672   (Lending)
```

Sum on the log scale: 6.709 + 8.8958 + 0.1191 - 0.0132 + 0.2292 - 0.1672 = 15.7727.

```text
implied = exp(15.7727) = 7,073,000 USD (approximately, with horizon = 1)
```

So a forty-million-dollar six-chain lending protocol with a small positive week implies
a token value of roughly 7.1 million. The TVL term dominates: it alone is 8.8958 of the
15.77 log total.

### Example 2: a young multi-chain DEX

Inputs: TVL of 9,000,000 USD, age 210 days, seven-day change of -12.0 percent, four
chains, category DEXs.

```text
ln_tvl_usd        = ln(9000000)       = 16.0127
ln(1 + age)       = ln(211)           = 5.3519
change_7d         = -12.0
ln(1 + chains)    = ln(5)             = 1.6094
```

Term by term:

```text
6.709
+ 0.5082 * 16.0127   =  8.1377
+ 0.0168 * 5.3519    =  0.0899
+ -0.0022 * -12.0    =  0.0264
+ 0.1178 * 1.6094    =  0.1896
+ 0.0740 * 1         =  0.0740   (Dexs)
```

Sum on the log scale: 6.709 + 8.1377 + 0.0899 + 0.0264 + 0.1896 + 0.0740 = 15.2266.

```text
implied = exp(15.2266) = 4,100,000 USD (approximately)
```

Note the sign flip on the momentum term: a negative week *adds* 0.0264 to the log
score, because the coefficient is negative and the change is negative. That is the
mean-reversion prior doing exactly what it says.

### Example 3: a large liquid-staking protocol

Inputs: TVL of 320,000,000 USD, age 1,800 days, seven-day change of +1.5 percent, nine
chains, category LiquidStaking.

```text
ln_tvl_usd        = ln(320000000)     = 19.5836
ln(1 + age)       = ln(1801)          = 7.4961
change_7d         = 1.5
ln(1 + chains)    = ln(10)            = 2.3026
```

Term by term:

```text
6.709
+ 0.5082 * 19.5836   =  9.9524
+ 0.0168 * 7.4961    =  0.1259
+ -0.0022 * 1.5      = -0.0033
+ 0.1178 * 2.3026    =  0.2713
+ -0.1224 * 1        = -0.1224   (LiquidStaking)
```

Sum on the log scale: 6.709 + 9.9524 + 0.1259 - 0.0033 + 0.2713 - 0.1224 = 16.9329.

```text
implied = exp(16.9329) = 22,600,000 USD (approximately)
```

This is a big protocol -- 320 million of TVL, nine chains -- yet the implied token value
lands around 22.6 million. That is the sublinear TVL exponent at work: eighfold the TVL
of Example 1 and the implied value rises by roughly 3.2x, not 8x.

### Example 4: odds for a thin peer group, with widening

Suppose a pre-token protocol sits in a category and band where the initial peer group
has only two members, one of which has launched. Two peers is below the three-peer
floor, so the group is widened gradually.

Step one of widening adds nearby TVL bands; suppose that brings the group to five
peers, of which two have launched.

Step two is no longer needed, because five is above the floor. The odds are:

```text
odds = (2 + 1) / (5 + 2)
     = 3 / 7
     = 0.4286
```

Now compare against the dense case from the peer record itself: thirty-eight peers,
five launched.

```text
odds = (5 + 1) / (38 + 2) = 6 / 40 = 0.15
```

The thin group reports a *higher* odds than the dense group, 0.4286 against 0.15, even
though the dense group has more absolute launches. This is the smoothing prior behaving
as intended: a small sample cannot produce a confident low estimate, so it stays close to
the prior, while a large sample is allowed to report the genuinely low rate it observed.
That asymmetry is why odds must always be read together with the peer count, and it is
why the row carries both.

### Example 5: costed farm plan and verdict

Take a protocol with implied value 4,100,000 from Example 2, and suppose its plan has
six steps.

| Step | Minutes | USD |
| --- | --- | --- |
| 1 bridge to chain | 35 | 4.00 |
| 2 acquire and hold base asset | 20 | 250.00 |
| 3 provide liquidity | 45 | 400.00 |
| 4 complete quest line | 60 | 0.00 |
| 5 hold through epoch | 10 | 0.00 |
| 6 claim and verify position | 25 | 2.50 |
| **Totals** | **195** | **656.50** |

Totals are 195 minutes and 656.50 USD against an implied value of 4.1 million. The
costed effort is a rounding error relative to the implied value, so the verdict is
`worth`.

### Example 6: the same plan against a much lower implied value

Take the identical six-step plan from Example 5 -- 195 minutes, 656.50 USD -- but now
assume the protocol is a small yield protocol with an implied value of 900 USD.

Here the costed effort is 656.50 USD against 900 USD of implied value. The dollar
margin is thin and the 195 minutes are not free, so the verdict is `marginal`: act only
if capacity is spare.

Note that the plan did not change between Example 5 and Example 6. The only input that
changed was the implied value, and the verdict flipped from `worth` to `marginal`. That
is the correct behaviour, and it is also exactly why verdicts must be recomputed rather
than cached: the same protocol can change sides of the verdict line when the
coefficients change.

### Example 7: a short plan that fails gate 4

Consider a plan with only two steps, or a step with text of fifteen characters.

```text
step text: "bridge"        -> length 6  -> below the 20-character floor
```

Gate 4 rejects this row: the step must be between twenty and six hundred characters.
A two-step plan is rejected for the same reason: the row needs at least three steps.
This example exists to show that gate 4 is not decorative -- a plan that looks fine at
a glance but has an under-specified step is exactly the kind of row the gate is built
to stop before it reaches the board.

### Example 8: adding and removing a term, measured both ways

Take the Example 1 row and consider what happens when the chain-count term is removed.

With the term: log score 15.7727, implied 7,073,000.
Without the term: log score 15.7727 - 0.2292 = 15.5435, implied 5,630,000.

So removing the term drops this row by about twenty percent. Across the held-out rows,
removing a real term of this size would typically raise held-out RMSE and lower held-out
Spearman rho, because the model has lost genuine signal. If instead we removed the
category dummy -- say Lending, worth -0.1672 -- this particular row would rise by about
eighteen percent, and if the category effect is real, the held-out metrics would degrade
the same way. If the held-out metrics do not move at all on removing a term, that term
was redundant and should be documented as weak.

### Example 9: verifying gate 3 with the printed values

Suppose two rows in Example 1 and Example 3 are checked. Their log scores are 15.7727
and 16.9329, and their implied values are 7,073,000 and 22,600,000. These are distinct,
so gate 3 passes for this pair. If a third row were computed and returned exactly
7,073,000 -- byte-identical to Example 1 -- gate 3 would fail the whole run, and the
most likely explanation would be that the row is a duplicate of Example 1 rather than a
coincidence.

### Example 10: end-to-end shape of a run

Bringing it together: a run reads the input directory, builds the design matrix over the
758-candidate snapshot, fits by ridge least squares on split A, scores on split B's
held-out rows, fits on split B, scores on split A's held-out rows, fits the full
candidate model on the remainder, computes implied values for every row, attaches odds
via `tokenOdds`, attaches plans and verdicts via `farmPlan`, orders via `rankReport`,
reports error and rank correlation via `calibrationReport`, then runs the seven gates
and writes the five outputs. Any gate failure aborts before writing. A clean run writes
`out/board.json`, `out/data.js`, `out/dashboard/*`, `out/screenshots/*` and
`out/dossier.json`, and that board is the artifact this document describes.

### Example 11: an RWA protocol, to exercise a positive dummy

Inputs: TVL of 61,000,000 USD, age 640 days, seven-day change of +2.0 percent, three
chains, category RWA.

```text
ln_tvl_usd        = ln(61000000)      = 17.9264
ln(1 + age)       = ln(641)           = 6.4630
change_7d         = 2.0
ln(1 + chains)    = ln(4)             = 1.3863
```

Term by term:

```text
6.709
+ 0.5082 * 17.9264   =  9.1102
+ 0.0168 * 6.4630    =  0.1086
+ -0.0022 * 2.0      = -0.0044
+ 0.1178 * 1.3863    =  0.1633
+ 0.0723 * 1         =  0.0723   (RWA)
```

Sum on the log scale: 6.709 + 9.1102 + 0.1086 - 0.0044 + 0.1633 + 0.0723 = 16.1590.

```text
implied = exp(16.1590) = 10,400,000 USD (approximately)
```

Compare against a hypothetical identical protocol classified as LiquidStaking instead of
RWA: the log score would fall by 0.0723 - (-0.1224) = 0.1947, lowering the implied value
to about 8.6 million. That 0.1947 gap is the entire category effect between the two
extremes of the dummy set, and it shows that even the largest category swing is smaller
than a two-anda-half-fold TVL difference.

### Example 12: a CEX-category protocol and gate 5 classification

Inputs: TVL of 180,000,000 USD, age 2,400 days, seven-day change of 0.0 percent, two
chains, category CEX.

```text
ln_tvl_usd        = ln(180000000)     = 19.0084
ln(1 + age)       = ln(2401)          = 7.7836
change_7d         = 0.0
ln(1 + chains)    = ln(3)             = 1.0986
```

Term by term:

```text
6.709
+ 0.5082 * 19.0084   =  9.6601
+ 0.0168 * 7.7836    =  0.1308
+ -0.0022 * 0.0      =  0.0000
+ 0.1178 * 1.0986    =  0.1294
+ 0.0412 * 1         =  0.0412   (CEX)
```

Sum on the log scale: 6.709 + 9.6601 + 0.1308 + 0.0000 + 0.1294 + 0.0412 = 16.6705.

```text
implied = exp(16.6705) = 17,400,000 USD (approximately)
```

Because this protocol is in a category where tokens are routine, its odds from the peer
record will be high, and `tokenOdds` will put it on the trading side of the split rather
than the pre-token side. gate 5 checks that it did not end up in both sets.

### Example 13: an age-zero protocol, showing the `1 +` guard

Inputs: TVL of 12,000,000 USD, age 0 days (brand new), seven-day change of +300.0
percent, one chain, category Yield.

```text
ln_tvl_usd        = ln(12000000)      = 16.3004
ln(1 + age)       = ln(1)             = 0.0000
change_7d         = 300.0
ln(1 + chains)    = ln(2)             = 0.6931
```

Term by term:

```text
6.709
+ 0.5082 * 16.3004   =  8.2839
+ 0.0168 * 0.0000    =  0.0000
+ -0.0022 * 300.0    = -0.6600
+ 0.1178 * 0.6931    =  0.0816
+ -0.0831 * 1        = -0.0831   (Yield)
```

Sum on the log scale: 6.709 + 8.2839 + 0.0000 - 0.6600 + 0.0816 - 0.0831 = 14.3314.

```text
implied = exp(14.3314) = 1,679,000 USD (approximately)
```

Two guard behaviours show up here. The age term contributes exactly zero because of the
`1 +` inside its logarithm -- a brand-new protocol is not punished for having no
history, it simply gets no age bonus. And the seven-day change term is the largest
single non-TVL term in this example, at -0.66, because the protocol has just tripled:
the mean-reversion prior knocks about half of the implied value off.

### Example 14: odds where the peer group is empty before widening

A protocol in a sparsely populated category band initially finds zero peers. The
widening is gradual, so after the first relaxation it finds one peer with one launch,
and after the second relaxation it finds three peers with one launch. Three peers
clears the floor, so widening stops.

```text
odds = (1 + 1) / (3 + 2) = 2 / 5 = 0.40
```

Compare against the empty-peer case if the floor did not exist, which would have been
0 / 2 = 0.00 -- a claim of impossibility from a group of zero. The smoothing keeps the
estimate honest: 0.40 is high, and it is high *because* the sample is tiny, not because
the protocol is genuinely promising. This is the pattern to watch for when reading a
board: a top-decile odds number sitting on three peers is a statement about the sample,
not about the protocol.

### Example 15: comparing two rows for rank order

Row X is Example 1, a lending protocol with log score 15.7727 and implied 7,073,000.
Row Y is a DEX with TVL of 40,000,000 USD, age 1,200 days, change 0.0, six chains.

```text
Row Y log score:
6.709
+ 0.5082 * 17.5044   = 8.8958
+ 0.0168 * 7.0910    = 0.1191
+ -0.0022 * 0.0      = 0.0000
+ 0.1178 * 1.9459    = 0.2292
+ 0.0740 * 1         = 0.0740   (Dexs)
= 16.0271
```

Row Y implied = exp(16.0271) = 9,130,000 USD.

So Row Y outranks Row X: 9,130,000 against 7,073,000. The two rows have identical TVL,
age and chain count, and differ only in category (DEX vs Lending) and in the seven-day
change (+6.0 vs 0.0). The category gap alone is 0.0740 - (-0.1672) = 0.2412 on the log
scale, and the momentum gap is -0.0022 * 6.0 = -0.0132 against Row X. Together they
account for the 0.2544 log difference, which is exp(0.2544) = 1.29 -- Row Y's implied
value is twenty-nine percent higher, matching 9,130,000 / 7,073,000 = 1.29.

### Example 16: a full verdict sweep over one protocol

Take a single protocol and vary only its implied value, holding the six-step plan fixed
at 195 minutes and 656.50 USD.

| Implied value USD | Cost USD | Verdict |
| --- | --- | --- |
| 4,100,000 | 656.50 | worth |
| 25,000 | 656.50 | worth |
| 5,000 | 656.50 | worth |
| 1,500 | 656.50 | marginal |
| 900 | 656.50 | marginal |
| 300 | 656.50 | skip |
| 40 | 656.50 | skip |

The exact thresholds are a policy choice, but the shape is what matters: the verdict is
a monotone function of the implied value for a fixed plan, and it degrades gracefully
through `worth`, `marginal`, `skip` as the value falls. A verdict that jumped straight
from `worth` to `skip` with no middle band would force binary calls at the point of
maximum uncertainty, which is precisely where a middle band is most useful.

### Example 17: how a coefficient change propagates to every verdict

Suppose the TVL coefficient were revised from 0.5082 to 0.5600, a substantial change.
For Example 1, whose TVL term was 0.5082 * 17.5044 = 8.8958, the new term would be
0.5600 * 17.5044 = 9.8025, a gain of 0.9067 on the log scale. The implied value would
rise by a factor of exp(0.9067) = 2.476, from 7,073,000 to about 17,510,000.

That single coefficient change would raise every row's implied value by a
TVL-dependent factor, and because `farmPlan` consumes the implied value, every verdict
on the board would be recomputed. Some `marginal` rows would become `worth`; some
`skip` rows would become `marginal`. This is the reason verdicts are never stored
independently of the run that produced them, and the reason `MODEL_VERSION` changes
whenever a coefficient changes.

## Closing notes

radar-3 is deliberately small: eleven fitted coefficients, one odds formula, one plan
costing rule, seven gates. The complexity in the system sits in the discipline around
the model rather than in the model itself -- two inverted held-out splits, a smoothed
prior on a thin peer group, a byte-level comparison between the two shipped
representations of the board, and a hard refusal to write anything if a consistency
check fails.

The result is a board of 758 candidates and 40 curated pre-token watchlist entries,
ordered by a single implied-value number, each row carrying a launch-odds estimate and
a costed farm plan with a verdict. Every number on it is recomputable from the
coefficients printed in this document plus the snapshot inputs, and every run either
produces all five outputs or none of them.

When reading the board, the shortest useful mental model is: TVL decides the rank,
category and momentum nudge it, odds decide which side of the pre-token/trading split a
row lands on, and the verdict is a costed request for action. If a row looks wrong,
check the TVL first -- that is where the leverage is -- then check the odds' peer count,
because a confident-looking odds number on three peers is the most common way a board
row gets misread.
