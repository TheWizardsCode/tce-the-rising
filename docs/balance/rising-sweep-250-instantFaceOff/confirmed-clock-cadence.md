# Confirmed-clock cadence report

Generated 2026-10-28T17:41:06.422Z from base commit `daab826-dirty` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **legacy-single** reference player — the constructive pre-seam opponent that never stacked contest cards. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy legacy-single --seeds <count> --write docs/balance/<directory>`.

## Retune rule measured

- Per-board clock step cap: **300 years** (`CONFIRMED_CLOCK_MAX_STEP_YEARS`, `src/TheRisingClock.ts`)
- Stored clock clamp: **1916** (`RISING_FINAL_YEAR`) — the clock is never recorded after 1916
- Rule: `clock = min(min(max(clock, latest winning death year), clock + 300), 1916)`

**Overshoot** below is measured on the **stored end clock** after the clamp (the accepted
decision's definition, and the retune target). The **raw** latest winning death year is
reported separately as the cadence *input*: it is not clamped by the rule.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`)
- Mechanic: **instantFaceOff** (the death-date clock is bypassed, the clock cadence fields below read zero/empty by design, and every resolved card leaves the board (loser to its owner's face-up discard pile, winner to the bottom of its owner's draw deck))

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends at 1916 clock cap | 0 (0.0%) |
| Ends by deck exhaustion | 0 (0.0%) |
| Ends on the `last-slot` rule | 250 (100.0%) |
| Average immediate face-offs per match | 11.844 |
| Average timeline shifts per match | 2.284 |
| Winners replayed from the deck bottom | 0 (0 seeds) |
| Matches overshooting 1916 (stored clock) | 0 (0.0%) |
| Matches overshooting 1916 (raw winning year) | 0 (0.0%) |
| Average per-board clock step | 0 years |
| Max per-board clock step | 0 years |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends at 1916 clock cap | 100.0% | 0.0% |
| Ends by deck exhaustion | 0.0% | 0.0% |
| Matches overshooting 1916 (stored clock) | 30.3% | 0.0% |
| Average player turns per match | 21.19 | 60.43 |
| Per-board clock step p50 / p95 / max | 139 / 757 / 784 | 0 / 0 / 0 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 60.43, p50 50, p90 117, max 219

## Per-board clock step

- Boards measured: 0
- p50 0, p75 0, p90 0, p95 0, p99 0, max 0
- Steps above 100 years: 0; above 300: 0; above 600: 0
- No step may exceed the 300-year cap.

## Overshoot (stored end clock > 1916)

- Overshooting matches: 0 (0.0%), of which 0 ended at the clock cap
- Stored end clocks after 1916 (year×matches): —

### Raw input (latest winning death year > 1916)

- Matches whose winners date past 1916: 0 (0.0%), of which 0 ended at the clock cap
- Raw latest winning death years (year×matches): —

## End clock

- min 1169, p50 1169, max 1169, average 1169
- Most common end clocks (year×matches): 1169×250

## Outcomes

- Player win rate (ties count as player wins): 68.4% — 171 wins, 17 ties
- Average victory points: player 12.31, adversary 8.48
- Average match length: 60.43 player turns (p50 50, p90 117, max 219)

## Per-mechanic comparison (same 250 committed seeds)

Every progression mechanic available at the time, swept in this run over the
**same** seeded batch.

> **Historical column.** The `latestDeath` column is historical — recorded under
> the removed mechanic; retained as removal evidence — and is shown only for the
> like-for-like pacing comparison. No build can play that mechanic any more
> (removed by RISE-0MVRZKAKN002SFWM).

| Metric | instantFaceOff | latestDeath | progressiveFaceOff |
| --- | --- | --- | --- |
| Average player turns per match | 60.43 | 147.10 | 35.86 |
| Average immediate face-offs per match | 11.84 | 0.00 | 8.24 |
| Average timeline shifts per match | 2.28 | 0.00 | 1.03 |
| Ends on the `last-slot` rule | 250 | 0 | 249 |
| Ends by deck exhaustion | 0 | 146 | 1 |
| Ends at the 1916 clock cap | 0 | 104 | 0 |
| Player win rate (ties count as wins) | 68.4% | 68.4% | 50.0% |
| Average victory points: player / adversary | 12.31 / 8.48 | 9.36 / 7.35 | 7.61 / 7.65 |
| Winners replayed from the deck bottom | 0 | 0 | 0 |
| Deliberate adversary sacrifices | 1127 | 0 | 0 |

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
- Deliberate adversary sacrifices chosen (a losing, coexisting contest whose removal is worth more than the card given up): **1127** across 227 of 250 seeds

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
sparser, but the player win rate (68.4%, ties counted as wins) matches the historical
clock-era figure and is materially above the shipped winner-stays
`progressiveFaceOff` one, while the victory-point totals (player 12.31 vs
adversary 8.48) are the widest of the shipped mechanics. **Producer question:** acceptable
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
- End-reason split: clock-1916 0, last-slot 250, deck-exhausted 0, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 1375, adversary 2367 (248 of 250 seeds)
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

MEASUREMENT-ONLY: this report changes no rule; a balance retune is a separate work item.
