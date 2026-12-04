# instantFaceOff retune — clean before and lever frontier

Parent work item: **RISE-0MWXFK94X0035KEA** (child **RISE-0MWXJ8YGF0045T5H**,
"Measure clean before and tabulate the lever frontier").

This document is the retune's search record. It is **measurement only**: no rule
is shipped by this slice. It establishes the item's own clean "before" reading,
screens the authorised mechanic levers cheaply, confirms the screen winners on
the acceptance batch, and states plainly whether an authorised lever reaches the
producer-confirmed target.

> **Retirement.** The mechanic this frontier searched was **retired, not
> retuned** (RISE-0MWZC2GPP0092ANH): its build value is no longer selectable, so
> the frontier's verdict stands as the evidence that retuning was abandoned. The
> figures below are kept unchanged as that search record — see the
> [retirement decision record](./instantFaceOff-retirement-decision.md).

- **Clean base commit:** `9bda8dba` (no `-dirty`; both "before" payloads below
  record it).
- **Acceptance batch:** 250 seeds, `--seed-prefix rising-sweep`, strategic
  reference player, `--trigger-companion`, generated only by
  `scripts/rising-cadence-report.ts`.
- **Targets:** VP spread **≤ 1.9** and player win rate **0.40 ≤ w ≤ 0.60**
  (Q1 = B). The accepted envelope floor/ceiling (win ≥ 0.38, spread ≤ 1.9) are
  fixed and are **not** re-baselined here.
- **Authorised levers:** disposal policy, VP-per-strength, face-off weighting
  (`--slot-zero-weight`). Card strengths, `spirit-strengths.json`,
  `adversaries.json` and the envelope constants are **out** (prior-retune
  precedent, RISE-0MWC9J1OD001CT26 AC5).

> Path note: this frontier lives beside the sweep directories rather than in the
> predicted `rising-sweep-250-instantFaceOff-retune-candidates/` directory. That
> prefix is reserved for **generated** sweep artefacts: the historical-sweep
> labeller treats every such directory as a sweep and requires a generated
> payload and an opponent sidecar. A hand-written frontier is not a sweep, so it
> is kept out of that namespace rather than given a misleading label.

## Clean "before" (250 seeds, base `9bda8dba`)

| Mechanic | Win rate | Player / adversary VP | VP spread | Verdict vs 0.40–0.60 / 1.9 |
| --- | --- | --- | --- | --- |
| `instantFaceOff` | **0.908** | 32.84 / 19.40 | **13.44** | breach (both axes) |
| `progressiveFaceOff` | **0.524** | 15.92 / 14.52 | **1.40** | inside the accepted envelope |

Committed evidence (regenerated for this item, clean base, reproduce command
embedded in each payload):

- [`rising-sweep-250-instantFaceOff-retune-before/`](./rising-sweep-250-instantFaceOff-retune-before/confirmed-clock-cadence.md)
- [`rising-sweep-250-progressiveFaceOff-retune-before/`](./rising-sweep-250-progressiveFaceOff-retune-before/confirmed-clock-cadence.md)

Reproduce:

```bash
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-instantFaceOff-retune-before
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-progressiveFaceOff-retune-before
```

The `instantFaceOff` reading reproduces the origin item's regenerated figure
(0.908 / 13.44) on this item's own clean base; the `progressiveFaceOff` reading
reproduces its committed 0.524 / 1.40.

## Method

1. **Screen at 20 seeds** (`rising-sweep-0 … 19`) across the authorised levers —
   disposal policy, `--slot-zero-weight`, and (after the failure below) the VP
   rate in combination.
2. **Confirm only screen winners at 250 seeds** (the acceptance batch). A screen
   winner is a row whose 20-seed reading is inside both targets or close enough
   that the 250-seed sample could plausibly resolve inside.
3. Reject every other row with the reason it was rejected.

All commands below omit `--write` (screens and confirmations are recorded in this
document, not as generated payloads). The final "after" evidence is generated
only by the ship-the-lever child.

## Screen 1 — disposal policy and face-off weighting (VP rate at shipped 1)

20 seeds. Reproduce each row by adding `--seeds 20 --disposal-policy <policy>
--slot-zero-weight <n> --json` to the report command
(`VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff`, support-sweep and
timeline-victory on, `--player-policy strategic`).

| Disposal | Slot-0 weight | Win rate | VP spread | Verdict |
| --- | --- | --- | --- | --- |
| `winner-deck` (shipped) | 3 (shipped) | 0.800 | 11.25 | reject — both axes |
| `both-discard` | 3 | 0.750 | 6.85 | reject — both axes |
| `winner-stays` | 3 | 0.800 | 10.35 | reject — both axes |
| `winner-deck` | 5 | 0.800 | 11.25 | reject — lever inert |
| `winner-deck` | 8 | 0.800 | 11.25 | reject — lever inert |
| `winner-deck` | 12 | 0.800 | 11.25 | reject — lever inert |
| `both-discard` | 5 | 0.750 | 6.85 | reject — lever inert |
| `both-discard` | 8 | 0.750 | 6.85 | reject — lever inert |
| `both-discard` | 12 | 0.750 | 6.85 | reject — lever inert |
| `winner-stays` | 5 | 0.800 | 10.35 | reject — lever inert |
| `winner-stays` | 8 | 0.800 | 10.35 | reject — lever inert |
| `winner-stays` | 12 | 0.800 | 10.35 | reject — lever inert |

**Finding — the face-off weighting lever is inert here.** `--slot-zero-weight`
3 → 12 changes no figure on any disposal policy. The slot-0 contest weight is
forwarded to the adversary policy (child 2 proves it reaches the resolver), but
under this mechanic it does not change the adversary's play on these seeds.
Disposal moves the win rate only between 0.75 and 0.80 and the spread between
6.85 and 11.25 — **neither axis reaches the target**.

## Diagnostic — why the disposal lever cannot close the win-rate axis

The `instantFaceOff` build and a disposal override do not compose into a
`progressiveFaceOff` game. Running the **progressive** build with the
`instantFaceOff` disposal rules forced on (20 seeds) gives:

| Build mechanic | Disposal forced | Win rate | Player / adversary VP | Spread |
| --- | --- | --- | --- | --- |
| `progressiveFaceOff` | `winner-deck` | 0.55 | 15.45 / 15.90 | 0.45 |
| `progressiveFaceOff` | `both-discard` | 0.65 | 12.85 / 13.05 | 0.20 |

The same disposal rules under the progressive build leave the game balanced,
while the `instantFaceOff` build at the shipped disposal reads 0.80–0.91. The
one-sidedness is therefore **the build-resolved mechanic's adversary policy**
(the `instantFaceOff` strategic-sacrifice and contest-loss rungs,
`src/TheRisingAdversary.ts`), not the disposal rule. Those rungs are an
**adversary-appetite lever**, which the prior retune explored
(RISE-0MWC9J1OD001CT26) and which is **outside this item's authorised lever
set**; the producer's 40–60 % decision (RISE-0MWO54MO6002FTJP) owns that lever.

## Screen 2 — VP rate combinations (20 seeds)

The VP rate is the only remaining authorised lever. Note that a **pure** VP
scale is order-preserving and cannot move the win rate: it multiplies both
sides' totals by the same factor. The state machine's VP amounts are integers
(`isVpAmount`), so a fractional rate is rounded to the nearest whole VP per
award, and the resulting coarse, non-linear award is what can move the win rate.

| Disposal | VP rate | Win rate | Player / adversary VP | Spread | Verdict |
| --- | --- | --- | --- | --- | --- |
| `both-discard` | 0.50 | 0.750 | 16.50 / 11.80 | 4.70 | reject — both axes |
| `both-discard` | 0.30 | 0.900 | 9.50 / 5.75 | 3.75 | reject — win rate |
| `both-discard` | 0.25 | 0.900 | 9.50 / 5.55 | 3.95 | reject — win rate |
| `both-discard` | 0.20 | 0.600 | 1.55 / 1.80 | 0.25 | **screen winner** |
| `both-discard` | 0.15 | 0.350 | 0.00 / 1.30 | 1.30 | reject — below floor |
| `both-discard` | 0.10 | 0.450 | 0.00 / 0.80 | 0.80 | **screen winner** |
| `winner-deck` | 0.50 | 0.800 | 20.45 / 13.35 | 7.10 | reject — both axes |
| `winner-deck` | 0.25 | 0.900 | 13.60 / 7.10 | 6.50 | reject — win rate |
| `winner-deck` | 0.15 | 0.300 | 0.05 / 1.40 | 1.35 | reject — below floor |
| `winner-stays` | 0.50 | 0.800 | 16.15 / 9.85 | 6.30 | reject — both axes |
| `winner-stays` | 0.25 | 0.950 | 7.10 / 3.55 | 3.55 | reject — win rate |
| `winner-stays` | 0.15 | 0.400 | 0.05 / 0.75 | 0.70 | **screen winner** |

## Confirmation at 250 seeds

Only the screen winners and their immediate neighbours were confirmed. Rows not
listed here were rejected at the screen and never confirmed.

| Disposal | VP rate | Win rate | Player / adversary VP | Spread | Verdict vs 0.40–0.60 / 1.9 |
| --- | --- | --- | --- | --- | --- |
| `both-discard` | 0.20 | 0.664 | 1.60 / 1.40 | 0.20 | reject — above band |
| `both-discard` | 0.18 | 0.664 | 1.60 / 1.38 | 0.22 | reject — above band |
| `both-discard` | 0.16 | 0.460 | 0.10 / 0.94 | 0.84 | clears (degenerate) |
| `both-discard` | 0.15 | 0.460 | 0.10 / 0.94 | 0.84 | clears (degenerate) |
| `both-discard` | 0.12 | 0.680 | 0.04 / 0.41 | 0.37 | reject — above band |
| `both-discard` | 0.10 | 0.680 | 0.04 / 0.41 | 0.37 | reject — above band |
| `winner-deck` | 0.17 | 0.736 | 2.44 / 1.64 | 0.80 | reject — above band |
| `winner-deck` | 0.16 | 0.436 | 0.20 / 1.14 | 0.94 | clears (degenerate) |
| `winner-deck` | 0.155 | 0.436 | 0.20 / 1.14 | 0.94 | clears (degenerate) |
| `winner-deck` | 0.15 | 0.436 | 0.20 / 1.14 | 0.94 | clears (degenerate) |
| `winner-deck` | 0.14 | 0.436 | 0.20 / 1.14 | 0.94 | clears (degenerate) |
| `winner-stays` | 0.16 | 0.480 | 0.08 / 0.72 | 0.64 | clears (degenerate) |
| `winner-stays` | 0.15 | 0.480 | 0.08 / 0.72 | 0.64 | clears (degenerate) |

Reproduce a row, e.g. the shipped-disposal, identity-preserving screen winner:

```bash
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic \
  --disposal-policy winner-deck --face-off-vp-per-strength 0.15 --json
```

## Verdict

**A candidate technically clears both axes, but only as a VP-economy artefact,
not a genuine balance.**

- The identity-preserving candidate — shipped disposal (`winner-deck`) plus a
  **mechanic-scoped VP rate of 0.15** — reads **0.436 / 0.94** at 250 seeds: both
  axes inside the target. It preserves the mechanic's defining winner-re-entry.
- `both-discard` + 0.15–0.16 (0.46 / 0.84) and `winner-stays` + 0.15–0.16
  (0.48 / 0.64) also clear, but each changes the mechanic's disposal identity.
- **Every clearing row collapses the VP economy.** `deck-vp-0.15` averages
  **0.20 player VP / 1.14 adversary VP per match**. Most matches end 0-0 (a
  player win under decision D2) and the rest are decided by a single rounded VP.
  The win-rate movement on this lever is entirely an artefact of the integer-VP
  rounding; a pure VP scale is order-preserving and leaves the win rate at
  ~0.80–0.91.
- The real driver of the 0.91 breach is the `instantFaceOff`-scoped **adversary
  policy** (sacrifice / contest-loss rungs), which is outside the authorised
  lever set. The same disposal rules under the progressive build are balanced
  (0.55 / 0.45 spread).

## Residual gap and escalation

The authorised levers (disposal / VP / face-off weighting) **cannot genuinely**
bring `instantFaceOff` to a 0.40–0.60 win rate:

- disposal moves the win rate only to 0.75–0.80;
- `--slot-zero-weight` is inert;
- the VP rate moves the win rate only by rounding, at the cost of a near-zero VP
  economy.

Per the item's risk note, the band is **not** relaxed and no breach is
re-baselined. The producer must choose one of:

1. **Ship the artefact clearance** (`winner-deck` + mechanic-scoped VP 0.15):
   envelope met on the committed payload, mechanic identity preserved, but the
   VP economy is ~1 VP/match and the result is driven by rounding and ties.
2. **Widen the lever set** to the `instantFaceOff` adversary-appetite rungs
   (sacrifice / contest-loss), the levers the producer's 40–60 % decision
   (RISE-0MWO54MO6002FTJP) already owns — a scope widening for this item.
3. **Accept a residual win-rate breach** (spread can be closed by the VP lever;
   the win rate stays ~0.75–0.80) and record it as a named follow-up.

Option 1 is the only one reachable with this item's authorised levers. It is
recommended only if a near-zero VP economy is acceptable to the producer.
