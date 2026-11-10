# Headless-match cadence report

Generated 2026-11-10T17:43:40.107Z from base commit `d3161da` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **instantFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; every resolved card leaves the board (loser to its owner's face-up discard pile, winner to the bottom of its owner's draw deck))
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** at 2 and **disarmed** at 68 on the same seeds
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff VITE_RISING_FACE_OFF_ATTRITION=true VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --trigger-companion --write docs/balance/rising-sweep-250-strategic-player-instantFaceOff`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 0 (0.0%) |
| Ends on the `last-slot` rule | 250 (100.0%) |
| Average immediate face-offs per match | 10.128 |
| Average timeline shifts per match | 2.76 |
| Resolved face-offs | 2532 |
| Denial-rung fires | 25 (24 seeds) |
| Multi-card non-winning contest admissions | 0 (0 seeds) |
| Winners replayed from the deck bottom | 7 (2 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 0.0% |
| Average player turns per match | 21.19 | 57.1 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 57.1, p50 45, p90 107, max 256

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 80.8% — 202 wins, 16 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 632 of 2532 resolved face-offs (25.0%), 172 of them at slot 0
- Average victory points: player 14.4, adversary 7.31
- Average match length: 57.1 player turns (p50 45, p90 107, max 256)

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 3126; multi-card plays: 908
- Stacking rate (multi-card plays): 29.0%
- Mean player stack depth left behind: 0.96 (max 4)
- Trigger hits: 139 contest stacks, of which 139 are deep-contest placements against a player stack at least 2 deep

### Armed vs disarmed deep-stack trigger (same batch)

The trigger was measured twice on the **identical** seed batch: **armed** at the
shipped threshold, and **disarmed** at a threshold above the deepest player
stack the armed batch left behind. The two readings therefore differ only in
whether the trigger could fire, so the measured effect is attributable to the
trigger rather than to the changed reference opponent
(RISE-0MW3N3LMI0081XZ7 AC2).

| Metric | Armed (threshold 2) | Disarmed (threshold 68) |
| --- | --- | --- |
| Player plays | 3126 | 2944 |
| Multi-card plays | 908 | 822 |
| Stacking rate | 29.0% | 27.9% |
| Mean player stack depth | 0.96 | 0.92 |
| Max player stack depth | 4 | 4 |
| Contest stacks | 139 | 0 |
| Deep-contest placements (trigger hits) | 139 | 0 |
| Player win rate | 80.8% | 92.8% |
| Average victory points (player / adversary) | 14.4 / 7.31 | 14.7 / 4.38 |

- The disarm threshold exceeds the armed batch's deepest player stack: **yes**
- Both readings ran the same seed batch: **yes**

## Per-mechanic comparison (same 250 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | instantFaceOff |
| --- | --- |
| Average player turns per match | 57.10 |
| Average immediate face-offs per match | 10.13 |
| Average timeline shifts per match | 2.76 |
| Ends on the `last-slot` rule | 250 |
| Ends by deck exhaustion | 0 |
| Player win rate (ties count as wins) | 80.8% |
| Average victory points: player / adversary | 14.4 / 7.31 |
| Winners replayed from the deck bottom | 7 |
| Deliberate adversary sacrifices | 743 |
| Denial-rung fires | 25 |
| Multi-card non-winning contest admissions | 0 |
| Stacking rate (multi-card plays) | 29.0% |
| Mean player stack depth left behind | 0.96 |
| Contest stacks (adversary multi-card contests) | 139 |
| Deep-contest placements (trigger hits) | 139 |

Each column is one progression mechanic played over the **same** committed
250-seed batch (`rising-sweep-0` … `rising-sweep-249`). The two shipped
mechanics keep their winners on the board, so neither recycles a winner from
the deck bottom and neither values a deliberate loss.

## Disposal recycling and the deliberate sacrifice

Under `instantFaceOff` every resolved card leaves the board: the loser to
its owner's face-up discard pile (never reshuffled) and the winner to the
**bottom** of its owner's draw deck (drawn last), so a winner *can* return
and be replayed. The sweep records both sides of that rule:

- Face-off winners replayed after returning from the deck bottom: **7** (0.3% of resolved face-offs; 2 of 250 seeds)
- Deliberate adversary sacrifices chosen (a losing, coexisting contest whose removal is worth more than the card given up): **743** across 222 of 250 seeds

**Finding — re-entry is effectively invisible on the shipped 66-card roster.**
A winner appended to the **bottom** of a deck sits under every un-drawn card,
and a full-roster match ends before the deck is exhausted, so no committed
seed of the 250-seed batch replays a returned winner. This is not a stall or
a dead-end (every match terminates via the last-slot rule), and the mechanism
itself is proven end to end by the **shallow-deck seeded fixture** in
`tests/the-rising/the-rising-match.test.ts` (the winner returns within the
match and is replayed). **Producer question:** if the deck-bottom recycling is
meant to be a *felt* mechanic, the current draw-last position makes it
near-unobservable on the shipped roster; no rule was tuned here.

**Finding — the disposal favours the player materially.** The disposal board is
sparser, and the player win rate (80.8%, ties counted as wins) matches the retired
clock mechanic's figure and is materially above the shipped winner-stays
`progressiveFaceOff` one, while the victory-point totals (player 14.4 vs
adversary 7.31) are the widest of the shipped mechanics. **Producer question:** acceptable
pacing, or a tuning follow-up once the mechanic is a ship candidate? No rule
was tuned here.

## Dead-ends masked by the old `pass` path

A **masked stall** was a turn on which a side had **no legal action** — no legal
placement, no legal draw and no legal discard — so the harness's bare `pass` was
the only progress available. The discard action replaced that pass
(RISE-0MVLJDZ3H008G5VY AC1): a full side at the hand cap discards, a full side
with a legal draw draws, and the sweep must therefore record **zero** masked
stalls and zero `stuck` outcomes (RISE-0MVLJDRFV009EQO7 was the measurement that
proved the pre-change dead-ends; this sweep proves their removal).

- Matches with at least one masked stall: 0 (0.0%)
- Masked-stall turns (all sides): 0
- By side: player 0, adversary 0
- End-reason split: last-slot 250, deck-exhausted 0, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 1741, adversary 2490 (248 of 250 seeds)
- Seeds with illegal transitions: —

> A sweep that records **0** masked stalls, **0** `stuck` and **0** `turn-cap`
> outcomes while leaving the cadence targets unchanged is the ordered-placement/
> discard dead-end-elimination proof (RISE-0MVLJDZ3H008G5VY AC1/AC7).

## Traceability

- **RISE-0MVJZB2HT00239HH** — Re-evaluate confirmed-clock cadence — decision and pre-retune baseline
- **RISE-0MVB9KHH5008WFVX** — Original deferred cadence flag
- **RISE-0MV9MDU8N006HC93** — F12 end-to-end sweep (stale 22-card baseline)
- **RISE-0MVCG55LR0095AJJ** — Grace turn / side-full end-of-round trigger
- **RISE-0MVEX1Y9I0008QSK** — Deck growth 22 → 66 spirits
- **RISE-0MV75X0CS0059QL1** — Core-loop epic (confirmed-loop rules)
- **RISE-0MVK049JA002FAIX** — Retune parent: cap the per-board advance and clamp the clock
- **RISE-0MVKU0ULC004MH6X** — Implementation: 300-year step cap + 1916 clamp
- **RISE-0MVKU0XAY0082QO6** — Re-measure cadence, retune sweep thresholds, publish this report
- **RISE-0MVLFNI8I004PK1B** — Parent: enforce chronological placement + add discard (dead-end elimination)
- **RISE-0MVLJDRFV009EQO7** — Dead-end sweep instrumentation and pre-change baseline (masked stalls)
- **RISE-0MVLJDVY600636W9** — Ordered placement for the adversary (state and AI slice)
- **RISE-0MVLJDY46000S9I7** — Discard interaction, layout and AI discard policy (UI slice)
- **RISE-0MVLJDZ3H008G5VY** — Dead-end elimination sweep and balance (this report: pass replaced by discard, zero masked stalls)
- **RISE-0MVPXOACP002W94Z** — Acceptance tests: instant face-off disposal and zones
- **RISE-0MVPXOD4E009V20N** — Turn-controller wiring for instantFaceOff (disposal presentation)
- **RISE-0MVPXOELJ0039KAL** — Adversary strategic-sacrifice objective
- **RISE-0MVPXOHUW0084KDL** — Validation sweep: re-entry, sacrifice and 250-seed instantFaceOff cadence (this report)
- **RISE-0MVRMIF0T008A72W** — Adversary tilt: neutral tie and the re-derived slot-0 contest weight (this report's weight sweep)

MEASUREMENT-ONLY: this report changes no rule; a balance retune is a separate work item.
