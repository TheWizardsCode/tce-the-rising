# Retire parity: the harness measures the action and the cadence is re-baselined

> **Historical baseline — superseded by the symmetric damage-exchange ruleset.**
> The `rising-sweep-250-retire-parity{,-instantFaceOff}` payloads were measured
> at base `959c84a` **before** the face-off rules replacement
> (RISE-0MWKP0SOS003607R). The figures below are the record of that re-baseline
> and are no longer reproducible on the shipped tree; the current-tree baseline
> is recorded in [`face-off-damage-exchange-decision.md`](./face-off-damage-exchange-decision.md)
> and reflected in the regenerated
> [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)
> payloads (RISE-0MWT9SM3M0003GC3). History is annotated, never rewritten.

Work item: **RISE-0MWKLL5IN007W3M1** — *Harness parity for retiring on both sides
and cadence evidence re-pin*. Parent: **RISE-0MWJNKOGN006RSS0** — *Allow a player
to discard a card from the timeline*.

Evidence: the fresh 250-seed sweeps committed in
[`rising-sweep-250-retire-parity/`](./rising-sweep-250-retire-parity/confirmed-clock-cadence.md)
(`progressiveFaceOff`) and
[`rising-sweep-250-retire-parity-instantFaceOff/`](./rising-sweep-250-retire-parity-instantFaceOff/confirmed-clock-cadence.md)
(`instantFaceOff`), both recorded at clean base commit `959c84a`.

This document follows the precedent of
[`coexistence-discard-cadence-decision.md`](./coexistence-discard-cadence-decision.md):
a fresh committed sweep, the before/after figures, and the **accepted
re-baseline**. It changes no rule. What moved is the **measuring instrument**,
not the game.

## What changed

The retiring action landed for both sides (RISE-0MWKLL1DN003563D for the rules,
RISE-0MWKLL48T000UUOO for the adversary). The headless match harness is the
instrument every committed cadence and balance figure was measured with, so it
now models the action for both sides as the parent's constraint requires:

- **Adversary** — the `retire` rung arrives through `playAdversaryRound`; the
  harness records the action and the whole stack it moved.
- **Player proxy** — the retire is taken only in the branch where the proxy
  previously **discarded** (no legal ordered placement and no legal draw) and
  only when retiring an own uncontested stack **unblocks** a hand card — the same
  unblocking rule the adversary's rung uses. It never invents a strategic choice
  the benchmark player never made.
- **`'legacy-single'` is exempt.** The historical committed batches were measured
  before the action existed, so that profile (and an explicit `retire: false`
  pin) keeps them byte-for-byte reproducible. The pre-retire strategic payloads
  are reproduced the same way.

Because the action replaces a discard in the very branch where the discard was
the escape, the harness's statistics had to change: a match that used to consume
turn after turn discarding now unblocks itself by retiring a stack. The
statistics stay honest — the action is counted per side from the harness's own
records, never inferred from a discard pile that also holds hand discards and
face-off losers.

## Before / after on the committed 250-seed batch

Every column is the same committed `rising-sweep-0` … `rising-sweep-249` batch,
the shipped ruleset (attrition, support sweep, timeline victory and loser
attenuation all on) and the `strategic` reference opponent. Both payloads record
their own reproduce command; the "before" twins are history and were **not**
rewritten.

| Metric | `progressiveFaceOff` before | after | `instantFaceOff` before | after |
| --- | --- | --- | --- | --- |
| Committed twin | [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md) | [`rising-sweep-250-retire-parity/`](./rising-sweep-250-retire-parity/confirmed-clock-cadence.md) | [`rising-sweep-250-strategic-player-instantFaceOff/`](./rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.md) | [`rising-sweep-250-retire-parity-instantFaceOff/`](./rising-sweep-250-retire-parity-instantFaceOff/confirmed-clock-cadence.md) |
| Base commit | `de13142` | `959c84a` | `de13142` | `959c84a` |
| Ends by `deck-exhausted` | 202 | **72** | 222 | **101** |
| Ends by completed wall (`timeline-control`) | 48 | **178** | 28 | **149** |
| Average immediate face-offs | 31.648 | 30.92 | 44.352 | 42.368 |
| Average timeline shifts | 1.088 | 1.512 | 8.68 | 8.78 |
| Resolved face-offs | 7 912 | 7 730 | 11 088 | 10 592 |
| Average player turns | 199.82 | **166.13** | 270.56 | **243.69** |
| Player win rate (level standing counts as a win) | 0.744 | **0.528** | 0.948 | 0.948 |
| Match-level ties | 14 | 23 | 3 | 1 |
| Average VP (player / adversary) | 21.69 / 14.57 | 16.54 / 16.18 | 48.52 / 26.12 | 51.72 / 26.00 |
| Discard-pile totals (player / adversary) | 7 254 / 8 111 | 3 494 / 4 595 | 12 498 / 15 643 | 8 653 / 11 694 |
| **Retire actions (player / adversary)** | — (not modelled) | **1 687 / 1 200** | — (not modelled) | **1 044 / 2 186** |
| Seeds on which the retire fired | 0 (not modelled) | **246 / 250** | 0 (not modelled) | **250 / 250** |
| Player stacking rate | 0.067 | 0.1041 | 0.1379 | 0.1752 |
| Deep-contest placements (threshold 2) | 317 | 358 | 312 | 384 |
| Masked stalls / `stuck` / `turn-cap` / illegal transitions | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |

### Reading the movement

- **The batch ends later in the wall, not in immobility.** A side that used to
  spend its turn discarding now retires a blocking stack, unblocks its hand and
  keeps filling the timeline, so `deck-exhausted` ends drop from 202 to 72
  (`progressiveFaceOff`) and 222 to 101 (`instantFaceOff`), with the completed
  wall taking the difference. That is the honest consequence of modelling an
  action the game actually offers.
- **The player's win rate in `progressiveFaceOff` falls from 0.744 to 0.528**
  and the VP spread narrows from 7.12 to 0.36. Retiring costs a turn, and the
  adversary uses the same escape, so the pre-change player edge was partly an
  artefact of the instrument's inability to unblock. `instantFaceOff` is
  unchanged at 0.948 (its disqualifying player edge is the known, separately
  tracked breach — see the residual risks).
- **The discard-pile totals fall** even though the field has always measured
  pile length rather than discard actions: retired cards go to the same face-up
  piles and fewer turns are spent discarding. The per-side **retire counters**
  are the new, attributable figures and are counted from the harness's own
  action records.
- **No new dead-end appears.** Zero masked stalls, zero `stuck`, zero `turn-cap`
  and zero illegal transitions on both mechanics — the retire is taken only
  through the rules transition, which refuses it atomically when it is illegal.

## The decision — accept and re-baseline

The producer's constraint on the parent was that *"the headless match harness must
model the retire decision for both sides so its statistics stay honest"*: a
harness that ignored an action the shipped game offers would understate the
timeline escape and overstate both the dead-end pressure and the player's edge.
The re-baseline is therefore **accepted**:

1. The fresh `rising-sweep-250-retire-parity{,-instantFaceOff}` payloads are the
   new committed evidence for the strategic cadence.
2. `tests/the-rising/TheRisingMechanicCadence.test.ts` is re-pointed to those
   payloads; its re-driven 250-seed sweep must reproduce their aggregates.
   *(Superseded: the suite was re-pointed again to the symmetric
   damage-exchange regeneration —
   `rising-sweep-250-strategic-player{,-instantFaceOff}` — by
   RISE-0MWT9SM3M0003GC3, the rule change that retired the passive capped
   support and winner-pays attrition. The suite is alive and still re-drives
   the 250-seed batch; the accepted `progressiveFaceOff` / `legacy-single`
   cadence bands are pinned separately by
   `tests/the-rising/TheRisingCadenceBands.test.ts` on the evidence recorded
   under `docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin/` —
   RISE-0MWX1XQJH001NUUY.)*
3. `tests/the-rising/rising-cadence-evidence.test.ts` gains a retire-parity block
   that pins the fresh payloads (clean base, batch, opponent, retire counters,
   zero-stall escapes) and reproduces their named sub-batch **with the retire
   modelled** — the re-baseline is the current harness's own output.
4. The pre-retire payloads are **not rewritten**: they remain history, labelled
   `strategic`, and their reproduction specs now pin `retire: false` so the
   historical figures stay executable.

### Rejected alternatives

- **Rewrite the pre-retire payloads in place.** Rejected: the corpus convention
  (RISE-0MW3N3KUR003RUD6) is that history is annotated, never rewritten, so a
  decision made last month must not silently acquire a different number.
- **Keep the retire pinned off in the default harness.** Rejected: it is the
  dishonest-instrument outcome the parent constraint forbids, and it would leave
  the retire uncounted in every future sweep.
- **Model a *strategic* player retire (choose to retire whenever it pays).**
  Rejected for this slice: it would invent a benchmark decision the proxy never
  made and break the reproducibility of every historical batch. The minimal,
  auditable model is the discard branch's symmetric escape, which is what the
  work item records as revisitable (PD7).

### Residual risks

- **Retiring is frequent on the strategic batch** (1 687 / 1 200 actions under
  `progressiveFaceOff`). The proxy retires whenever the unblocking rule fires;
  a future policy item may want a narrower appetite, but that is a player-policy
  question, not a harness-parity one.
- **`instantFaceOff`'s player edge is still 0.948 with a 25.72 VP spread.** That
  breach predates this change (0.948 / 22.40 before) and is owned by the balance
  retune (RISE-0MWC9J1OD001CT26); this item does not touch a rule.
- **The discard-pile totals are not action counts** and never were. The new
  retire counters are the attributable figures; a future clean-up could rename
  the pile metric, which is deliberately out of scope here.
- **The weight-sensitivity grid and the current-configuration envelope verdict**
  remain measured on the pre-retire payloads. Their reproduction specs pin
  `retire: false`, so those historical readings stay executable; re-measuring the
  grid is a balance-review action, not a harness-parity one.

## What would overturn this decision

- A rule change to the retire (cost, eligibility, or the unblocking rule) — the
  probes above would move and a fresh sweep would be needed.
- A player-policy change to the retire appetite (the reference opponent's
  decision seam), which would move the stacking and win-rate figures.
- Evidence that the retire in the proxy disguises a stall: the zero masked-stall
  and zero illegal-transition pins exist precisely to catch that.

## Traceability

- **RISE-0MWJNKOGN006RSS0** — parent epic: allow a player to discard a card from
  the timeline (AC6 adversary symmetry, AC10 full suite).
- **RISE-0MWKLL1DN003563D** — the retire rules, state, transcript and
  persistence slice.
- **RISE-0MWKLL48T000UUOO** — the adversary retire decision, chooser and turn
  action (`adversaryChooseRetire`, `adversaryRetireCard`, PD4 rung).
- **RISE-0MWKLL5IN007W3M1** — this item: harness parity for both sides, per-side
  retire counters in the sweep and the report, and the re-pinned cadence
  evidence.
- **RISE-0MVMX5GFK000AFFQ** — the coexistence/discard cadence decision whose
  evidence discipline this document follows.
- **RISE-0MVLJDY46000S9I7** — the discard action the retire mirrors on the
  timeline.
- **RISE-0MWC9J1OD001CT26** — the balance retune that owns the remaining
  `instantFaceOff` breach.

MEASUREMENT-ONLY: this document records a re-baselined measuring instrument; it
changes no rule and selects no balance candidate.
