# AI contest stacking — measured, recorded and accepted (RISE-0MW18TL9N000NHS2)

**Decision (producer Q2 = B, 2026-11-04): ship, record the evidence and follow
up — never silently.** The deep-stack contest trigger ships on both progression
mechanics; the committed 250-seed sweep below is the record it ships with, and
the envelope breach it reproduces was opened as a linked follow-up balance item
rather than hidden or used to block the change.

This document is **evidence plus a decision record**. It changes no rule: the
shared placement gate already accepts both sides' contest stacks
(RISE-0MVXY2465002GQP8 / RISE-0MVXY24AU000C2IT). It records what the adversary's
policy does now, what it measured before and after, and what remains open.

## What shipped

Delivered across the epic's slices, all in `src/TheRisingAdversary.ts`:

- **The deep-stack contest trigger** (`mayPlayBatchInto`, RISE-0MW2RRHUI002I92H).
  A multi-card play into a **player-held** slot is eligible only when **both**
  hold: the player's stack there is **deep** — at least `DEEP_STACK_THRESHOLD`
  (shipped value `2`) cards, overridable through
  `AdversaryTurnOptions.deepStackThreshold` — **and** the combined play **wins**
  that face-off on the resolver's own arithmetic. A **one-card** occupant keeps
  the retune this change narrows (RISE-0MVUWCAMF006KGWH measured blanket contest
  stacking at a 0.308 win rate / 6.95 VP spread and banned it), so no single card
  becomes a licensed forfeit and the AI still answers a one-card contest one card
  at a time.
- **The denial price and the follow-up gate** (`scoreDenialAttack`,
  `evaluateFollowUpPlan` / `hasFollowUpPlan`, `evaluateDeckExpectation`). A
  contest stack taken for what it **removes** is priced net of the VP a lost play
  concedes, `DENIAL_COMMIT_COST_WEIGHT` × every own card committed and the
  attrition damage a surviving winner absorbs; its denial value is
  `DENIAL_ENEMY_STACK_WEIGHT` × the enemy stack's base strength plus
  `DENIAL_SUPPORT_WEIGHT` × the support that stack lends its neighbours. It is
  admissible only when the net **exceeds** `DENIAL_NET_THRESHOLD` **and** a plan
  exists: a **held** card that could claim or win the affected slot is a
  certainty (`FOLLOW_UP_HELD_CERTAINTY`), otherwise a live deck card in the
  slot's timeline band is worth its **deterministic** deck expectation (band-
  matched live cards ÷ remaining deck size) — never a `Math.random()` guess.
- **`instantFaceOff` whole-play pricing.** Both mechanics share one ladder; under
  `instantFaceOff` **both** stacks leave a resolved contest, so a contest play is
  charged for **every** member of its resulting own stack
  (`INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT` × Σ own stack strength). The progressive
  term is exactly `0`, so `progressiveFaceOff`'s scores are byte-identical.
- **No-op suppression is unchanged**: a deep-stack context makes a contest stack
  *eligible*, never mandatory.

**Two honest limits, recorded here and carried as linked work:**

1. **The denial branch is priced *and* admitted (RISE-0MW3GUQKX004W74K).**
   `scoreDenialAttack` / `hasFollowUpPlan` are now consumed: a **denial rung**
   sits between the winning rung and the `instantFaceOff` sacrifice rung, and
   `mayPlayBatchInto` admits a **non-winning** multi-card contest play when its
   denial price is admissible (producer Q1 = B — the price, not the stack
   depth). It is measured in
   [§ The denial wiring — measured on the committed batch](#the-denial-wiring--measured-on-the-committed-batch-rise-0mw3guqkx004w74k)
   below, and the measurement opens a follow-up retune (**RISE-0MW4H8A9Q009BR5S**)
   because the shipped `DENIAL_*` defaults are far too aggressive on
   `progressiveFaceOff`.
2. **The trigger is not exercised by the seeded batch.** The harness's reference
   player commits **one** card per turn and never stacks, so a player stack of
   ≥ 2 cards never forms and no adversary placement in the batch ever meets a
   deep player stack. Carried as **RISE-0MW3GUJUA000XKGB**.

## Evidence

| | Pre-change | Post-change |
| --- | --- | --- |
| Commit measured | `4476026` (the tree before the epic's first slice) | `cec19ff` (post-change; the report records `cec19ff-dirty` because it was generated on this slice's verification tree — `src/` differs from `cec19ff` only by the policy doc comment added here, so the measured policy code is identical) |
| Batch | `rising-sweep-0` … `rising-sweep-249` (the committed 250 seeds) | the same batch |
| Mechanics | `progressiveFaceOff`, `instantFaceOff` | the same two |

The post-change report is the committed
[`rising-sweep-250-progressiveFaceOff-ai-contest/`](./rising-sweep-250-progressiveFaceOff-ai-contest/confirmed-clock-cadence.md)
(headline `progressiveFaceOff`, measured with `--compare` so `instantFaceOff` is
on the same batch) and
[`rising-sweep-250-instantFaceOff-ai-contest/`](./rising-sweep-250-instantFaceOff-ai-contest/confirmed-clock-cadence.md)
(headline `instantFaceOff`). Each directory also carries
`pre-change-baseline-4476026.json`, the **same batch** measured on the
pre-change tree, so every before/after figure below is like-for-like and
reproducible from committed evidence.

### Reproduce

```bash
# post-change, shipped default (the --compare table adds instantFaceOff)
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --compare \
  --write docs/balance/rising-sweep-250-progressiveFaceOff-ai-contest
# post-change, disposal mechanic
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --compare \
  --write docs/balance/rising-sweep-250-instantFaceOff-ai-contest

# pre-change baseline (the same commands on 4476026), e.g.
git worktree add --detach /tmp/before 4476026 && cd /tmp/before
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --json \
  > pre-change-baseline-4476026.json
```

### Before → after, 250 seeds

`progressiveFaceOff` (the shipped default):

| Metric | Before (`4476026`) | After (`cec19ff`) | Delta |
| --- | --- | --- | --- |
| Player win rate (ties count as wins) | **0.348** (87 wins, 18 match-level ties) | **0.348** (87 / 18) | **0** |
| Average VP: player / adversary | 9.64 / 8.94 | 9.64 / 8.94 | 0 |
| Average VP spread \|player − adversary\| | 0.70 | 0.70 | 0 |
| Discards per side per match (player / adversary) | 9.04 / 8.71 (2259 / 2177) | 9.04 / 8.71 (2259 / 2177) | 0 |
| Average player turns | 67.97 | 67.97 | 0 |
| End mix: `last-slot` / deck exhaustion | 217 / 33 (86.8% / 13.2%) | 217 / 33 | 0 |
| Resolved face-offs / per match | 2994 / 11.98 | 2994 / 11.98 | 0 |
| Timeline shifts per match | 1.156 | 1.156 | 0 |
| Masked stalls / illegal transitions / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 |

`instantFaceOff` (the disposal mechanic):

| Metric | Before (`4476026`) | After (`cec19ff`) | Delta |
| --- | --- | --- | --- |
| Player win rate (ties count as wins) | **0.508** (127 wins, 19 match-level ties) | **0.484** (121 / 17) | **−0.024** |
| Average VP: player / adversary | 9.38 / 9.64 | 9.36 / 9.80 | −0.02 / +0.16 |
| Average VP spread \|player − adversary\| | 0.26 | 0.44 | +0.18 |
| Discards per side per match (player / adversary) | 9.70 / 10.48 (2426 / 2619) | 9.82 / 10.50 (2456 / 2624) | +0.12 / +0.02 |
| Average player turns | 65.35 | 65.62 | +0.27 |
| End mix: `last-slot` / deck exhaustion | 250 / 0 | 250 / 0 | 0 |
| Resolved face-offs / per match | 3288 / 13.15 | 3295 / 13.18 | +7 / +0.03 |
| Timeline shifts per match | 2.628 | 2.652 | +0.024 |
| Deliberate sacrifices | 1150 (234 seeds) | 1145 (234 seeds) | −5 |
| Masked stalls / illegal transitions / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0 |

**Contest stacks played by the AI on the batch: 0 under both mechanics.** Before
the change the absolute ban makes that zero by construction (a multi-card play
into a player-held slot was never offered); after it, it is **measured** zero:
every one of the 2580 (`progressiveFaceOff`) and 3609 (`instantFaceOff`)
adversary placements on the post-change tree targets a slot with at most **one**
player card, because the harness's reference player never stacks — see the
measurement limit above. Re-measured directly on the batch for this record:
`contestStacks = 0` and `deepContestPlacements = 0` per mechanic.

## Verdict

- **The change is inert on the committed batch under `progressiveFaceOff`** —
  every measured figure is byte-identical before and after, so there is **no
  silent widening of AI appetite** where the ban was originally measured
  (epic AC1/AC2, and the batch-level regression spec in
  `tests/the-rising/TheRisingAdversaryPolicy.test.ts` pins it: a contested
  placement is never a stack unless the player's stack there is at least
  `DEEP_STACK_THRESHOLD` deep).
- **The `instantFaceOff` movement (−0.024 win rate, +7 resolved face-offs,
  +0.03 discards per match) is attributable to the whole-play contest
  pricing**, not to the trigger: the trigger never fires, while the
  `instantFaceOff` term re-prices every **single-card** contest play (each
  resolved card leaves the board, so the play's own card is now priced as lost).
  It stays well inside the batch's ±1.5-point win-rate standard error and ends
  every match on a rule-driven end.
- **Envelope verdict.** The item's envelope (win rate **0.40–0.60**, VP spread
  **≤ 1**):

  | Mechanic | Win rate | Verdict | VP spread | Verdict |
  | --- | --- | --- | --- | --- |
  | `progressiveFaceOff` | 0.348 | **breached (floor)** — pre-existing, unchanged | 0.70 | met |
  | `instantFaceOff` | 0.484 | met | 0.44 | met |

  The `progressiveFaceOff` breach is **not caused by this change** (0.348 is
  exactly the pre-change figure, and it was already recorded at `fc36b55` in
  [`contested-slot-gate-cadence-decision.md`](./contested-slot-gate-cadence-decision.md)).
  It also breaches the producer's superseding ruling-A envelope for the current
  game (win-rate floor **0.38**, VP-spread ceiling **1.9**,
  RISE-0MVZEOVQG0075XSU). Per producer Q2 = B the change ships and the breach is
  followed up: **RISE-0MW3GUBZA009EKRE**.

## The denial wiring — measured on the committed batch (RISE-0MW3GUQKX004W74K)

The wiring slice added the **denial rung** (between the winning and sacrifice
rungs) and extended `mayPlayBatchInto` to admit a **non-winning** multi-card
contest play whose denial price is admissible (producer Q1 = B). It was measured
on the committed 250-seed batch against the like-for-like `dev` baseline
(`287dd16`, one commit after this slice's branch point), with
`npx tsx scripts/rising-cadence-report.ts --seeds 250 --json --compare`.

| Metric | `progressiveFaceOff` baseline `287dd16` | with the denial rung | Delta |
| --- | --- | --- | --- |
| Player win rate (ties count as wins) | **0.340** | **0.220** | **−0.120** |
| Average VP: player / adversary | 9.29 / 8.91 | 2.57 / 9.04 | −6.72 / +0.13 |
| Average VP spread \|player − adversary\| | **0.38** | **6.47** | **+6.09** |
| Average player turns | 67.22 | 51.90 | −15.32 |
| Discards: player / adversary (per match) | 8.24 / 8.06 | 2.25 / 4.94 | −5.99 / −3.12 |
| End mix: `last-slot` / deck exhaustion | 225 / 25 | 248 / 2 | +23 / −23 |
| Resolved face-offs / face-off ties | 2946 / 786 | 2530 / 1110 | −416 / +324 |
| Denial-rung fires | — (rung absent) | **877** (207/250 seeds) | — |
| Multi-card non-winning contest admissions | — | 148 (88/250 seeds) | — |

| Metric | `instantFaceOff` baseline `287dd16` | with the denial rung | Delta |
| --- | --- | --- | --- |
| Player win rate (ties count as wins) | **0.548** | **0.528** | −0.020 |
| Average VP: player / adversary | 10.91 / 10.62 | 11.02 / 10.96 | +0.11 / +0.34 |
| Average VP spread \|player − adversary\| | 0.29 | 0.06 | −0.23 |
| Average player turns | 73.42 | 86.80 | +13.38 |
| End mix: `last-slot` / deck exhaustion | 250 / 0 | 248 / 2 | −2 / +2 |
| Denial-rung fires | — (rung absent) | **2010** | — |
| Multi-card non-winning contest admissions | — | 18 | — |

**The `progressiveFaceOff` result is a severe breach.** The player win rate falls
to **0.220** and the VP spread to **6.47** — worse than the original
blanket-stacking regression (0.308 / 6.95, RISE-0MVUWCAMF006KGWH) the deep-stack
trigger was built to retune away. The rung fires on **207 of 250 seeds**: with
the reference player committing one card per turn, a **held** follow-up is
almost always available, so the price + plan gate does not restrain the AI — it
ties the player's stack away instead of drawing on nearly every turn.

`instantFaceOff` is far less affected (moves stay within the batch's ±1.5-point
win-rate standard error; the spread actually *improves*, 0.29 → 0.06), because
its sacrifice rung already dominated single-card contests.

**Verdict deferred, breach followed up.** The envelope verdict remains deferred
to the stacked-player profile (**RISE-0MW3GUJUA000XKGB**), as the parent's
Q3 = A decided. Per producer Q2 = B (*ship, record, follow up — never silently*)
and the parent's constraint that this item does **not** re-tune the `DENIAL_*`
levers, the wiring ships with this record and the measured breach opens
**RISE-0MW4H8A9Q009BR5S** (critical). The `DENIAL_*` / `FOLLOW_UP_*` levers
remain the retune surface; no policy edit is needed to retune.

## Follow-ups opened by this record

- **RISE-0MW4H8A9Q009BR5S** — *Balance: denial rung collapses
  `progressiveFaceOff` win rate to 0.22 (VP spread 6.47).* The retune the denial
  wiring's measurement opens; the shipped `DENIAL_*` defaults are a starting
  point, not a fixed point.

- **RISE-0MW3GUBZA009EKRE** — *Balance: progressiveFaceOff player win rate 0.348
  is below the accepted floor.* The envelope breach above, with the attribution
  that it pre-dates this change.
- **RISE-0MW3GUJUA000XKGB** — *Harness: the seeded reference player never
  stacks, so the deep-stack contest trigger is unmeasurable.* Until the batch
  can form a player stack, no sweep can measure the trigger's balance effect —
  and a retune measured on this batch would be a no-op by construction (a false
  green).
- **RISE-0MW3GUQKX004W74K** — *Policy: wire the denial/follow-up branch into the
  adversary placement ladder.* **Landed**: the denial rung and the price-only
  batch admission now consume `scoreDenialAttack` and are measured above; the
  measured `progressiveFaceOff` breach is carried as RISE-0MW4H8A9Q009BR5S.

## Levers and how to retune

Every knob is an exported constant and overridable through
`AdversaryTurnOptions`, so a retune needs no policy edit:

- **Appetite:** `deepStackThreshold` (`DEEP_STACK_THRESHOLD`, shipped `2`).
  `1` restores the blanket contest stacking the retune measured and banned; `3`
  narrows the trigger past a two-card stack.
- **Denial price:** `denialEnemyStackWeight` (`DENIAL_ENEMY_STACK_WEIGHT`),
  `denialSupportWeight` (`DENIAL_SUPPORT_WEIGHT`), `denialCommitCostWeight`
  (`DENIAL_COMMIT_COST_WEIGHT`), `denialThreshold` (`DENIAL_NET_THRESHOLD`),
  and the plan values `FOLLOW_UP_HELD_CERTAINTY` / `evaluateDeckExpectation`.
- **Mechanic cost:** `instantFaceOffContestLossWeight`
  (`INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT`).

The shipped values are a starting point chosen from the design, **not** a
tuned fixed point: the sweep cannot distinguish candidates until the trigger is
exercised (RISE-0MW3GUJUA000XKGB).

## What would overturn this decision

- A stacked-player sweep (RISE-0MW3GUJUA000XKGB) that measures the trigger
  **outside** the 0.40–0.60 win-rate / ≤ 1 VP-spread envelope once it fires —
  then the appetite is retuned through `deepStackThreshold` or the trigger is
  narrowed further, with a fresh record.
- A producer re-baseline of the envelope (as ruling A did for the current game),
  which would change the verdict column above without changing a figure.
- Wiring the denial branch (RISE-0MW3GUQKX004W74K): **done** — it added a new
  rung and the figures above were re-measured in its own decision record. The
  measured `progressiveFaceOff` breach (0.22 / 6.47) opens
  **RISE-0MW4H8A9Q009BR5S**; a retune that restores the envelope overturns this
  section's "deferred" verdict with fresh figures.
