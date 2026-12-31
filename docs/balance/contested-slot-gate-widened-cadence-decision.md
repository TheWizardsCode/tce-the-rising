# Widened contested gate — balance reading re-measured

Work item: **RISE-0MY7JYPLR007U5Y6** — *Re-measure the balance evidence corpus
pins for the widened contested gate* (blocking follow-up discovered while
implementing **RISE-0MY67343I006PUSX**).

The rule change in **RISE-0MY67343I006PUSX** widens the placement gate to the
**whole opposing stack**: a contested play is legal only when every card of the
play coexists with **every** member of the opposing stack, not just the top
card (`canPlaceFromHand` / the gate helper in `src/TheRisingRules.ts`). Contests
the gate used to admit — a play that met the top card but not a buried stack
member — are now refused. Every committed evidence sweep therefore plays
differently, and the corpus pins measured before the gate went red. This record
records the re-measured reading and the before/after figures; **no rule, weight,
band or envelope constant is changed by this item.**

## How it was measured

- **Measurement base commit:** `2e0bb1e4` (clean, no `-dirty`). That commit
  carries the widened gate verbatim from RISE-0MY67343I006PUSX worktree
  (`5b9a1b0a`) plus the chunk-parallel seed-sweep scripts (`2e0bb1e4`) that
  make the corpus regeneration finish on the 16-core host. The per-seed
  determinism is unchanged, so the same seeds produce the same figures.
- **Base-commit rule:** the `baseCommit` recorded in every payload is the clean
  commit that carries the widened gate; every `.json` / `.md` twin was
  regenerated together by its recorded command.
- **Harness / driver:** unchanged — `tests/the-rising/risingMatchHarness.ts`,
  `scripts/rising-cadence-report.ts` and `scripts/rising-moments-sweep.ts`.
- **Corpus re-measured (nine payloads):**
  `rising-sweep-250-strategic-player`, `rising-sweep-250-final-chance`,
  `rising-sweep-250-final-chance-wall-off`, `rising-sweep-1000-final-chance`,
  `rising-sweep-1000-final-chance-wall-off`,
  `rising-sweep-250-retire-advantage`,
  `rising-sweep-250-retire-advantage-sensitivity`, `rising-sweep-250-key-moments`
  and `rising-sweep-250-progressiveFaceOff-cadence-pin`.

## Before / after — the reading moves

### `progressiveFaceOff`, strategic player, 250 seeds

The same measured configuration is committed as
`rising-sweep-250-strategic-player`, `rising-sweep-250-final-chance` and
`rising-sweep-250-retire-advantage`.

| Metric (250 seeds) | Before (gate as measured at `f0f1966b`) | After (`2e0bb1e4`) |
| --- | --- | --- |
| Player win rate (ties count as wins) | 0.564 (141 wins, 17 ties) | **0.528** (132 wins, 13 ties) |
| Average VP: player / adversary | 18.22 / 16.85 | **17.70 / 16.82** |
| VP spread \|player − adversary\| | 1.37 | **0.88** |
| Average player turns | 170.65 | **174.74** |
| Resolved face-offs | 7938 | **7908** |
| Ends by deck exhaustion | 92 (36.8%) | **99 (39.6%)** |
| Face-off tie rate | 24.2% | **24.9%** |
| Multi-card non-winning contest admissions | 53 | **50** |
| Contest stacks (armed) | 372 | **366** |
| Deep contest placements (armed) | 344 | **341** |
| Player stacking rate | 0.1034 | **0.1032** |
| Disarmed-trigger player win rate | 0.84 | **0.816** |
| Trigger win-rate penalty (armed − disarmed) | −0.276 | **−0.288** |

Zero `masked-stall`, `stuck`, `turn-cap` or illegal-transition outcomes on both
readings — the gate refuses contests without stranding either side.

### Final-chance arms

The armed arms carry the same `progressiveFaceOff` strategic configuration, so
the gate moves the wall reading too; the wall-off arms move as well.

| Arm | Metric | Before | After |
| --- | --- | --- | --- |
| 250 armed | granted / broken / survived | 272 / 114 / 158 | **264 / 113 / 151** |
| 250 armed | break rate / survival rate | 41.9% / 58.1% | **42.8% / 57.2%** |
| 250 armed | matches with >1 grant (max per match) | 59 (6) | **63 (6)** |
| 250 armed | VP player / adversary (spread) | 18.22 / 16.85 (1.37) | **17.70 / 16.82 (0.88)** |
| 250 wall off | VP player / adversary (spread) | 28.13 / 23.64 (4.49) | **26.14 / 22.97 (3.17)** |
| 250 wall off | win rate | 0.656 | **0.608** |
| 1,000 armed | granted / broken / survived | 1102 / 477 / 625 | **1125 / 518 / 607** |
| 1,000 armed | break rate / survival rate | 43.3% / 56.7% | **46.0% / 54.0%** |
| 1,000 armed | matches with >1 grant (max per match) | 231 (8) | **258 (8)** |
| 1,000 armed | VP player / adversary (spread) | 18.57 / 16.60 (1.97) | **17.85 / 16.57 (1.28)** |
| 1,000 armed | win rate | 0.570 | **0.544** |
| 1,000 wall off | VP player / adversary (spread) | 28.01 / 23.02 (4.99) | **26.75 / 22.65 (4.10)** |
| 1,000 wall off | win rate | 0.665 | **0.644** |

The four arms still end only on rule-driven ends (zero masked stalls, `stuck` or
`turn-cap`), and the wall-off structural zeros are unchanged.

### Key-moments 1–2 sweep

| Metric | Before | After |
| --- | --- | --- |
| Baseline arm face-offs / tie rate | 7748 / 24.1% | **7678 / 24.9%** |
| Baseline arm mean \|margin\| | 1.6427 | **1.6394** |
| Baseline arm player win rate / VP spread | 0.552 / 1.452 | **0.504 / 0.8** |
| Moments arm face-offs / tie rate | 8335 / 22.5% | **8208 / 22.4%** |
| Moments arm player win rate / VP spread | 0.848 / 9.872 | **0.852 / 10.108** |
| Tie-rate delta (moments − baseline) | −1.60 pp | **−2.53 pp** |
| Total removed delta (moments − baseline) | −5 | **−148** |

The qualitative finding — the moments arm lowers the tie rate and shifts the
margin distribution — is unchanged; the magnitudes move because refused
contests reduce face-offs on both arms.

### Weight-sensitivity grid (`retire-advantage-sensitivity`)

The grid still reports the stacking/trigger finding as **weight-robust**
(`robust: true`, existence in every one of the 17 cells), with the ranges moved:

| Verdict figure | Before | After |
| --- | --- | --- |
| Stacking rate (min / max / default) | 0.0538 / 0.1088 / 0.1034 | **0.0528 / 0.1091 / 0.1032** |
| Mean stack depth (min / max / default) | 1.2025 / 1.2847 / 1.2775 | **1.203 / 1.2972 / 1.2884** |
| Contest stacks (min / max / default) | 280 / 387 / 372 | **281 / 387 / 366** |
| Deep-contest placements (min / max / default) | 258 / 358 / 344 | **252 / 362 / 341** |

### Cadence pin (`legacy-single`) — bands unchanged

`rising-sweep-250-progressiveFaceOff-cadence-pin` is measured with the
`legacy-single` opponent, which never stacks, so the widened gate admits no
contest it played differently. Its measured figures are **unchanged**
(headline: 183.42 player turns, 0.472 win rate, 12.10 / 13.35 VP, 0 `stuck` /
`masked-stall` / `turn-cap` outcomes); only the recorded `baseCommit` /
`generatedAt` / `wallClock` metadata moved. `TheRisingCadenceBands.test.ts`
therefore keeps its bands and remains satisfied — **no band is re-tuned or
widened**.

## Verdict

- **The widened contested gate changes the balance reading.** On the shipped
  `progressiveFaceOff` strategic batch the player win rate falls **0.564 →
  0.528** (**−3.6 pp**) and the VP spread narrows **1.37 → 0.88**. The matches
  get slightly longer (170.65 → 174.74 turns) and end by deck exhaustion a
  little more often (36.8% → 39.6%), because refused contests remove some
  face-offs. This is the expected direction for a gate that refuses contests.
- **Every accepted envelope still holds.** 250-seed strategic win rate 0.528 ≥
  0.38 and VP spread 0.88 ≤ 2.0; 1,000-seed final-chance arm 0.544 ≥ 0.38 and
  spread 1.28 ≤ 2.0. The pinned cadence bands are unchanged and satisfied.
- **No compensating retune is taken.** The gate change stands as delivered by
  RISE-0MY67343I006PUSX; a future retune would be its own decision, recorded as
  a new historical entry (never a silent overwrite).
- **History is annotated, never silently rewritten.** The pre-gate figures are
  preserved here, in the README's earlier entries and in the per-sweep
  markdown narrative; this record is the new entry for the widened-gate era.

## Reproduce

Each payload's `generation.command` is the exact recorded invocation. The
eight re-measured arms:

```bash
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --trigger-companion --one-ply --write docs/balance/rising-sweep-250-strategic-player
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --trigger-companion --one-ply --write docs/balance/rising-sweep-250-retire-advantage
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --one-ply --write docs/balance/rising-sweep-250-final-chance
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=false npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --one-ply --write docs/balance/rising-sweep-250-final-chance-wall-off
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 1000 --seed-prefix rising-sweep --player-policy strategic --one-ply --write docs/balance/rising-sweep-1000-final-chance
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=false npx vite-node --script scripts/rising-cadence-report.ts --seeds 1000 --seed-prefix rising-sweep --player-policy strategic --one-ply --write docs/balance/rising-sweep-1000-final-chance-wall-off
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --weight-sensitivity --one-ply --write docs/balance/rising-sweep-250-retire-advantage-sensitivity
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --retire-advantage-threshold 0 --one-ply --write docs/balance/rising-sweep-250-key-moments
```

The cadence pin is the `legacy-single` arm of the same driver:

```bash
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy legacy-single --one-ply --write docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin
```

## Traceability

- **RISE-0MY7JYPLR007U5Y6** — this re-measurement (discovered while
  implementing RISE-0MY67343I006PUSX).
- **RISE-0MY67343I006PUSX** — the widened contested gate rule change that
  caused the reading to move.
- **RISE-0MX1TBYQ4005NWI3** — the final-chance rule and the 2.0 VP-spread
  ceiling these four arms are measured against.
- **RISE-0MXDQLJRM005PFF3** — the final-chance survival observation record
  (`final-chance-survival-observation.md`), re-measured here.
- **RISE-0MXVURZJ8006UWA7** — the 68-card deck retune that previously
  re-recorded the same corpus.
- **RISE-0MWX1XQJH001NUUY** — the pinned cadence bands
  (`TheRisingCadenceBands.test.ts`), unchanged and still satisfied.
- **RISE-0MVRMIF0T008A72W / RISE-0MVRN4V5H0015D7M** — the earlier
  contested-slot gate decisions; this record is the widened-gate successor.
