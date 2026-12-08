# `instantFaceOff` is retired, not retuned

> **Decision record — a retirement, not a re-baseline.** This document records
> *why* the second progression mechanic left the shipped build, *what* the
> removal changed, and *how* it would be reversed. It re-baselines nothing: the
> accepted envelope constants (win-rate floor **0.38**, VP-spread ceiling
> **1.9**) are untouched, and the retired mechanic's evidence keeps the figures
> it was measured with. History is annotated, never rewritten.

Work item: **RISE-0MWZC2DJ6006QDHN** — *Write the retirement decision record*
(child AC4 of **RISE-0MWZ7P7WC006JTFE** — *Retire `instantFaceOff` as a shipped
ruleset*).

- Superseded retune epic: **RISE-0MWXFK94X0035KEA** — the lever search that
  established retuning was not viable.
- Evidence: the committed clean "before" payloads
  [`rising-sweep-250-instantFaceOff-retune-before/`](./rising-sweep-250-instantFaceOff-retune-before/confirmed-clock-cadence.md)
  and
  [`rising-sweep-250-progressiveFaceOff-retune-before/`](./rising-sweep-250-progressiveFaceOff-retune-before/confirmed-clock-cadence.md),
  and the lever frontier
  [`instantFaceOff-retune-candidates.md`](./instantFaceOff-retune-candidates.md).

## The ruling

The producer ruled that `instantFaceOff` is **retired, not retuned**. It is
gone from the build-time selection gate: a build that sets
`VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff` now plays the shipped default,
`progressiveFaceOff`, with a diagnostic that names the retirement. The rules,
constants and committed evidence of `progressiveFaceOff` are unchanged, so the
game that ships is byte-identical and inside the accepted envelope.

The alternative — keep tuning the mechanic until it fits — was closed by the
retune epic's own lever search, recorded below.

## Why retuning was not viable

### The clean "before" reading

The retune epic measured both mechanics on its own clean base `9bda8dba`
(250 seeds, `rising-sweep-0` … `rising-sweep-249`, strategic reference player,
`--trigger-companion`). The retune target was the two-sided win-rate band
**0.40 ≤ w ≤ 0.60** (Q1 = B) layered on the accepted envelope (win rate ≥ 0.38,
VP spread ≤ 1.9).

| Mechanic | Win rate | Player / adversary VP | VP spread | Verdict |
| --- | --- | --- | --- | --- |
| `instantFaceOff` | **0.908** | 32.84 / 19.40 | **13.44** | breach — both axes |
| `progressiveFaceOff` | **0.524** | 15.92 / 14.52 | **1.40** | inside the accepted envelope |

The retired mechanic lost nine matches in ten and ran a VP spread seven times
the ceiling. `progressiveFaceOff` is the comparison that matters: the same
measuring instrument, the same committed seeds, inside the accepted envelope.

### The lever frontier (authorised levers only)

The authorised levers were disposal policy, the face-off weighting
(`--slot-zero-weight`) and the VP rate. Card strengths, `spirit-strengths.json`,
`adversaries.json` and the envelope constants were out of scope. The frontier
(`instantFaceOff-retune-candidates.md`, committed at `8d360d51`) screened all
three and confirmed only the screen winners at 250 seeds:

| Lever | Range explored | Best reading | Verdict |
| --- | --- | --- | --- |
| Disposal policy | `winner-deck` (shipped), `both-discard`, `winner-stays` at the shipped VP rate | 0.750–0.800 win rate, 6.85–11.25 spread | breach on both axes |
| `--slot-zero-weight` | 3 (shipped) → 12, on every disposal policy | figures identical to the shipped weight | **inert** — no lever at all on these seeds |
| VP rate | 0.10 → 0.50, across disposal policies | 0.436 / 0.94 (identity-preserving `winner-deck` + 0.15) | clears only by collapsing the VP economy |

- **Disposal is not enough.** It moves the win rate only between 0.75 and 0.80
  and the spread between 6.85 and 11.25 — neither axis reaches the target.
- **`--slot-zero-weight` is inert here.** 3 → 12 changes no figure on any
  disposal policy, so the face-off weighting cannot close the gap.
- **The VP rate clears only as a rounding artefact.** A pure VP scale is
  order-preserving; the win rate moves only because the state machine's VP
  amounts are integers and a fractional rate rounds per award. Every clearing
  row collapses the economy: `winner-deck` + 0.15 averages **0.20 player VP /
  1.14 adversary VP per match**, most matches end 0-0 (a player win under
  decision D2) and the rest are decided by a single rounded VP. That is
  **degenerate**, not a balanced game.

### Why the authorised levers cannot close the win-rate axis

Running the **progressive** build with the `instantFaceOff` disposal rules
forced on leaves the game balanced (0.55 / 0.45 spread and 0.65 / 0.20 on the
screen batch), while the `instantFaceOff` build at the shipped disposal reads
0.80–0.91. The one-sidedness is therefore the mechanic-resolved **adversary
policy** — the strategic-sacrifice and contest-loss rungs — not the disposal
rule. Those rungs are an adversary-appetite lever that the prior retune
explored and that this item's authorised lever set excludes.

**Conclusion.** No authorised lever genuinely brings `instantFaceOff` to
0.40–0.60. The only reachable clearance destroys the VP economy, so it is an
artefact rather than a balance. Retuning was not viable; the producer retired
the mechanic instead. No band was relaxed, no breach re-baselined.

## The removal

The retirement is one change with two visible edges, recorded here as one
narrative so a later dead-code purge updates this record rather than writing a
second one.

### The selection gate

`src/TheRisingProgression.ts` is the single read point for the build-time
mechanic, and the selector gate now admits exactly one value
(RISE-0MWZC2BGA003NWKR, commit `c362363d`):

- `PROGRESSION_MECHANICS` lists only `progressiveFaceOff`; `instantFaceOff` is
  absent, so list-membership and parser branch both reject it.
- `parseProgressionMechanic('instantFaceOff')` resolves to
  `progressiveFaceOff` with source `invalid` and a diagnostic that **names the
  retirement**, not an unknown value: it says the mechanic is retired and names
  the only selectable mechanic.
- `getProgressionMechanic()` reports that diagnostic **once** via
  `console.warn`, however many callers ask, so a mis-set build is loud but not
  noisy.
- A built game that sets `VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff`
  therefore plays `progressiveFaceOff`.

Two things deliberately stay:

- The **union member** `instantFaceOff` and the `isProgressionMechanic` type
  guard still accept it, so retained internal measurement and disposal code
  stays type-safe. The union is not the selection gate; the list and the parser
  branch are.
- The **override hook** (`setProgressionMechanicOverride`) still injects the
  member. It is the documented internal/measurement entry point, not a shipped
  selection path, and it is never reachable from a build configuration.

The single-value flag plumbing (`VITE_RISING_PROGRESSION_MECHANIC`,
`parseProgressionMechanic`, `getProgressionMechanic`, the override hooks) is
retained for future mechanics, following the `latestDeath` retirement
precedent (RISE-0MVPY83CA00335W3, Q3 = B). Collapsing it is a separate,
optional proposal.

### The envelope guard

`src/TheRisingBalanceEnvelope.ts` used to pin a stricter **retune band** for the
mechanic on top of the accepted envelope. The retirement removes that band
(RISE-0MWZC2CEM0039ACM, commit `2e85076d`):

- `INSTANT_FACE_OFF_WIN_RATE_MIN` (0.4), `INSTANT_FACE_OFF_WIN_RATE_MAX` (0.6)
  and `INSTANT_FACE_OFF_ENVELOPE` are **gone**.
- The accepted envelope is untouched and still pinned by test:
  `ACCEPTED_WIN_RATE_FLOOR` **0.38**, `ACCEPTED_VP_SPREAD_CEILING` **1.9**.
- The guard now judges only the shipped `progressiveFaceOff`; the
  single-figure perturbation teeth were retargeted to `ACCEPTED_ENVELOPE`, so
  every perturbation of a single figure still flips the verdict. The guard did
  not lose its teeth with the band.
- `EnvelopeBand.maxWinRate` remains as a **generic** capability for a future
  mechanic that targets a two-sided window. No shipped mechanic uses one, and
  it is never a licence to widen the accepted constants.

### `progressiveFaceOff` is untouched

No rule, no constant and no committed evidence for the shipped default changed;
the retirement is provably isolated. A test-first slice
(RISE-0MWZC2AEN008QBTY, commit `59f63eb3`) pins that isolation before the
edits landed:

- `progressiveFaceOff` stays in the selectable list, stays the fallback default
  and still resolves as `configured`;
- the four shared rule semantics a retirement edit could disturb — disposal,
  tie handling, the slot-0 shift and the support sweep — are pinned;
- the accepted envelope constants are pinned, and the committed 250-seed
  reading **0.524 / 1.40** is read from its payload and judged in-envelope.

### Retained internal code is measurement-only

The optional deeper purge stays with **RISE-0MWZ7OWW8005UJ7Z**. Until it lands,
`instantFaceOff` references remain in rules, adversary, presentation and
measurement tooling. They are **measurement-only** and not reachable from a
shipped build: the parser/list gate is the only selection path a build
configuration can take, and the override hook exists for tests and tooling. Any
future reader must not infer from a retained literal that the mechanic is
shippable.

### Player-facing copy

The README, the in-game help and `docs/balance/README.md` are updated in the
same retirement (RISE-0MWZC2EKZ000XW4R, then the documentation sweep
RISE-0MWZC2GPP0092ANH) to present only the mechanic that ships, and the balance
README links this record as the retirement's single narrative. This record is
that narrative: a later purge **updates** it; it does not duplicate it.

## Evidence retained as historical

The `instantFaceOff` payloads are the record of a mechanic that used to exist.
They are **retained as historical, never hand-edited**, and they are **no longer
asserted as a shipped baseline**:

- [`rising-sweep-250-instantFaceOff-retune-before/`](./rising-sweep-250-instantFaceOff-retune-before/confirmed-clock-cadence.md)
  — the clean "before" reading: 0.908 win rate, 32.84 / 19.40 VP, spread 13.44.
- [`rising-sweep-250-progressiveFaceOff-retune-before/`](./rising-sweep-250-progressiveFaceOff-retune-before/confirmed-clock-cadence.md)
  — the shipped default on the same batch: 0.524 win rate, 15.92 / 14.52 VP,
  spread 1.40.
- [`instantFaceOff-retune-candidates.md`](./instantFaceOff-retune-candidates.md)
  — the lever frontier, the screen and confirmation rows, and the verdict that
  no authorised lever genuinely clears.
- [`rising-sweep-250-strategic-player-instantFaceOff/`](./rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.md)
  — the strategic player's armed/disarmed cadence under the retired mechanic.
- [`rising-sweep-250-strategic-player-sensitivity-instantFaceOff/`](./rising-sweep-250-strategic-player-sensitivity-instantFaceOff/weight-sensitivity.md)
  — the strategic player's weight-sensitivity grid under the retired mechanic.

Both strategic-player `instantFaceOff` payloads are history at base `f243089`.
They were briefly removed in `52bd8a0b` (RISE-0MX4ITRMY009I1GH) and **restored**
by the same item on the producer's 2026-12-06 decision, with the live
reproduction pin retired: the historical payloads stay, the assertions that
re-ran them do not.

Reproduce either payload (the build variable selects the mechanic; there is no
`--mechanic` flag):

```bash
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-instantFaceOff-retune-before

VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-progressiveFaceOff-retune-before
```

A re-run from the current tree would have to be renamed rather than overwrite
these directories: the payloads are history at base `9bda8dba`, and the corpus
convention (RISE-0MW3N3KUR003RUD6) is that history is annotated, never
rewritten. The source comment that reproduced the retired mechanic's figures
keeps its own `instantFaceOff` measurement pin; the shipped-baseline assertions
that presented the breach as today's game are retired with the mechanic
(RISE-0MWZC2FNR009753Q).

**Framing rule.** The 0.908 / 13.44 figures may be quoted only as *the retired
mechanic's recorded breach*. Today's shipped reading is `progressiveFaceOff`'s
**0.524 / 1.40**, in envelope. No document may present the retired figures as a
current shipped baseline.

## Reversal path

A reversal is mechanical, but it must re-open the evidence question, not just
flip a constant.

1. **Restore the selection gate.** Add `'instantFaceOff'` back to
   `PROGRESSION_MECHANICS` and remove (or re-point to `configured`) the
   retirement branch in `parseProgressionMechanic`; update the union and module
   documentation. Mechanically this is a revert of `c362363d`
   (RISE-0MWZC2BGA003NWKR).
2. **Restore the envelope band.** Re-add `INSTANT_FACE_OFF_WIN_RATE_MIN` (0.4),
   `INSTANT_FACE_OFF_WIN_RATE_MAX` (0.6) and `INSTANT_FACE_OFF_ENVELOPE`, and
   retarget the guard's perturbation cases back to it — a revert of `2e85076d`
   (RISE-0MWZC2CEM0039ACM). The accepted envelope constants must stay
   **unchanged**; a reversal that widens 0.38 or 1.9 is not a reversal, it is a
   re-baseline.
3. **Re-point the retirement tests.** Restore the valid-input and env-stub cases
   in `tests/the-rising/TheRisingProgression.test.ts`, the two-value list
   assertion in `tests/the-rising/rising-cadence-readiness.test.ts`, the guard
   cases and, if the mechanic is asserted as shipped again, the
   `rising-cadence-evidence.test.ts` baseline block. The invariance pin
   (`tests/the-rising/rising-progressive-face-off-invariance.test.ts`) stays
   valid: it only ever required `progressiveFaceOff` to remain selectable and
   the accepted envelope to remain fixed.
4. **Re-measure on a clean base.** Generate a fresh 250-seed payload under the
   revived mechanic and record the *new* reading. Do not resurrect the
   `-retune-before` figures as current; they remain the record of base
   `9bda8dba`.
5. **Obtain a fresh producer decision.** A reversal re-opens the **0.908 /
   13.44** breach recorded here, and the lever search already showed the
   authorised levers cannot genuinely clear it: disposal stops at 0.75–0.80,
   `--slot-zero-weight` is inert and the VP rate only "clears" by collapsing the
   economy to ~1 VP per match. A reversal therefore needs either a widened
   lever set (the adversary-appetite rungs) or an explicit acceptance of that
   breach — both are producer calls, not agent ones.

## Residual risks and open items

- **The deeper purge is deferred.** RISE-0MWZ7OWW8005UJ7Z removes the retained
  internal code. Until then, `instantFaceOff` literals remain in `src/`, and
  every one of them is measurement-only. A future reader who mistakes a
  retained literal for a selectable mechanic is the main residual risk.
- **The breach returns with the mechanic.** Any reversal re-opens 0.908 / 13.44;
  the reversal path requires fresh evidence and a producer decision.
- **The guard is narrower, not weaker.** It now judges one shipped mechanic.
  The perturbation teeth were retargeted, not deleted.

## Traceability

- **RISE-0MWZ7P7WC006JTFE** — parent epic: retire `instantFaceOff` as a shipped
  ruleset.
- **RISE-0MWZC2DJ6006QDHN** — this item: the retirement decision record.
- **RISE-0MWZC2AEN008QBTY** — test-first `progressiveFaceOff` invariance pin
  (commit `59f63eb3`).
- **RISE-0MWZC2BGA003NWKR** — retire the value in the selector (commit
  `c362363d`).
- **RISE-0MWZC2CEM0039ACM** — retire the envelope band (commit `2e85076d`).
- **RISE-0MWZC2EKZ000XW4R** — README and in-game help copy.
- **RISE-0MWZC2FNR009753Q** — retire the shipped-baseline test assertions.
- **RISE-0MWZC2GPP0092ANH** — green gate and documentation sweep: the full-suite
  green run and [`instantFaceOff-retirement-sweep.md`](./instantFaceOff-retirement-sweep.md),
  which lists every remaining literal with its historical justification.
- **RISE-0MWZ7OWW8005UJ7Z** — the optional deeper code purge that updates this
  record.
- **RISE-0MWXFK94X0035KEA** — the superseded retune epic; its clean "before"
  and lever frontier are the evidence here.
- **RISE-0MVPY83CA00335W3** — precedent: the `latestDeath` retirement retained
  the single-value flag plumbing.
- **RISE-0MVZEOVQG0075XSU** — producer ruling A: the accepted envelope (0.38 /
  1.9) this decision keeps fixed.
- **RISE-0MW3N3KUR003RUD6** — the corpus convention: history is annotated,
  never rewritten.

**RETIREMENT RECORD.** This document re-baselines nothing and changes no rule
at review time: the removal it records shipped with RISE-0MWZ7P7WC006JTFE, and
the retired mechanic's evidence is retained as its own era's history.
