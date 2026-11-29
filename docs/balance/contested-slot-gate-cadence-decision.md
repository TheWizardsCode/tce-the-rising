# Contested-slot gate cadence: post-split re-measurement and decision

Work item: **RISE-0MVRN4V5H0015D7M** — *Balance review: post-split cadence
(contested vs empty placement gate)*. Producer answers **Q1 = C, Q2 = A,
Q3 = A** (2026-10-28).

This document records the producer's **Q1 = C** decision — *accept the direction
now, commit the evidence last* — against committed, reproducible evidence. The
contested-vs-empty placement split (RISE-0MVPAAGM3008OJAB) **stands**, and no
compensating retune is taken in this item. The final-tree measurement is recorded
in full, including a **breach of the current accepted balance envelope by the
shipped default** that belongs to later, separately-owned changes (see
[The final-tree envelope verdict](#the-final-tree-envelope-verdict) and
[What would extend this decision](#what-would-extend-this-decision)).

Nothing in this item changes a game rule. It measures, records the decision, and
names the follow-up path.

## How it was measured

- **Harness:** `tests/the-rising/risingMatchHarness.ts` (`runHeadlessSweep`) —
  the seeded, renderer-free full-match harness that sequences the same public
  primitives as the interactive turn controller.
- **Driver:** `scripts/rising-cadence-report.ts`. The per-run `--mechanic` flag
  was **removed** with the retired clock mechanic (RISE-0MVRZKK34008WTXJ); the
  sweep measures the **build-resolved** mechanic selected by
  `VITE_RISING_PROGRESSION_MECHANIC`.
- **Samples:** the committed **250-seed** batch `rising-sweep-0` …
  `rising-sweep-249`, the shipped 66-spirit / 66-adversary roster
  (`src/data/adversaries.json`). Same seeds, same harness, same deck as every
  committed baseline below — no fresh seed range.  All pre-change sweep figures
  were measured with the **`legacy-single`** reference player — the constructive
  pre-seam opponent that never stacked contest cards (RISE-0MW3N3KUR003RUD6).
- **Measurement base commit:** `fc36b55` (clean, no `-dirty`). The commits that
  landed on `dev` immediately afterwards are display-only (attribution URL
  decoding, card-face/layout/renderer fan changes) and touch neither the rules
  nor the harness; a re-measurement reproduces the same figures.
- **Reproduce** (one build per mechanic — there is no `--mechanic` flag):

  ```bash
  # progressiveFaceOff (the shipped default)
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
    --write docs/balance/rising-sweep-250-progressiveFaceOff-final-tree

  # instantFaceOff
  VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
    npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
    --write docs/balance/rising-sweep-250-instantFaceOff-final-tree
  ```

  > `--script` is required: without it `vite-node` consumes the script path and
  > the report's "run only when executed" guard never fires.

- **Raw data (committed twins, the only reference figures):**
  - [`rising-sweep-250-progressiveFaceOff-final-tree/`](./rising-sweep-250-progressiveFaceOff-final-tree/confirmed-clock-cadence.md)
    — base `fc36b55`, `progressiveFaceOff`.
  - [`rising-sweep-250-instantFaceOff-final-tree/`](./rising-sweep-250-instantFaceOff-final-tree/confirmed-clock-cadence.md)
    — base `fc36b55`, `instantFaceOff`.

## The decision recorded (Q1 = C, Q2 = A, Q3 = A)

- **Q1 = C — accept the direction now, commit the evidence last.** The
  contested-vs-empty split stands. A legal contemporary face-off is gated by the
  coexistence rule alone; an empty slot keeps the combined non-decreasing
  death-year order. **No compensating retune is taken in this item.**
- **Q2 = A — the shipped mechanics gate the decision.** `progressiveFaceOff`
  (the default) and `instantFaceOff` were the in-scope mechanics at the time of
  this decision (`instantFaceOff` was later retired — see
  [`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md)).
  `latestDeath`
  is continuity evidence only, because the project has deleted it.
- **Q3 = A — measure once, on the final tree.** The gate epic, the
  supporting-actors cap and the `latestDeath` deletion all landed before this
  measurement, so the evidence above is the one authoritative final-tree
  baseline rather than a superseded intermediate one.

## Baseline comparison (same 250 seeds)

The committed baselines, in the order the tree evolved:

| Column | Directory | Base commit | Notes |
| --- | --- | --- | --- |
| `pf -support` | [`rising-sweep-250-progressiveFaceOff-support/`](./rising-sweep-250-progressiveFaceOff-support/confirmed-clock-cadence.md) | `54c1625-dirty` | pre-split, pre-tune (uncapped support bonus) |
| `pf -support-tuned` | [`rising-sweep-250-progressiveFaceOff-support-tuned/`](./rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md) | `59b83bb` | post-split, post-tune (+2 cap, stacking fix) |
| `pf unplayable` | [`rising-sweep-250-progressiveFaceOff-unplayable-discard/`](./rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.md) | `1dc889a-dirty` | post unplayable-discard + widened window |
| **`pf final`** | [`rising-sweep-250-progressiveFaceOff-final-tree/`](./rising-sweep-250-progressiveFaceOff-final-tree/confirmed-clock-cadence.md) | **`fc36b55`** | **this item's accepted evidence** |
| `if validation` | [`rising-sweep-250-instantFaceOff/`](./rising-sweep-250-instantFaceOff/confirmed-clock-cadence.md) | `daab826-dirty` | RISE-0MVPXOHUW0084KDL validation sweep |
| **`if final`** | [`rising-sweep-250-instantFaceOff-final-tree/`](./rising-sweep-250-instantFaceOff-final-tree/confirmed-clock-cadence.md) | **`fc36b55`** | **this item's accepted evidence** |

### `progressiveFaceOff` (the shipped default)

| Metric (250 seeds) | `-support` | `-support-tuned` | **final tree** |
| --- | --- | --- | --- |
| Player win rate (ties count as wins) | 0.500 (125 / 18 ties) | 0.516 (129 / 12 ties) | **0.348 (87 / 18 ties)** |
| Average VP: player / adversary | 7.61 / 7.65 | 8.72 / 8.04 | **9.64 / 8.94** |
| Average VP spread | 0.04 | 0.68 | **0.70** |
| Average player turns per match | 35.86 | 42.09 | **67.97** |
| Average immediate face-offs per match | 8.236 | 9.332 | **11.976** |
| Average timeline shifts per match | 1.032 | 1.072 | **1.156** |
| Ends on the `last-slot` rule | 249 (99.6%) | 243 (97.2%) | **217 (86.8%)** |
| Ends by deck exhaustion | 1 (0.4%) | 7 (2.8%) | **33 (13.2%)** |
| Discards per match: player / adversary | 2.31 / 2.77 | 3.76 / 3.62 | **9.04 / 8.71** |
| Face-off tie rate | — | — | **25.4% (762/2994)** |
| `stuck` / `masked-stall` / illegal transitions / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | **0 / 0 / 0 / 0** |

### `instantFaceOff`

| Metric (250 seeds) | validation (`daab826`) | **final tree (`fc36b55`)** |
| --- | --- | --- |
| Player win rate (ties count as wins) | 0.684 (171 / 17 ties) | **0.580 (145 / 22 ties)** |
| Average VP: player / adversary | 12.31 / 8.48 | **10.26 / 9.92** |
| Average VP spread | 3.83 | **0.34** |
| Average player turns per match | 60.43 | **69.50** |
| Average immediate face-offs per match | 11.844 | **13.98** |
| Average timeline shifts per match | 2.284 | **2.684** |
| Ends on the `last-slot` rule / deck exhaustion | 250 / 0 | **250 / 0** |
| Discards per match: player / adversary | 5.50 / 9.47 | **10.34 / 11.12** |
| Face-off tie rate | — | **29.4% (1027/3495)** |
| Deliberate adversary sacrifices (seeds) | 1127 (227) | **1365 (229)** |
| Winners replayed from the deck bottom (seeds) | 0 (0) | **28 (3)** |
| `stuck` / `masked-stall` / illegal transitions / `turn-cap` | 0 / 0 / 0 / 0 | **0 / 0 / 0 / 0** |

## Drift attribution — what moved the figures, and what did not

The comparison above spans several changes. Separating them is the point of the
review, so the figures are attributed by step, not lumped together:

1. **The contested-vs-empty split (this decision's subject).** The split's own
   measured contribution is the `-support` → `-support-tuned` step: player win
   rate **0.500 → 0.516** (+1.6 pp), average VP **7.61 / 7.65 → 8.72 / 8.04**
   (+14.6% / +5.1%), average player turns **35.86 → 42.09** (+16.0%), and
   discards **2.31 / 2.77 → 3.76 / 3.62** (+62.5% / +30.6%). That is the
   "longer, more contested, more discard-heavy" direction the gate epic's
   historical review predicted (RISE-0MVPAAGM3008OJAB,
   [`rising-sweep-1000-contested-slot-gate/cadence-review.md`](./rising-sweep-1000-contested-slot-gate/cadence-review.md)).
   **Caveat:** that step also carries the supporting-actors **tune** (+3 → +2
   cap and the adversary stacking fix, RISE-0MVR5OPTK006V05H /
   RISE-0MVUWCAMF006KGWH), so it is the split *plus* the tune, not the split
   alone. No clean pre-split/post-split pair on an identical support tree is
   committed, so the split cannot be isolated more tightly from committed
   evidence; the direction, not a precise split-only magnitude, is what the
   accept rests on.
2. **Coexistence and shared-timeline drift (pre-existing, not this change).**
   Recorded in
   [`rising-sweep-1000/shared-timeline-drift.md`](./rising-sweep-1000/shared-timeline-drift.md)
   and in the [balance README](./README.md). It predates the split and is not
   re-opened here.
3. **Supporting-actors drift (pre-existing, not this change).** Recorded in
   [`support-bonus-retune-decision.md`](./support-bonus-retune-decision.md) and
   the README. The `+2` cap and stacking fix are its accepted outcome.
4. **Later, separately-owned changes (not this change).** After `-support-tuned`
   the tree took the neutral-tie rule and slot-0 weight, the strength pass, the
   **unplayable-discard policy** (RISE-0MVWIE76A007SC4K) and the **widened adult
   window** (RISE-0MVXW2HRT000GO5E, coexistence `[birth + 20, death]`, no
   70-year cap). The `-unplayable-discard` column (base `1dc889a-dirty`)
   reproduces the final tree **exactly** (0.348 / 9.64-8.94 / 67.97 turns /
   9.04-8.71 discards), so the final-tree movement from `-support-tuned` is
   owned by those items, not by the split. The widened-window item's own note
   (RISE-0MVXW2HRT000GO5E → this review) measured 0.380 → 0.348 on the
   `progressiveFaceOff` batch; the unplayable-discard decision measured
   0.516 → 0.380 earlier.

**Conclusion of the attribution:** the split is a *deliberate, accepted
direction* — more legal face-offs, longer matches, more discards, a slightly
higher player win rate. It is **not** the cause of the shipped default's
final-tree win rate. The final-tree fall to 0.348 belongs to the unplayable-
discard policy and the widened adult window.

## The final-tree envelope verdict

Two envelopes are in play, and the verdict is the same for each in-scope
mechanic under both:

| Envelope | `progressiveFaceOff` (0.348 / spread 0.70) | `instantFaceOff` (0.580 / spread 0.34) |
| --- | --- | --- |
| Q1 = C era: win rate **0.40–0.60**, \|VP spread\| **≤ 1** (RISE-0MVR5OPTK006V05H, 2026-10-27) | **OUTSIDE** — 0.348 is below the 0.40 floor; spread inside | **INSIDE** — 0.580; spread inside |
| Current accepted: win-rate floor **0.38**, VP-spread ceiling **1.9** (producer ruling A, RISE-0MVZEOVQG0075XSU, 2026-11-02) | **OUTSIDE** — 0.348 is **3.2 pp below the 0.38 floor**; spread inside | **INSIDE** — 0.580 is above the floor; spread inside |

- **`instantFaceOff` is inside the accepted envelope on both bounds.** Its win
  rate fell 0.684 → 0.580 and its VP spread collapsed 3.83 → 0.34, which is the
  disposal mechanic being brought back into line by the same later changes. (It
  is above the *recommended test band* `0.30 ≤ win rate ≤ 0.48` that ruling A
  proposes to pin, but that band is a recommended headroom band, not the
  accepted envelope.)
- **`progressiveFaceOff` — the shipped default — is outside the accepted
  envelope.** 0.348 is below the ruling-A floor 0.38, and that ruling explicitly
  says the floor "leaves almost no headroom below it, so any further win-rate
  slip fails the envelope". The final tree is exactly such a slip.

**This is the producer-facing finding of the review.** It does **not** overturn
Q1 = C: the split stands and is not the cause. It does mean the *shipped
default* is outside the envelope the producer last accepted, because two
separately-owned changes (the unplayable-discard policy and the widened adult
window) moved it after Q1 = C was answered. Per the [extension
path](#what-would-extend-this-decision), this is carried to the producer as a
residual rather than silently re-baselined or silently accepted.

## The pacing verdict

The envelope has no match-length or discard bound, so pacing is recorded
explicitly rather than waved through by the win-rate check:

- **`progressiveFaceOff` — materially longer and discard-heavy.** Versus the
  post-tune baseline, average player turns rose **42.09 → 67.97** (+61.5%) and
  discards per match rose **3.76 / 3.62 → 9.04 / 8.71** (+140% / +141%); the
  deck-exhaustion end share rose **2.8% → 13.2%**. Versus the pre-split
  baseline the rise is **35.86 → 67.97** (+89.5%). This is a *feel* change, and
  the verdict is: **accepted as the deliberate consequence of more legal
  face-offs, but flagged as the largest pacing movement in the review.**
- **`instantFaceOff` — longer, but the end mix is unchanged.** Average player
  turns rose **60.43 → 69.50** (+15.0%) and discards per match rose
  **5.50 / 9.47 → 10.34 / 11.12** (+88% / +17.5%), while every match still ends
  on the `last-slot` rule (250/250). The deck-bottom recycling is now
  observable (28 replayed winners across 3 seeds), so the disposal mechanic is
  no longer "invisibly recycled" on the shipped roster.

**Proposed bounds (a proposal, not a pass/fail threshold).** To stop a future
pacing drift going unrecorded, this review proposes the producer consider adding
to the standing envelope: average player turns **≤ 90** on the 250-seed batch
(final tree: 67.97 / 69.50) and discards per side per match **≤ 14** (final
tree: 9.04-8.71 / 10.34-11.12), using the same headroom convention as the
pinned cadence bands. **They are not pinned here** — pinning them is a test
change and a producer decision, and inventing thresholds silently is exactly
what the envelope-under-specification risk warns against.

## Escape hatches stay clean

Both final-tree sweeps record **zero** `stuck`, **zero** `masked-stall`, **zero**
illegal transitions and **zero** `turn-cap` ends. The discard escape fires on
235/250 seeds (`progressiveFaceOff`) and 249/250 (`instantFaceOff`), and every
match ends on a rule-driven end. The split makes contested placements strictly
more available without stranding either side.

## Reference sweeps and the `latestDeath` continuity evidence

- **The accepted reference sweeps are the `-final-tree` twins above.** The
  pre-split (`-support`) and post-tune (`-support-tuned`) directories remain
  attribution history, not comparison points.
- **`latestDeath` is continuity evidence only, never an acceptance gate.** The
  mechanic was deleted (RISE-0MVPY83CA00335W3), so it cannot be re-measured on
  the final tree. The retained historical report is
  [`rising-sweep-1000/`](./rising-sweep-1000/confirmed-clock-cadence.md)
  (annotated "recorded under the removed mechanic; retained as removal
  evidence"); the 250-seed clock twin is
  [`rising-sweep-250-clock/`](./rising-sweep-250-clock/confirmed-clock-cadence.md)
  (formerly `-latestDeath/`). Both are cited for continuity and neither gates
  this decision.

## The standing rule: the gate is never re-tightened

A contested slot stays gated by the **coexistence (adult-window) rule alone**. A
legal contemporary face-off is never refused to move these numbers, and the
shared gate helper (`evaluatePlacementGate`) and `findOrderingViolations` are
never changed to restore an earlier cadence. If a future retune is wanted, it
touches only the non-gate knobs below. The gate pin is asserted by
`tests/the-rising/TheRisingPlacementGate.test.ts`.

## What would extend this decision

If a later producer decision converts the accept into a **retune**, this
document is **extended, not replaced**, with:

1. the named **non-gate** knobs — adversary placement weights
   (`DATE_FIT_WEIGHT` 1, `ORDER_VIOLATION_PENALTY` 2, `BLOCK_FACEOFF_WEIGHT` 2,
   `BLOCK_SWEEP_WEIGHT` 4 in `src/TheRisingAdversary.ts`), the supporting-actors
   bonus magnitude (RISE-0MVR5OPTK006V05H), and VP-per-strength / hand cap / deck
   size (Game Balance Pass, RISE-0MVP9ZBRV0054KC4);
2. the **same-seed** measurement of the retune on the committed
   `rising-sweep-0` … `rising-sweep-249` batch; and
3. the **new baseline report** it produces, as a committed `.md` + `.json` twin.

No knob in that list is a placement gate, so a retune can never re-tighten the
split.

## Traceability

- **RISE-0MVRN4V5H0015D7M** — this balance review (decision record).
- **RISE-0MVPAAGM3008OJAB** — the contested-vs-empty gate split that caused the
  direction; its historical review is
  [`rising-sweep-1000-contested-slot-gate/cadence-review.md`](./rising-sweep-1000-contested-slot-gate/cadence-review.md).
- **RISE-0MVR5OPTK006V05H** — the supporting-actors retune and the Q1 = C era
  envelope.
- **RISE-0MVPY83CA00335W3** — the `latestDeath` deletion (continuity evidence
  only).
- **RISE-0MVPXOHUW0084KDL** — the `instantFaceOff` validation sweep compared
  against here.
- **RISE-0MVWIE76A007SC4K** — the unplayable-discard policy that moved the
  final-tree win rate.
- **RISE-0MVXW2HRT000GO5E** — the widened adult window that moved it further.
- **RISE-0MVZEOVQG0075XSU** — producer ruling A, the current accepted envelope
  (floor 0.38, VP-spread ceiling 1.9).
- **RISE-0MVP9ZBRV0054KC4** — the Game Balance Pass (deck-strength scope).
