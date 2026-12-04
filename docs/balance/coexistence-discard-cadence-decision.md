# Coexistence discard grind: resolution and accepted re-baseline

Work item: **RISE-0MVMX5GFK000AFFQ** — *Coexistence gate dead-ends matches into a
discard grind*. Evidence: the fresh 1,000-seed sweep committed in
[`rising-sweep-1000-post-coexistence/`](./rising-sweep-1000-post-coexistence/confirmed-clock-cadence.md).

This document closes the item's acceptance through its **second** branch — the
producer accepts the new cadence and the cadence targets are re-baselined — and
records why the first branch is unreachable: **the 1916-clock end no longer
exists**. It changes no rule; the mitigation it reports was delivered by the
items named below, and every figure here is copied from a committed JSON twin or
from a published decision record.

## The observation this item recorded

With the symmetric coexistence placement gate in place
(RISE-0MVLFQGU7002K8KY), a slot occupied by a card the candidate could never have
met can never be filled by the other side, and a discard cannot change the board.
Measured on the committed 250-seed batch after the gate landed — the committed
[`rising-sweep-250-clock/`](./rising-sweep-250-clock/confirmed-clock-cadence.md)
twin (`2aaec16`, the **removed clock mechanic**: historical, retained as removal
evidence):

- **211/250** matches ended by `deck-exhausted` (was 1/250); only 39 reached the
  `clock-1916` cap.
- 45 matches resolved a single board; median boards resolved 1; median end clock
  1469.
- **13,008 / 12,960** discards (player / adversary) — about **13,000 discards**
  per side across the sweep, i.e. ~52 per side per match; 172.84 player turns on
  average.

No illegal transitions, masked stalls or `stuck` outcomes were recorded — the
rules were coherent; the consequence was a balance/experience one. The parent
explicitly accepted the risk and deferred the mitigation to the discard item
(RISE-0MVLFNI8I004PK1B).

## Generation-by-generation evidence on the committed 250-seed batch

Every sweep below is the **same** committed 250-seed batch in a committed twin,
so the columns are directly comparable. The grind is visible only in the
**removed clock mechanic** column: the conveyor mechanics that ship have always
ended the batch on the `last-slot` rule, and the support/retune generations moved
the match length and the win rate while keeping that end mix.

| Committed twin | Mechanic / rule generation | `last-slot` | Deck exhausted | `clock-1916` | Discards per match (p / a) | Avg player turns |
| --- | --- | --- | --- | --- | --- | --- |
| [`rising-sweep-250-clock/`](./rising-sweep-250-clock/confirmed-clock-cadence.md) | `latestDeath` — **retired clock mechanic** | 0 | **211 (84.4%)** | 39 | **52.03 / 51.84** | 172.84 |
| [`rising-sweep-250-clock-support/`](./rising-sweep-250-clock-support/confirmed-clock-cadence.md) | `latestDeath` + support (uncapped) — retired | 0 | 146 (58.4%) | 104 | 38.29 / 38.56 | 147.10 |
| [`rising-sweep-250-progressiveFaceOff/`](./rising-sweep-250-progressiveFaceOff/confirmed-clock-cadence.md) | `progressiveFaceOff`, pre-support | **250 (100%)** | 0 | 0 | 0.99 / 1.43 | 26.05 |
| [`rising-sweep-250-progressiveFaceOff-support/`](./rising-sweep-250-progressiveFaceOff-support/confirmed-clock-cadence.md) | `progressiveFaceOff` + support (uncapped) | 249 (99.6%) | 1 (0.4%) | 0 | 2.31 / 2.77 | 35.86 |
| `rising-sweep-250-progressiveFaceOff-support-tuned` @ `01bbb37` (superseded, git history `5264f62`) | `progressiveFaceOff` + `+2` cap, pre-stacking-fix | 243 (97.2%) | 7 (2.8%) | 0 | 2.67 / 4.48 | 41.27 |
| [`rising-sweep-250-progressiveFaceOff-support-tuned/`](./rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md) | `progressiveFaceOff` + `+2` cap, post-stacking-fix — **shipping** | 243 (97.2%) | 7 (2.8%) | 0 | 3.76 / 3.62 | 42.09 |

Two conclusions this table settles:

1. **The grind was a property of the retired clock loop, not of the coexistence
gate on its own.** The gate made contested slots sparse; the clock loop then
turned that into board resolution + clock advance + refill, so matches that could
not fill a slot discarded until their decks ran out. Under the conveyor mechanics
the same batch ends `last-slot` — 250/250 before support, 249/250 after, 243/250
after the retune.
2. **The support cap and the stacking fix are balance tuning, not the grind's
fix.** They moved the win rate (0.308 → 0.516) and the VP spread into the
accepted envelope and lengthened matches slightly, and the discard volume is
~3–4 per side per match — one to two orders of magnitude under the clock era,
not at it.

## The mitigation chain that landed

The desired outcome was "decide and implement a mitigation … then re-baseline the
cadence targets". It was delivered as five changes, each owned by its own item
(none of them reopened this item's scope):

| Change | Item | Effect on the grind |
| --- | --- | --- |
| Discard action replaces the masked `pass` | RISE-0MVLJDZ3H008G5VY | Makes a side-full dead-end a legal action, so no match stalls; on its own it still discarded through to deck exhaustion. |
| Conveyor progression mechanics replace the per-board clock loop | RISE-0MVLFZZDM006YXPI / RISE-0MVM8CV06006B3AW (`progressiveFaceOff`), RISE-0MVN2V6YO002AHL4 (`instantFaceOff`) | Removes the board-resolution/clock-advance cycle the grind was made of: the same 250 seeds end `last-slot` instead of grinding. |
| Retire the death-date clock mechanic | RISE-0MVRZKAKN002SFWM | Removes the `1916` clock end entirely — AC1's first branch ("mostly reaches the 1916 clock end again") is **unreachable by construction**, not merely unmet. |
| Cap the supporting-actors bonus at `+2` per side per slot | RISE-0MVRN69VD006HXYF (decision: RISE-0MVR5OPTK006V05H / RISE-0MVRN6FNO0072D44) | Keeps face-off totals in the accepted envelope; the end mix stays `last-slot`-first (243/250). |
| Stop the adversary stacking into a face-off | RISE-0MVUWCAMF006KGWH | Restores the accepted win rate (0.308 → 0.516) after the retune; the end mix and discard envelope are unchanged. |

## The fresh 1,000-seed sweep

The [shared-timeline cadence decision](./shared-timeline-cadence-decision.md)
requires a **fresh 1,000-seed sweep and a new re-baseline** when a future rule
change materially moves the figures, naming the coexistence mitigation as the
example. That is this record. The sweep was generated on a clean tree at base
commit **`255132a`** with the committed report script, and is committed as
[`rising-sweep-1000-post-coexistence/`](./rising-sweep-1000-post-coexistence/confirmed-clock-cadence.md)
plus its JSON twin.

```bash
npx tsx scripts/rising-cadence-report.ts --seeds 1000 --compare \
  --write docs/balance/rising-sweep-1000-post-coexistence
```

- Sample: **1,000 seeds** (`rising-sweep-0` … `rising-sweep-999`) — the
  documented 1,000-seed batch, and a superset of the committed 250-seed batch.
  All pre-change sweep figures were measured with the **`legacy-single`** reference
  player — the constructive pre-seam opponent that never stacked contest cards
  (RISE-0MW3N3KUR003RUD6).
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`).
- Mechanic: **`progressiveFaceOff`** (the build-resolved shipped default), with
  `instantFaceOff` measured on the same batch for the like-for-like comparison.
- Driver/harness: `tests/the-rising/risingMatchHarness.ts` (`runHeadlessSweep`);
  its end reasons, discards and turns are the measurements the unit suite reads
  too, so the docs and the suite cannot drift apart.

### Before / after (same 1,000-seed batch, both sweeps recorded)

The "before" column is the accepted reference baseline of the shared-timeline
decision (`b129298`, clock mechanic — **historical: recorded under the removed
mechanic; retained as removal evidence**, so it cannot be regenerated on today's
tree). The "after" column is the committed post-coexistence twin.

| Metric (1,000 seeds, `progressiveFaceOff`) | Before (`b129298`, clock era) | **After (`255132a`, post-coexistence)** |
| --- | --- | --- |
| Ends on the `last-slot` rule | 0 (0.0%) | **975 (97.5%)** |
| Ends at the `1916` clock cap | 383 (38.3%) | **0 (0.0%) — the end no longer exists** |
| Ends by deck exhaustion | 617 (61.7%) | **25 (2.5%)** |
| Illegal transitions / masked stalls / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | **0 / 0 / 0 / 0** |
| Discards per match — player | 39.39 | **3.07** |
| Discards per match — adversary | 39.05 | **3.12** |
| Seeds with ≥ 1 discard | 987 (98.7%) | **803 (80.3%)** |
| Average player turns per match | 149.81 (p50 187) | **38.50 (p50 30, p90 58, max 229)** |
| Player wins (ties count as wins) / ties | — | **498 / 55** |
| Player win rate (ties count as wins) | 77.6% | **49.8%** |
| Ties | 118 (11.8%) | **55 (5.5%)** |
| Average victory points: player / adversary | 8.68 / 5.11 | **7.83 / 7.48 (spread 0.35)** |
| Average immediate face-offs per match | — | **8.607** |
| Average timeline shifts per match | — | **0.962** |

The before→after move is deliberately attributed to the **whole** chain, not to
the coexistence gate alone: the 1,000-seed "before" was recorded on a different
tree state (before the shared-timeline re-baseline's descendants, the support
bonus and the stacking fix), so the columns are a direction-of-travel record,
not a single-rule attribution. The like-for-like attribution of the discard
volume lives in the pinned item's own evidence
([`support-bonus-retune-decision.md`](./support-bonus-retune-decision.md) and
`git log` for RISE-0MVUWCAMF006KGWH).

### The committed 250-seed batch (the batch the unit suite runs)

The unit suite runs the first 250 seeds of that batch; its committed evidence is
the tuned twin
[`rising-sweep-250-progressiveFaceOff-support-tuned/`](./rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md)
(base commit `59b83bb`). Re-running the same 250 seeds on `255132a` reproduces it
**exactly** (verified 2026-10-30: the cadence, turns, outcomes and dead-end
blocks compare equal):

| Metric (250 seeds, `progressiveFaceOff`) | Observed | Accepted target |
| --- | --- | --- |
| Ends on the `last-slot` rule | 243 (97.2%) | **≥ 90%** |
| Ends by deck exhaustion | 7 (2.8%) | **≤ 10%** |
| Ends at the `1916` clock cap | 0 | **exactly 0** |
| Illegal transitions / masked stalls / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | **exactly 0** |
| Discards per match — player | 3.76 | **≤ 8** |
| Discards per match — adversary | 3.62 | **≤ 8** |
| Average player turns per match | 42.09 | **≤ 60** |
| Player win rate (ties count as wins) | 0.516 | 0.40–0.60 (retune envelope) |
| Average VP spread | 0.68 | ≤ 1 (retune envelope) |

## The decision — accept and re-baseline

**Accepted.** The shipping cadence is: **matches end on the `last-slot` rule, with
a small deck-exhaustion tail**; the `1916` clock cap is retired with its mechanic
and is no longer a target; the discard stays a normal legal action taken a few
times a match rather than a grind; and the retune envelope (player win rate
`0.40–0.60` with ties counted as wins, average VP spread `≤ 1`) is met.

**Decision basis (producer decisions this record applies, not new ones):**

- **2026-10-26, RISE-0MVP7W0ZZ000PM3I** — accept and re-baseline the cadence when
  a rule change moves it; a fresh 1,000-seed sweep plus a new re-baseline is the
  required path when the coexistence mitigation lands. This document is that
  path.
- **2026-10-27, RISE-0MVR5OPTK006V05H (Q1=A, Q3=A)** — the balance envelope and
  the magnitude-only tuning direction that the post-tune sweep now meets.
- **RISE-0MVRZKAKN002SFWM** — the producer-approved removal of the death-date
  clock, which retires the `1916` end AC1's first branch names.

The acceptance is recorded on RISE-0MVMX5GFK000AFFQ; if the producer rejects this
re-baseline, a **new tuning item** supersedes it and this record survives as
evidence only (it changes no rule, so nothing needs reverting).

### Rejected alternatives

| Alternative | Why it lost |
| --- | --- |
| Keep working until the sweep "mostly reaches 1916" | Impossible: the clock mechanic is gone (RISE-0MVRZKAKN002SFWM), so no build can record a `clock-1916` end. |
| Re-introduce a clock (or another fixed end cap) to restore the old cadence | Re-opens a producer-approved removal to satisfy a target that was written for the removed mechanic, and would need its own epic. |
| Resolve a never-meetable slot by force (auto-void or auto-win at placement time) | Changes the placement gate and the void rule that the coexistence epic pinned; the measured residual (2.5% of matches) no longer justifies a rule change. |
| Loosen the gate (allow non-coexisting contests) | Reverses the delivered coexistence rule (RISE-0MVLFQGU7002K8KY) and its whole-match invariants. |
| Leave the cadence targets unbounded and just document the numbers | A silent drift: the suite would not fail if the grind returned. The targets below are pinned instead. |

### Residual risks

- **The 2.5% deck-exhaustion tail is real.** Some seeds still grind to deck
  exhaustion (7 of the committed 250). That is accepted as the outlier band the
  target's `≤ 10%` headroom covers; it is not a stall (no `masked-stall`,
  `stuck` or `turn-cap` end appears in either sweep) and it is bounded by the
  committed targets, so a regression widens it and fails the suite.
- **`instantFaceOff` sat outside this decision's envelope.** Its own 1,000-seed
  figures (1,000/1,000 `last-slot`, win rate 0.693, VP 13.83 / 9.46) are owned by
  RISE-0MVPXOHUW0084KDL and recorded in the [balance README](./README.md); they
  are quoted here only for the like-for-like record and are not re-baselined by
  this decision. The mechanic was later retired
  ([decision record](./instantFaceOff-retirement-decision.md)); these figures are
  its era history.

## What would overturn this decision

- A rule change that moves the end-reason mix by more than the pinned bands
  above requires a **fresh sweep and a new re-baseline**, not a silent drift.
- Re-introducing a clock or other fixed end cap re-opens AC1's first branch and
  withdraws the "the clock end is retired" clause.
- Re-opening RISE-0MVR5OPTK006V05H re-opens the win-rate/VP envelope, which this
  cadence acceptance cites.

## Superseded end split (RISE-0MW7V58ZP0058NMI)

The end split this record accepts is **historical**: it was measured while the
last-slot trigger still ended matches. RISE-0MW7V58ZP0058NMI first retired that
trigger in favour of an **immobility** end (a side with no legal action — an
empty hand and an empty deck), then (producer answer 2026-11-12) made the
whole-timeline **wall** an end trigger as well (Q2=A): a single side completing
the wall ends the match immediately; the wall is no longer only a decider of a
finished match. The both/neither-walls fallback to the unchanged VP rule
(Q3=A) is retained. Re-measured on the committed 250-seed `progressiveFaceOff`
batch under the reference players, the batch now ends by deck exhaustion
(immobility) or by a completed wall (`timeline-control`), with the re-baselined
turn and discard figures recorded in the unit-suite bands of the same change.
The pre-change figures above remain as the record of how the previous cadence
was accepted; the pinned unit-suite bands were re-baselined in the same change.

## Traceability

- **RISE-0MVMX5GFK000AFFQ** — this item: the observation, the re-baseline
  decision and the pinned cadence targets.
- **RISE-0MVLJDZ3H008G5VY** — the discard action that replaced the masked `pass`.
- **RISE-0MVRZKAKN002SFWM** — the clock-mechanic removal that retires the `1916`
  end.
- **RISE-0MVR5OPTK006V05H** / **RISE-0MVRN69VD006HXYF** /
  **RISE-0MVRN6FNO0072D44** — the support bonus retune, its cap and its accepted
  re-measurement.
- **RISE-0MVUWCAMF006KGWH** — the adversary contested-slot stacking fix.
- **RISE-0MVP7W0ZZ000PM3I** — the shared-timeline cadence re-baseline decision
  whose "what would overturn this" clause this record satisfies.
- Evidence:
  [`rising-sweep-1000-post-coexistence/`](./rising-sweep-1000-post-coexistence/confirmed-clock-cadence.md)
  (this sweep) and
  [`rising-sweep-250-progressiveFaceOff-support-tuned/`](./rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md)
  (the committed 250-seed twin the unit suite's targets are measured against).
