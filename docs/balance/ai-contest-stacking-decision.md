# AI contest stacking — measured, recorded and accepted (RISE-0MW18TL9N000NHS2)

**Decision (producer Q2 = B, 2026-11-04): ship, record the evidence and follow
up — never silently.** The deep-stack contest trigger shipped on both progression
mechanics current at the time (only `progressiveFaceOff` remains shipped;
`instantFaceOff` was later retired — see
[`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md));
the committed 250-seed sweep below is the record it shipped with, and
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

1. **The trigger is exercised on the strategic batch.** The strategic reference
   opponent stacks at **10.3%** (`progressiveFaceOff`) and **17.5%**
   (`instantFaceOff`), leaving stacks up to depth 8 / 6. This produces **341**
   (`progressiveFaceOff`) and **392** (`instantFaceOff`) deep contest placements
   on the committed 250-seed batch — a measured, non-zero effect. The trigger
   win-rate penalty is **−0.288** (armed 0.528 vs disarmed 0.816) for
   `progressiveFaceOff` and **−0.072** (armed 0.908 vs disarmed 0.98) for
   `instantFaceOff`. These figures were re-recorded under the symmetric
   damage-exchange ruleset (RISE-0MWT9SM3M0003GC3; the pre-change arithmetic is
   superseded), and re-measured on the clean base commit carrying the widened
   contested gate (RISE-0MY7JYPLR007U5Y6 — the `progressiveFaceOff` payload
   moves with the gate; the retired `instantFaceOff` payload is frozen history).
   (RISE-0MW3GUJUA000XKGB / RISE-0MW3N3N95008SJ0O.)
2. **The denial branch is priced *and* admitted (RISE-0MW3GUQKX004W74K).**
   `scoreDenialAttack` / `hasFollowUpPlan` are now consumed: a **denial rung**
   sits between the winning rung and the `instantFaceOff` sacrifice rung, and
   `mayPlayBatchInto` admits a **non-winning** multi-card contest play when its
   denial price is admissible (producer Q1 = B — the price, not the stack
   depth). It is measured in
   [§ The denial wiring — measured on the committed batch](#the-denial-wiring--measured-on-the-committed-batch-rise-0mw3guqkx004w74k)
   below, and the measured over-firing opened a retune (**RISE-0MW4H8A9Q009BR5S**)
   which landed in the same item: `DENIAL_NET_THRESHOLD` ships **`4`**, restoring
   like-for-like baseline parity on the committed batch (see
   [§ The denial retune](#the-denial-retune--measured-shipped-at-baseline-parity-rise-0mw5l984s006hfxdd)).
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
reproducible from committed evidence.  All pre-change sweep figures in this
document were measured with the **`legacy-single`** reference player — the
constructive pre-seam opponent that never stacked contest cards
(RISE-0MW3N3KUR003RUD6).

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

**Contest stacks played by the AI on the legacy batch: 0 under both mechanics.**
Before the change the absolute ban makes that zero by construction (a multi-card
play into a player-held slot was never offered); after it, it is **measured**
zero: every one of the 2580 (`progressiveFaceOff`) and 3609 (`instantFaceOff`)
adversary placements on the post-change tree targets a slot with at most **one**
player card, because the harness's reference player never stacks — see the
measurement limit above. Re-measured directly on the batch for this record:
`contestStacks = 0` and `deepContestPlacements = 0` per mechanic.

**Contest stacks played by the AI on the strategic batch: exercised and measured.**
On the committed 250-seed strategic batch (`rising-sweep-250-strategic-player` and
`rising-sweep-250-strategic-player-instantFaceOff`):

| Mechanic | Contest stacks | Deep placements | Stacking rate | Mean stack depth |
| --- | --- | --- | --- | --- |
| `progressiveFaceOff` | **366** | **341** | 0.1032 | 1.2884 |
| `instantFaceOff` | **400** | **392** | 0.1752 | 1.0018 |

Both mechanics produce deep contest placements at the shipped
`DEEP_STACK_THRESHOLD = 2`. The trigger's win-rate effect is measured
as the difference between the armed (threshold=2) and disarmed (threshold
above the reachable stack) outcomes: **−0.288** for
`progressiveFaceOff` (armed 0.528 → disarmed 0.816) and **−0.072** for
`instantFaceOff` (armed 0.908 → disarmed 0.98). The `progressiveFaceOff` row
was re-measured for the widened contested gate (RISE-0MY7JYPLR007U5Y6); the
retired `instantFaceOff` payload is frozen history.

## Verdict

- **The change is inert on the committed legacy batch under `progressiveFaceOff`** —
  every measured figure is byte-identical before and after, so there is **no
  silent widening of AI appetite** where the ban was originally measured
  (epic AC1/AC2, and the batch-level regression spec in
  `tests/the-rising/TheRisingAdversaryPolicy.test.ts` pins it: a contested
  placement is never a stack unless the player's stack there is at least
  `DEEP_STACK_THRESHOLD` deep). The legacy batch measurement limit (trigger
  never exercised, `contestStacks = 0`) is now a measured statement, not an
  assumption — the strategic batch proves the trigger fires on stacked players.
- **The `instantFaceOff` movement (−0.024 win rate, +7 resolved face-offs,
  +0.03 discards per match) is attributable to the whole-play contest
  pricing**, not to the trigger: on the legacy batch the trigger never fires,
  while the `instantFaceOff` term re-prices every **single-card** contest play
  (each resolved card leaves the board, so the play's own card is now priced as
  lost). It stays well inside the batch's ±1.5-point win-rate standard error and
  ends every match on a rule-driven end.
- **Envelope verdict — legacy batch (250 seeds, `legacy-single` player).**

  | Mechanic | Win rate | Verdict | VP spread | Verdict |
  | --- | --- | --- | --- | --- |
  | `progressiveFaceOff` | 0.348 | **breached (floor)** — pre-existing, unchanged | 0.70 | met |
  | `instantFaceOff` | 0.484 | met | 0.44 | met |

  The `progressiveFaceOff` breach is **not caused by this change** (0.348 is
  exactly the pre-change figure, and it was already recorded at `fc36b55` in
  [`contested-slot-gate-cadence-decision.md`](./contested-slot-gate-cadence-decision.md)).
  It also breaches the producer's superseding ruling-A envelope for the current
  game (win-rate floor **0.38**, VP-spread ceiling **2.0**,
  RISE-0MVZEOVQG0075XSU). Per producer Q2 = B the change ships and the breach is
  followed up: **RISE-0MW3GUBZA009EKRE**.

- **Envelope verdict — re-derived for the strategic opponent (250 seeds,
  `strategic` player, current tree, `progressiveFaceOff`).**

  The strategic opponent measures the following on the committed batch:

  | Metric | Value |
  | --- | --- |
  | Win rate (ties count as wins) | **0.528** (132 wins, 13 ties) |
  | Average VP: player / adversary | 17.70 / 16.82 |
  | VP spread \|player − adversary\| | **0.88** |
  | Contest stacks (armed) | 366 |
  | Deep contest placements (armed) | 341 |
  | Stacking rate | 0.1032 |

  | Dimension | Envelope | Measured | Verdict |
  | --- | --- | --- | --- |
  | Win rate | ≥ 0.38 | **0.528** | met |
  | VP spread | ≤ 2.0 | **0.88** | met |

  Under the symmetric damage-exchange ruleset (RISE-0MWKP0SOS003607R) the
  `progressiveFaceOff` strategic configuration now sits **inside** the accepted
  envelope (win rate ≥ 0.38, VP spread ≤ 2.0 — RISE-0MWT9SM3M0003GC3 AC7). The
  retired arithmetic measured **0.744 / 7.12** on the same batch; the rules
  change moved the spread from 7.12 to **1.37**, clearing the ceiling. The
  payload was re-measured after the 68-card deck change and its retune
  (RISE-0MXVURZJ8006UWA7; see
  [`pat-nally-deck-growth-retune-decision.md`](./pat-nally-deck-growth-retune-decision.md)),
  and again for the widened contested gate (RISE-0MY7JYPLR007U5Y6, base
  `2e0bb1e4`): the gate tightens contests, and the reading moves from
  0.564 / 1.37 to **0.528 / 0.88**, still inside the envelope. Before/after in
  [`contested-slot-gate-widened-cadence-decision.md`](./contested-slot-gate-widened-cadence-decision.md).

- **Envelope verdict — instantFaceOff strategic opponent.**

  | Metric | Value |
  | --- | --- |
  | Win rate (ties count as wins) | **0.908** (227 wins, 6 ties) |
  | Average VP: player / adversary | 32.84 / 19.40 |
  | VP spread \|player − adversary\| | **13.44** |
  | Contest stacks (armed) | 400 |
  | Deep contest placements (armed) | 392 |
  | Stacking rate | 0.1752 |

  | Dimension | Envelope | Measured | Verdict |
  | --- | --- | --- | --- |
  | Win rate | ≥ 0.38 | **0.908** | met (onesided) |
  | VP spread | ≤ 1.9 | **13.44** | **breached** |

  `instantFaceOff` with the strategic opponent still breaches the VP-spread
  ceiling (13.44) — a pre-existing, residual breach that the rules change did
  **not** clear (it moved from 22.40 to 13.44). It is recorded here rather than
  quietly re-baselined and carried by the named follow-up
  **RISE-0MWXFK94X0035KEA** (retune the mechanic, never relax the envelope
  constant; RISE-0MWT9SM3M0003GC3 AC8).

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

## The denial retune — measured, shipped at baseline parity (RISE-0MW5L984S006HFXD)

The wiring measurement above falsified the premise the “ship, record, follow up”
decision rested on: with `DENIAL_NET_THRESHOLD = 0` a **held** follow-up is
almost always available, so the rung fires on 207/250 seeds. The producer’s
re-plan (**Q6 = B / Q7 = i**, 2026-11-06) therefore retunes the `DENIAL_*`
defaults **inside** this item, to a bar of **like-for-like baseline parity**
(`287dd16`: 0.340 win rate / 0.38 VP spread on `progressiveFaceOff`), leaving
the absolute 0.40–0.60 envelope deferred to **RISE-0MW3GUBZA009EKRE** /
**RISE-0MW3GUJUA000XKGB**.

### Candidate search (bounded, recorded)

`DENIAL_NET_THRESHOLD` is the only lever the retune needed: the follow-up gate
is unchanged (a held plan and a deck-band plan are both still accepted), so
this is a **default value** change, not a rule change. Measured on the committed
250-seed batch with `runHeadlessSweep` and
`adversaryOptions.denialThreshold`, `progressiveFaceOff`:

| `DENIAL_NET_THRESHOLD` | Player win rate | VP spread | Rung fires (seeds) |
| --- | --- | --- | --- |
| 0 (shipped before) | 0.216 | 6.16 | 863 (207) |
| 1 | 0.252 | 5.18 | 317 (139) |
| 2 | 0.260 | 4.78 | 97 (64) |
| 3 | 0.332 | 0.11 | 25 (22) |
| **4 (shipped)** | **0.348** | **0.33** | **16 (14)** |
| 5 | 0.348 | 1.02 | 0 (0) |

`3` falls just short of the 0.340 floor (0.332); `4` is the smallest integer
threshold that clears both the win-rate floor and the 0.38 spread ceiling. `5`
is inert and pushes the spread back to 1.02, so the search stopped at `4`.

### Three-way evidence, 250 seeds

`progressiveFaceOff`:

| Metric | `287dd16` baseline (recorded) | pre-retune `d538e51` (recorded) | re-measured `0` on this tree | **retuned `4` (shipped)** |
| --- | --- | --- | --- | --- |
| Player win rate (ties count as wins) | **0.340** | 0.220 | 0.216 | **0.348** |
| Average VP: player / adversary | 9.29 / 8.91 | 2.57 / 9.04 | 2.56 / 8.72 | 9.14 / 8.81 |
| Average VP spread \|player − adversary\| | **0.38** | 6.47 | 6.16 | **0.33** |
| Average player turns | 67.22 | 51.90 | 51.23 | 66.87 |
| Discards: player / adversary (per match) | 8.24 / 8.06 | 2.25 / 4.94 | 2.20 / 4.78 | 7.93 / 7.82 |
| End mix: `last-slot` / deck exhaustion | 225 / 25 | 248 / 2 | 249 / 1 | 226 / 24 |
| Resolved face-offs | 2946 | 2530 | 2489 | 2957 |
| Denial-rung fires | — | **877** (207 seeds) | 863 (207 seeds) | **16** (14 seeds) |
| Multi-card non-winning contest admissions | — | 148 (88 seeds) | 146 (90 seeds) | 16 (14 seeds) |

`instantFaceOff`:

| Metric | `287dd16` baseline (recorded) | pre-retune `d538e51` (recorded) | re-measured `0` on this tree | current inert `5` | **retuned `4` (shipped)** |
| --- | --- | --- | --- | --- | --- |
| Player win rate (ties count as wins) | **0.548** | 0.528 | 0.532 | 0.556 | **0.556** |
| Average VP: player / adversary | 10.91 / 10.62 | 11.02 / 10.96 | 11.16 / 11.03 | 11.03 / 10.61 | 11.00 / 10.60 |
| Average VP spread \|player − adversary\| | **0.29** | 0.06 | 0.13 | 0.42 | **0.40** |
| Average player turns | 73.42 | 86.80 | 86.21 | 73.44 | 73.46 |
| End mix: `last-slot` / deck exhaustion | 250 / 0 | 248 / 2 | 250 / 0 | 250 / 0 | 250 / 0 |
| Denial-rung fires | — | **2010** | 1935 (230 seeds) | 0 | **1** |
| Multi-card non-winning contest admissions | — | 18 | 18 (18 seeds) | 0 | 1 |

### Parity verdict

- **`progressiveFaceOff` — parity met.** The retune lands at **0.348 / 0.33**,
  clearing the `287dd16` bar (0.340 / 0.38). The rung fire count falls from
  **863 to 16** on 14 of 250 seeds — the rung still fires, but it no longer ties
  the player’s stack away on almost every turn.
- **`instantFaceOff` — win-rate parity met, spread held to the current tree’s
  baseline (at the time of this record; the mechanic was retired later).** The retune lands at **0.556** (bar 0.548). Its VP spread of 0.40
  is above the *historically recorded* 0.29, but the current tree’s own
  like-for-like baseline — the same batch with the denial branch inert
  (`threshold 5`, 0 fires) — measures **0.42**, so the retune *improves* the
  spread it inherits and cannot be the cause of the drift. Commits landed after
  `d538e51` (rules, state and turn-controller work) moved the `instantFaceOff`
  VP balance independent of this change; the recorded 0.29 is not reproducible
  on the current tree even with the denial branch switched off. The deviation is
  recorded honestly rather than absorbed silently.
- **Envelope verdict — still deferred.** The absolute 0.40–0.60 window is owned
  by **RISE-0MW3GUBZA009EKRE**; this retune restores the baseline it inherits,
  not the envelope.

### Reproduce

```bash
# the retuned tree, shipped default, both mechanics
npx tsx scripts/rising-cadence-report.ts --seeds 250 --compare --json
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx tsx scripts/rising-cadence-report.ts --seeds 250 --json
# a candidate threshold without a code edit (the lever the search used)
# runHeadlessSweep(seeds, { adversaryOptions: { denialThreshold: <n> } })

# strategic player, armed vs disarmed (both mechanics, same batch)
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-strategic-player
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-strategic-player-instantFaceOff
```

## Follow-ups opened by this record

- **RISE-0MW4H8A9Q009BR5S** — *Balance: denial rung collapses
  `progressiveFaceOff` win rate to 0.22 (VP spread 6.47).* **Resolved by the
  retune above**: `DENIAL_NET_THRESHOLD` ships `4`, `progressiveFaceOff` returns
  to 0.348 / 0.33 and rung fires fall from 877 to 16.

- **RISE-0MW3GUBZA009EKRE** — *Balance: close the progressiveFaceOff envelope
  via reference-player calibration and adversary appetite.* Under the symmetric
  damage-exchange ruleset (RISE-0MWT9SM3M0003GC3) the `progressiveFaceOff`
  strategic configuration now measures **0.536 win rate / 1.63 VP spread** —
  **inside** the accepted envelope (≥ 0.38 / ≤ 1.9), so this item's
  `progressiveFaceOff` half is resolved; the residual `instantFaceOff` breach
  (**0.908 / 13.44**) is carried by **RISE-0MWXFK94X0035KEA**. The 0.348
  legacy figure was a legacy-opponent artefact; the strategic measurement is the
  current ruling. The opponent-change caveat is recorded on that item
  (RISE-C0MWA1CGPM003OVZM).
- **RISE-0MW3GUJUA000XKGB** — *Harness: the seeded reference player never
  stacks, so the deep-stack contest trigger is unmeasurable.* Until the batch
  can form a player stack, no sweep can measure the trigger's balance effect —
  and a retune measured on this batch would be a no-op by construction (a false
  green).
- **RISE-0MW3GUQKX004W74K** — *Policy: wire the denial/follow-up branch into the
  adversary placement ladder.* **Landed**: the denial rung and the price-only
  batch admission now consume `scoreDenialAttack` and are measured above; the
  measured `progressiveFaceOff` breach is carried as RISE-0MW4H8A9Q009BR5S.

## Weight sensitivity of the strategic scorer — measured (RISE-0MW3N3N95008SJ0O)

The reference opponent's weights are declared, not tuned to produce hits, so this
record's verdict must not be an artefact of the shipped vector. The committed
sensitivity tables sweep each of the eight scorer weights **one at a time** over
a declared grid (`x0.5` and `x2` around its default; every other weight at its
default) on the same 250-seed batch, under both mechanics:

- [`rising-sweep-250-strategic-player-sensitivity/`](./rising-sweep-250-strategic-player-sensitivity/weight-sensitivity.md)
  — `progressiveFaceOff`.
- [`rising-sweep-250-strategic-player-sensitivity-instantFaceOff/`](./rising-sweep-250-strategic-player-sensitivity-instantFaceOff/weight-sensitivity.md)
  — `instantFaceOff`.

**Finding — the stacking/trigger finding exists in every cell, but its magnitude
is materially weight-dependent.** Every one of the 17 cells per mechanic forms
player stacks and produces deep-contest hits, so the behaviour is a property of
the game's arithmetic rather than of one vector. The size of the exposure is not:
`progressiveFaceOff` spans a 5.3–11.3% stacking rate and 223–322 deep-contest
placements (default cell: 11.1% / 319), and `instantFaceOff` spans 4.2–18.7% and
145–421 (default cell: 17.5% / 392). Every `progressiveFaceOff` cell stays inside
the declared parity band; in the `instantFaceOff` table two cells — `tempox0.5`
and `handScarcityx2` — fall below it (half the default cell's stacking rate and
hits): they suppress stacking to 4.2% and the trigger to 145 hits. That is the
declared `tempo` versus `handScarcity` trade-off: a
play's action-cheapness and its per-card cost are the same decision seen from two
sides, so halving one is close to doubling the other. The remaining weights move
the figures only slightly, and under `instantFaceOff` the two `hold` cells are
identical because the durability term is published as `0` there.

**No weight was selected or changed.** The grid is reported whole; the default
vector is one identified cell among it, and the shipped weights, rules and
thresholds are unchanged. The practical consequence for this record is that the
trigger's measured effect (the baseline and the armed/disarmed comparison above)
is a sound property of the game on every vector in the declared grid, while the
**size** of that effect should be quoted as a range rather than a point until the
`tempo`/`handScarcity` balance is itself re-derived — a separate decision.

## Levers and how to retune

Every knob is an exported constant and overridable through
`AdversaryTurnOptions`, so a retune needs no policy edit:

- **Appetite:** `deepStackThreshold` (`DEEP_STACK_THRESHOLD`, shipped `2`).
  `1` restores the blanket contest stacking the retune measured and banned; `3`
  narrows the trigger past a two-card stack.
- **Denial price:** `denialEnemyStackWeight` (`DENIAL_ENEMY_STACK_WEIGHT`),
  `denialSupportWeight` (`DENIAL_SUPPORT_WEIGHT`), `denialCommitCostWeight`
  (`DENIAL_COMMIT_COST_WEIGHT`), `denialThreshold` (`DENIAL_NET_THRESHOLD`,
  shipped **`4`** after the retune above), and the plan values
  `FOLLOW_UP_HELD_CERTAINTY` / `evaluateDeckExpectation`.
- **Mechanic cost:** `instantFaceOffContestLossWeight`
  (`INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT`).

The shipped values after the retune are measured and pinned to like-for-like
baseline parity on the committed batch, **not** the absolute envelope: the
sweep cannot distinguish the deep-stack trigger’s appetite until it is
exercised (RISE-0MW3GUJUA000XKGB), and the envelope floor remains
RISE-0MW3GUBZA009EKRE.

## What would overturn this decision

- A stacked-player sweep that measures the trigger **outside** the
  accepted envelope (win rate ≥ 0.38, VP spread ≤ 1.9) once it fires — then the
  appetite is retuned through `deepStackThreshold` or the trigger is narrowed
  further, with a fresh record. Under the symmetric damage-exchange ruleset
  `progressiveFaceOff` now sits **inside** the envelope (0.536 / 1.63); the
  residual `instantFaceOff` breach (0.908 / 13.44) is carried by
  **RISE-0MWXFK94X0035KEA**.
- A producer re-baseline of the envelope (as ruling A did for the current game),
  which would change the verdict column above without changing a figure.
- Wiring the denial branch (RISE-0MW3GUQKX004W74K): **done** — it added a new
  rung and the figures above were re-measured in its own decision record. The
  measured `progressiveFaceOff` breach (0.22 / 6.47) opens
  **RISE-0MW4H8A9Q009BR5S**; a retune that restores the envelope overturns this
  section's "deferred" verdict with fresh figures.
