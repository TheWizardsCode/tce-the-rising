# Unplayable-discard policy: cadence re-baseline and recorded decision

Work item: **RISE-0MVWIE76A007SC4K** — *Cadence re-baseline record and policy
docs* (parent **RISE-0MVTTTS5L0089FBM**, *Adversary AI discards cards it can never
play*). Producer answer **Q3 = b**: re-measure the cadence and re-baseline it
**with the decision recorded**.

Evidence: the committed 250-seed `progressiveFaceOff` sweep twin
[`rising-sweep-250-progressiveFaceOff-unplayable-discard/`](./rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.md),
its machine-readable JSON twin, and the pre-trigger baseline twin committed
beside it (`pre-trigger-baseline-6247cbd.json`).

This document changes **no rule**. The policy change it measures was delivered
by the sibling slices named under [Traceability](#traceability); a policy
correction arising from this record belongs to a new work item (see
[The decision](#the-decision-accept-and-re-baseline-the-cadence-record-the-envelope-breach)).

## What changed, in one paragraph

The adversary's discard policy previously gave up the **lowest-strength** card
and only in the stuck branch (no gate-legal play anywhere *and* no draw legal).
It now gives up an **unplayable** card — one with no gate-legal play in the
current state and none after a single legal own placement plus its immediate
face-off resolution — and it takes that discard in a **wider** branch: while a
draw is illegal, when the hand holds an unplayable card and the chooser's best
legal play is a **losing contest** (the one play that concedes VP). The
superseded lowest-strength rule survives as the deterministic **tie-break**
among equally unplayable (or equally playable) cards. The win-first rung, the
`instantFaceOff` sacrifice rung and "draw while a draw is legal" are unchanged,
and the human player's discard policy is untouched.

## The measurement

Same committed batch, same harness, same report script, shipped
`progressiveFaceOff`, 250 seeds:

- **Accepted reference** — the committed tuned twin
  [`rising-sweep-250-progressiveFaceOff-support-tuned/`](./rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md)
  at base commit `59b83bb`, the batch the epic's brief quotes (win rate 0.516,
  VP spread 0.68, ~3.8 / ~3.6 discards).
- **Pre-trigger baseline** — the same batch measured at `6247cbd`, the commit
  immediately before the trigger slice
  (`pre-trigger-baseline-6247cbd.json`). This is the like-for-like *before*:
  the classifier and the discard choice had already landed, so only the widened
  trigger differs from the *after* column.
- **After** — the same batch measured at `a6dc832`, the finished policy, in the
  committed twin.

The accepted-reference column is context, not attribution: a great deal landed
between `59b83bb` and `6247cbd` (the neutral-tie rule and its slot-0 weight,
the strength balance pass and the two classifier/choice slices), and those items
own their own movement. Only the last two columns are a single-change
comparison.

| Metric (250 seeds, `progressiveFaceOff`) | Accepted reference (`59b83bb`) | Pre-trigger (`6247cbd`) | **After (`a6dc832`)** |
| --- | --- | --- | --- |
| Ends on the `last-slot` rule | 243 (97.2%) | 247 (98.8%) | **218 (87.2%)** |
| Ends by deck exhaustion | 7 (2.8%) | 3 (1.2%) | **32 (12.8%)** |
| `clock-1916` / masked stall / illegal transition / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 / 0 | **0 / 0 / 0 / 0 / 0** |
| Player win rate (ties count as wins) | 0.516 (129 / 12 ties) | 0.464 (116 / 16 ties) | **0.380 (95 / 22 ties)** |
| Average VP: player / adversary | 8.72 / 8.04 (spread 0.68) | 5.08 / 7.41 (spread 2.33) | **9.82 / 7.95 (spread 1.87)** |
| Discards per match: player / adversary | 3.76 / 3.62 | 1.58 / 2.67 | **9.36 / 8.56** |
| Discards per player turn: player / adversary | — | 0.041 / 0.069 | **0.137 / 0.125** |
| Average player turns per match | 42.09 | 38.69 | **68.35** |
| Average immediate face-offs per match | 9.332 | 8.34 | **11.81** |
| Average timeline shifts per match | 1.072 | 1.02 | **1.12** |
| Face-off tie rate | — | 0.276 | **0.272** |

End-reason × outcome, before → after (same batch):

| End reason | Before (`6247cbd`) | After (`a6dc832`) |
| --- | --- | --- |
| `last-slot` — player wins (incl. ties) | 113 of 247 (45.7%) | **63 of 218 (28.9%)** |
| `last-slot` — adversary wins | 134 of 247 | **155 of 218** |
| `deck-exhausted` — player wins | 3 of 3 | **32 of 32** |

The movement the batch records:

- **Matches are 77% longer** (38.69 → 68.35 player turns) and the end mix moves
  to the accepted re-baselined bands: `last-slot` 98.8% → 87.2%, deck
  exhaustion 1.2% → 12.8%.
- **The player's share of `last-slot` matches collapses** (45.7% → 28.9%),
  which is where the whole win-rate movement comes from. The 32
  deck-exhaustion matches are all player wins, as were the 3 before, so the
  growing tail partially offsets the `last-slot` shift (0.464 → 0.380).
- **Both sides discard far more often per turn**, not only per match: the
  player 0.041 → 0.137 and the adversary 0.069 → 0.125 per player turn. The
  player's policy is untouched, so the per-turn rise is a board-state effect —
  the AI's wider discard changes the position the player then faces. The risk
  this brief called **discard thrash** is therefore realised, not avoided.
- **The player's average VP rises** (5.08 → 9.82) while its win rate falls: the
  AI concedes fewer won stacks, but the longer, discard-driven matches give the
  player more scoring turns and the deck-exhaustion hands (all player wins)
  carry large totals. Average VP is **not** a proxy for the outcome mix here.
- **No dead-end pathology appears**: zero masked stalls, illegal transitions,
  `stuck` or `turn-cap` ends, unchanged from the baseline.

### The lookahead's runtime cost (AC1's cost, pinned)

Measured in this session, both trees on the same host back-to-back, harness
sweep only (`runHeadlessSweep`, 250 seeds, two runs per tree, warm-up
discarded):

| Sweep cost (250 seeds) | Before (`6247cbd`) | After (`a6dc832`) | Ratio |
| --- | --- | --- | --- |
| Harness wall time (2 runs) | 11.2 s / 13.7 s | 31.9 s / 34.2 s | **2.5–2.8×** |
| Per player-turn proxy (wall / total player turns) | 1.16–1.42 ms | 1.87–2.00 ms | **≈1.5× (1.3–1.7×)** |

The batch cost is dominated by the 77% longer matches; the classifier and its
one-step lookahead add roughly **1.5× per action**. The trigger slice measured
the same shape on its own host (3.3 s → 8.6 s, ~1.5× per turn): the absolute
times differ by host, the ratio does not, so the cost is bounded and
reproducible. Both figures include the widened
trigger's extra decisions, so 1.5× is an upper bound on the lookahead alone:
`discardBeatsBestPlay` computes the classifier only after the best legal play is
known to lose, and the classifier's hand-level form performs no lookahead at all
for a fully playable hand.

**Suite consequence (recorded, not silent).** The seeded sweep suites run a
250-seed batch per test, so the unit project's per-test timeout was raised from
15 s to **180 s** (`vite.config.ts`) in this slice: on a loaded host one batch
takes ~30 s and the old default made the sweep tests **time out** rather than
fail on an assertion. The batch was deliberately **not** shrunk — the 250-seed
measurement is the pinned cadence evidence — so the headroom absorbs a slower
host instead of weakening the evidence.

## The decision: accept and re-baseline the cadence, record the envelope breach

**Accepted and re-baselined (Q3 = b).** On the committed 250-seed batch the
finished policy is recorded as the current cadence: matches end on the
`last-slot` rule with a **larger** deck-exhaustion tail (87.2% / 12.8%), average
length **68.35** player turns, and discards of **9.36 / 8.56** per side per
match. The bands the unit suite pins
(`tests/the-rising/the-rising-match.test.ts`, `ACCEPTED_CADENCE_TARGETS`) are
re-baselined to this measurement with headroom, and the ceiling still sits far
below the grind this epic exists to prevent (~52 discards per side, 172.84
turns):

| Pinned target | New band | Measured |
| --- | --- | --- |
| `minLastSlotShare` | ≥ 0.85 | 0.872 |
| `maxDeckExhaustedShare` | ≤ 0.15 | 0.128 |
| `maxDiscardsPerSidePerMatch` | ≤ 14 | 9.36 / 8.56 |
| `maxAverageTurns` | ≤ 85 | 68.35 |
| `clock-1916` ends | exactly 0 (unchanged) | 0 |
| masked stalls / `stuck` / `turn-cap` | exactly 0 (unchanged) | 0 |

**The win-rate envelope is breached, and is not re-baselined here.** The
accepted retune envelope (RISE-0MVR5OPTK006V05H) is a player win rate of
**0.40–0.60** (ties count as wins) with an average VP spread **≤ 1**. The
finished policy measures **0.380** — below the floor — and a spread of **1.87**,
above the ceiling. The spread was already outside the envelope at the
pre-trigger baseline (2.33, owned by intervening items — the neutral-tie rule,
the strength balance pass and others — not by this policy), but the
**8.4-point win-rate drop belongs to this trigger**.

That envelope is a producer decision, so this record does **not** widen it. The
recorded position is:

1. the **cadence** is re-baselined as above (the suite pins the measured
   bands, so a regression fails the suite);
2. the **win-rate envelope is recorded as unmet**, with the measured 0.380
   quoted against the 0.40 floor, and is carried to the producer as an explicit
   decision — *accept a re-baselined envelope, or authorise a retune of the
   advantage comparison* — in the follow-up item **RISE-0MVZEOVQG0075XSU**;
3. **no rule or policy correction is made in this slice** (documentation and
   measurement only).

### Does AC3's operationalisation survive as specified? (the Q3 question)

**No — not inside the accepted envelope.** The operationalisation was
implemented exactly as specified (place when the best legal play is winning,
uncontested or a neutral tie; discard the dead card when it would lose a
face-off) and it behaves as specified: no illegal action, no dead end, no
stall. But it moves the win rate 8.4 points down and the match length 77% up,
taking the batch below the 0.40 floor of the producer-approved envelope.

So the honest recorded answer is: **the operationalisation is delivered as
specified, and is not certified by this record as surviving the balance
envelope.** Whether it survives is the producer's call, informed by the figures
above; this record deliberately neither hides the movement behind a widened
envelope nor reverses a producer answer (Q1 = b) on the agent's own authority.

## Rejected alternatives

| Alternative | Why it lost |
| --- | --- |
| Silently widen the win-rate envelope to cover 0.380 | A silent re-baseline of a producer decision — exactly what Q3 = b rules out. The envelope is a producer decision; the breach is recorded instead. |
| Retune the advantage comparison inside this slice (e.g. discard only on a losing play *and* a stronger condition) | Out of scope by the item's constraints (documentation and measurement only) and it would reverse a producer answer without a recorded decision. It is the fallback the follow-up item carries. |
| Narrow the trigger back to the stuck branch | Reverses Q1 = b and the sibling slice's delivered behaviour; possible only through the follow-up decision, not as a side effect of a documentation slice. |
| Claim the VP spread (1.87) is caused by this change | False attribution: it was 2.33 before the trigger and is owned by intervening items, not by this policy. Recorded as context only. |
| Leave the cadence targets unbounded and just document the numbers | A silent drift: the suite would not fail if the grind returned. The targets are pinned, with headroom, to the measurement. |
| Ignore the runtime cost because the sweep still finishes | AC1's cost must be pinned; the ≈1.5× per-turn figure is recorded so a future order-of-magnitude regression is visible. |

## Residual risks

- **The win-rate breach is real and open.** 0.380 against a 0.40 floor, with
  22 ties and 155 adversary `last-slot` wins of 218. Until the producer decides,
  the shipped policy sits outside the accepted envelope. The pinned cadence
  bands do not cover the win rate, so the suite will not fail on it.
- **The card-exhaustion tail nearly doubled** (1.2% → 12.8%). All 32 such
  matches are player wins, so the tail masks part of the win-rate movement; a
  shift in that tail will move the recorded win rate in either direction.
- **Discard thrash materialised.** Per player turn the discard rate is 3.4× the
  baseline for the player and 1.8× for the adversary; matches are 77% longer.
  It is not a stall (no masked stall/`stuck`/`turn-cap` end) and it is bounded
  by the new `≤ 14` per-side ceiling, but it is the pacing the widened branch
  buys.
- **The classification is one step deep.** A card that would only become
  playable after **two** own placements is classified unplayable and can be
  discarded; the lookahead never explores a chain. Documented in the module and
  in `isAdversaryCardUnplayable`.
- **Unknown-deck hand cards are never unplayable** (legacy "treated as
  placeable" treatment), so a hand of unknown cards keeps the old
  lowest-strength/hand-order choice.
- **The sweep is 2.5–2.8× more expensive in wall time.** Still a few tens of
  seconds for 250 seeds; a 1,000-seed run remains practical, and the suite's
  250-seed sweep stays inside the test timeout.

## What would overturn this decision

- **A producer ruling that the 0.40 floor stands.** Then the cadence bands above
  survive as evidence, and the trigger's advantage comparison must be retuned or
  narrowed by a new item — this re-baseline is superseded as the *balance*
  position (the measurement stands).
- **A producer ruling accepting a re-baselined envelope** (a win-rate floor at
  or below 0.380 and a VP-spread ceiling at or above 1.87) — then this record
  becomes the accepted balance position and only the pinned band needs a
  one-line update.
- **A rule change that moves the end-reason mix or the discard volume beyond the
  pinned bands** — a fresh sweep and a new re-baseline, never a silent drift.
- **Evidence that the deck-exhaustion tail or the match length is unacceptable**
  (for example a batch recording more than 20% deck exhaustion or over 100
  average turns) — reopen the policy rather than widen the bands again.

## Traceability

- **RISE-0MVTTTS5L0089FBM** — parent epic: *Adversary AI discards cards it can
  never play* (producer answers Q1 = b, Q2 = b, Q3 = b).
- **RISE-0MVWIDZ70009USUN** — sibling slice 1: unplayable classifier with the
  one-step lookahead (AC1).
- **RISE-0MVWIE46B005C8ME** — sibling slice 2: discard choice prefers the
  unplayable card, lowest strength as the tie-break (AC2).
- **RISE-0MVWIE5FA000Q3VX** — sibling slice 3: discard trigger and advantage
  comparison (AC3), which measured the movement this record re-baselines.
- **RISE-0MVWIE76A007SC4K** — this item: the recorded re-baseline and the policy
  documentation (AC6, AC8, the full-suite half of AC7).
- **RISE-0MVZEOVQG0075XSU** — follow-up: the producer decision on the win-rate
  envelope (accept a re-baselined envelope, or authorise a retune of the
  advantage comparison). This record neither pre-empts nor hides it.
- **RISE-0MVMX5GFK000AFFQ** — the coexistence cadence decision whose re-baseline
  bands this record supersedes for the current tree, and whose "what would
  overturn this decision" clause (fresh sweep, recorded decision) this record
  satisfies.
- **RISE-0MVR5OPTK006V05H** — the producer-approved retune envelope
  (win rate 0.40–0.60, VP spread ≤ 1) that the finished policy breaches.
- **RISE-0MVRMIF0T008A72W** / [`tie-neutral-disposal-decision.md`](./tie-neutral-disposal-decision.md)
  — the neutral-tie rule that owns the pre-trigger VP-spread drift.
- Evidence:
  [`rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.md`](./rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.md)
  (the after sweep, base commit `a6dc832`), its JSON twin, and
  [`pre-trigger-baseline-6247cbd.json`](./rising-sweep-250-progressiveFaceOff-unplayable-discard/pre-trigger-baseline-6247cbd.json)
  (the like-for-like before sweep).
