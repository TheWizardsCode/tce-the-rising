# Adversary design record — from a one-ply scorer to a bounded reply-aware planner

Work item: **RISE-0MWO54KBZ0042Y50**, child AC1 of **RISE-0MWNER7RZ0052BCO**
(*Improve AI*).

> **Status: the design record, behaviour unchanged.** This note fixes the
> analysis, the algorithm, its cost and its fairness contract **before** any
> code changes what the adversary decides. The policy slices that implement it
> are the epic's remaining children; until they land,
> `src/TheRisingAdversary.ts` still takes the decisions documented in
> [What the current policy does](#what-the-current-policy-does).

The producer's brief was *"the AI loses consistently. Perform an analysis of the
cards and the game and design an AI algorithm which will be more challenging."*
Three decisions bound the answer, all recorded on the parent:

- **Q1 = A.** "More challenging" means the **player's** win rate lands inside
  **40–60%** against the calibrated `strategic` reference player on the
  committed 250-seed batch, on the shipped progression mechanic. The accepted
  balance envelope is unchanged (player win rate ≥ `0.38`, VP spread ≤ `1.9`).
- **Q2 = A.** The improvement comes from a **reply-aware, deterministic search**
  over the existing action space — not learned weights, not a stochastic policy.
- **Q3 = A.** Determinism and information parity remain **hard** requirements.

Every figure below is quoted from committed evidence, named by directory; none
is re-derived here. Where the tree has moved past the parent's wording, the
divergence is recorded in [Recorded limits and assumptions](#recorded-limits-and-assumptions).

> **`instantFaceOff` is retired as a shipped mechanic** (RISE-0MWZC2BGA003NWKR,
> [`balance/instantFaceOff-retirement-decision.md`](./balance/instantFaceOff-retirement-decision.md)).
> It is retained as a measurement-only union member: its payloads are that
> mechanic's history and can no longer be regenerated from a shipped build. The
> design below stays **mechanic-aware** — the search reads the mechanic from
> `getProgressionMechanic()` exactly as the scorer does — but the only
> selectable mechanic is `progressiveFaceOff`.

## The game the adversary is playing

A match is a race on a **five-slot shared timeline**. Each slot holds at most
one stack per side; the two sides alternate one action per turn. The adversary
starts with three cards, holds at most five (`STARTING_HAND_SIZE`,
`HAND_CAP` in `src/TheRisingState.ts`) and draws from its own seeded deck of the
shipped roster (`src/data/adversaries.json`, 68 figures of base strength 1–3;
the player's roster is the 68 spirits of `src/data/spirit-strengths.json`).

**Coexistence parity.** Both sides place through the one shared placement gate
(`evaluatePlacementGate`), so the adversary obeys the same coexistence rule the
player does. A contested play must share an adult year with **every member of
the opposing stack**, not only its top card (RISE-0MY67343I006PUSX): the gate
and the resolver's void guard agree on the whole opposing stack, so an
**impossible contest** cannot be formed and the search never proposes one — its
root actions and reply candidates are filtered through the same gate.

The shipped build-time flags matter to the analysis, so they are stated once
(all defaults in `src/`): **draw-and-play on**
(`DEFAULT_DRAW_AND_PLAY = true`), **timeline victory on**
(`DEFAULT_TIMELINE_VICTORY = true`), **support sweep on**
(`DEFAULT_FACE_OFF_SUPPORT_SWEEP = true`), **slot-0 shift off**
(`DEFAULT_SLOT0_SHIFT = false`).

A side wins a match by having the most victory points when it ends — a level VP
standing counts as a player win (`evaluateConfirmedMatchOutcome`, decision D2) —
or outright by holding **at least one of its own characters in every slot**, the
**wall** (`evaluateTimelineControl`). A completed wall **ends the match there
and then** (Q2 = A, RISE-0MW7V58ZP0058NMI). The other end is immobility: a side
that can neither place, draw, discard, retire nor play a moment ends it (the
"deck exhaustion" end in the reports is an immobility end).

### Where victory points come from

VP is **damage-based** and **single-sourced**
(`resolveBoardFaceOffs` in `src/TheRisingRules.ts`, RISE-0MWKP0U1U008KN6T): a
contested slot is decided by `Σ base strength + support bonus` per side, and the
winner scores `FACE_OFF_VP_PER_STRENGTH` (shipped value `1`) × the summed
**base** strength of the opposing cards the exchange actually removed. Five
properties of that rule shape the whole design:

1. **The loser's contested stack leaves whole** — the defeat rule — so a won
   contest scores everything the player had in that slot.
2. **The winner's stack survives only if it is not destroyed.** The exchange is a
   simultaneous damage trade: the winner absorbs damage equal to the loser's
   total, champion-first, then into its supporters. If the winner's contested
   stack is wiped, **VP is 0** — a "win" that destroys your own stack pays
   nothing (`winnerStackWiped`).
3. **An exact tie is a mutual destruction** — both stacks leave, neither side
   scores (`tie`, decision D4). On a 1–3 strength scale exact ties are common:
   **34.6%** of the 7,730 resolved face-offs in the `progressiveFaceOff`
   baseline, and **28.9%** of 10,592 under the retired `instantFaceOff`
   ([`rising-sweep-250-retire-parity/`](./balance/rising-sweep-250-retire-parity/confirmed-clock-cadence.md),
   [`rising-sweep-250-retire-parity-instantFaceOff/`](./balance/rising-sweep-250-retire-parity-instantFaceOff/confirmed-clock-cadence.md)).
   A tie is therefore the **modal contest outcome**, and material-for-nothing is
   not the same as nothing.
4. **Support is force, and force is a VP source.** Every adjacent same-side
   cooperating stack contributes its **full** summed base strength, uncapped
   (`evaluateSupportBonus`, AC1 of RISE-0MWKP0SOS003607R). Support decides
   contests but is never itself VP until it is removed — and the **support
   sweep** removes the loser's contributing supporters whole, adding their base
   strength to the winner's award.
5. **The adversary never scores for playing.** The retired
   own-play VP rule is gone; it earns only by winning slots.

### `progressiveFaceOff` (the shipped mechanic)

Contested slots resolve **immediately on formation**
(`resolveImmediateFaceOffs`, profiling the same arithmetic as the board
resolver); the winner's survivors stay on the board (damaged), the loser leaves
whole, the sweep takes the loser's supporting stacks. The measured shape of a
match on the committed 250-seed batch:

| Figure | Value | Source |
| --- | --- | --- |
| Player win rate (levels count as player wins) | **52.8%** (132 wins, 23 level ties) ⇒ adversary **47.2%** | `rising-sweep-250-retire-parity` |
| Average VP, player / adversary | 16.54 / 16.18 | same |
| Resolved face-offs, ties | 7,730; 2,672 (**34.6%**) | same |
| Average immediate face-offs per match | 30.92 | same |
| Average player turns per match | 166.13 | same |
| End cause | **178 wall (71.2%)**, 72 immobility (28.8%) | same |

Two conclusions follow directly. First, **the wall is the dominant end
condition** — 71.2% of matches — so a policy that scores a one-point timeline
coverage bonus while paying three points for a slot-0 claim is pricing the
decisive race below a side-show. Second, **VP is a slow, low-granularity
currency**: about one VP per resolved face-off on a 1–3 strength scale, with a
third of all contests paying nobody. A scorer that cannot see the exchange it is
about to trigger is mostly gambling.

### `instantFaceOff` (retired; historical evidence only)

Every resolved contest disposes of **both** stacks — the loser to its discard
pile and the winner to the bottom of its own deck — so any contest spends the
whole resulting own stack. The policy prices that difference as a term
(`contestLoss` in `scoreTimelinePlay`), not as a forked ladder. On the
committed historical batch the mechanic measured player **94.8%** (adversary
5.2%), 2,752 winners replayed from the deck bottom and **3,016** deliberate
sacrifices (`rising-sweep-250-retire-parity-instantFaceOff`, `disposal`). That
is the clearest single piece of evidence in this record: a one-ply policy fired
its aggressive sacrifice rung about twelve times a match and still lost
nineteen matches in twenty, because it never priced the reply those sacrifices
invited. The mechanic itself is retired, but the lesson — **aggression without a
reply model is not strength** — is why this epic is a search, not a retune.

### The value of tempo, card economy, stacking, support and denial

- **Tempo.** One action per turn, and a play commits **any number of hand cards
  into one slot** (`enumerateHandPlays`). Because draw-and-play is on, a turn is
  a free draw plus one action, so the marginal cost of adding a card to a play
  is a card, not a turn. Tempo therefore rewards **stacking as one action**, and
  punishes spending an action on a discard.
- **Card economy.** The hand is the only source of board strength and is capped
  at five; every committed card leaves the hand permanently (and, in a losing or
  tied contest, leaves play as well). With a 67-card deck and draw-and-play on,
  draws are plentiful, so scarcity is about **the hand cap and the wall**, not
  about deck size. The strategic reference player spends 10.4% of its plays on
  multi-card plays and leaves stacks up to seven deep
  (`rising-sweep-250-retire-parity`, `player.stacking`), so hand pressure is a
  measured, not hypothetical, constraint.
- **Stacking.** A stack is one champion plus one support read-out; stacking is
  how a side converts hand economy into a winning total. The shipped policy's
  contest appetite was **measured, not assumed**: blanket contest stacking took
  the batch to a **0.308** player win rate and a **6.95** VP spread (`cf9043b`,
  recorded in [`balance/ai-contest-stacking-decision.md`](./balance/ai-contest-stacking-decision.md)),
  and restricting multi-card contests to the **deep-stack trigger** restored
  it. `DEEP_STACK_THRESHOLD = 2` is a balance setting, not a rule.
- **Support.** Uncapped, adjacency-based and symmetric. It is the cheapest
  force in the game (a card you did not commit to the contested slot still
  fights there) and the most exposed (the sweep removes it whole on a defeat).
  Any leaf evaluation that sums only the contested stack is wrong by up to the
  full strength of two neighbours.
- **Denial.** Removing enemy force is worth more than the VP it scores: it
  removes the support that force lent its neighbours and the damage it absorbed.
  The current policy prices this exactly once, in `scoreDenialAttack`, gated on a
  follow-up plan (`evaluateFollowUpPlan` / `hasFollowUpPlan`). It is the right
  instinct and the wrong instrument — a static net threshold cannot know whether
  the position after the attack is actually better.

### The one lever the policy has actually pulled

The measured strength of today's adversary comes almost entirely from
disarming the deep-stack contest trigger on the **same** seed batch
(`rising-sweep-250-retire-parity`, `player.trigger`):

| Mechanic | Player win rate, trigger armed (2) → disarmed (68) | VP spread, armed → disarmed |
| --- | --- | --- |
| `progressiveFaceOff` | **52.8% → 82.0%** (358 → 0 trigger hits) | 0.36 → 7.23 |
| `instantFaceOff` (retired) | **94.8% → 99.6%** (384 → 0 trigger hits) | 25.72 → 34.38 |

Read the other way: **every other term in the policy is close to cosmetic.**
Turning off the single aggressive lever moves the player's win rate by 29
points. That is the strongest available evidence that hand-tuned one-ply
aggression has run out of headroom, and it is why the parent fixes the delivery
as a search rather than another weight sweep.

## What the current policy does

`src/TheRisingAdversary.ts` (~5,000 lines) holds the whole policy. One entry
point, `adversaryDecision(state, options, allowDraw)`, returns one of
`'draw' | 'place' | 'discard' | 'retire' | 'moment'` through a **fixed ladder**:

1. `hasWinningPlay` — a gate-legal play whose face-off the adversary would win
   right now ⇒ `place`.
2. `finalChanceWallBreakingTiePlay` — on a single final chance, a wall-breaking
   win **or exact tie** ⇒ `place`.
3. `adversaryChooseMoment` — an admissible moment play (`scoreMomentPlay`,
   `net > MOMENT_NET_THRESHOLD`) ⇒ `moment`.
4. `bestDenialPlay` — an admissible denial attack (`scoreDenialAttack`,
   `net > DENIAL_NET_THRESHOLD`, plus `hasFollowUpPlan`) ⇒ `place`.
5. `adversaryChooseSacrifice` — `instantFaceOff` only: a deliberately losing
   removal whose static net exceeds `SACRIFICE_THRESHOLD` ⇒ `place`.
6. **draw while legal** ⇒ `draw`.
7. `adversaryChooseRetire` — a self-retire that unblocks the hand, gated on
   `evaluateSlotRetakeExpectation` ≥ `RETAKE_ADVANTAGE_THRESHOLD` ⇒ `retire`.
8. No gate-legal ordered placement at all ⇒ `discard`.
9. `discardBeatsBestPlay` — the best legal play loses and an unplayable card is
   held ⇒ `discard`.
10. Otherwise ⇒ `place` (`adversaryChoosePlacement` / `bestLegalPlay`).

Inside a rung, plays are ranked by `scoreTimelinePlay` (via
`evaluateAdversaryPlay`): block value, slot-0 value, timeline-coverage value,
minus date-fit, order-violation, attrition-loss and `instantFaceOff`
contest-loss penalties. Every term is an exported, overridable constant;
`src/TheRisingAdversary.ts`'s header documents each one. The policy is pure,
renderer-free and deterministic, and its face-off arithmetic is deliberately
single-sourced from `resolveBoardFaceOffs` / `evaluateSupportBonus` so the
adversary's judgement cannot drift from the resolver's.

Under the shipped draw-and-play flag the turn is a two-step turn
(`playAdversaryDrawAndActRound`): draw first when legal (a rules action, not a
choice), then run the ladder with the draw rung suppressed. The documented
one-action ladder survives unchanged when the flag is off.

## Diagnosed weaknesses

Each weakness names the symbol it lives in, so every claim is checkable in the
source.

### W1 — There is no opponent model

`adversaryDecision` ranks **the board after the adversary's own play**
(`evaluateAdversaryPlay` → `scoreTimelinePlay`). Nothing in the module computes
the player's best reply to a candidate play, so a placement is valued on the
position it hopes to leave behind rather than the position the opponent will
actually answer. The one forward-looking primitive, `lookaheadMakesCardPlayable`,
only asks whether a card becomes playable; it never scores the opponent's
choice. The measured consequence is the `instantFaceOff` sacrifice result above:
3,016 sacrifices per 250 matches, 5.2% adversary wins.

### W2 — The horizon is one ply, plus one playability probe

`lookaheadMakesCardPlayable` models **exactly one own placement plus its
immediate resolution**, and only on the discard/retire classifier path; its own
docstring records the limit (never a chain). `evaluateSlotRetakeExpectation` adds
a **draw-horizon** probability (`RETAKE_HORIZON_DRAWS = 3`) — a composition
estimate over the deck multiset, not a search. There is no node that says "if I
do this, they do that, then I do this".

### W3 — Draw-while-legal precedence

In `adversaryDecision` the draw rung sits **above** retire, discard and every
non-winning placement: any legal draw is taken before a placement is even
considered. Under the shipped `getDrawAndPlay()` path the consequence is worse
than a precedence — `playAdversaryDrawAndActRound` draws **unconditionally**
whenever the draw is legal, so the decision to draw is never compared with the
value of playing now, and the ladder is never asked whether the card is worth
more in hand than on the board. The parent fixes the retirement of this
precedence as a named deliverable; this record treats it as a *measured*,
**not** assumed, subject of the retune child.

### W4 — Static weights, and a lexicographic ladder that has no common unit

Every term is a hand-set constant with no opponent in the loop:

| Constant | Shipped value | Reads |
| --- | --- | --- |
| `DATE_FIT_WEIGHT` | 1 | per band of death-year misfit |
| `ORDER_VIOLATION_PENALTY` | 2 | per adjacent own order inversion |
| `BLOCK_FACEOFF_WEIGHT` | 2 | a win over an earlier-dated opponent card |
| `SLOT_ZERO_CONTEST_WEIGHT` | 3 | the slot-0 claim/win/loss (flag-gated) |
| `TIMELINE_COVERAGE_WEIGHT` | 1 | one own-empty slot covered (+5 for completing) |
| `ATTRITION_LOSS_WEIGHT` | 1 | own strength a winning exchange absorbs |
| `INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT` | 1 | whole own stack sent off (retired mechanic) |
| `DEEP_STACK_THRESHOLD` | 2 | player stack depth that unlocks a contest |
| `DENIAL_NET_THRESHOLD` | 4 | the denial rung's static admission price |
| `FOLLOW_UP_HELD_CERTAINTY` | 1 | a held follow-up card's worth |
| `SACRIFICE_THRESHOLD` | 0 | the sacrifice rung's static net |
| `MOMENT_NET_THRESHOLD` | 0 | the moment rung's static net |
| `RETAKE_HORIZON_DRAWS` / `RETAKE_ADVANTAGE_THRESHOLD` | 3 / 0.5 | the retire gate |

The ladder is worse than its weights: it is a **lexicographic ordering of
heterogeneous objectives**. A win beats a moment beats a denial beats a
sacrifice beats a draw beats a retire beats a discard beats any placement —
regardless of margin. Nothing converts "this denial clears 5 net" against "this
placement is a certain 3 VP and a wall step", so the policy cannot trade among
them, and the outcome depends on the order the rungs were written in rather than
on the position. Adding a term does not make the ladder comparable; as the
deep-stack measurement shows, it mostly reweights the one aggressive rung.

### W5 — Ties and exposure are priced at zero

`scoreTimelinePlay` gives a tie `slotZeroValue 0`, `block 'none'` and no
attrition, and `evaluateAdversaryPlay` reports `winning: false, losing: false`.
On a 1–3 strength scale where 34.6% of contests are exact ties, that is a
systematic blind spot: trading a strength-1 card for a strength-3 enemy stack is
materially excellent even though it scores no VP, and a placement that invites
the opponent's best reply is priced as if the reply never comes. The search's
leaf evaluation is where this is fixed — a position term, not a placement term.

## The chosen algorithm

A **bounded, deterministic, reply-aware expectimax** (negamax-shaped: the
adversary maximises its leaf value, the player's reply minimises it). It lives
in a new pure module, `src/TheRisingAdversarySearch.ts`, with
`searchAdversaryAction(state, options): AdversarySearchResult` as its single
entry point; `adversaryDecision` becomes its caller. The search never derives
legality or arithmetic of its own:

- **root actions** come from `enumerateHandPlays(state.adversaryHand)` filtered
  by `evaluatePlacementGate` and the existing policy appetite
  (`mayPlayBatchInto`), exactly as `adversaryChoosePlacement` builds them. The
  non-placement actions (`discard`, `retire`, `moment`) enter as singleton
  candidates from their existing choosers; `draw` is a candidate only when the
  draw-and-play flag is **off**.
- **scores** come from `evaluateAdversaryPlay` / `scoreTimelinePlay` for the
  adversary's own play, and from the reply model below for the player's.
- **face-off totals, support, removals and VP** come from
  `resolveBoardFaceOffs` / `resolveImmediateFaceOffs` and `evaluateSupportBonus`
  on the simulated board, never from a re-implemented exchange.

### Shape, depth and branching factor

The action space is bounded by the hand cap: at most `2^5 − 1 = 31` plays per
slot and at most `31 × 5 = 155` candidates per action (`MAX_PLAYS_PER_SLOT`,
`MAX_PLAY_CANDIDATES` in `src/TheRisingPlays.ts`). An unpruned three-ply walk is
therefore ~`155³ ≈ 3.7 million` candidate evaluations per turn — not
interactive. The search is bounded on **all** of depth, breadth and budget:

| Quantity | Shipped default | Rationale |
| --- | --- | --- |
| **Depth** | **3 plies**: adversary → player reply → adversary (2 adversary plies) | the parent's AC2 floor; a reply and a response to it |
| **Root beam** `SEARCH_ROOT_BEAM` | **8** actions | ordered by the shipped static score, so the win-first and best-denial candidates are at the head of the beam by construction |
| **Reply beam** `SEARCH_REPLY_BEAM` | **6** replies | ordered by the reply model's score |
| **Next-ply beam** `SEARCH_NEXT_BEAM` | **8** actions | ordered by the shipped static score |
| **Visit budget** `SEARCH_VISIT_BUDGET` | **512** visits per decision | one *visit* is one fully scored candidate action at any ply; the ceiling for the three beams is `8 + 8×6 + 8×6×8 = 440` |
| **Transposition table** | board-signature keyed | one evaluation per distinct public position |

The beams are **ceilings, not targets**: a decision with fewer legal plays uses
fewer visits. The root beam is applied **after** the shipped static ranking, so
it can never drop the play the current ladder would have won with; the search
can only improve on it. The budget is a **node count, never a wall-clock
deadline** — a time limit would make the same state decide differently on a
slower machine and break both determinism and replay. Traversal order is fixed
(ply 1 by static score desc, ties by fewer cards, then lowest slot, then hand
order; ply 2 by reply-model score desc with the same tie-breaks; ply 3 as ply 1),
so an exhausted budget always cuts the same branches.

The **chance node** is the adversary's next draw. The policy may not read its
own future deck order (see the contract below), so the third ply's expected
value is computed analytically over the remaining deck **multiset** — the same
permutation-invariant read `evaluateDeckExpectation` and
`evaluateSlotRetakeExpectation` already use — rather than by enumerating deck
order. That is the "expectimax" half of the name: a max node over the search's
own candidates, a min node over the player's reply, and one expectation over the
unseen draw.

### Budget behaviour and failure modes

- **Guaranteed depth 2.** Phase 1 evaluates every root's worst modelled reply
  (`8 × 6 = 48` visits) before any depth-3 refinement. Every candidate the
  decision can choose therefore has a reply-aware value, whatever the budget.
- **Deterministic degradation.** Phase 2 spends the remaining budget in the same
  fixed order; an exhausted budget returns the best value already fully
  evaluated. There is no partial, timing-dependent value.
- **No legal reply** (the player is immobile or cannot place) is a **terminal**
  node: the match's own end evaluation decides the value, and no reply layer is
  expanded.
- **No legal adversary play** falls back to the shipped discard/retire ladder
  unchanged — the search does not invent an action.
- **Unknown ids in hand** keep the module's legacy "treated as placeable"
  treatment; the search never invents a death year or a strength for a card the
  deck does not know.

### Returned decision

`AdversarySearchResult` carries the chosen action (the same shape the ladder
returns, including the moment payload), its value, the visits spent, the depth
reached and the board signature the transposition table used. The caller
(`adversaryDecision`) applies it; the search itself applies no transition.

## Leaf evaluation

*Anchor for the leaf-evaluator slice (RISE-0MWO54LI7007FWUZ).*

`V(s)` is the adversary's value of a simulated position, in **victory-point
units** (one VP is the unit, matching the reference player's declared
convention). It has two parts, and both are read from the shared helpers:

```text
V(s) = PLACEMENT(play) + POSITION(s)
V(play | reply) = REPLY_PLACEMENT_WEIGHT × PLACEMENT(play) + continuation

POSITION(s) = VP_MARGIN_WEIGHT      × (adversaryVp − playerVp)
            + WALL_WEIGHT           × (ownCoverage − playerCoverage)
            + SLOT_FORCE_WEIGHT     × (wonSlots − lostSlots)
            + SUPPORT_WEIGHT        × (ownSupportLent − playerSupportLent)
            + CONCENTRATION_WEIGHT  × (ownConcentration − playerConcentration)
```

- **`PLACEMENT(play)`** is `scoreTimelinePlay`'s score for the adversary play
  under evaluation — date fit (plus the asymmetric early-band epoch penalty
  `EARLY_DATE_FIT_PENALTY`), order violations, block, slot-0, coverage,
  attrition and `instantFaceOff` contest loss. The shipped scorer remains the
  placement evaluator; the leaf does not restate its arithmetic. At a non-leaf
  ply (a modelled reply follows) it is scaled by `REPLY_PLACEMENT_WEIGHT = 0.25`
  so the reply's continuation dominates while the acting play's placement score
  still refines ties and steers epoch alignment and stack consolidation; at a
  leaf it carries full weight. This term is the 2026-12-19 audit revision
  below — dropping the root play's placement score made a card the reply
  removes score identically in every slot, letting the lowest-slot tie-break
  place a recent card in slot 0.
- **`adversaryVp − playerVp`** is the standing read from the simulated state
  (`RisingState.playerVp` / `adversaryVp`, folded by the shared resolver).
- **`ownCoverage − playerCoverage`** is `evaluateTimelineControl`'s coverage
  pair — the wall race. A completed wall is returned as a terminal ±`WALL_WIN`
  (the match ends there, so no later term can outbid it).
- **`wonSlots − lostSlots`** counts, per slot, which side's face-off total is
  higher, using the resolver's own `playerTotal` / `adversaryTotal` (which
  include the uncapped support bonus). A tie counts for neither.
- **`ownSupportLent − playerSupportLent`** sums the support each side's stacks
  lend their neighbours (`evaluateSupportBonus(...).bonus`), so the material
  value of a helper stack is visible before it is swept.
- **`ownConcentration − playerConcentration`** sums each side's squared per-slot
  stack base strength (`Σ (stack strength)²`). The term is convex, so a slot of
  strength 4 (16) outscores two slots of strength 2 (8 + 8) — the producer's
  2026-12-19 ruling that the AI should lean towards building up strength on
  single time slots instead of spreading cards thinly.

Declared default weights (exported from the search module, `AdversaryTurnOptions`
overridable, and **measured — not assumed — by the retune child**):
`VP_MARGIN_WEIGHT = 1`, `WALL_WEIGHT = 2`, `SLOT_FORCE_WEIGHT = 0.5`,
`SUPPORT_WEIGHT = 0.25`, `CONCENTRATION_WEIGHT = 0.25`, and the non-leaf
placement weight `REPLY_PLACEMENT_WEIGHT = 0.25`. These are deliberately *not*
the reference player's calibration: the instrument's weights and the policy's
weights are separate constants, so a retune of one is never mistaken for the
other.

The leaf is **zero-sum by construction**: it is one number from the adversary's
side of the board, so the min node's "player's best reply" is exactly the reply
with the lowest `V`.

## Player reply model (public information only)

*Anchor for the reply-model slice (RISE-0MWO54LW8001JC53).*

The reply model is the search's **candidate generator** for the player's
response. It is pure, deterministic and policy-local — it never imports the
test harness, and the harness's `strategicPlayerChoice` / `scorePlayerPlay` stay
read-only references used by tests, never by `src/`.

**Candidate set.** For every board slot, every **single-card** placement of
every card in the **public unseen player pool** — the roster's spirit ids minus
every player card visible on the board — is a candidate, filtered by the shared
placement gate (`evaluatePlacementGate`, the player side of it, through
`canPlaceInOrder` / coexistence). The pool is a **superset** of the player's
real hand: the hand and deck are hidden, so the model assumes the player can
play its best unseen card. That is deliberate **pessimism** — the adversary plans
against the best reply it can be shown, not the reply it hopes for — and it is
what makes the model parity-safe.

**Scoring.** Candidates are ranked by a declared weight set
(`REPLY_PLAYER_WEIGHTS`) mirroring the reference player's documented terms,
each read from the shared resolver: `vpSwing` (VP won minus VP conceded by the
resolution), `denial` (enemy stack value removed, base strength plus lost
support), `ownLoss` (own cards disposed by the modelled resolution), `claim`
(slot left player-held and the row still playable), `hold` (the surviving
stack's total against the strongest adversary champion plus its support),
`supportDelta` (change in the support the resulting stack lends its own
neighbours) and `tempo` (cards placed per action). The model's weights are
**separate** from both the harness's `DEFAULT_STRATEGIC_PLAYER_WEIGHTS` and the
search's leaf weights.

**Reply.** The minimising node takes the **lowest `V`** over the candidate set;
the reply score only orders the beam (and breaks ties). The model therefore
never claims to know the player's taste — it enumerates plausible replies and
lets the adversary's own value choose the worst one.

**Documented divergence from the reference player.** Multi-card player replies
are excluded, so the model under-prices a player who stacks. The player's real
hand is a subset of the pool, so the model over-prices the player's options.
Both are recorded, bounded errors; the retune child measures whether they move
the sweep, and the reply-model slice's fidelity test compares the model's chosen
reply against `strategicPlayerChoice` on the **single-card subset** of positions
captured read-only from the harness. A disagreement class that is not explained
by these two divergences is a defect in the model.

## Fairness and determinism contract

*Anchor for the invariants suite (RISE-0MWO54KPX002YIKV).* These are the
contract's clauses, each testable.

### Determinism

- **D1. Same state, same decision.** `searchAdversaryAction` is a pure function
  of `(state, options)`: no `Math.random()`, no `Date.now()`, no I/O, no
  iteration over an unordered collection. Cached resolution (the mechanic flag)
  is read, never varied by the call.
- **D2. No clock in the search.** The budget is a node count. There is no
  wall-clock deadline anywhere in the policy, so a decision cannot depend on
  machine speed.
- **D3. Total tie-breaks.** Every ordering is a total order (static score desc,
  then fewer cards, then lowest slot, then hand order; the reply model's score,
  then lowest slot, then card id). Two candidates never compare equal-and-
  distinguishable.
- **D4. Seeded arithmetic only.** The face-off exchange's equal-strength seeded
  stream (`createFaceOffRng`) is the resolver's own; the search reads it through
  `resolveBoardFaceOffs` and never replaces it.
- **D5. Replay stability.** The same seed batch reproduces the same decisions,
  so the committed sweeps and an undo/replay of a turn stay comparable.

### Information parity

The adversary sees what a human opponent seated opposite would see: the shared
board, its own hand and its own deck's **composition** — never its order.

- **P1. No player hand read.** The policy never reads `state.playerHand`; that
  includes the reply model, whose candidate pool is the public unseen roster.
- **P2. No player deck-order read.** Player deck order is never inspected;
  remaining player force is read as a multiset at most.
- **P3. No future own-deck-order read.** `state.adversaryDeck` is read as a
  **multiset** only. Unseen cards are valued through the deterministic
  expectation helper (`evaluateDeckExpectation`, and the same
  permutation-invariant composition read in `evaluateSlotRetakeExpectation`).
  The transposition-table key must therefore encode the deck's **size**, not its
  contents or order.
- **P4. Permutation invariance.** Permuting the hidden information — the
  player's hand order, the player's remaining deck order, the adversary's
  remaining deck order — leaves the decision unchanged. The invariants suite
  asserts this directly.

## What the search is expected to make redundant

**Measured, not assumed.** The retune child (RISE-0MWO54MO6002FTJP) owns this
table: it re-measures each lever on the 250-seed batch and records the accepted
value or the retirement. Nothing here is retired by assertion, and no entry is
deleted before the measurement that replaces it lands.

| Shipped lever | Why the search may make it redundant | Disposition |
| --- | --- | --- |
| **Draw-while-legal precedence** (`adversaryDecision` rung 6, `playAdversaryDrawAndActRound`) | with a searched action set, drawing is a candidate valued by the hand and board it leads to, not an unconditional step | **restored** (RISE-0MWO54MO6002FTJP): the search enumerates placements only and does not model the draw, so the integration child's retirement collapsed `progressiveFaceOff` to 0.98; a legal draw outranks a fallback placement again |
| The **lexicographic rung order** itself (win → moment → denial → sacrifice → draw → retire → discard → place) | one comparable unit (`V`) replaces the ordering of heterogeneous rungs; the short-circuits survive only where the measurement still justifies them | re-measure rung by rung; keep the win-first short-circuit only if it is value-equivalent |
| `DENIAL_NET_THRESHOLD` = 4 | the denial price becomes a position term; a static net threshold is a one-ply substitute for it | re-measure; the `scoreDenialAttack` / `evaluateFollowUpPlan` helpers stay as candidate generators |
| `DEEP_STACK_THRESHOLD` = 2 | the appetite's justification is a *measured* balance setting, not a rule; a searched contest needs no stack-depth admission at all | re-measure as a policy appetite; the rules and the gate are untouched either way |
| `SACRIFICE_THRESHOLD` = 0 (`instantFaceOff` only) | the sacrifice rung's failure is the record's clearest evidence for a reply model | retire with the mechanic's remaining measurement path, re-measured |
| `MOMENT_NET_THRESHOLD` = 0, `FOLLOW_UP_HELD_CERTAINTY` = 1 | both are static nets for a value the search now computes | re-measure; the choosers stay as candidate generators |
| `BLOCK_FACEOFF_WEIGHT` = 2, `SLOT_ZERO_CONTEST_WEIGHT` = 3, `TIMELINE_COVERAGE_WEIGHT` = 1, `DATE_FIT_WEIGHT` = 1, `ORDER_VIOLATION_PENALTY` = 2 | the leaf's slot/VP/wall terms subsume part of the placement score | re-measure the placement score as a whole; the **weights stay exported** either way |
| `RETAKE_HORIZON_DRAWS` = 3, `RETAKE_ADVANTAGE_THRESHOLD` = 0.5 | the retire gate becomes a searched action | re-measure; the retire chooser survives as a candidate generator |

The **two levers that must not be retired** are the ones the record shows are
load-bearing: the co-existence/placement **gate** (a rule, not a policy — the
search must never propose a play the gate refuses) and the **support** read-out
(uncapped, shared). Neither is a weight and neither is in play.

## The recycle boundary

This epic is **policy only**, and this record restates the boundary for every
later child (parent AC5). The following are **read and never changed**:

- `enumerateHandPlays` (`src/TheRisingPlays.ts`) — the single source of truth for
  "what counts as one play", used by the search exactly as the current policy
  uses it.
- The **shared placement gate** (`evaluatePlacementGate`, `canPlaceInOrder`,
  `evaluateSupportBonus`, `evaluateTimelineControl` in
  `src/TheRisingRules.ts`) — one legality path for both sides, never
  re-implemented in the search or the reply model.
- `resolveBoardFaceOffs` / `resolveImmediateFaceOffs` — the only face-off
  arithmetic; the policy's totals, VP, removals and sweeps are read from them.
- `scoreTimelinePlay` / `evaluateAdversaryPlay` — the shipped scorer, which
  remains the leaf's placement term.
- `evaluateDeckExpectation` — the only way unseen cards are valued.

**No rule, resolver, placement gate, rising state or save format, progression
mechanic, or card-data change is permitted by this epic.** The diff is confined
to the policy modules (`src/TheRisingAdversary.ts`, the new
`src/TheRisingAdversarySearch.ts`), their weights, their tests and the
documentation/evidence that describes them. A policy change that appears to need
a rules change is a new work item, not a licence.

## Cost and the measurement instrument

The instrument is fixed before the policy moves: `scripts/rising-cadence-report.ts`
on the committed `rising-sweep-250` batch with `--player-policy strategic`.
`--script` is required (`npx vite-node --script …`); without it the run exits
silently with no output.

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --json
```

The search's cost is measured on the same instrument, not argued: the report
gains a cost block (visits per decision, mean and max, budget cap, sweep
wall-clock), and the retune child records it beside the strength figures. The
budget above is the ceiling the cost block must confirm; the browser interaction
suite must not regress. A decision that exceeds `SEARCH_VISIT_BUDGET` is a
**bug**, not a tuning signal — the beams and the budget are the contract.

## Post-delivery audit revision — epoch alignment and stack strength (2026-12-19)

The producer's manual review of the delivered policy rejected it on two
behavioural counts: *“The AI seems to prefer to spread their cards thinly across
the timeline. They should, instead, lean towards building up strength on single
time slots. They also seem too keen to put a relatively recent card on the
earlier timeline slots. This blocks the placement of those early cards.”* The
full ruling, diagnosis and re-measured evidence live in
[`balance/ai-strength-2026-12-19.md`](./balance/ai-strength-2026-12-19.md).

**Diagnosis the ruling exposes.** `evaluateAction` returned only the reply's
continuation at a non-leaf ply, so the acting play's own placement score — date
fit, the epoch band, coverage, block, attrition — was dropped whenever the reply
model answered. On any position where the reply removed the played card (or the
adversary hand was empty after the play) every root slot tied, and the declared
lowest-slot tie-break picked slot 0 — a recent card parked in an early slot,
exactly the behaviour the producer saw. At the same time the placement score
paid `TIMELINE_COVERAGE_WEIGHT` for every own-empty slot, and `positionValue`
paid `WALL_WEIGHT` per coverage slot and `SLOT_FORCE_WEIGHT` per won slot, while
extending an own stack earned nothing; spreading thin therefore dominated
building strength on one slot.

**The revision — policy only, in the same two modules.**

- **Acting placement score at every ply.** `evaluateAction` now sums
  `REPLY_PLACEMENT_WEIGHT × PLACEMENT(play)` into the continuation at a
  non-leaf ply (`0.25`, so the modelled reply still outbids static heuristics —
  the greedy-loses fixture pins that). The epoch, epoch-asymmetry, coverage and
  block terms now reach the root decision.
- **Asymmetric early-band epoch penalty.** `EARLY_DATE_FIT_PENALTY = 4` per band
  is added when a card lands in a slot *earlier* than its own epoch band
  (`dateFit < 0`, on top of the symmetric `DATE_FIT_WEIGHT = 1`). Parking a
  recent card early raises the chronological floor for every slot to its right
  and blocks the early cards; the late direction keeps only `DATE_FIT_WEIGHT`.
  An exact-epoch placement pays nothing, so the policy leans to the epoch band
  and — when a clear advantage justifies a deviation — keeps it near the
  correct epoch. The penalty is gated off on the frozen one-ply baseline
  (`AdversaryTurnOptions.searched === false`), so the committed before-baseline
  payloads still replay from the historical ladder.
- **Convex force concentration.** `CONCENTRATION_WEIGHT = 0.25` weights
  `Σ own stack strength² − Σ enemy stack strength²` in the leaf's standing
  position, so stacking strength into one time slot outscores spreading the
  same strength across two, and the AI leans towards reinforcing an existing
  own stack rather than opening a fresh slot.

Neither the rules, the resolver, the placement gate, the state/save format, the
progression mechanic nor the card data changes: the delta is confined to
`src/TheRisingAdversary.ts`, `src/TheRisingAdversarySearch.ts` and the
measurement block added to `scripts/rising-cadence-report.ts` (an
`adversaryPlacement` quality section — epoch-band share and own-stack
extensions — folded from the harness's per-placement records).

**Measured evidence.** [`rising-sweep-250-ai-epoch/`](./balance/rising-sweep-250-ai-epoch/confirmed-clock-cadence.md)
is the accepted 250-seed `progressiveFaceOff` sweep on the unchanged
`strategic` reference player, inside the unchanged envelope (win rate ≥ 0.38,
VP spread ≤ 1.9) and inside the 40–60% target band; the before/after figures,
the envelope check and the behaviour metrics (epoch-band share, own-stack
extensions) are quoted in the decision note.

## Recorded limits and assumptions

1. **The retired mechanic and the parent's "both mechanics".** Parent AC4 was
   written when `instantFaceOff` was selectable and asks for 40–60% on **both**
   mechanics. The tree has since retired `instantFaceOff` (RISE-0MWZC2BGA003NWKR):
   a build configuring it now plays `progressiveFaceOff` with a diagnostic, and
   its committed payloads cannot be regenerated. This record keeps the design
   mechanic-aware (the scored split remains in `scoreTimelinePlay`) and treats
   the shipped mechanic as the acceptance target. Re-reading AC4's second
   mechanic is a producer decision, recorded on the parent; this child does not
   amend the parent's criteria.
2. **The reply model is a bound, not a truth.** It under-prices stacked replies
   and over-prices the player's options, by design and as documented above.
   If the retune cannot reach the band, the reply model's divergence list is the
   first place to look.
3. **The search cannot exceed its input.** It reads the same public state the
   one-ply policy reads; it is stronger because it reasons further, not because
   it sees more. Any change that would need hidden information is out of scope
   by contract, not by convenience.
4. **Search cost is a product requirement.** A stronger decision that freezes the
   browser turn is a regression; AC6's measured wall-clock and the browser suite
   are the guard, and the budget is deliberately conservative.
5. **The envelope is not negotiated.** If 40–60% cannot be reached inside the
   unchanged envelope (win rate ≥ 0.38, VP spread ≤ 1.9), the conflict is
   recorded as a follow-up balance item; no envelope constant is relaxed to make
   the target arithmetic work.

## Where the pieces will live

| Concern | File |
| --- | --- |
| Play enumeration and its bounds | `src/TheRisingPlays.ts` |
| Placement gate, ordering, support, resolver, wall | `src/TheRisingRules.ts` |
| Build-time flags (mechanic, draw-and-play, support sweep, timeline victory) | `src/TheRisingProgression.ts`, `src/TheRisingDrawAndPlay.ts`, `src/TheRisingSupportSweep.ts`, `src/TheRisingTimelineVictory.ts` |
| The planner's entry point, ladder integration, weights | `src/TheRisingAdversary.ts` |
| The bounded search, the reply model, the leaf adapter | `src/TheRisingAdversarySearch.ts` |
| The invariants (determinism, parity, budget, reply-aware choice) | `tests/the-rising/TheRisingAdversarySearch.test.ts` |
| The measurement instrument and its cost block | `scripts/rising-cadence-report.ts` |

## References

- **Committed baselines** —
  [`rising-sweep-250-retire-parity/`](./balance/rising-sweep-250-retire-parity/confirmed-clock-cadence.md)
  (player 52.8%, adversary 47.2%, 34.6% ties, 71.2% wall ends, trigger
  armed 52.8% → disarmed 82.0%) and
  [`rising-sweep-250-retire-parity-instantFaceOff/`](./balance/rising-sweep-250-retire-parity-instantFaceOff/confirmed-clock-cadence.md)
  (player 94.8%, 2,752 replayed winners, 3,016 sacrifices; retired mechanic).
- **Contest-stacking evidence and the measured ban on blanket stacking** —
  [`balance/ai-contest-stacking-decision.md`](./balance/ai-contest-stacking-decision.md),
  [`rising-sweep-250-progressiveFaceOff-ai-contest/`](./balance/rising-sweep-250-progressiveFaceOff-ai-contest/confirmed-clock-cadence.md).
- **The retirement of `instantFaceOff`** —
  [`balance/instantFaceOff-retirement-decision.md`](./balance/instantFaceOff-retirement-decision.md).
- **The reference player and its calibration** —
  [`balance/rising-sweep-250-strategic-player/`](./balance/rising-sweep-250-strategic-player/confirmed-clock-cadence.md),
  `docs/card-stacking-design.md` § *Reference player: the strategic policy*.
- **The 2026-12-19 audit revision (epoch alignment and stack strength)** —
  [`balance/ai-strength-2026-12-19.md`](./balance/ai-strength-2026-12-19.md),
  [`rising-sweep-250-ai-epoch/`](./balance/rising-sweep-250-ai-epoch/confirmed-clock-cadence.md).
- **The evidence index and the balance envelope** —
  [`balance/README.md`](./balance/README.md).
