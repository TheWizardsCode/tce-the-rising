# Headless-match cadence report

Generated 2026-11-24T05:03:23.244Z from base commit `f243089` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **instantFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; every resolved card leaves the board (loser to its owner's face-up discard pile, winner to the bottom of its owner's draw deck))
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** at 2 and **disarmed** at 68 on the same seeds
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --trigger-companion --write docs/balance/rising-sweep-250-strategic-player-instantFaceOff`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 70 (28.0%) |
| Ends by completed wall | 180 (72.0%) |
| Average immediate face-offs per match | 39.968 |
| Average timeline shifts per match | 0 |
| Resolved face-offs | 9992 |
| Denial-rung fires | 121 (89 seeds) |
| Multi-card non-winning contest admissions | 19 (17 seeds) |
| Winners replayed from the deck bottom | 2587 (124 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 28.0% |
| Average player turns per match | 21.19 | 225.83 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 225.83, p50 231, p90 350, max 387

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 90.8% — 227 wins, 6 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 2035 of 9992 resolved face-offs (20.4%), 384 of them at slot 0
- Average victory points: player 32.84, adversary 19.4
- Average match length: 225.83 player turns (p50 231, p90 350, max 387)

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 13297; multi-card plays: 2330
- Stacking rate (multi-card plays): 17.5%
- Mean player stack depth left behind: 1.00 (max 6)
- Trigger hits: 400 contest stacks, of which 392 are deep-contest placements against a player stack at least 2 deep

### Armed vs disarmed deep-stack trigger (same batch)

The trigger was measured twice on the **identical** seed batch: **armed** at the
shipped threshold, and **disarmed** at a threshold above the deepest player
stack the armed batch left behind. The two readings therefore differ only in
whether the trigger could fire, so the measured effect is attributable to the
trigger rather than to the changed reference opponent
(RISE-0MW3N3LMI0081XZ7 AC2).

| Metric | Armed (threshold 2) | Disarmed (threshold 68) |
| --- | --- | --- |
| Player plays | 13297 | 12489 |
| Multi-card plays | 2330 | 2138 |
| Stacking rate | 17.5% | 17.1% |
| Mean player stack depth | 1.00 | 0.98 |
| Max player stack depth | 6 | 7 |
| Contest stacks | 400 | 31 |
| Deep-contest placements (trigger hits) | 392 | 0 |
| Player win rate | 90.8% | 98.0% |
| Average victory points (player / adversary) | 32.84 / 19.4 | 32.21 / 12.5 |

- The disarm threshold exceeds the armed batch's deepest player stack: **yes**
- Both readings ran the same seed batch: **yes**

## Per-mechanic comparison (same 250 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | instantFaceOff |
| --- | --- |
| Average player turns per match | 225.83 |
| Average immediate face-offs per match | 39.97 |
| Average timeline shifts per match | 0.00 |
| Ends by deck exhaustion | 70 |
| Player win rate (ties count as wins) | 90.8% |
| Average victory points: player / adversary | 32.84 / 19.4 |
| Winners replayed from the deck bottom | 2587 |
| Deliberate adversary sacrifices | 2697 |
| Denial-rung fires | 121 |
| Multi-card non-winning contest admissions | 19 |
| Stacking rate (multi-card plays) | 17.5% |
| Mean player stack depth left behind | 1.00 |
| Contest stacks (adversary multi-card contests) | 400 |
| Deep-contest placements (trigger hits) | 392 |

Each column is one progression mechanic played over the **same** committed
250-seed batch (`rising-sweep-0` … `rising-sweep-249`). The two shipped
mechanics keep their winners on the board, so neither recycles a winner from
the deck bottom and neither values a deliberate loss.

## Disposal recycling and the deliberate sacrifice

Under `instantFaceOff` every resolved card leaves the board: the loser to
its owner's face-up discard pile (never reshuffled) and the winner to the
**bottom** of its owner's draw deck (drawn last), so a winner *can* return
and be replayed. The sweep records both sides of that rule:

- Face-off winners replayed after returning from the deck bottom: **2587** (25.9% of resolved face-offs; 124 of 250 seeds)
- Deliberate adversary sacrifices chosen (a losing, coexisting contest whose removal is worth more than the card given up): **2697** across 249 of 250 seeds

**Finding — this batch does replay returned winners.**
**2587** face-off winners were returned to the bottom of their owner's deck and
drawn again (25.9% of resolved face-offs, across **124 of 250 seeds**), so the
re-entry is **observable** — not invisible — wherever a seed draws deep enough
to reach the appended winner. This is not a stall or a dead-end (every match
terminates on a completed whole-timeline wall or on deck exhaustion — full
immobility), and the deck-bottom recycling itself is pinned end to end: a
resolved step sends the winner to the bottom of its owner's draw deck
(`tests/the-rising/the-rising-interaction.browser.test.ts`), the sweep harness
records any winner replayed after such a return
(`tests/the-rising/risingMatchHarness.ts`, `replayedAt`), and the
**shallow-deck seeded fixture** proves it deterministically
(`tests/the-rising/TheRisingInstantFaceOffReentry.test.ts`, RISE-0MWXFYXX90099RYM).
**Producer question:** if the deck-bottom recycling is meant to be a *felt*
mechanic, its current draw-last position keeps it rare; no rule was tuned here.

**Finding — the disposal favours the player materially.** The disposal board is
sparser, and the player win rate (90.8%, ties counted as wins) matches the retired
clock mechanic's figure and is materially above the shipped winner-stays
`progressiveFaceOff` one, while the victory-point totals (player 32.84 vs
adversary 19.4) are the widest of the shipped mechanics. **Producer question:** acceptable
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

The **retire** is reported beside them (RISE-0MWKLL5IN007W3M1): the whole own
stack off the timeline to that side's discard pile, taken only where no legal
ordered placement and no legal draw remain and the retirement unblocks a hand
card. It is counted per side from the harness's own records, so the figure is
the action count — never a discard pile that also holds discards and face-off
losers.

- Matches with at least one masked stall: 0 (0.0%)
- Masked-stall turns (all sides): 0
- By side: player 0, adversary 0
- End-reason split: deck-exhausted 70, timeline-control 180, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 7161, adversary 10435 (250 of 250 seeds)
- Retires taken (whole own stack off the timeline): player 765, adversary 1902 (248 of 250 seeds)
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
