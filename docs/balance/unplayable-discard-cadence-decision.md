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
[The decision](#the-decision-accept-and-re-baseline-the-cadence-and-accept-the-re-baselined-envelope)).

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
`instantFaceOff` sacrifice rung (that mechanic's retained measurement-only path)
and "draw while a draw is legal" are unchanged,
and the human player's discard policy is untouched.

## The measurement

Same committed batch, same harness, same report script, shipped
`progressiveFaceOff`, 250 seeds. All pre-change sweep figures in this record
were measured with the **`legacy-single`** reference player — the constructive
pre-seam opponent that never stacked contest cards (RISE-0MW3N3KUR003RUD6).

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

## The decision: accept and re-baseline the cadence, and accept the re-baselined envelope

**Accepted and re-baselined (Q3 = b).** On the committed 250-seed batch the
finished policy is recorded as the cadence at the time of this decision: matches
ended on the `last-slot` rule with a **larger** deck-exhaustion tail (87.2% /
12.8%) — a rule since retired in favour of the completed wall and full
immobility (RISE-0MW7V58ZP0058NMI) — average
length **68.35** player turns, and discards of **9.36 / 8.56** per side per
match. The bands the unit suite pins
(`ACCEPTED_CADENCE_TARGETS`, restored by RISE-0MWX1XQJH001NUUY in
`tests/the-rising/TheRisingCadenceBands.test.ts`) were re-baselined to this
measurement with headroom, and the ceiling still sits far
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

> **Superseded history.** The `87.2 % / 12.8 %` `last-slot` / deck-exhaustion
> split above (and the `minLastSlotShare` / `maxDeckExhaustedShare` /
> `maxDiscardsPerSidePerMatch` / `maxAverageTurns` figures derived from it) are a
> record of the ruleset in force at `a6dc832`, not today's target: the
> `last-slot` end was retired by RISE-0MW7V58ZP0058NMI and the face-off
> arithmetic changed again in RISE-0MWKP0SOS003607R, so the batch was
> re-measured and the bands re-derived on the current tree — see
> [The restored pin on the current tree](#the-restored-pin-on-the-current-tree-rise-0mwx1xqjh001nuuy).

### The accepted balance envelope (producer ruling A, 2026-11-02)

The **retune envelope** of RISE-0MVR5OPTK006V05H — player win rate **0.40–0.60**
(ties count as wins) with an average VP spread **≤ 1** — is **superseded for the
current game**. The producer answered the envelope question carried by
**RISE-0MVZEOVQG0075XSU** with **A — accept a re-baselined envelope**, so this
record is the accepted balance position for the shipped policy:

| Metric (250 seeds, `progressiveFaceOff`, `a6dc832`) | Measured | Accepted envelope (ruling A) | Was |
| --- | --- | --- | --- |
| Player win rate (ties count as wins) | **0.380** | floor **0.38** — **met** | 0.40 floor |
| Average VP spread (player − adversary) | **1.87** | ceiling **1.9** — **met** | ≤ 1 ceiling |

The two bounds sit at the measurement, so the accepted envelope records the
current game rather than restoring the pre-trigger position: the finished policy
measures a win rate **8.4 points** below the old 0.40 floor and a spread
**0.87** above the old ≤ 1 ceiling. The spread was already outside the old
envelope at the pre-trigger baseline (2.33, owned by intervening items — the
neutral-tie rule, the strength balance pass and others — not by this policy),
while the win-rate drop belongs to this trigger.

The recorded position is therefore:

1. the **cadence** is re-baselined as above (the suite pins the measured
   bands, so a regression fails the suite);
2. the **win-rate and VP-spread envelope is re-baselined by producer ruling**
   (RISE-0MVZEOVQG0075XSU, answer A) to a win-rate floor **0.38** and a
   VP-spread ceiling **1.9**, replacing the 0.40–0.60 / ≤ 1 retune envelope of
   RISE-0MVR5OPTK006V05H for the current game;
3. **no rule or policy correction is made in this slice** (documentation and
   measurement only).

### The win-rate and VP-spread bands the suite should pin (pinned by the restoration item)

This slice named the win-rate and VP-spread bounds but could not pin them —
editing a spec is a test change and this item was measurement-and-decision only.
The recommendation used the same headroom convention as the cadence bands:

| Proposed pinned target | Band | Measured at `a6dc832` |
| --- | --- | --- |
| `minWinRate` / `maxWinRate` | **0.30 ≤ win rate ≤ 0.48** | 0.380 |
| `maxAverageVpSpread` | **≤ 2.6** | 1.87 |

**Both are now pinned, on a re-measured band** (RISE-0MWX1XQJH001NUUY): the
restoration item re-drove the batch on the current tree and re-derived the two
bounds from that measurement — `0.44 ≤ win rate ≤ 0.64` (measured **0.540**) and
an absolute VP-spread ceiling **≤ 1.3** (measured **0.58**) — because the fresh
win rate sits outside the band proposed here. The proposal is kept above as the
record of its own era's measurement; the derivation and provenance are in
[The restored pin on the current tree](#the-restored-pin-on-the-current-tree-rise-0mwx1xqjh001nuuy).

### Does AC3's operationalisation survive as specified? (the Q3 question)

**It survives on the re-baselined envelope, and only because the producer said
so.** The operationalisation was implemented exactly as specified (place when
the best legal play is winning, uncontested or a neutral tie; discard the dead
card when it would lose a face-off) and it behaves as specified: no illegal
action, no dead end, no stall. It does move the win rate 8.4 points down and the
match length 77% up, which took the batch below the 0.40 floor of the old
producer-approved envelope — so the movement was carried to the producer as an
explicit decision rather than absorbed, and ruling **A** (2026-11-02) accepted
the re-baselined envelope recorded above.

So the recorded answer is: **the operationalisation is delivered as specified
and sits inside the envelope the producer re-baselined for the current game.**
This record neither hides the movement behind a widened envelope of its own
making nor reverses a producer answer (Q1 = b) on the agent's own authority; the
widen is the producer's recorded ruling (RISE-0MVZEOVQG0075XSU).

## The restored pin on the current tree (RISE-0MWX1XQJH001NUUY)

The bands this record pinned were enforced by a 250-seed sweep spec that the
RISE-0MWKP0SOS003607R test purge deleted, so for a while the accepted cadence
was documented but not tested. RISE-0MWX1XQJH001NUUY restored the guard and
**re-measured instead of transcribing**: the `87.2 % / 12.8 %` split above, the
`3.76 / 3.62`-style discard figures and the `0.380` win rate are history —
two rule changes landed after them (the immobility/wall end,
RISE-0MW7V58ZP0058NMI, and the symmetric face-off damage exchange,
RISE-0MWKP0SOS003607R) — so the pinned bands are derived from a sweep on the
current tree.

**Provenance of the fresh measurement**

| Item | Value |
| --- | --- |
| Base commit | `1582b55d` |
| Seed batch | `rising-sweep-0` … `rising-sweep-249` (250 seeds, the committed batch) |
| Mechanic | `progressiveFaceOff` (build-resolved, the shipped default) |
| Reference player | `--player-policy legacy-single` (the configuration of every cadence figure in this record) |
| Rulesets | face-off support sweep on, timeline victory on (the shipped defaults) |
| Evidence | [`rising-sweep-250-progressiveFaceOff-cadence-pin/`](./rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.md) and its JSON twin, generated by `scripts/rising-cadence-report.ts` |
| Reproduce | `npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --player-policy legacy-single --write docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin` |

**The measurement (250 seeds, `progressiveFaceOff`, `legacy-single`,
`1582b55d`)**

| Metric | Measured |
| --- | --- |
| Ends by immobility (`deck-exhausted`) | **118 / 250** (47.2%) |
| Ends on the completed wall (`timeline-control`) | **132 / 250** (52.8%) |
| `last-slot` ends | **0** — the reason is retired and structurally absent |
| `masked-stall` / `stuck` / `turn-cap` ends, illegal transitions | **0 / 0 / 0 / 0** |
| Discards per match: player / adversary | **21.36 / 23.22** (5341 / 5804) |
| Average player turns per match | **164.32** (p50 204, p90 232, max 239) |
| Player win rate (ties count as wins) | **0.540** (135 wins, 38 level standings) |
| Average VP: player / adversary | **10.86 / 11.44** (spread **−0.58**) |

**How the bands were derived.** Every band is the measured figure with
deliberate headroom, using the convention this directory has always used (a band
looser than the measurement, so ordinary content and strength drift does not
churn the suite; the retired block used `0.3` for a measured 0.400, `70` for
27.1 discards and `260` for 147.16 turns):

| Pinned target | Band | Measured | Derivation |
| --- | --- | --- | --- |
| `minDeckExhaustedShare` | ≥ **0.35** | 0.472 | −0.12, the retired block's headroom |
| `maxDeckExhaustedShare` | ≤ **0.60** | 0.472 | +0.13; the two rule-driven ends sum to the batch, so this also pins the `timeline-control` remainder |
| `maxDiscardsPerSidePerMatch` | ≤ **35** | 21.36 / 23.22 | ≈1.5× the measured maximum — the pre-purge block's ratio (14 for 9.36) |
| `maxAverageTurns` | ≤ **230** | 164.32 | ≈1.4× the measured average, tighter than the retired 1.77× |
| `minWinRate` / `maxWinRate` | **0.44 ≤ win rate ≤ 0.64** | 0.540 | ±0.10, the headroom the band proposed above used (`0.30` for a measured 0.380) |
| `maxAverageVpSpread` | ≤ **1.3** (absolute) | 0.58 | +0.7, the headroom proposed above (`≤ 2.6` for 1.87); applied to the **absolute** gap because the player is behind here |

**The accepted envelope is untouched.** The producer's ruling A envelope
(RISE-0MVZEOVQG0075XSU — win-rate floor **0.38**, VP-spread ceiling **1.9**) is
a balance position; the fresh measurement lands **inside** it (0.540 ≥ 0.38;
|−0.58| ≤ 1.9) even though the win rate moved far above the 0.380 it was
recorded at (the `last-slot` end's retirement moved both figures, not this
policy). No movement outside the envelope is carried, no band is widened to hide
one, and the pinned test bands are deliberately wider than the envelope so they
guard regressions without restating a producer decision as a test constant.

**Configuration caveat (coverage gap).** The pin measures the recorded
`legacy-single` configuration; the shipped `strategic` opponent is not covered
by a cadence band (a second 250-seed batch plus a second band set), recorded as
a follow-up rather than folded silently into the restored pin.

## Rejected alternatives

| Alternative | Why it lost |
| --- | --- |
| Silently widen the win-rate envelope to cover 0.380 | A silent re-baseline of a producer decision — exactly what Q3 = b rules out. The envelope is a producer decision; the breach was recorded and carried to the producer instead, and only their recorded ruling **A** widens it. |
| Retune the advantage comparison inside this slice (e.g. discard only on a losing play *and* a stronger condition) | Out of scope by the item's constraints (documentation and measurement only) and it would reverse a producer answer without a recorded decision. It is the fallback the follow-up item carries. |
| Narrow the trigger back to the stuck branch | Reverses Q1 = b and the sibling slice's delivered behaviour; possible only through the follow-up decision, not as a side effect of a documentation slice. |
| Claim the VP spread (1.87) is caused by this change | False attribution: it was 2.33 before the trigger and is owned by intervening items, not by this policy. Recorded as context only. |
| Leave the cadence targets unbounded and just document the numbers | A silent drift: the suite would not fail if the grind returned. The targets are pinned, with headroom, to the measurement. |
| Ignore the runtime cost because the sweep still finishes | AC1's cost must be pinned; the ≈1.5× per-turn figure is recorded so a future order-of-magnitude regression is visible. |

## Residual risks

- **The win rate is accepted at its measurement, not restored.** 0.380 against
  the re-baselined **0.38** floor, with 22 ties and 155 adversary `last-slot`
  wins of 218 — the accepted envelope records the current game and leaves almost
  no headroom below it, so any further win-rate slip fails the envelope on
  evidence. The pinned win-rate band (**0.44 ≤ win rate ≤ 0.64**) now guards it
  in the suite, but it is a wider regression guard than the envelope: a slip from
  0.540 towards the 0.38 floor still passes the suite, so the envelope itself is
  checked by a fresh sweep, not by the gate.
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

- **A producer ruling reversing A and restoring the 0.40 floor** (or the
  0.40–0.60 / ≤ 1 retune envelope generally). Then the cadence bands above
  survive as evidence, and the trigger's advantage comparison must be retuned or
  narrowed by a new item — this re-baseline is superseded as the *balance*
  position (the measurement stands). Ruling **A** already decided against this
  on 2026-11-02; only a later recorded ruling could overturn it.
- **The follow-up test item pinning the named band** (`0.30 ≤ win rate ≤ 0.48`,
  VP-spread ceiling `≤ 2.6`) — then the accepted envelope is enforced by the
  suite and only a fresh sweep can re-open it.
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
- **RISE-0MVZEOVQG0075XSU** — the producer decision on the win-rate envelope:
  **ruling A, accept a re-baselined envelope** (2026-11-02), recorded above. The
  recommended pinned band (`0.30 ≤ win rate ≤ 0.48`, VP-spread ceiling `≤ 2.6`)
  is named in this record as a follow-up test item.
- **RISE-0MVMX5GFK000AFFQ** — the coexistence cadence decision whose re-baseline
  bands this record supersedes for the current tree, and whose "what would
  overturn this decision" clause (fresh sweep, recorded decision) this record
  satisfies.
- **RISE-0MVR5OPTK006V05H** — the producer-approved retune envelope
  (win rate 0.40–0.60, VP spread ≤ 1), **superseded for the current game** by
  ruling A above; it remains the envelope of its own era's measurement.
- **RISE-0MVRMIF0T008A72W** / [`tie-neutral-disposal-decision.md`](./tie-neutral-disposal-decision.md)
  — the neutral-tie rule that owns the pre-trigger VP-spread drift.
- Evidence:
  [`rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.md`](./rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.md)
  (the after sweep, base commit `a6dc832`), its JSON twin, and
  [`pre-trigger-baseline-6247cbd.json`](./rising-sweep-250-progressiveFaceOff-unplayable-discard/pre-trigger-baseline-6247cbd.json)
  (the like-for-like before sweep).
