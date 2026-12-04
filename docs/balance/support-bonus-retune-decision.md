# Supporting-actors bonus: retune decision and 250-seed re-measurement

> **Superseded (RISE-0MWKP0SOS003607R).** The `+2` per-side-per-slot cap this
> note accepted was retired by the symmetric damage exchange: support now
> credits every helper's **full base strength**, and VP is priced from the
> opposing cards the resolution removed. See
> [`face-off-damage-exchange-decision.md`](./face-off-damage-exchange-decision.md).
> Every figure below is historical evidence for the retired cap, not a
> description of the shipped game.

Work items: **RISE-0MVR5OPTK006V05H** (parent — *Re-tune the supporting-actors bonus after the
end-to-end balance observation*) and **RISE-0MVRN6FNO0072D44** (this measurement/decision slice).
The rule change it accepts is **RISE-0MVRN69VD006HXYF** (*Cap the per-slot support bonus at +2*).

This document records the tuning decision, the envelope it is measured against, the re-measured
250-seed evidence, the fallback step and the attribution of the residual miss. It changes no rule:
the rule it describes was delivered separately, and every figure below is either copied from a
committed JSON twin or marked as a measurement-only diagnostic.

**Re-measurement status: envelope MET.** The first tuned sweep (`01bbb37`) missed the envelope
because of an adversary stacking regression that has since been fixed (RISE-0MVUWCAMF006KGWH). The
same committed 250-seed batch was replayed on the fixed tree at **`59b83bb`**: player win rate
**0.516** (envelope 0.40–0.60) and average VP spread **0.68** (envelope ≤ 1). The committed twin in
`rising-sweep-250-progressiveFaceOff-support-tuned/` now carries those figures; the superseded
pre-fix twin is retained in git history (`5264f62`) and its figures are tabulated below.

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
  adult window — `birth + 18` to `min(birth + 70, death)` when this decision was taken, `birth + 20`
  to `death` since RISE-0MVXW2HRT000GO5E), the VP basis (the
  loser's **base** strength, never a bonus-inflated total), the tie-is-a-player-win rule and "support
  never gates a placement". (The removal scope is **not** unchanged by the later support sweep:
  `VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, on by default, makes the "helpers are never removed"
  invariant conditional on the flag — see
  [`support-sweep-ruleset-decision.md`](./support-sweep-ruleset-decision.md).) The rule stays
  symmetric: the adversary policy reads the same `evaluateSupportBonus`
  (`src/TheRisingAdversary.ts`), so no arithmetic is duplicated.

### The three intake answers this decision implements

| Question | Answer | What it fixes |
| --- | --- | --- |
| **Q1 — balance envelope** | **A** | Player win rate (ties counting as player wins) within **50% ± 10%** (i.e. 0.40–0.60) **and** an absolute average VP spread (player − adversary) of at most **1**. |
| **Q2 — measurement scope** | **C** | Measure `progressiveFaceOff` always; measure `latestDeath` **only if** the `latestDeath` deletion (RISE-0MVPY83CA00335W3) has not yet landed — decision today, sweep conditioned on that check. |
| **Q3 — tuning direction** | **A** | Magnitude only. Eligibility, the adjacency window and the VP basis do not move. |

### Rejected alternatives

| Alternative | Why it lost |
| --- | --- |
| **No tuning** (accept the uncapped `ceil(sum / 2)`) | Rejected at intake: the uncapped bonus reached `+3` per side per slot and rigged face-off totals; under the historical `latestDeath` mechanic the post-support sweep put the player win rate at 0.684 with a 2.01 VP spread — outside the agreed envelope before any other tuning was considered. |
| **Narrow the eligibility window** (tighten the adult-lifetime overlap or require opponent adjacency) | Excluded by **Q2/A** (magnitude-only) and it changes placement pressure — the coexistence/ordered-placement gates and the dead-end-elimination conclusions are built on the current eligibility rule. |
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
  No re-seeding, no hand-tuned figures.  All pre-change sweep figures were measured with the
  **`legacy-single`** reference player — the constructive pre-seam opponent that never stacked
  contest cards (RISE-0MW3N3KUR003RUD6).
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
  commit **`59b83bb`** (clean tree, so the metadata names that commit without a `-dirty` suffix) —
  the tuned tree *after* the adversary stacking fix. The superseded pre-fix twin (`01bbb37`, the
  first tuned sweep) is retained in git history at `5264f62`, and the pre-tune `-support`
  directories are untouched history.

## Measurement scope check (Q2/C)

`latestDeath` was **not** measured, and could not have been. The check performed at re-measurement
time (2026-10-30):

- RISE-0MVPY83CA00335W3 (*Remove the obsolete `latestDeath` progression mechanic*) has **landed**:
  it is `completed`/`in_review` and its deletion is on `dev` at `cd1be97`, so the item-level
  condition "has not yet landed" is **not** satisfied.
- The **mechanic itself is gone** from the tree, so there is nothing to measure:
  `PROGRESSION_MECHANICS` **was** `['progressiveFaceOff', 'instantFaceOff']` at the time of this
  record (it is `['progressiveFaceOff']` today — `instantFaceOff` was retired later,
  RISE-0MWZC2BGA003NWKR, [`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md)),
  `latestDeath` occurs **0 times** in `src/`, `tests/` and
  `scripts/`, and the clock/grace/board-resolution machinery was deleted earlier by `b1bd763`
  (RISE-0MVRZKAKN002SFWM). A build that configures the retired value falls back to
  `progressiveFaceOff` with an `invalid` diagnostic. Nothing was resurrected to measure it.
- Consequence: `progressiveFaceOff` is the only mechanic in scope, and the committed evidence is a
  single `-support-tuned` directory. The historical `latestDeath` columns in this page's sibling
  tables are removal evidence, not live measurement.

At the time of this record `instantFaceOff` was **outside this gate** (its evidence is owned by
RISE-0MVPXOHUW0084KDL), but it **inherited the capped rule**: it resolved through the same shared
`evaluateSupportBonus` in `src/TheRisingRules.ts`, so the `+2` cap applied to it unchanged and no
separate constant existed. The mechanic is now retired, so this is the retained measurement-only
path's history, not a second shipped mechanic.

## Envelope check (AC1)

Envelope: player win rate (ties as wins) **0.40–0.60**; `|avg VP player − avg VP adversary| ≤ 1`.

The re-measurement replays the **same** committed batch on the tuned tree **after** the adversary
stacking regression was fixed (RISE-0MVUWCAMF006KGWH); its committed twin names base commit
**`59b83bb`**. The pre-tune and the superseded pre-fix columns are kept so the chain is auditable.

| Metric (same 250 seeds) | Pre-tune post-support (`54c1625`) | Post-tune, pre-fix (`01bbb37`) | **Post-tune, post-fix (`59b83bb`)** | Envelope | Verdict |
| --- | --- | --- | --- | --- | --- |
| Player wins (ties as wins) / ties | 125 / 18 | 77 / 10 | **129 / 12** | — | — |
| Player win rate | 0.500 | 0.308 | **0.516** | 0.40–0.60 | **MET** |
| Avg VP: player / adversary | 7.61 / 7.65 | 5.56 / 12.52 | **8.72 / 8.04** | — | — |
| Average VP spread (player − adversary) | 0.04 | 6.96 | **0.68** | ≤ 1 | **MET** |
| Average player turns per match | 35.86 (p50 29, p90 59, max 224) | 41.27 (p50 31, p90 62, max 223) | 42.09 (p50 31, p90 63, max 223) | — | — |
| Average immediate face-offs per match | 8.236 | 9.028 | 9.332 | — | — |
| Average timeline shifts per match | 1.032 | 1.264 | 1.072 | — | — |
| Ends on the `last-slot` rule / deck exhaustion | 249 / 1 | 243 / 7 | 243 / 7 | — | — |
| Masked stalls / illegal transitions / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — | — |
| Discards: player / adversary | 578 / 693 | 668 / 1,120 | 939 / 905 | — | — |

**Verdict — envelope MET on both bounds.** Player win rate **0.516** sits inside 0.40–0.60 and the
VP spread **0.68** inside the ≤ 1 ceiling, on the same seeds as the observation that triggered the
retune. Two facts keep the attribution honest:

- the **cap itself is balance-neutral** — on the identical batch it moves at most a couple of
  face-offs (see "Attribution" below); and
- the envelope is restored by the **adversary stacking policy fix** (RISE-0MVUWCAMF006KGWH), which
  stops the AI stacking into a slot the player already holds. No support constant moved for it.

Cadence is not harmed by either change: average player turns are **42.09** post-fix against 41.27
pre-fix, and the pre-tune 35.86 rise belongs to the stack/batch rules landing at `cf9043b`, not to
this decision. The pre-fix miss (0.308 / 6.96) is retained above as the evidence that the support
constant was never the lever.

## Fallback ladder (AC6)

AC6's ladder applies only when the primary variant leaves a measured mechanic outside the envelope.
On the current tree it does **not**: the primary variant (cap `+2` with `ceil`) measures 0.516 /
0.68 — both inside the envelope — so **no fallback step was applied and no rule or rounding constant
moved**.

Step 1 of the ladder — **cap 2 with `floor`** — was measured on the earlier, envelope-missing tree
and rejected there (the rule and its pinned tests were **not** changed, because the step did not
remedy the miss):

| Variant (250 seeds, tree `01bbb37`) | Player win rate (ties as wins) | Avg VP player / adversary | Spread |
| --- | --- | --- | --- |
| Primary — cap 2, `ceil` (committed) | 0.308 (77 wins, 10 ties) | 5.56 / 12.52 | 6.96 |
| Fallback 1 — cap 2, `floor` (diagnostic) | 0.328 (82 wins, 8 ties) | 5.65 / 11.70 | 6.05 |
| Reference — uncapped, `ceil` (diagnostic) | 0.308 (77 wins, 10 ties) | 5.57 / 12.52 | 6.95 |

The `floor` step moves the verdict nowhere (still ≈0.33 vs a 0.40 floor; spread still ≈6 vs a
1.0 ceiling) and it discards a rounding behaviour the help copy documents. It is therefore recorded
and rejected rather than shipped — and the post-fix re-measurement above is why nothing had to be
escalated.

Escalating further (e.g. cap `+1`) would materially weaken the mechanic and is explicitly **reserved
for producer review** by this item's acceptance criteria, so no self-authored escalation was applied.

## Attribution — the miss is not the support bonus

**The cap is balance-neutral on this tree.** Comparing the capped rule against the *uncapped* rule on
the identical batch: 77 wins / 10 ties and VP 5.56–12.52 (cap 2) vs 77 wins / 10 ties and VP
5.57–12.52 (uncapped), with 9.028 vs 9.024 immediate face-offs per match. In other words the clamp
changes at most a couple of face-offs in the whole batch — it cannot be the reason a 0.500 baseline
became 0.308.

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
stacks and batch plays (250-seed sweep)*), discovered from this item, and the producer chose to fix
it (option A below). Because the envelope miss was **outside the support-bonus constant's control**,
no product constant was changed here: the re-measurement in "Envelope check (AC1)" is the same cap
`+2` rule on the fixed tree, and it meets both bounds.

## Clean sweeps (AC4)

Every tuned sweep is clean, including the committed post-fix re-measurement. From the committed JSON
twin (`rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.json`, base commit
`59b83bb`):

- masked stalls: **0** (0 seeds, 0 turns, both sides);
- illegal transitions: **0** seeds;
- `stuck` ends: **0**; `turn-cap` ends: **0**;
- end-reason total: `last-slot` **243** + deck exhaustion **7** = **250** of 250 matches, i.e. every
  match ends on a rule-driven end. Clock-cap ends are **0** because the death-date clock is retired
  (its fields are inert under the shipped mechanics);
- discard escapes (not dead-ends) were taken normally: player **939**, adversary **905**, on 207 of
  the 250 seeds.

## Follow-ups (AC5)

- **`instantFaceOff` cadence evidence** — RISE-0MVPXOHUW0084KDL (*Validation sweep: re-entry,
  sacrifice and cadence*). Outside this gate, but the mechanic inherits the `+2` cap through the
  shared resolver; its committed evidence must be re-read as post-cap when that item is revisited.
- **Residual cadence drift on the base (non-support) sweeps** — RISE-0MVP7W0ZZ000PM3I (*shared
  timeline ordering*) and RISE-0MVMX5GFK000AFFQ (*coexistence gate dead-ends*). Out of scope here;
  untouched by this decision.
- **Envelope-blocking regression** — RISE-0MVUWCAMF006KGWH (discovered from this item) is
  **completed**: the adversary stacking-policy fix it delivered is what restores the envelope.
- **Docs/copy slice** — RISE-0MVRN6GR3007HYK4 states the delivered `+2` cap with this corrected
  evidence in the help, design and balance copy.

## Producer decision needed

> **Resolved on 2026-10-30** — the producer chose **option 1, fix the regression**, and
> RISE-0MVUWCAMF006KGWH delivered it. The re-measurement above now meets the envelope, so the
> question below is retained only as the record of what was asked and why.

The support bonus is tuned and measured, and the tuning is not what misses the envelope. Bringing
`progressiveFaceOff` back inside 50% ± 10% / `|VP spread| ≤ 1` therefore requires either:

1. **fix the regression** in RISE-0MVUWCAMF006KGWH (recommended — the drift is localised to
   `cf9043b`), or
2. **re-decide the envelope** for the stack/batch-play ruleset (accept the adversary's edge as
   intended, which makes the intake answer Q1/A obsolete), or
3. **authorise an escalation of the support ladder** (cap `+1`) — not recommended on this evidence,
   since the support constant moves the figures by less than one win per 250 matches.

Until one was chosen, this item's AC1 ("envelope met on re-measurement") was not satisfiable and
the parent epic could not be accepted on evidence.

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

> **Since narrowed, not lifted.** The deep-stack contest trigger
> (RISE-0MW18TL9N000NHS2) re-opens a *narrow* slice of this ban: a multi-card
> play into a player-held slot is eligible again when the player's stack there is
> at least `DEEP_STACK_THRESHOLD` (2) cards **and** the combined play wins that
> face-off. A one-card occupant — the case measured here — keeps the refusal
> above. The current appetite, its 250-seed before/after evidence and its
> envelope verdict are recorded in
> [`ai-contest-stacking-decision.md`](./ai-contest-stacking-decision.md).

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

| Metric (same 250 seeds) | Pre-tune `54c1625` | Post-tune, pre-fix `01bbb37` | Post-fix, re-measured `59b83bb` | Envelope |
| --- | --- | --- | --- | --- |
| Player win rate (ties as wins) | 0.500 | 0.308 | **0.516** | 0.40–0.60 — **met** |
| Avg VP player / adversary | 7.61 / 7.65 | 5.56 / 12.52 | **8.72 / 8.04** | spread ≤ 1 — **met** (0.68) |

The post-fix column is the committed evidence twin for **this** item
(`rising-sweep-250-progressiveFaceOff-support-tuned/`, base commit `59b83bb`).

### Clean sweeps

From the committed AC1 twin (`rising-sweep-250-progressiveFaceOff-support-tuned/`): masked stalls
**0**, illegal transitions **0**, `stuck` **0**, `turn-cap` **0**; ends = `last-slot` **243** + deck
exhaustion **7** = 250/250 rule-driven. The fix item's own twin
(`rising-sweep-250-progressiveFaceOff-batch-fix/`) records the same clean split.

### What remains for the support retune

Nothing — this item **replayed** the tuned sweep on the fixed tree, so the committed twin
(`rising-sweep-250-progressiveFaceOff-support-tuned/`, base commit `59b83bb`) now carries the
post-fix figures and the envelope verdict above. The docs/copy slice RISE-0MVRN6GR3007HYK4 is the
only remaining child of RISE-0MVR5OPTK006V05H.
