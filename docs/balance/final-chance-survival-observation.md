# Final-chance wall survival and break — observation (RISE-0MXDQLJRM005PFF3)

**Measurement only.** This record reports how a completed whole-timeline wall
behaves under the **final-chance** rule (**RISE-0MX1TBYQ4005NWI3**): the wall is
a near-win the opponent can answer with one final turn, which either **breaks**
it (a win or a tie) or leaves it **survived**. **No VP, face-off or wall-value
retune is made here** — a retune suggested by these figures is a separate
decision and a new work item.

## What was measured

The counters are the harness's existing **per-match** records
(`tests/the-rising/risingMatchHarness.ts`): `finalChancesGranted`,
`finalChancesBroken` and `finalChancesSurvived`, folded by `runHeadlessSweep`
into a batch `finalChances` summary. The report aggregates them; it never
re-derives a break or a survival from board state or from the end-reason split,
and a surviving `timeline-control` end is reported **beside** the counters
because it need not be a survived final chance (an immobile opponent also ends
there).

The two rates are:

- **Break rate** = `broken / granted` — how often a completed wall is
  **answered** by the opponent's final turn.
- **Survival rate** = `survived / granted` — how often the wall **holds**.

The instrument is the build-resolved `progressiveFaceOff` ruleset with the
harness's default **`strategic`** reference player on the committed
`rising-sweep-0` … `rising-sweep-<n-1>` batch. Each arm is a separate build-flag
invocation (`VITE_RISING_TIMELINE_VICTORY` is read at build time), and the
report records the flag arm in its `generation` metadata.

## The four committed arms

| Arm | Directory | Seeds | Wall | Matches | Granted | Broken | Survived | Break rate | Survival rate | Max per match | Matches >1 grant | Surviving-wall ends | Deck-exhausted ends |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 250 armed | [`rising-sweep-250-final-chance/`](./rising-sweep-250-final-chance/confirmed-clock-cadence.md) | 250 | on | 250 | 298 | 143 | 155 | 48.0% | 52.0% | 8 | 61 | 155 | 95 |
| 250 wall off | [`rising-sweep-250-final-chance-wall-off/`](./rising-sweep-250-final-chance-wall-off/confirmed-clock-cadence.md) | 250 | off | 250 | 0 | 0 | 0 | — (structural) | — (structural) | 0 | 0 | 0 | 250 |
| 1,000 armed | [`rising-sweep-1000-final-chance/`](./rising-sweep-1000-final-chance/confirmed-clock-cadence.md) | 1000 | on | 1000 | 1187 | 561 | 626 | 47.3% | 52.7% | 8 | 252 | 626 | 374 |
| 1,000 wall off | [`rising-sweep-1000-final-chance-wall-off/`](./rising-sweep-1000-final-chance-wall-off/confirmed-clock-cadence.md) | 1000 | off | 1000 | 0 | 0 | 0 | — (structural) | — (structural) | 0 | 0 | 0 | 1000 |

The **wall-off** arms are the wall-free baseline: with
`VITE_RISING_TIMELINE_VICTORY=false` there is no wall to complete, so the
granted/broken/survived counters are **zero by construction**. That zero is
structural — it is not a measured 0% survival rate, and the rendered report
labels the arm and states that no rate exists.

## Wall survival and break reading

- **On 250 seeds**, a completed wall is answered **48.0%** of the time
  (143 of 298 grants) and survives **52.0%** (155).
- **On 1,000 seeds**, it is answered **47.3%** of the time (561 of 1187) and
  survives **52.7%** (626).
- The figure is therefore **stable between the two batch sizes** (within 0.7
  points): roughly **one completed wall in two is actually answered** by the
  opponent's final turn. The break/survival split is not a rare corner.

## Wall / break / rebuild loop evidence

The per-match grant distribution is the loop evidence: a rebuilt wall grants a
fresh single chance, so more than one grant in a match means a wall was broken
(or survived and rebuilt) and then completed again.

| Chances granted in the match | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 250-seed armed matches | 68 | 121 | 37 | 9 | 7 | 4 | 1 | 2 | 1 |
| 1,000-seed armed matches | 275 | 473 | 146 | 52 | 25 | 13 | 12 | 3 | 1 |

- The **maximum is 8** final chances granted in one match at both batch sizes —
  the loop is real and bounded, not endless.
- **61 of 250** armed matches (24.4%) and **252 of 1,000** (25.2%) record **more
  than one** grant, so a break leading to a rebuild is a normal outcome, not an
  anomaly.
- Every match, in all four arms, is bounded by a **rule-driven end**: deck
  exhaustion (immobility) or a surviving wall, with **zero** masked stalls,
  **zero** `stuck` and **zero** `turn-cap` outcomes. The loop is bounded by deck
  exhaustion / immobility, not by an instrument cap.

## VP-spread stability verdict against the re-baselined 2.0 ceiling

The accepted envelope's VP-spread ceiling is **2.0** (re-baselined from 1.9 by
RISE-0MX1TBYQ4005NWI3; the accepted-envelope evidence is
[`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)).

| Arm | Player / adversary VP | VP spread | Verdict vs 2.0 |
| --- | --- | --- | --- |
| 250 armed | 18.39 / 16.48 | 1.91 | **met** |
| 1,000 armed | 18.54 / 16.94 | 1.60 | **met** |
| 250 wall off | 27.49 / 22.32 | 5.17 | breached (wall-free baseline, not the shipped ruleset) |
| 1,000 wall off | 27.65 / 23.02 | 4.63 | breached (wall-free baseline, not the shipped ruleset) |

- The **shipped, wall-on** ruleset stays **inside** the 2.0 ceiling at both 250
  (1.91) and 1,000 (1.60) seeds, so the re-baseline is **stable**: the 250-seed
  reading did not drift out of the envelope when the batch grew four-fold.
- The **wall-off** arms breach the ceiling (5.17 at 250, 4.63 at 1,000). They are
  the **baseline without the rule under test**, not the shipped game: with no
  wall, matches run to deck exhaustion and score far higher VP totals, which
  also widens the spread. They are recorded to show what the wall contributes,
  never as a shipped-game verdict.
- Win rates: 0.544 (250 armed), 0.543 (1,000 armed), 0.684 (250 wall off),
  0.638 (1,000 wall off) — the wall-off arms are also the historical
  wall-free reference, not an accepted configuration.

## Observations — no decision, no retune

- A completed wall is **answered about half the time**; the rule behaves as a
  near-win rather than a guaranteed win, and the behaviour does not drift with
  batch size (48.0% → 47.3% break rate from 250 to 1,000 seeds).
- The **loop is present but bounded**: about a quarter of matches grant more
  than one chance, up to 8, and every match still terminates on deck
  exhaustion or a surviving wall with no stall.
- The wall **compresses** the VP totals and the spread: the armed build sits at
  1.91 / 1.60 against 2.0, while the wall-free baseline sits at 5.17 / 4.63. The
  re-baselined 2.0 ceiling is therefore measured on the configuration the wall
  changes, and it holds.
- **No rule changed in this item.** The figures are recorded so a later rules
  change can be diffed against a known baseline. If the producer judges the
  break rate too high or too low, or wants the wall-off spread treated as a
  target, that is a **new retune work item** (the parked historical retune item
  `RISE-0MWC9J1OD001CT26` remains the record of the earlier attempt and is not
  reopened here).

## Traceability

- **RISE-0MX1TBYQ4005NWI3** — *A final chance*: the rule this observation
  measures (the wall is answered by one final turn).
- **RISE-0MXDQLJRM005PFF3** — this observation, its four committed arms and the
  report's `Final chances` section.
- **RISE-0MW7V58ZP0058NMI** — the immediate wall end this rule superseded.
- **RISE-0MWX1XQJH001NUUY**, **RISE-0MWT9SM3M0003GC3** — the pinned 250-seed
  cadence bands and the accepted-envelope evidence this measurement extends.
- **RISE-0MWC9J1OD001CT26** — the parked historical retune item; any retune
  triggered by these figures is a separate decision, not this item.

## Reproduce

Each arm is one build-flag invocation; the payload's `generation.command`
records the exact command and the resolved ruleset.

```bash
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true \
VITE_RISING_TIMELINE_VICTORY=true \
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --write docs/balance/rising-sweep-250-final-chance

VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true \
VITE_RISING_TIMELINE_VICTORY=false \
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --write docs/balance/rising-sweep-250-final-chance-wall-off

VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true \
VITE_RISING_TIMELINE_VICTORY=true \
npx vite-node --script scripts/rising-cadence-report.ts --seeds 1000 \
  --seed-prefix rising-sweep --player-policy strategic \
  --write docs/balance/rising-sweep-1000-final-chance

VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true \
VITE_RISING_TIMELINE_VICTORY=false \
npx vite-node --script scripts/rising-cadence-report.ts --seeds 1000 \
  --seed-prefix rising-sweep --player-policy strategic \
  --write docs/balance/rising-sweep-1000-final-chance-wall-off
```

`tests/the-rising/rising-cadence-evidence.test.ts` pins these figures: the four
payloads must name a clean base commit, report the counts and rates above, keep
the rule-driven ends with zero stalls, and reproduce the named sub-batch
in-process (including the wall-off arm's structural zeros).
