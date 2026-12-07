# Retire advantage: only give up a timeline slot the AI can plausibly refill

Work item: **RISE-0MX0IGODG009WP74** — *The AI is too eager to discard from the
timeline*. Child slices: **RISE-0MX0NW2GL000PRW1** (the advantage gate) and
**RISE-0MX0NW3OT003SRJ5** (this measured re-baseline).

Evidence: the fresh 250-seed sweeps committed in
[`rising-sweep-250-retire-advantage/`](./rising-sweep-250-retire-advantage/confirmed-clock-cadence.md)
(`progressiveFaceOff`, the shipped mechanic) and
[`rising-sweep-250-retire-advantage-sensitivity/`](./rising-sweep-250-retire-advantage-sensitivity/weight-sensitivity.md)
(the weight-sensitivity grid around it). Both were measured on the **current
shipped tree** — which includes the draw-and-play two-step turn
(RISE-0MX1TETZA009I0AG) that landed while this item was being re-baselined — and
both record their clean base commit in their own payloads. The pre-change twins
[`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)
and
[`rising-sweep-250-strategic-player-sensitivity/`](./rising-sweep-250-strategic-player-sensitivity/weight-sensitivity.md)
stay byte-identical as history. History is annotated, never rewritten.

## What changed

The adversary's **retire rung** used to fire whenever no hand card had a legal
ordered placement and removing one of its own uncontested stacks unblocked one —
it never asked whether the freed slot would be retaken. The producer saw the AI
retire slot 3, never refill it, and later retire slot 4: it dismantled its own
wall one stuck turn at a time while only its hand progressed.

Because a card in **every** slot is itself a win condition (timeline victory) and
a placed card carries its strength and chronological bonus, an unreplaced retire
is a straight loss of tempo, board position and the wall race — strictly worse
than discarding a dead hand card, which could not be played anyway. The rung now
requires an unblocked card **and** a plausible refill:

- **`evaluateSlotRetakeExpectation`** projects the freed slot through the shared
  ordering gate and counts the remaining deck's cards that would fit it;
- the estimate is `1 − C(N−K, h) / C(N, h)` over `h = min(RETAKE_HORIZON_DRAWS,
  N)` draws, with a hand card already placeable as it stands reporting `1` and a
  permanently unfillable slot reporting `0`;
- the chooser returns a slot only when the estimate clears
  **`RETAKE_ADVANTAGE_THRESHOLD`**; otherwise the rung returns `null` and the
  turn falls through to the existing discard escape.

No rule changed: the retire action, its legality gate, its transcript event and
the player's gesture are untouched. Both constants are exported, documented and
overridable through `AdversaryTurnOptions` (`retireAdvantageThreshold`).

## Harness parity

`options.retire` still models the **rung** on both sides: the harness player
proxy keeps the shipped unblocking rule (`playerChooseRetire`) and does **not**
adopt the advantage gate. The gate is adversary **policy**, not a rule, so giving
the benchmark player the same forward estimate would mix two changes into one
before/after reading (the parity precedent is RISE-0MWKLL5IN007W3M1). This keeps
the committed cadence attribution clean: only the adversary's choice changed.

## Before / after on the current shipped tree, 250-seed batch

Every column is the same committed `rising-sweep-0` … `rising-sweep-249` batch,
the shipped ruleset (including the draw-and-play turn) and the `strategic`
reference opponent.

| Metric | `progressiveFaceOff` before | after |
| --- | --- | --- |
| Committed twin | [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md) | [`rising-sweep-250-retire-advantage/`](./rising-sweep-250-retire-advantage/confirmed-clock-cadence.md) |
| Player win rate (level standing counts as a win) | 0.536 | **0.520** |
| Average VP (player / adversary) | 15.64 / 14.01 | 16.15 / 14.86 |
| VP spread (player − adversary) | 1.63 | **1.29** |
| Average player turns | 148.25 | **154.44** |
| Ends by `deck-exhausted` | **58** | **68** |
| Ends by completed wall (`timeline-control`) | 192 | 182 |
| Average immediate face-offs | 27.344 | 28.484 |
| Resolved face-offs | 6 836 | 7 121 |
| Match-level ties | 19 | 19 |
| Discard-pile totals (player / adversary) | 2 941 / 4 038 | 3 144 / 4 213 |
| **Retire actions (player / adversary)** | 1 470 / 987 | **1 582 / 981** |
| Player stacking rate | 0.113 | 0.1101 |
| Deep-contest placements (threshold 2) | 295 | 309 |
| Masked stalls / `stuck` / `turn-cap` / illegal transitions | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |

No deadlock, masked stall, `stuck`, `turn-cap` or illegal transition appears in
either batch.

## The envelope verdict — accepted with an explicit AC4 override

- **Player win rate 0.520** is above the accepted floor of **0.38** and inside the
  0.40–0.60 band.
- **VP spread 1.29** is inside the accepted ceiling of **1.9** (it narrows from
  1.63).
- **The end mix and turn length move the wrong way:** `deck-exhausted` ends rise
  from 58 to 68 and average turns from 148.25 to 154.44 (+4.2%). Parent AC4 names
  a `deck-exhausted` or turn-length regression as a **rejection criterion** for
  the decision record.

**Decision: accept the re-baseline, with an explicit override of the AC4
rejection criterion (producer decision 2 on RISE-0MX0IGODG009WP74).** The
producer reviewed these current-tree figures and ruled that correcting the
self-defeating wall dismantling the defect describes is worth the modest end-mix
shift: the completed wall remains the dominant end (182 of 250), the win rate and
VP spread stay inside the accepted envelope, and the shift is four percentage
points of the batch, not a wholesale change of shape. The earlier
pre-draw-and-play measurement (deck-exhausted 71 → 67) is retained in the
producer-decision history on the work item, but it is **superseded** by this
current-tree reading.

## The retired `instantFaceOff` mechanic

`instantFaceOff` is retired, and its balance evidence and reproduction tests were
removed as retired history (RISE-0MX4ITRMY009I1GH). By producer decision on
RISE-0MX0IGODG009WP74 the retired mechanic is therefore **no longer reproduced
against the live policy** and never acts as a live baseline; the retirement
record stays as history. The gate's effect on that mechanic is not re-measured
here — the shipped `progressiveFaceOff` mechanic is the one re-baselined.

## Reproduction

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-retire-advantage
```

The weight-sensitivity twin is regenerated with `--weight-sensitivity` against
the same batch and policy.

## Provenance

- **Producer decisions (RISE-0MX0IGODG009WP74):** (1) the shipped
  `progressiveFaceOff` re-baseline is accepted; (2) the **current-tree**
  end-mix/turn-length regression is explicitly accepted as an override of the AC4
  rejection criterion; (3) the retired `instantFaceOff` evidence stops being
  reproduced against the live policy; (4) the weight-sensitivity corpus is
  re-pinned to the gate-on figures, including the `tempox0.5` cell.
- Interaction note: the draw-and-play turn (RISE-0MX1TETZA009I0AG) landed during
  this item and reversed the sign of the end-mix effect; this record measures the
  reconciled tree.
- Predecessor: [`retire-cadence-decision.md`](./retire-cadence-decision.md)
  (the rung's introduction) and
  [`unplayable-discard-cadence-decision.md`](./unplayable-discard-cadence-decision.md)
  (the discard advantage comparison this gate parallels).
