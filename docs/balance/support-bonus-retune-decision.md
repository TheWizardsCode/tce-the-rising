# Supporting-actors bonus: retune decision and 250-seed re-measurement

Work items: **RISE-0MVR5OPTK006V05H** (parent — *Re-tune the supporting-actors bonus after the
end-to-end balance observation*) and **RISE-0MVRN6FNO0072D44** (this measurement/decision slice).
The rule change it accepts is **RISE-0MVRN69VD006HXYF** (*Cap the per-slot support bonus at +2*).

This document records the tuning decision, the envelope it is measured against, the re-measured
250-seed evidence, the fallback step and the attribution of the residual miss. It changes no rule:
the rule it describes was delivered separately, and every figure below is either copied from a
committed JSON twin or marked as a measurement-only diagnostic.

## Decision

**Tune — magnitude only.** The supporting-actors bonus is capped at **+2 per side per slot**:

```ts
export const SUPPORT_BONUS_PER_SLOT_CAP = 2;
// inside evaluateSupportBonus():
bonus = Math.min(SUPPORT_BONUS_PER_SLOT_CAP, Math.ceil(totalStrength / 2));
```

- Source: `src/TheRisingRules.ts` (`SUPPORT_BONUS_PER_SLOT_CAP`, `evaluateSupportBonus`), delivered
  at commit `01bbb37` (RISE-0MVRN69VD006HXYF).
- Worked behaviour: helper totals 1–2 give `+1`; totals 3–6 give `+2` (the cap). A `3 + 3` helper
  pair therefore scores `+2`, not the retired `+3`. `SupportBonus.totalStrength` stays unclamped, so
  the read-out keeps reporting the real summed strength.
- Unchanged by this decision: helper eligibility (immediately adjacent, same side, overlapping
  18–70 adult window), the `+1` chronological bonus (additive, never replaced), the VP basis (the
  loser's **base** strength, never a bonus-inflated total), the tie-is-a-player-win rule, "helpers
  are never removed" and "support never gates a placement". The rule stays symmetric: the adversary
  policy reads the same `evaluateSupportBonus` (`src/TheRisingAdversary.ts`), so no arithmetic is
  duplicated.

### The three intake answers this decision implements

| Question | Answer | What it fixes |
| --- | --- | --- |
| **Q1 — balance envelope** | **A** | Player win rate (ties counting as player wins) within **50% ± 10%** (i.e. 0.40–0.60) **and** an absolute average VP spread (player − adversary) of at most **1**. |
| **Q2 — measurement scope** | **C** | Measure `progressiveFaceOff` always; measure `latestDeath` **only if** the `latestDeath` deletion (RISE-0MVPY83CA00335W3) has not yet landed — decision today, sweep conditioned on that check. |
| **Q3 — tuning direction** | **A** | Magnitude only. Eligibility, the adjacency window, the chronological bonus and the VP basis do not move. |

### Rejected alternatives

| Alternative | Why it lost |
| --- | --- |
| **No tuning** (accept the uncapped `ceil(sum / 2)`) | Rejected at intake: the uncapped bonus reached `+3` per side per slot and rigged face-off totals; under the historical `latestDeath` mechanic the post-support sweep put the player win rate at 0.684 with a 2.01 VP spread — outside the agreed envelope before any other tuning was considered. |
| **Narrow the eligibility window** (tighten the 18–70 overlap or require opponent adjacency) | Excluded by **Q2/A** (magnitude-only) and it changes placement pressure — the coexistence/ordered-placement gates and the dead-end-elimination conclusions are built on the current eligibility rule. |
| **Halve the divisor** (`ceil(total / 4)` or similar) | A larger, harder-to-explain swing than the minimal `+3 → +2` ceiling change, and it changes the shape of the bonus curve (every total moves) instead of clamping only the top of it. |
| **Cap at `+1`** | Materially weakens the mechanic (support would barely register on a 6-strength helper pair). Per this item's acceptance criteria this escalation requires **producer review** rather than a silent change, so it was not applied. |
| **Cap 2 with `floor`** (the designated first fallback) | **Measured, not adopted** — see "Fallback ladder" below. It does not move the envelope verdict, so adopting it would weaken the mechanic for no balance gain. |

## How it was measured

- Driver: `tests/the-rising/risingMatchHarness.ts` (`runHeadlessSweep`) — the seeded, renderer-free
  full-match harness.
- Report: `scripts/rising-cadence-report.ts`, the same script that produced every committed sweep on
  this page.
- Sample: the **same committed 250-seed batch** (`rising-sweep-0` … `rising-sweep-249`), 66-spirit
  roster (`src/data/adversaries.json`), mechanic `progressiveFaceOff` (the build-resolved default).
  No re-seeding, no hand-tuned figures.
- Reproduce the committed twin exactly:

  ```bash
  npx tsx scripts/rising-cadence-report.ts --seeds 250 \
    --write docs/balance/rising-sweep-250-progressiveFaceOff-support-tuned
  ```

  (`npx vite-node` also works from a clean checkout, but it does not set `process.argv[1]` to the
  script path, so the script's "invoked directly" guard skips the sweep under vite-node; `tsx` runs
  it. Both were verified while producing this record.)

- Committed evidence (AC3): `docs/balance/rising-sweep-250-progressiveFaceOff-support-tuned/`
  holds `confirmed-clock-cadence.md` and its `confirmed-clock-cadence.json` twin, generated at base
  commit **`01bbb37`** (clean tree, so the metadata names that commit without a `-dirty` suffix).
  The pre-tune `-support` directories are untouched history.

## Measurement scope check (Q2/C)

`latestDeath` was **not** measured, and could not have been. The check performed at re-measurement
time (2026-10-30):

- RISE-0MVPY83CA00335W3 (*Remove the obsolete `latestDeath` progression mechanic*) is **still open**
  (`plan_complete`), so the item-level condition "has not yet landed" is literally satisfied.
- The **mechanic itself is already gone** from the tree, so there is nothing to measure:
  `PROGRESSION_MECHANICS` is `['progressiveFaceOff', 'instantFaceOff']`
  (`src/TheRisingProgression.ts`), `latestDeath` occurs **0 times** in `src/`, `tests/` and
  `scripts/`, and the clock/grace/board-resolution machinery was deleted by `b1bd763`
  (RISE-0MVRZKAKN002SFWM). A build that configures the retired value falls back to
  `progressiveFaceOff` with an `invalid` diagnostic.
- Consequence: `progressiveFaceOff` is the only mechanic in scope, and the committed evidence is a
  single `-support-tuned` directory. The historical `latestDeath` columns in this page's sibling
  tables are removal evidence, not live measurement.

`instantFaceOff` is **outside this gate** (its evidence is owned by RISE-0MVPXOHUW0084KDL), but it
**inherits the capped rule**: it resolves through the same shared `evaluateSupportBonus` in
`src/TheRisingRules.ts`, so the `+2` cap applies to it unchanged and no separate constant exists.

## Envelope check (AC1)

Envelope: player win rate (ties as wins) **0.40–0.60**; `|avg VP player − avg VP adversary| ≤ 1`.

| Metric (same 250 seeds) | Pre-tune post-support (`54c1625`) | **Post-tune (`01bbb37`)** | Envelope | Verdict |
| --- | --- | --- | --- | --- |
| Player wins (ties as wins) / ties | 125 / 18 | 77 / 10 | — | — |
| Player win rate | 0.500 | **0.308** | 0.40–0.60 | **MISS** |
| Avg VP: player / adversary | 7.61 / 7.65 | **5.56 / 12.52** | — | — |
| Average VP spread (player − adversary) | 0.04 | **6.96** | ≤ 1 | **MISS** |
| Average player turns per match | 35.86 (p50 29, p90 59, max 224) | 41.27 (p50 31, p90 62, max 223) | — | — |
| Average immediate face-offs per match | 8.236 | 9.028 | — | — |
| Average timeline shifts per match | 1.032 | 1.264 | — | — |
| Face-offs firing the +1 chronological bonus | not recorded | 1,069 of 2,257 (47.4%) | — | — |
| Ends on the `last-slot` rule / deck exhaustion | 249 / 1 | 243 / 7 | — | — |
| Masked stalls / illegal transitions / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — | — |
| Discards: player / adversary | 578 / 693 | 668 / 1,120 | — | — |

**Verdict — envelope MISSED on both bounds.** The tuned tree plays the cap correctly (total face-off
count, chronological-bonus reach and immediate-face-off density all move only marginally against the
pre-tune sweep), but its win rate and VP spread are far outside the agreed envelope. The next two
sections establish that the support constant is **not** the cause.

## Fallback ladder (AC6)

Step 1 of the ladder — **cap 2 with `floor`** — was applied locally, measured on the same batch, and
then reverted (the rule and its pinned tests were **not** changed, because the step did not remedy
the miss):

| Variant (250 seeds, tree `01bbb37`) | Player win rate (ties as wins) | Avg VP player / adversary | Spread |
| --- | --- | --- | --- |
| Primary — cap 2, `ceil` (committed) | 0.308 (77 wins, 10 ties) | 5.56 / 12.52 | 6.96 |
| Fallback 1 — cap 2, `floor` (diagnostic) | 0.328 (82 wins, 8 ties) | 5.65 / 11.70 | 6.05 |
| Reference — uncapped, `ceil` (diagnostic) | 0.308 (77 wins, 10 ties) | 5.57 / 12.52 | 6.95 |

The `floor` step moves the verdict nowhere (still ≈0.33 vs a 0.40 floor; spread still ≈6 vs a
1.0 ceiling) and it discards a rounding behaviour the help copy documents. It is therefore recorded
and rejected rather than shipped.

Escalating further (e.g. cap `+1`) would materially weaken the mechanic and is explicitly **reserved
for producer review** by this item's acceptance criteria, so no self-authored escalation was applied.

## Attribution — the miss is not the support bonus

**The cap is balance-neutral on this tree.** Comparing the capped rule against the *uncapped* rule on
the identical batch: 77 wins / 10 ties and VP 5.56–12.52 (cap 2) vs 77 wins / 10 ties and VP
5.57–12.52 (uncapped), with 1,069 vs 1,071 of 2,257 face-offs firing the chronological bonus and
9.028 vs 9.024 immediate face-offs per match. In other words the clamp changes at most a couple of
face-offs in the whole batch — it cannot be the reason a 0.500 baseline became 0.308.

**Rules landed after the pre-tune evidence moved the balance.** The pre-tune post-support twin was
generated at `54c1625` (2026-10-27). Several rule slices landed between that commit and `dev` today;
measuring the same batch at each step localises the shift to a single commit:

| Tree | Player win rate (ties as wins) | Avg VP player / adversary | Spread |
| --- | --- | --- | --- |
| `54c1625` — pre-tune post-support evidence | 0.500 | 7.61 / 7.65 | 0.04 |
| `e9cc610` — before the stack-aware board | 0.516 | 8.72 / 8.04 | 0.68 |
| `2c77c46` — stack-aware board shape (RISE-0MVSRU8Y3001CZGD) | 0.516 | 8.72 / 8.04 | 0.68 |
| `59256dd` — summed face-off arithmetic (RISE-0MVSRUDWZ001OST1) | 0.516 | 8.72 / 8.04 | 0.68 |
| `cf9043b` — **adversary stacks and batch plays (RISE-0MVSRUEGT0041JKW)** | **0.308** | **5.57 / 12.52** | **6.95** |
| `01bbb37` — support cap `+2` (this decision) | 0.308 | 5.56 / 12.52 | 6.96 |

The stack-aware board and the summed face-off arithmetic measure **identically** to their parent
(0.516 / 0.68 — inside the envelope), and the entire shift (0.516 → 0.308, spread 0.68 → 6.95) lands
on `cf9043b`. The sweeps on both sides of that commit are clean (243 matches ending on the
`last-slot` rule and 7 by deck exhaustion on the current tree, with zero masked stalls, illegal
transitions, `stuck` or `turn-cap` ends), so this is a balance consequence of the adversary's
stack/batch-play rules — not a stall, and not a support-bonus effect.

The regression is filed as **RISE-0MVUWCAMF006KGWH** (*Player-side balance regression from adversary
stacks and batch plays (250-seed sweep)*), discovered from this item.

Because the envelope miss is **outside the support-bonus constant's control**, this item stops here
and asks the producer to decide where the fix belongs — see "Producer decision needed".

## Clean sweeps (AC4)

Every tuned sweep is clean. From the committed JSON twin
(`rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.json`):

- masked stalls: **0** (0 seeds, 0 turns, both sides);
- illegal transitions: **0** seeds;
- `stuck` ends: **0**; `turn-cap` ends: **0**;
- end-reason total: `last-slot` **243** + deck exhaustion **7** = **250** of 250 matches, i.e. every
  match ends on a rule-driven end. Clock-cap ends are **0** because the death-date clock is retired
  (its fields are inert under the shipped mechanics).

## Follow-ups (AC5)

- **`instantFaceOff` cadence evidence** — RISE-0MVPXOHUW0084KDL (*Validation sweep: re-entry,
  sacrifice and cadence*). Outside this gate, but the mechanic inherits the `+2` cap through the
  shared resolver; its committed evidence must be re-read as post-cap when that item is revisited.
- **Residual cadence drift on the base (non-support) sweeps** — RISE-0MVP7W0ZZ000PM3I (*shared
  timeline ordering*) and RISE-0MVMX5GFK000AFFQ (*coexistence gate dead-ends*). Out of scope here;
  untouched by this decision.
- **Envelope-blocking regression** — RISE-0MVUWCAMF006KGWH (new, discovered from this item): the
  adversary stack/batch-play change is what puts the shipped mechanic outside the envelope.

## Producer decision needed

The support bonus is tuned and measured, and the tuning is not what misses the envelope. Bringing
`progressiveFaceOff` back inside 50% ± 10% / `|VP spread| ≤ 1` therefore requires either:

1. **fix the regression** in RISE-0MVUWCAMF006KGWH (recommended — the drift is localised to
   `cf9043b`), or
2. **re-decide the envelope** for the stack/batch-play ruleset (accept the adversary's edge as
   intended, which makes the intake answer Q1/A obsolete), or
3. **authorise an escalation of the support ladder** (cap `+1`) — not recommended on this evidence,
   since the support constant moves the figures by less than one win per 250 matches.

Until one is chosen, this item's AC1 ("envelope met on re-measurement") is not satisfiable and the
parent epic cannot be accepted on evidence.

---

## Resolution: balance regression fixed (RISE-0MVUWCAMF006KGWH)

The producer answered the question above with **option A — fix the regression** (2026-10-30). The
fix ships in RISE-0MVUWCAMF006KGWH and is recorded here because it is what makes this decision's
envelope check (AC1) satisfiable.

### What the fix changes

`cf9043b` let the adversary **stack hand cards into a slot the player already held**, so the AI
answered the reference player's every placement with a pair it could not beat. That single
eligibility is the whole regression. The retune bounds the AI's **policy** — never the rules:

- a multi-card play is eligible only in a slot the player does **not** occupy
  (`mayPlayBatchInto` in `src/TheRisingAdversary.ts`), so the adversary brings one champion per
  duel and stacks only to build its own position;
- the rules are untouched: either side may still stack any number of cards into one slot for one
  action, and the human player keeps that capability in full;
- single-card contests — including extending the AI's own stack with one card — are unchanged.

### Measured ladder (same committed 250 seeds, `progressiveFaceOff`, support cap `+2`)

| Variant | Player win rate | VP player / adversary | VP spread | Envelope |
| --- | --- | --- | --- | --- |
| pre-fix (contest stacking, unbounded) | 0.308 | 5.56 / 12.52 | 6.96 | miss |
| fallback: contest stacking capped at **2** cards per play | 0.312 | 5.67 / 12.45 | 6.78 | miss |
| stacking only onto the AI's **own** stack | 0.516 | 8.72 / 8.04 | 0.68 | **met** |
| stacking only in slots the player does **not** hold (shipped) | 0.516 | 8.72 / 8.04 | 0.68 | **met** |
| contest stacking disabled entirely (diagnostic) | 0.516 | 8.72 / 8.04 | 0.68 | met |

Any AI stacking that can **flip a contested slot** dominates a single-champion reference player, and
neither a size cap (2 cards still measures 0.312) nor an own-stack restriction separates the cases —
the no-op suppression already refuses pointless extensions, so "own stack only" and "no contest
stacking" are the same measurement. The shipped rule is therefore the *principled* form of the only
change that restores the envelope, and it costs nothing measurable in cadence: average player turns
**42.09** before and after.

### Envelope verdict (this document's AC1)

| Metric (same 250 seeds) | Pre-tune `54c1625` | Post-tune, pre-fix `01bbb37` | Post-fix | Envelope |
| --- | --- | --- | --- | --- |
| Player win rate (ties as wins) | 0.500 | 0.308 | **0.516** | 0.40–0.60 — **met** |
| Avg VP player / adversary | 7.61 / 7.65 | 5.56 / 12.52 | **8.72 / 8.04** | spread ≤ 1 — **met** (0.68) |

### Clean sweeps

From the committed twin (`rising-sweep-250-progressiveFaceOff-batch-fix/confirmed-clock-cadence.json`):
masked stalls **0**, illegal transitions **0**, `stuck` **0**, `turn-cap` **0**; ends = `last-slot`
**243** + deck exhaustion **7** = 250/250 rule-driven.

### What remains for the support retune

The tuned sweep (`rising-sweep-250-progressiveFaceOff-support-tuned/`) must be **replayed on the
fixed tree** so its committed twin carries the post-fix figures and the envelope verdict above, and
the docs/copy slice then states the delivered `+2` cap with the corrected evidence. Both are the
remaining children of RISE-0MVR5OPTK006V05H.
