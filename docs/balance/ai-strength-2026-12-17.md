# AI strength re-baseline — the reply-aware planner's accepted evidence

Work item: **RISE-0MWO54N2P001MV2D** — *Evidence re-baseline and documentation
handoff* (child AC5/AC7/AC8/AC9 of **RISE-0MWNER7RZ0052BCO** *Improve AI*).

This is the epic's final decision note. It records the before/after figures
the accepted sweeps committed, states the envelope check numerically, and
records the policy-only diff audit that shows the strength change is the only
behavioural change. It is a **summary and handoff**, not a new measurement:
every figure below is quoted from the committed payloads it links, and the
re-measurement that produced them is recorded in
[`ai-strength-retune-decision.md`](./ai-strength-retune-decision.md)
(RISE-0MWO54MO6002FTJP).

## Before and after, by mechanic

The epic's yardstick is the calibrated `strategic` reference player on the
committed `rising-sweep-0` … `rising-sweep-249` batch, quoted from the
generated JSON twins.

| Mechanic | Before | After | Verdict |
| --- | --- | --- | --- |
| `progressiveFaceOff` (shipped) | **0.544** win rate, **18.39 / 16.48** VP | **0.540** win rate, **18.12 / 17.79** VP | inside the 40–60% band; spread narrows **1.91 → 0.33** |
| `instantFaceOff` | **0.948** win rate (frozen history) | **retired** (RISE-0MWZC2BGA003NWKR) | not an acceptance target — see below |

- **Before** — [`rising-sweep-250-ai-before/`](./rising-sweep-250-ai-before/confirmed-clock-cadence.md)
  (base `740074ec`): the unchanged one-ply policy at **0.544** win rate, search
  cost **zero** (no searched decision).
- **After** — [`rising-sweep-250-ai-retune/`](./rising-sweep-250-ai-retune/confirmed-clock-cadence.md)
  (base `a2c47e05`): the accepted reply-aware search at **0.540** win rate,
  **18.12 / 17.79** VP (spread **0.33**), search configured — **5,616**
  decisions across 250 matches, mean **18.68** visits per decision, max **240**,
  never at the 512-visit budget (`atBudget` **0**).

The shipped mechanic's win rate is essentially unchanged (0.544 → 0.540,
within the 250-seed batch's sampling noise): the retune re-measurement found
the search **strength-neutral** on `progressiveFaceOff` once the
draw-while-legal precedence is restored, because the fallback rung it replaces
is rarely reached. What the search moves is the **margin**: the adversary's VP
score rises from 16.48 to 17.79, so a match the player still wins is now won
by a much narrower margin. That is the recorded strength claim — the opponent
plans against the reply instead of walking into it, and the evidence shows the
closer contests that produces.

## The unchanged balance envelope holds

The accepted envelope is **not** re-baselined by this epic: player win rate ≥
**0.38**, VP spread ≤ **1.9**. The accepted after payload sits inside both
bounds, numerically:

| Bound | Required | Measured (after, `rising-sweep-250-ai-retune`) | Verdict |
| --- | --- | --- | --- |
| Player win rate | ≥ 0.38 | **0.540** | inside |
| VP spread | ≤ 1.9 | **0.33** (18.12 − 17.79) | inside |

No envelope constant is relaxed by this item: the floor and ceiling are the
ones the parent recorded, and neither is touched.

## `instantFaceOff` — retired, not re-baselined

The 40–60% target applies to the shipped mechanic. `instantFaceOff` was
retired by the producer **before** this epic retuned (RISE-0MWZC2BGA003NWKR,
[`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md)):
no authorised lever brought it to target without breaching the envelope, so it
is retired rather than quietly re-baselined. Its committed retire-parity payload
(**0.948**) stands as frozen history and cannot be regenerated from a shipped
build. This note records that plainly — there is no new follow-up balance item
for it, because the conflict was already resolved by the retirement item, not
re-baselined here.

## Policy-only diff audit

The epic's acceptance boundary is policy-only: no change to the rules, the
face-off resolver, the placement gate, the rising state/save format, the
progression mechanics or the card data. The audit is the union of files changed
by the epic's own implementation commits (the design record, the search
skeleton, the reply model, the planner integration and the retune), which is
exactly three source paths:

| Path | Change |
| --- | --- |
| `src/TheRisingAdversary.ts` | the policy module — the reply-aware search entry point, the reply model, the restored draw-while-legal precedence and the search-cost wiring |
| `src/TheRisingAdversarySearch.ts` *(new)* | the bounded, deterministic reply-aware search skeleton |
| `scripts/rising-cadence-report.ts` | the `searchCost` instrument block, not a rule change |

None of the recycle-boundary modules appear in that set — `resolveBoardFaceOffs`
(the resolver), `evaluatePlacementGate` (the gate), `TheRisingState.ts` (state
and save format), `TheRisingProgression.ts` (progression mechanics) and the
card data (`src/data/adversaries.json`, `src/data/spirit-strengths.json`) are
untouched by the epic's commits. The one re-measurement the retune made was a
**policy** disposition — restoring `drawWhileLegal: true` — recorded in the
retune decision, never a rule, resolver, gate, state or data edit.

## Handoff links

- [`../ai-adversary-design.md`](../ai-adversary-design.md) — the design record
  (analysis, algorithm, cost and fairness contract).
- [`ai-strength-retune-decision.md`](./ai-strength-retune-decision.md) — the
  retune child's re-measurement record.
- [`rising-sweep-250-ai-before/`](./rising-sweep-250-ai-before/confirmed-clock-cadence.md) and
  [`rising-sweep-250-ai-retune/`](./rising-sweep-250-ai-retune/confirmed-clock-cadence.md) —
  the accepted before/after twins this note quotes.

## Impact

The producer can see, on the committed evidence, exactly how much stronger the
opponent became and that the game's balance envelope held while it did.
