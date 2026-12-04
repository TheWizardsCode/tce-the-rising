# Headless-match cadence report

Generated 2026-11-05T11:27:22.016Z from base commit `cec19ff-dirty` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **legacy-single** reference player — the constructive pre-seam opponent that never stacked contest cards. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy legacy-single --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **instantFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; every resolved card leaves the board (loser to its owner's face-up discard pile, winner to the bottom of its owner's draw deck))
- Slot-0 contest weight: **3** (the shipped constant)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 0 (0.0%) |
| Ends on the `last-slot` rule | 250 (100.0%) |
| Average immediate face-offs per match | 13.18 |
| Average timeline shifts per match | 2.652 |
| Resolved face-offs | 3295 |
| Winners replayed from the deck bottom | 0 (0 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 0.0% |
| Average player turns per match | 21.19 | 65.62 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 65.62, p50 55, p90 125, max 226

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 48.4% — 121 wins, 17 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 967 of 3295 resolved face-offs (29.3%), 218 of them at slot 0
- Average victory points: player 9.36, adversary 9.8
- Average match length: 65.62 player turns (p50 55, p90 125, max 226)

## Per-mechanic comparison (same 250 seeds)

Every shipped progression mechanic, swept in this run over the **same** seeded batch.

| Metric | instantFaceOff | progressiveFaceOff |
| --- | --- | --- |
| Average player turns per match | 65.62 | 67.97 |
| Average immediate face-offs per match | 13.18 | 11.98 |
| Average timeline shifts per match | 2.65 | 1.16 |
| Ends on the `last-slot` rule | 250 | 217 |
| Ends by deck exhaustion | 0 | 33 |
| Player win rate (ties count as wins) | 48.4% | 34.8% |
| Average victory points: player / adversary | 9.36 / 9.8 | 9.64 / 8.94 |
| Winners replayed from the deck bottom | 0 | 0 |
| Deliberate adversary sacrifices | 1145 | 0 |

Each column is one progression mechanic played over the **same** committed
250-seed batch (`rising-sweep-0` … `rising-sweep-249`). The two shipped
mechanics keep their winners on the board, so neither recycles a winner from
the deck bottom and neither values a deliberate loss.

## Disposal recycling and the deliberate sacrifice

Under `instantFaceOff` every resolved card leaves the board: the loser to
its owner's face-up discard pile (never reshuffled) and the winner to the
**bottom** of its owner's draw deck (drawn last), so a winner *can* return
and be replayed. The sweep records both sides of that rule:

- Face-off winners replayed after returning from the deck bottom: **0** (0.0% of resolved face-offs; 0 of 250 seeds)
- Deliberate adversary sacrifices chosen (a losing, coexisting contest whose removal is worth more than the card given up): **1145** across 234 of 250 seeds

**Finding — this batch replays no returned winner.**
A winner appended to the **bottom** of a deck sits under every un-drawn card,
and a full-roster match usually ends on a completed whole-timeline wall before
the deck is exhausted, so **none** of the 250 committed seeds replays a
winner that returned to the deck bottom. This is not a stall or a dead-end
(every match terminates via the last-slot rule), and the mechanism is recorded
end to end where a re-entry happens: `HeadlessMatchSummary.winnerReentries`
captures the replay, and the **shallow-deck seeded fixture** proves it
deterministically (`tests/the-rising/TheRisingInstantFaceOffReentry.test.ts`,
RISE-0MWXFYXX90099RYM). **Producer question:** if the deck-bottom recycling is
meant to be a *felt* mechanic, the current draw-last position makes it
unobservable on this batch; no rule was tuned here.

**Finding — the disposal favours the player materially.** The disposal board is
sparser, and the player win rate (48.4%, ties counted as wins) matches the retired
clock mechanic's figure and is materially above the shipped winner-stays
`progressiveFaceOff` one, while the victory-point totals (player 9.36 vs
adversary 9.8) are the widest of the shipped mechanics. **Producer question:** acceptable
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
- Discard escapes taken: player 2456, adversary 2624 (250 of 250 seeds)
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
