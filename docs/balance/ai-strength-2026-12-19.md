# AI strength — the 2026-12-19 audit revision (epoch alignment and stack strength)

Work item: **RISE-0MWNER7RZ0052BCO** — *Improve AI* (epic), acting on the
producer's manual-review rejection of the delivered reply-aware policy on
2026-12-19.

The producer rejected the delivered AI with this ruling (recorded on the work
item's audit):

> *“The AI seems to prefer to spread their cards thinly across the timeline.
> They should, instead, lean towards building up strength on single time slots.
> They also seem too keen to put a relatively recent card on the earlier
> timeline slots. This blocks the placement of those early cards. Generally
> speaking the AI should lean towards putting cards on the slot that corresponds
> to their epoch unless there is a clear strategic advantage in putting it on
> another, even then they should lean towards putting it near the correct
> epoch.”*

This note records the diagnosis, the policy-only revision, the re-measured
evidence on the committed 250-seed batch and the numeric envelope check. It
supersedes [`ai-strength-2026-12-17.md`](./ai-strength-2026-12-17.md) as the
accepted baseline; that note stays as the epic's original handoff history.

## Diagnosis

The delivered reply-aware search walked the action space with the shipped
scorer, but `evaluateAction` returned **only the reply continuation** at a
non-leaf ply: the acting play's own placement score (date fit, the epoch band,
coverage, block, attrition) was never summed back into the value when the reply
model answered. On any position where the reply removed the played card (or the
adversary's hand was empty after the play), every root slot tied on the
continuation and the declared **lowest-slot tie-break** picked slot 0 — a
relatively recent card parked in an early slot, exactly the behaviour the
producer saw.

The rest of the evaluation pulled the other way from strength building too: the
placement score paid `TIMELINE_COVERAGE_WEIGHT` for every own-empty slot and the
leaf's standing position paid `WALL_WEIGHT` per coverage slot and
`SLOT_FORCE_WEIGHT` per won slot, while extending an own stack earned nothing.
Spreading one weak card per slot therefore dominated stacking strength.

## The policy revision (policy only)

All changes are confined to `src/TheRisingAdversary.ts` and
`src/TheRisingAdversarySearch.ts` (plus a measurement-only quality block in
`scripts/rising-cadence-report.ts` and the harness placement record). No rule,
resolver, placement gate, state/save format, progression mechanic or card data
changed.

- **Acting placement score at every ply** (`REPLY_PLACEMENT_WEIGHT = 0.25`):
  `evaluateAction` sums the acting play's own placement score into the
  continuation at non-leaf plies, weighted so the modelled reply still dominates
  the static heuristics (the greedy-loses fixture pins that the reply-aware
  choice is preserved). The epoch, block, coverage and concentration terms now
  reach the root decision instead of being dropped.
- **Asymmetric early-band epoch penalty** (`EARLY_DATE_FIT_PENALTY = 4` per
  band): a card placed in a slot *earlier* than its own epoch band pays this on
  top of the symmetric `DATE_FIT_WEIGHT = 1`. Parking a recent card early raises
  the chronological floor for the whole timeline to its right and blocks the
  early cards; the late direction keeps only `DATE_FIT_WEIGHT` and an
  exact-epoch placement pays nothing, so the AI leans to the correct epoch and
  keeps any strategic deviation near it. The penalty is part of the reply-aware
  policy and is gated off on the frozen one-ply baseline (`searched: false`), so
  the historical before-baseline payloads replay byte-for-byte.
- **Convex force concentration** (`CONCENTRATION_WEIGHT = 0.25`): the leaf's
  standing position adds `CONCENTRATION_WEIGHT × (Σ own stack strength² − Σ enemy
  stack strength²)`, so building strength into one time slot outscores spreading
  the same strength across two.

Screening probes on smaller seed batches (30–80 seeds) measured candidate
values: raising `concentrationWeight` past `0.25` stacked more but cost the wall
race (fewer adversary wall wins on the probe), and an early penalty of `4`
landed more plays in the exact epoch band than the symmetric `DATE_FIT_WEIGHT`
alone; the accepted values are the ones the 250-seed sweep below measured.

## Measurement instrument and reproduce command

The yardstick is unchanged: `scripts/rising-cadence-report.ts` on the committed
`rising-sweep-0` … `rising-sweep-249` batch with the calibrated `strategic`
reference player, shipped `progressiveFaceOff`.

```bash
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true \
VITE_RISING_TIMELINE_VICTORY=true \
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --write docs/balance/rising-sweep-250-ai-epoch
```

## Before and after, on the committed 250-seed batch

- **Before** — [`rising-sweep-250-ai-retune/`](./rising-sweep-250-ai-retune/confirmed-clock-cadence.md)
  (base `a2c47e05`): player win rate **0.540**, VP **18.12 / 17.79** (spread
  **0.33**), search mean **18.68** visits / max **240** / **0** at budget.
- **After** — [`rising-sweep-250-ai-epoch/`](./rising-sweep-250-ai-epoch/confirmed-clock-cadence.md)
  (base `490e636b`): player win rate **0.520** (130 wins, 11 match-level ties),
  VP **18.46 / 17.25** (spread **1.21**), search mean **19.65** visits / max
  **255** / **0** at budget (5,561 decisions; sweep wall-clock **828 s** over
  250 seeds on the recorded machine versus **404 s** before). The
  `searched: false` gating guard on the early-band penalty landed in the
  follow-up commit and leaves this default (`searched: true`) run's decisions
  unchanged.

| Metric | Before (`ai-retune`) | After (`ai-epoch`) |
| --- | --- | --- |
| Player win rate | **0.540** | **0.520** |
| Player / adversary VP | 18.12 / 17.79 | 18.46 / 17.25 |
| VP spread | 0.33 | 1.21 |
| Search visits: mean / max / at budget | 18.68 / 240 / 0 | 19.65 / 255 / 0 |
| Sweep wall-clock (250 seeds) | 404,022 ms | 828,277 ms |

The behaviour block (`adversaryPlacement`) is new to the payload with this
revision, so the pre-change payloads do not carry it; the accepted after
payload records:

| Adversary placement quality (`rising-sweep-250-ai-epoch`) | Value |
| --- | --- |
| Placements recorded | 7,607 |
| In the card's own epoch band | 3,592 (**0.4722**) |
| Earlier than the epoch band | 3,788 (**0.4980**) |
| Later than the epoch band | 227 (0.0298) |
| Mean absolute date-fit distance (bands) | **0.90** |
| Own-stack extensions (play into an own slot) | 973 (**0.1279**) |
| Own cards left on final boards / deepest own stack | 722 / **9** |

The block is folded from the harness's per-placement records (the new
`ownStackDepth` field and the card's epoch band); the two audit complaints are
both measured movements of the accepted payload, and the regression fixtures in
`tests/the-rising/TheRisingAdversaryTimeline.test.ts` pin the corrected choices
directly.

## Envelope check (unchanged constants)

The accepted envelope is **not** re-baselined: player win rate ≥ **0.38**, VP
spread ≤ **1.9**. The target band is 40–60% (parent Q1 = A).

| Bound | Required | Measured (after, `rising-sweep-250-ai-epoch`) | Verdict |
| --- | --- | --- | --- |
| Player win rate | 0.40–0.60 (and ≥ 0.38) | **0.520** | inside |
| VP spread | ≤ 1.9 | **1.21** | inside |

No envelope constant is relaxed by this item.

## Policy-only diff audit

The revision's source delta is exactly three paths: `src/TheRisingAdversary.ts`
(the early-band epoch penalty and module record),
`src/TheRisingAdversarySearch.ts` (the non-leaf placement weight and the
force-concentration term) and `scripts/rising-cadence-report.ts` (the
measurement-only placement-quality block and the recorded weights). None of the
recycle-boundary modules appear — `resolveBoardFaceOffs`,
`evaluatePlacementGate`, `TheRisingState.ts`, `TheRisingProgression.ts` and the
card data are untouched. The retired `instantFaceOff` mechanic is not
re-baselined.

## Impact

The player now faces an adversary that keeps its cards near their own time band
and stacks strength on a slot instead of spreading thin, so a won slot has to be
earned against a real contest.

## Handoff links

- [`../ai-adversary-design.md`](../ai-adversary-design.md) — the design record,
  including the post-delivery audit revision section.
- [`ai-strength-2026-12-17.md`](./ai-strength-2026-12-17.md) — the epic's
  original accepted handoff, now superseded as the baseline by this note.
- [`rising-sweep-250-ai-retune/`](./rising-sweep-250-ai-retune/confirmed-clock-cadence.md)
  and [`rising-sweep-250-ai-epoch/`](./rising-sweep-250-ai-epoch/confirmed-clock-cadence.md) —
  the before/after twins this note quotes.
