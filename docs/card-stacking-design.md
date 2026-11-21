# Card stacking design

The card-stacking epic (RISE-0MVOHRK1Z008MEN2) lets a **slot hold a stack** of
one side's cards instead of a single card, and lets the player (and the
adversary) lay **several hand cards together as one action**. This note records
the rule as it ships, the worked arithmetic the resolver is pinned to, the
whole-stack sweep consequence and the balance considerations a designer needs
when tuning the 1–3 strength scale.

## The rule

A **play** is a non-empty subset of a hand whose cards all land in the **same**
board slot (`src/TheRisingPlays.ts`). A one-card play is the ordinary
placement; a two-or-more-card play is the multi-card play that costs the turn's
**single action**. Playing into two different slots is never one play — that
stays one action per card.

**Eligibility.** A card may join a stack when its **adult lifetime** overlaps
the adult lifetime of **every** card already in that stack and — in an
**uncontested** slot — every other card in the same play (a contested slot
relaxes that play-internal pair: see the contested-slot exception below). The
window is the one the contemporary contest rule already uses: `birth + 20` to
`death` — the year the figure turns twenty until its death year, with no upper
age cap (RISE-0MVXW2HRT000GO5E) — with boundary years counting as an overlap
(`adultWindowsOverlap` in `src/TheRisingContent.ts`). Because the windows are
contiguous intervals, pairwise overlap is the same as "one year in which every
member was an adult" — an **uncontested** stack reads as figures who could all
have been alive at the same time. A stack has **no depth cap**: only the hand
cap, the decks and the five-slot board limit it. Both sides may stack, and a
stack mixes no sides by construction.

**Contested-slot exception.** A slot the opposing side already holds is a
**face-off**, and there the play-internal pair rule is relaxed
(RISE-0MVXY28NQ007JTYV, parent RISE-0MVWXDQ16003427T). Each card of the play
must still share an adult year with the **opposing figure** and with **every
existing member of the placing side's own stack** in that slot, but the play's
cards **need not share an adult year with each other**. That is what lets two
spirits whose own lifetimes never meet — Thomas Meagher (adult 1843–1867) and
Anna Parnell (adult 1872–1911) — be laid together into a slot held by William
Monsell (adult 1832–1894): each of them can meet the occupant on its own, so
combining force there is one decisive action rather than two refused ones.

**Why this exception exists.** The every-pair rule is there so a same-side
stack reads as figures who could all have been alive at the same time. A
face-off is already a contest between individuals: the stack there is a claim
about which figures can meet the occupant, not a claim that its members shared
a moment with each other, so refusing a legal combined attack over a
play-internal pair the board does not otherwise care about would be a rule the
player cannot see. The exception is **scoped to contested slots and symmetric**
— the player and the adversary reach it through the one shared placement gate —
and an **uncontested** play (an empty slot, or a slot holding only the placing
side's own stack) keeps the every-pair rule, so the invariant above still holds
wherever it makes a claim. The adversary's batch **policy** proposes a
stacking contest only through its **deep-stack trigger** — a multi-card play
into a player-held slot whose stack is at least `DEEP_STACK_THRESHOLD` deep and
which the combined play wins (a measured balance setting, not a rule; see
["AI stacking appetite"](#balance-considerations) and
[`balance/ai-contest-stacking-decision.md`](balance/ai-contest-stacking-decision.md))
— so the `adversary-play` transition still accepts a wider set of plays than the
policy offers. The scope
is **raw occupancy**, not whether the occupant resolves from the shipped
rosters: a slot held by an unresolvable figure is still a face-off.

**One action, one slot, atomic.** The whole play is validated as one action and
applied in one state transition (`src/TheRisingRules.ts`,
`src/TheRisingState.ts`). If any card fails any gate, **nothing** is placed and
the hand is unchanged; no partial batch can reach the board.

**Ordering — empty-slot openings only.** A stack's **timeline year is its
latest member death year** (`max` over the members). The death-year order rule
binds **only when a card opens an empty slot (free on both sides)**: the
candidate's death year must keep the **combined** timeline — player and
adversary cards together — non-decreasing left → right, checked **once per
play** on the final stack shape. Adding a card to a slot the placing side
already holds is a **stack target**, gated by adult-lifetime overlap alone
(`evaluatePlacementGate`): a card that shares an adult year with every member
may join the stack, and the death years of cards in other slots never veto it
(RISE-0MW6M3LBD001PDSW). A legal addition may therefore leave the row out of
date order, exactly as a legal contest already may. Existing cards are never
re-sorted.

**Member ordering.** The cards of a play are laid in a deterministic order
(`orderSpiritPlay`): **strength descending**, ties broken by **death year**
(earlier-dying first, so the later-dying card ends **on top**), then by card id.
The selection UI, the drag fan, the landed stack and the one-step undo all read
the same order, so a play replays identically however the cards were selected.

**One occupant.** A stack counts as **one occupied slot** for the end condition
and every fullness trigger — five occupied slots, not five cards per side.

## Worked arithmetic examples

A stack fights as one body: `total = Σ member base strengths + support bonus
(one read per neighbouring stack)`. The retired +1 chronological bonus is gone
(RISE-0MVTU0HG7002DZWM), so support is the only modifier.
The higher total wins, the winner's side scores the **losing stack's summed base
strength**, and the **whole losing stack leaves the board**. An **exact tie** is
a **mutual destruction**: **both stacks leave the board** and **neither side
scores** (RISE-0MVPAGZP0003EKZU) — a level **match-level** VP standing at the end
of the match is a different rule and is still a player win (decision D2). These four examples are the fixtures the rules tests pin
(`tests/the-rising/TheRisingRules.test.ts`; `tests/the-rising/stackFixtures.ts`).

**Flag off (`VITE_RISING_FACE_OFF_ATTRITION=false`).** The four examples below
are the whole aftermath: the higher total wins, the winner's side scores the
losing stack's summed base strength, the **whole losing stack leaves the board**
and the winning stack stays in play at full strength.

**Flag on (the shipped default).** Comparison, the support
bonus, the VP award and the losing-stack sweep are unchanged, but the winning
stack then absorbs damage equal to the losing stack's summed base strength — see
[Attrition aftermath](#attrition-aftermath-build-time-flag) below, which records
the weakest-first absorption, the seeded equal-strength tie-break and the
mutual wipe. No figure in the table below changes under the flag: damage is an
*aftermath* of a win, never a modifier of the comparison.

| Example | Player total | Adversary total | Outcome |
|---------|--------------|-----------------|---------|
| `[2,3]` vs `3` | `2 + 3 = 5` (end slot: no support, no bonus) | `3` | Player wins **3 VP**; the adversary card is removed. |
| `[2,2]` vs `[3]` | `2 + 2 = 4` | `3` | Player wins **3 VP** (the loser's summed base strength). The flanking helpers' adult windows do not overlap the champion, so neither side gains support. |
| `[2,2]` unopposed | `4` | — | No battle and **no VP**: the stack stays in play whole. (The old fill-triggered auto-win was retired with the death-date clock, RISE-0MVRZKAKN002SFWM.) |
| `[1,1,1]` vs `[4]` | `1 + 1 + 1 = 3` | `4` | Adversary wins **3 VP**; **all three** player cards leave together. |

A one-member stack reads exactly as a card did before stacking existed: summed
arithmetic with a one-card stack equals the historical per-card arithmetic, so
the shipped single-card balance is unchanged.

## Whole-stack sweep and the representative year

Resolution removes a losing side's **entire stack** — never half of it — and
leaves the winning stack in play. (Under the attrition ruleset the winner's
stack is also damaged — see [Attrition aftermath](#attrition-aftermath-build-time-flag)
— but a plain win still sweeps only the losing side.) Resolving **slot 0**
removes **both** slot-0 stacks, awards the winner its own stack's summed base
strength as well, and compacts the remaining cards to the front — they shift to
the first occupied slot, closing the whole leading gap (cascading while slot 0
is contested again). A slot-0 winner that attrition leaves **alive** is the
exception: only the losing stack leaves, the winner holds slot 0 at its reduced
strength, and neither the both-card award nor the shift applies, so the cascade
stops with slot 0 still occupied (RISE-0MW6MIT3K006ODLN).

The **void-slot guard** is widened with the stack shape: a contested slot whose
two stacks contain **any** impossible pair (one member of each that could never
have coexisted) resolves **void** — no battle, no victory points either side and
neither stack removed. Cards without a birth year (legacy or synthetic
fixtures) stay contestable, because they cannot be proven impossible.

**Documented sweep consequence.** A stack is never swept or removed member by
member; it leaves whole or not at all, and its timeline year is its latest
member death year. An **early-dying card riding a later-dying stack-mate
therefore stays in play past its own death year** — the stack's date is the
surviving pair's date, not the earliest member's. This is the confirmed rule,
and it is why a neighbouring stack binds the ordering rule by its
representative year (its latest member death year) rather than each member's
own year.

## Attrition aftermath (build-time flag)

`VITE_RISING_FACE_OFF_ATTRITION` selects an alternative **aftermath** for a won
face-off (parent RISE-0MVWWBT8Y009FMZ6). It is a **separate boolean** build-time
flag — read once through `getFaceOffAttrition()` in `src/TheRisingAttrition.ts`,
defaulting to **on** with a one-time diagnostic for an unaccepted value — and
it composes with **both** progression mechanics. It changes nothing about
comparison, the support bonus, the VP award or which side leaves; with it
explicitly off the resolution record is unchanged.

- **The winner pays.** The winning stack absorbs damage equal to the **losing
  stack's summed base strength** — the same quantity the VP award uses. The
  support bonus (and the retired chronological +1) never adds to the damage.
- **Weakest first, removed at zero.** Damage eats the winner's weakest member
  first; a member whose strength is fully absorbed leaves play, the next
  weakest absorbs the remainder, and the reduced strength is what later
  face-offs, the board and the tooltip read.
- **Equal strengths are chosen by a seeded RNG.** When two damaged members share
  a strength, which one absorbs first is random but deterministic: the caller
  derives the stream with `createAttritionRng(seed, slotIndex, step)` and injects
  it as `options.rng`. Nothing draws from `Math.random()`. The immediate path can
  instead pass the session seed (`options.seed`), which derives a stream **per
  step** from `(seed, slotIndex, step)` — the turn controller and the headless
  harness pass `state.seed` — so each step of a slot-0 cascade has its own draw
  sequence and the same match seed replays the same cascade. For an interactive
  session the seed is drawn fresh per match (`newSessionSeed()`, stored in
  `state.seed` and the transcript); the deterministic default (`0`) is reserved
  for headless callers.
- **A wiped winner leaves; whether the losing side is destroyed depends on the
  loser ruleset.** When the damage is at least the winning stack's whole
  strength the winner cannot survive its own win, so its whole stack leaves,
  **neither side scores**, and the slot contributes no winning death year. The
  slot is recorded under `wipedSlots`, not `tiedSlots`, so a wipe is never
  mistaken for a level contest. What the wipe costs the **losing** side is the
  loser-attenuation flag's decision:
  - with loser attenuation **on** (the default) the losing side is attenuated
    exactly as on any other loss — contested stack first (weakest member
    first), then its contributing supporters in seeded-random order, removal
    at zero only — so a strength-retaining supporter is **not** destroyed and
    the losing side is **not** swept;
  - with the flag **off** the wipe is a **mutual destruction**: **both** stacks
    leave, exactly like the shipped exact-strength tie (including the slot-0
    shift and the `instantFaceOff` disposal destinations).

  Either way nobody scores and the slot is a wipe (`wipedSlots`).
- **A slot-0 winner that survives holds the slot.** A slot-0 win normally also
  scores its own stack's summed base strength and clears **both** slot-0 stacks
  as the timeline shifts. When attrition leaves the winner **alive** (damage
  below its whole strength) only the losing stack leaves: the winner holds slot
  0 at its reduced strength, the both-card award is not paid, and the timeline
  does not shift, so the cascade stops because slot 0 stays occupied. A slot-0
  wipe and an exact tie still clear both stacks and shift; under
  `instantFaceOff` the winner is disposed of too, so the legacy
  both-removed/shift/both-card-VP rule is unchanged (RISE-0MW6MIT3K006ODLN).
- **One implementation.** The absorption loop lives once, in
  `applyAttritionDamage`, and `resolveBoardFaceOffs` — the shared resolver behind
  the immediate per-slot path, the slot-0 both-card/shift cascade and any
  legacy full-board caller — applies it. Each won slot's record gains an
  optional `attrition` sub-record (`damage`, `winner`, `wiped`, `absorbed[]`
  with each member's before/after strength), and the swept board carries the
  surviving members at their reduced strength. The immediate path copies that
  sub-record **verbatim** onto every step it records (`ImmediateFaceOffStep`),
  so a step never re-derives the damage — the per-slot win, the slot-0
  both-card win and a cascade step all report exactly what the shared resolver
  decided, and a cascaded, already-damaged stack fights at the strength the
  board carries rather than at its authored strength.
- **The damage is a board fact and it persists.** A surviving member's damage is
  stored **on its board placement** (`SpiritPlacement.strengthReduction` /
  `AdversaryPlacement.strengthReduction`, additive and optional) by the
  `resolve-slot` fold, so the reduction survives the rest of the match and a
  save/load round trip. The fold also applies the removal the damage implies: a
  **winning** member the damage reduced to zero leaves the board with the losing
  stack (the step's `attrition` sub-record must name it, so a persisted
  resolution cannot clear a winning member the rules did not remove). It is
  never written to `ROSTER`/`ADVERSARIES`: every
  rules read sees `authored − strengthReduction` through
  `stateBoardToLoopBoard` (floored at 0), `loopBoardToStateBoard` carries a
  surviving card's damage back into the rebuilt slot, and a card that leaves the
  board for a zone (a deck, a discard pile, the Clouded area) leaves its damage
  behind — replayed later, it returns at authored strength (A2). No
  `RISING_STATE_VERSION` bump is due: a checkpoint written before the field
  existed loads as a reduction-free board.

Worked examples (the same two the item specifies):

| Contest | Damage | Aftermath |
|---------|--------|-----------|
| spirit `3` vs adversary `2` | `2` | The spirit wins and is reduced from 3 to **1**. |
| adversary `3 + 2` vs spirit `3` | `3` | The adversary wins; the strength-2 member is removed and the strength-3 member becomes **2**. |
| strength `1` winner (support lifted its total) vs loser `2` | `2` | `2 ≥ 1` → the winner is **wiped out**: both stacks leave and nobody scores. |

**How the damage is shown.** The aftermath is presented on the face-off beat
itself, not left for the player to infer (parent RISE-0MVWWBT8Y009FMZ6 AC3/AC5):

- the face-off panel states the victor's strength **before and after** the
  damage on its own row (`3 → 1`,
  `face-off-<side>-strength-<slot>`) plus a `-N STR` read-out
  (`face-off-attrition-<slot>`), both read straight from the resolution's
  `damage`, so the row can never be read as "the victor kept its full
  strength";
- a surviving victor's board badge paints its **reduced** strength and carries a
  damage-coloured stroke (`BADGE_DAMAGED_STROKE_COLOUR`), so a damaged card is
  tellable from a naturally weak one, and its tooltip states `reduced from N`;
- a decided face-off's animated **defender ghost** (and any disposal-flight
  ghost the renderer stages) paints the card's effective strength and damage
  stroke from the moment it is staged, and its badge counts down through the
  duel's exchanges in step with the truthful `duelCardStrength` read-out
  (RISE-0MWJNHO9O000C8C1) — so a damaged loser never advertises its authored
  strength for the length of the fight, even though it is no longer a tracked
  board sprite;
- a wiped victor's panel badge reads `WIPED` rather than `DRAWN`, because the
  contest had a winner even though neither side scored.

The panel read-out is the **only** on-screen report under `instantFaceOff`: that
mechanic disposes of every resolved card on the same beat, so a winning card's
reduced badge is never visible on the board. With the flag off no read-out, no
damage stroke and no `WIPED` label is painted — the shipped panel, badge and
tooltip are unchanged.

## Repositioning a stack on the timeline

A stack on the shared board is not fixed: the player may **reposition the whole
stack** to an adjacent, completely-empty slot as the turn's action
(RISE-0MWJNMYZ4002CK5V). The mechanic lives in
`src/TheRisingTimelineMove.ts`, its own pure module (mirroring
`TheRisingOrdering`) so the state machine can share the exact implementation the
rules layer and the renderer use without an import cycle.

**Legality.** `evaluateMoveStackOnTimeline(state, sourceSlot, targetSlot, side)`
is the one seam. A move is legal only when both slots are valid, the target is
**directly adjacent** (`|target − source| = 1`), the source holds the moving
side's stack, and the target is **completely empty** — no player card and no
adversary card. `canMoveStackOnTimeline` is the boolean form used by the
renderer's highlights, the drag validation and the tap path;
`moveStackOnTimeline` performs the atomic rewrite and returns
`{ state, result }`, leaving the input untouched on an illegal request.

**State transition.** `move-timeline-card` carries
`{ sourceSlot, targetSlot }` and is **player-only** (an adversary stack is never
movable by the player, so the event has no side switch). It is gated to the
player's action phases (`idle`/`place`, the same window a placement uses),
fails fast with the rules reason and no mutation on an illegal request, and on
success settles the phase to `place` — the action is consumed — without
triggering any cascade (the target is empty, so no face-off can form). The
event is additive like `shift-timeline`: no new persisted field, phase or save
version bump.

**Interaction.** The turn controller keeps a `selectedBoardStack` slot that is
mutually exclusive with the hand selection. A tap on the player's stack selects
it (or cancels when it is already selected); a tap on a highlighted target
completes the move. **Every** member of each player stack is registered with the
shared drag-drop manager as a `board-stack` draggable, so a drag of the top card
or of any card fanned behind it carries the whole stack's source slot and a drop
on a highlighted target commits the same transition. Both paths share
`getBoardStackMoveTargets`, so the highlight and the acceptance can never
disagree. The renderer paints the selected-stack outline and reuses the
empty-slot full-cell highlight for the targets; the animator's `slideStackMove`
reuses the conveyor's slot-to-slot tween so every member slides as one unit. The
move is one `MoveTimelineStackCommand` undo step.

**One selection, two destinations (RISE-0MWMBS11V007QUB4).** The same selected
slot is also the **retire** selection (`RISE-0MWKLL30H008RCHX`): there is one
`BoardStackDragData` payload (`kind: 'board-stack'`, the source slot and the
picked-up card) and no second, competing selection. The **drop zone** — never the
payload — names the action: a board slot commits `move-timeline-card`, the
player's discard pile commits `retire-spirit`, and anything else is refused with
a reason naming both destinations (`handleBoardStackDrop` is the one seam). Each
destination keeps its own pure legality predicate, so the drop highlight
(`getBoardStackMoveTargets` for slots, `canAcceptRetireDrop` for the pile), the
acceptance and the click rejection read the same source. The click path mirrors
it: a bare tap on the player's stack arms it, a tap on a highlighted slot moves
it and a click on the discard pile retires it; a pending hand selection always
owns the board gesture, so clicking a card face with cards selected still plays
them. The retired paint is the renderer's cyan per-member ring
(`setTimelineSelection`), painted only while the selected stack is retirable, on
top of the slot outline the move gesture already draws.

**Tap vs. occupancy clicks.** A pending hand selection always owns the board
gesture, so a hand card can still be played onto an occupied own stack; the move
selection only takes a bare click (no hand card selected). This deliberately
supersedes the old "select a card in hand first" prompt for the player's own
stack — selecting it is now a meaningful gesture — while empty and
adversary-held slots keep that prompt.

## Balance considerations

- **Summed VP inflation (high).** With the five-card hand cap and a 1–3
  strength scale, a losing stack can hand the opponent up to `5 × 3 = 15`
  victory points in one resolution, dwarfing the 1–3 a single-card loss awards.
  The transcript records each play's members, stack depth and stack total, so
  balance analysis can measure both stacking and combined play. A VP cap on
  stacked losses would be a **separate follow-up item**, not silent scope here.
- **AI stacking appetite (medium).** The adversary evaluates the same candidate
  space (`≤ 31` non-empty subsets per slot, `≤ 155` candidates per action at the
  hand cap) with the resolver's arithmetic, so its win-first judgement never
  disagrees with the rules. A deterministic tie-break (outcome, then slot index,
  then smallest member set) and **no-op suppression** stop it dumping its hand
  into a slot for no gain.
  - **The ban and its measured origin.** Blanket contest stacking — the AI
    answering *any* player-held slot with a combination — was measured on the
    committed 250-seed batch at win rate **0.308** / VP spread **6.95** and
    retuned away (RISE-0MVUWCAMF006KGWH): the AI now brings one champion per
    duel, so a **one-card** player occupant is answered with one card.
  - **The deep-stack contest trigger (RISE-0MW18TL9N000NHS2).** The ban is
    narrowed, not lifted. A **winning** multi-card play into a player-held slot
    is eligible only when **both** hold: the player's stack there is **deep** (at
    least `DEEP_STACK_THRESHOLD = 2` cards) **and** the combined play **wins**
    that face-off on the resolver's own arithmetic. A winning play against a
    one-card occupant — and a deep stack no combination beats — keeps the
    measured refusal byte for byte, which a regression spec pins. Single-card
    contests are untouched: the AI still fights, and still wins, wherever one
    card wins.
  - **The denial/follow-up rule.** A contest stack may also be worth taking for
    its **denial** value — removing the player's stack destroys its VP source,
    the support it lends its neighbours and (under attrition) the damage it
    sponges. `scoreDenialAttack` prices such an attack **net** of the VP a lost
    play concedes, every own card it commits and the attrition damage a
    surviving winner absorbs, and `hasFollowUpPlan` is the admission predicate:
    a **held** card that could claim or win the affected slot is a certain plan
    (`FOLLOW_UP_HELD_CERTAINTY`), otherwise a live deck card in the slot's
    timeline band is a luck-dependent plan worth its deterministic deck
    expectation (`evaluateDeckExpectation`) — never a `Math.random()` guess.
    Both are pure, exported helpers with the price levers `DENIAL_*` overridable
    through `AdversaryTurnOptions`. **The ladder now admits the attack
    (RISE-0MW3GUQKX004W74K, producer Q1 = B / Q2 = A).** A **denial rung** sits
    between the winning rung and the `instantFaceOff` sacrifice rung: the chooser
    takes the best play whose `scoreDenialAttack` is admissible — the price
    **and** the follow-up plan — at **any** player stack depth. The same
    predicate extends `mayPlayBatchInto`, so a **non-winning** multi-card contest
    play is a candidate when its denial price is admissible; the winning
    deep-stack trigger above is unchanged. The decision ladder mirrors the rung
    (`adversaryDecision` places, `bestLegalPlay` ranks through the same view), so
    no denial position is drawn past or discarded against. The shipped
    `DENIAL_NET_THRESHOLD` is **`4`** (RISE-0MW5L984S006HFXD): the first cut at
    `0` measured the AI far too aggressive on `progressiveFaceOff` (win rate
    0.34 → 0.22, VP spread 0.38 → 6.47), and the retune measured the candidates
    `0`–`5` and shipped `4`, which restores like-for-like baseline parity
    (0.348 / 0.33 against the `287dd16` baseline 0.340 / 0.38) while the rung
    still fires (16 fires on 14 of 250 seeds). The `DENIAL_*` / `FOLLOW_UP_*`
    levers remain the retune surface; the absolute 0.40–0.60 envelope stays
    deferred to RISE-0MW3GUBZA009EKRE. See the decision record's "denial
    retune" section.
  - **Mechanic split.** Both shipped mechanics share one ladder. Under
    `instantFaceOff` **both** stacks leave the board, so a contest play is
    priced with **every** member of its stack committed
    (`INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT` × Σ own stack strength); the
    progressive term is exactly `0`, keeping its scores byte-identical.
  - **Evidence.** The 250-seed before/after sweep on both mechanics, the
    envelope verdict and the accepted levers are recorded in
    [`balance/ai-contest-stacking-decision.md`](balance/ai-contest-stacking-decision.md).
- **Bonus interplay.** The `+1` chronological bonus is retired
  (RISE-0MVTU0HG7002DZWM): support is the only face-off modifier and is read
  **once per adjacent stack** with that stack's summed base strength, so a
  deep stack cannot multiply support. Support
  remains `ceil(sum / 2)` and caps at `+2 per side per slot`; it never scores
  VP, and whether a defeat removes a helper is the flag-gated support sweep's
  decision (RISE-0MW0VQ6NL0017E5T — see `balance/support-sweep-ruleset-decision.md`).
  The **presentation** names the stack's cards individually — `+2 (3+3+1)` for
  a 3/3/1 helper — in both the panel read-out and the events log, while the
  bonus still reads the summed strength once per stack and the helper-tuck beat
  animates the stack's representative card. Naming the members is what keeps the
  read-out honest: the tuck shows one card, so a summed figure alone read to the
  player as one card's worth of help (RISE-0MWJPCUQY001WV1G, documented
  RISE-0MWJP9I3F002SR5B).
- **Mechanic parity.** Both shipped mechanics (`progressiveFaceOff` and
  `instantFaceOff`) use the same summed arithmetic and whole-stack removal.
  Under `instantFaceOff` every member of both stacks is disposed of per card —
  the losing stack's members to their owner's discard pile, the winning stack's
  to the bottom of its owner's deck.
- **Persistence.** A save written before stacking normalises each single
  placement to a one-card stack on load, so a resumed in-flight run plays on
  unchanged.

## Presentation: how a stack (and the hand) read on screen

The arithmetic above is presentation-independent, but the **surfaces** that
carry it are part of the shipped look and are pinned by tests
(RISE-0MVSRUEZ0009O4QG, RISE-0MVTTFYF900241LO):

- **The at-rest z-order contract (RISE-0MWBXMJXW0089NDF).** Overlapping
  cards within a section must read in a predictable depth order — **left →
  right = back → front**: in every at-rest section, a card to the right
  renders **at or above** the card to its left, so the rightmost card is
  always the one on top and nothing hides the card to its right. Section by
  section: the **player hand row** and the **adversary hand row** step
  `RISING_HAND_DEPTH + index × RISING_HAND_DEPTH_STEP` ascending with the
  row index (RISE-0MW7VDIAG0066NDK); a **timeline slot's stack fan**'s
  members ascend left → right by fan index, the top member (index
  `depth − 1`, the rightmost) painted last (the renderer adds members by
  index, see `stackFanSpreads`/`paintBoardStack`); and the **timeline slots
  themselves paint left → right**, so a rightward slot's at-rest cards paint
  after a leftward slot's. Every at-rest board card sits on the shared
  Phaser default depth `0`, so the board's z-order **is** the display-list
  (paint) order — the contract is pinned by unit and browser tests so a
  repaint or layout tweak that re-adds sprites in a different order fails a
  test instead of silently flipping which overlap wins. The **one exception**
  is a card deliberately **popped forward for viewing** (the hover raise,
  RISE-0MW11SN8O005WV49): a covered member is raised to the front under the
  pointer and restored to its exact resting fan transform on leave, and the
  raise never changes another section's at-rest order. Transient overlays
  (the drag fan, discard flight, face-off panel, illegal-move toast,
  game-over modal, hand turn-over) keep their deliberate z-overrides — the
  contract governs at-rest rendering only. Presentation only: no rule, state
  or save behaviour reads the z-order.

- **The hand is a straight row.** Both hand rows are **straight, non-overlapping
  rows** of full card faces on the shared core `HandView` — the row steps by one
  card width plus the shipped gap, with no arc, no tilt and no overlap — so a
  hand card's name, dates and strength badge are readable at rest. (Earlier
  drafts of this item fanned and tilted the hand; the producer rejected that and
  the hand is deliberately straight.) The hand carries **no** count/strength
  read-out; the per-card badges are the strength surface.
- **Compatible hand cards highlight on selection (RISE-0MWBXAM3N004S0ZJ).**
  While the player's selection is non-empty, every **other** hand card whose
  adult window overlaps **all** of the selected cards is softly highlighted:
  the same gold hue and rounded outline as the selection mark, but a fainter
  fill (`RISING_HAND_COMPATIBLE_ALPHA` < `RISING_HAND_SELECTION_ALPHA`) and a
  lighter stroke, so a stacking partner reads at a glance without being
  mistaken for another selection (AC3). The set is decided by the controller
  from the coexistence rule's **single** overlap helper (`adultWindow` /
  `adultWindowsOverlap`); the renderer only paints. The highlight appears the
  moment a card is selected (AC1), follows the all-selected rule when the
  selection grows (AC2), survives hand repaints while the selection is held
  and clears with it (AC4), and is presentation only — placement legality and
  the drop-slot highlights are untouched (AC5). Player hand only.
- **The hand renders above the timeline (RISE-0MW7VDIAG0066NDK).** The hand
  band and the board band overlap at the bottom of the board, and a selected
  card lifts `HAND_SELECTION_LIFT` out of its row into that overlap while a
  single-card drag carries a row card towards the board. So that no part of the
  card the player is inspecting or moving is hidden behind a timeline card, both
  hand rows paint on one explicit **hand z-layer** — every hand card sits at
  `RISING_HAND_DEPTH + index × RISING_HAND_DEPTH_STEP` — which is strictly
  **above** every board card and its indicators (the resting card, the
  legal-target glow/chevron and the hover raise `RISING_CARD_RAISE_DEPTH`) yet
  strictly **below** every transient overlay that must win over the hand (the
  face-off panel, the discard flight, the multi-card drag fan, the illegal-move
  toast and the game-over modal). The step is a fraction of a depth unit so a
  full five-card row still fits under the face-off panel while keeping its own
  left-to-right order (a card to the right still renders above its left
  neighbour). The depth is re-applied after every `HandView.setCards` rebuild,
  so a repaint never drops a hand card back onto the board's depth. Presentation
  only: no rule, state or save behaviour reads it.
- **A board stack fans and tilts.** A slot's side renders as a **centred fan**:
  its members lay out as the core engine's **centred hand row**
  (`layoutCardPositions`), so an odd depth keeps its middle member upright on
the slot centre with the outer pairs fanned equal and opposite, and an even
depth fans one card either side of the centre. Every member is **tilted** in
  proportion to its offset from the row centre (the core `HandView` rule: 0° on
  the centre, up to 19° at the ends — the shipped 4° cap plus the producer's
  "another 15 degrees"), so the stack reads as a fanned pile
  (`stackFanSpreads`, `TheRisingLayoutAdapter`). The step **aims at twice the
  top-left badge's width** (the producer's "double their spacing") and is
  clamped by the fan budget: the smallest of the **slot cell**, the spread
  row's **inter-card gap** and the **board band's end margin**, less the room a
  tilted card's corner spends. A two-deep stack therefore spreads to the
  doubled step target and tilts to the 19° cap; deeper stacks compress the step
  onto the ≈40.8 px cell budget, so **no member is ever completely hidden and
  no fan leaves its slot cell or overlaps a neighbouring slot's cards** — a
  regression guard in the interaction suite pins that the painted, tilted stack
  keeps its sliver and every member's own badge.
- **Hover raises a covered member (RISE-0MW11SN8O005WV49).** The fan keeps
  every member partly visible at rest, which makes a stack readable but not
  every face. Hovering the **visible (uncovered) region** of a covered member —
  the same front-most geometric rule the card tooltip uses
  (`cardTooltipEntryAt`), so the trigger is exactly the part of the face no
  later-painted member covers — brings that member to the front and steps it
  **out of the pile** towards its **uncovered side**, the side its covering
  stack-mate leaves exposed. The raise is **immediate**: it is the readability
  affordance, so it must never wait for the tooltip (RISE-0MWNEACUU009KOTH).
  Because members paint left → right, the shipped
  centred fan leaves every covered member's sliver on its **left**, so the
  raised offset is the resting offset moved left by
  `RISING_CARD_RAISE_LIFT_PX` (`stackMemberRaise`, `TheRisingLayoutAdapter`),
  keeping the member's tilt so its whole face reads at its fan rotation. The
  direction is read from the stack-mate painted above the member (the pair,
  not `sign(offset)` and not a hard-coded "left"), so it stays fan-shape
  agnostic: a member **right of the fan centre** is covered on its right and
  steps left like any other, which keeps the raised face **under the pointer**
  that triggered it. A member on the fan centre (an odd fan's middle member) is
  exposed by the z-order raise alone and keeps its offset (stepping it would
  only collide with a stack-mate); the **top** member — which is never covered
  — does not lift at all (its hover is a z-order no-op). The tuned lift and the
  raised depth (`RISING_CARD_RAISE_DEPTH`, above the legal-target glow and
  chevron and below the face-off panel and drag fan) are exported, documented
  constants, not literals in the renderer.
- **The raise restores exactly and owns the hover.** Once raised, the card
  **owns** the hover while the pointer stays inside the **overlap of the
  resting and the raised face** — the footprint the fan prescribes for its
  index (where `restoreRaisedCard` returns it) and the same face as the raise
  paints it, which is the resting face stepped by the lift — so raising never
  re-targets to a neighbour or oscillates, and at most one card is raised
  board-wide. Requiring **both** faces keeps the raise momentary on both
  sides: the raised step is a presentation-only displacement to make the face
  readable, and it must never extend the card's hover footprint into the
  space the resting card does not occupy (else a pointer that drifted a modest
  distance off the resting stack — into the dead band between the resting and
  the raised face — would keep the raise alive until a board interaction
  repainted it), nor may the resting footprint hold the raise where the
  visible card no longer is (else a pointer that moved past the raised face
  onto the covering member's own face would keep the raised member in front
  while the mouse sat on the next card). The raised card is also the tooltip
  owner, so the tooltip always
  describes the card the player is looking at. **Raise and overlay are
decoupled in time (RISE-0MWNEACUU009KOTH).** The raise happens on the pointer
event that enters the face, while the tooltip overlay waits out the hover-intent
dwell — 1.5 s of resting on the same face with a mouse, 0.5 s for a touch
press-and-hold (see `docs/spirit-strength-design.md` § "Card tooltip trigger
(whole face)"). Once the overlay is up it keeps following the pointer across
the same face (`TooltipManager.reanchor()`), so the decoupling only delays
*when* the tooltip appears, never how it tracks the card afterwards. The two still share **one** owner — the card the router raises
is the card the tooltip describes — so a card can never be raised while a
neighbour's tooltip shows. A pending tooltip is cancelled by exactly the same
dismissal paths that restore the raise (below): they all run through
`hideCardTooltip()`, which restores the raised card, resets the dwell rule
(`CardTooltipDwell`) and calls `TooltipManager.hide()` — so no tooltip can
appear after the interaction ended. **Leaving always restores**: on
  every dismissal path — moving to empty board, another slot, another stack,
  the hand row or a HUD point; leaving the canvas (`GAME_OUT`); moving onto a
  pointer-owning overlay (the settings panel, the help panel or the game-over
  modal, which block the board behind them); window **blur** / tab hidden; a
  touch release;
  a board repaint, turn resolution, undo or `destroy`; or a drag starting — the
  member returns to the **exact** resting presentation, the offset, rotation
  and depth `stackFanSpreads` prescribes for its index, with no residual lift
  and no change of stack order. Restoring the depth **value** alone is not
  enough: every at-rest board card sits on the Phaser default depth `0`, so a
  stack's z-order **is** its display-list (paint) order, and Phaser's depth
  sort is stable and keyed only on depth. The raise reorders the display list,
  so `restoreRaisedCard` also re-inserts the member at the display-list index
  it occupied at rest (`restoreDisplayListIndex`) before the next depth sort;
  without that the member keeps painting in front of its stack-mates after the
  pointer leaves, until a repaint rebuilds the board (RISE-0MW6M69LE004Z0QG).
  The reset does not depend on a pointer event
  being delivered: the renderer also reconciles the raise with the live pointer
  once per frame (`onCardTooltipTick`), dropping it whenever the pointer is off
  the raised member's ownership zone or a pointer-owning overlay/drag/suppressed
  beat owns the board. Phaser keeps tracking the mouse while the scene's input
  plugin is switched off, so without that tick a move the router never hears
  left the card raised until the next board interaction repainted it
  (RISE-0MW6M69LE004Z0QG). The same tick also drops a **pending** tooltip when
  an overlay, a drag or a gated beat owns the board, so a dwell started before
  the settings/help panel opened cannot surface a tooltip on top of it
  (RISE-0MWNEACUU009KOTH). The raise is suppressed while a hand drag is in
  flight (the drag fan owns depth and the legal-slot glow/chevron must stay
  visible) and while a gated presentation beat owns the board. The behaviour is
  presentation only: no rules, state, save-format or stack arithmetic changes.
- **Every card shows its own strength (RISE-0MW122SOF006HFB7).** Every member
  of a board stack — the **top card included** — paints **its own** strength
  badge, which the fan exposes in the top-left corner (the producer rejected
  hiding a covered member's badge — "the strength of the bottom card (of 2) is
  not visible"). No face paints a summed stack total and no `×N` count pill is
  drawn on a face: a stack reads as individual cards, not a summed blob. The
  producer's 2026-11-03 decision reverses the summed-badge/count-pill
  presentation of `RISE-0MVSRUEZ0009O4QG` for the card face only.
- **The stack total stays discoverable off the face (AC4).** The stack's
  summed strength and depth remain rules values, surfaced by the card
  **tooltip**'s stack summary (every member's strength, the `totalStrength` and
  the representative year) and by the **face-off panel**, which paints each
  side's total plus its `×N` member count (`formatStackCountLabel`) — so
  removing the face total loses no face-off information.
- **The support read-out names a helper's members (RISE-0MWJP9I3F002SR5B).**
  When a contributing neighbour is a **stack**, the face-off panel's support
  line and the events log name its cards individually in stack order —
  `+2 (3+3+1)` for a 3/3/1 helper — matching the single **representative card**
  the helper-tuck beat animates in. The bonus still reads the stack's summed
  base strength **once**, and the summed `strength` remains the fallback for a
  record without per-member detail, so a one-member helper still reads exactly
  its own figure. The panel and the log derive their text from the same
  `SupportBonus` record (`formatSupportReadOut`), so they cannot explain one
  duel differently (RISE-0MWJPCUQY001WV1G).
- **The strength badge sits top-left.** Every card face (player hand, board,
  adversary hand and adversary board) paints the circular strength badge in the
  **top-left** corner — the one an overlapping stack neighbour never covers —
  so a covered member's strength is never lost behind the next card. The space
  the count pill vacated below the badge is deliberately left **empty**: the
  badge centre/radius, the portrait art region, the accent strip, the name and
  dates bands and the stack-fan geometry are unchanged.

All of this is presentation only: the stack arithmetic, the play order and the
summed totals the rules and the face-off panel use stay exactly as the rules
above describe.

## Reference player: the strategic policy

The seeded headless harness (`tests/the-rising/risingMatchHarness.ts`) plays the
player side through a **policy seam** (`HeadlessMatchOptions.playerPolicy`):

| Policy | What it does |
|---|---|
| `'strategic'` (default) | Scores **every** legal play each turn and commits the best |
| `'legacy-single'` | The pre-seam constructive player (earliest-dated card into the lowest gate-legal player-free slot, one card per turn) — kept so the historical committed batches stay reproducible |
| `'stack-max'` | The largest legal play, deterministically — a declared bracket only, never a headline configuration |

Draw and discard are **resource mechanics**, not tactical choices: they stay on
today's rules under every policy. An unknown policy value throws.

**Candidates come from the rules, not the harness.** `enumerateHandPlays`
enumerates every non-empty hand subset × every board slot (at most 31 × 5 = 155
candidates at the hand cap); the **single placement gate**
(`evaluatePlacementGate`) filters them — a free slot keeps the shared timeline
order, a contested slot and an own stack are gated by coexistence — and the
chosen play is committed through the public batch transition (`place-spirit`,
the harness's `playHandCards`). A gate-rejected play is never chosen and the
harness has no legality logic of its own.

### The scorer

Every surviving candidate is committed and resolved through the rules' own
arithmetic (`resolveImmediateFaceOffs` + `evaluateSupportBonus`), and scored:

```text
score = vpSwing + denial + claim + hold + supportDelta + tempo
        − ownLoss − handScarcity
```

| Term | Meaning (all read from the rules' arithmetic) | Default weight |
|---|---|---|
| `vpSwing` | VP won by the face-off the play triggers, minus VP conceded if it loses (the resolver's per-step awards) | `1` |
| `denial` | Enemy stack value removed: its summed base strength plus the support it no longer lends its neighbours | `0.5` |
| `ownLoss` | Own cards disposed by a modelled losing/tie resolution, at VP-per-strength — conditional on that outcome, never a flat charge per card | `0.5` |
| `claim` | The play leaves the slot player-held where the player held nothing **and** leaves the row playable for the rest of the hand — a claim that wedges the player at the hand cap is the end condition, not progress | `1` |
| `hold` | Durability: the surviving stack's face-off total (base + support) beats the strongest single adversary champion plus the support cap; **`0` under `instantFaceOff`**, where a resolved contest disposes of both sides | `0.25` |
| `supportDelta` | Change in the support the resulting stack lends its own neighbours (the rules' support rule, before → after) | `0.5` |
| `tempo` | Cards placed per action: a play costs one action however many cards it lays, so each extra card is action-cheap | `0.5` |
| `handScarcity` | Residual per-card cost: the hand refills only by spending an action to draw and the hand cap caps banked value | `0.25` |

All eight weights are **named constants** in the harness
(`DEFAULT_STRATEGIC_PLAYER_WEIGHTS`), documented inline and individually
overridable per match (`HeadlessMatchOptions.playerWeights`). They are
**declared, not tuned to produce hits**: the sensitivity sweep is
`RISE-0MW3N3N95008SJ0O`, which varies each weight one at a time over a declared
grid on the committed 250-seed batch and commits the whole table under
`docs/balance/rising-sweep-250-strategic-player-sensitivity{,-instantFaceOff}/`
(`--weight-sensitivity`). The grid is declared in the measure script, never in
`src/`, and the sweep selects no weight and changes no default. It finds the
stacking/trigger **finding** in every cell **but its magnitude materially
weight-dependent** along the declared `tempo`/`handScarcity` trade-off (halving
the reward for extra cards, or doubling the per-card cost, suppresses the same
stacking decision from opposite sides), so the baseline's exposure is quoted as
a range. One victory point is the unit, so a weight of `1` means "worth one VP".

**Trigger-agnostic by construction.** The scorer reads the board, the hand, the
gate, the resolver and the declared weights — never `DEEP_STACK_THRESHOLD`, the
adversary's policy options or the sweep. A structural spec pins that, and a
behavioural spec pins that the player's sequence on named seeds does not move
when those levers do.

### Tie-breaks

Scores within `1e-9` are tied, then settled deterministically:

1. **fewer cards committed** — a one-card play beats a two-card play of equal value;
2. **lowest slot index**;
3. **hand order** (lexicographic hand positions).

### Cost

The candidate pass is bounded by the hand cap (≤ 155 gate checks per turn) and
one resolver call per gate-legal candidate; the measured worst case on a named
seed is recorded in `RISE-0MW3N3JJL007L46P`, and that figure is what fixes the
sweep batch size (`RISE-0MW3N3LMI0081XZ7`).

## Where the rules live

| Concern | File |
|---------|------|
| Play enumeration (subsets, bounds, order) | `src/TheRisingPlays.ts` |
| Adult-window overlap helper | `src/TheRisingContent.ts` |
| Placement gate, ordering and void guard | `src/TheRisingOrdering.ts` |
| Stack-aware state, atomic play, save normalisation | `src/TheRisingState.ts` |
| Timeline stack-move legality and atomic move | `src/TheRisingTimelineMove.ts` |
| Summed resolution, support, sweep, immediate cascade | `src/TheRisingRules.ts` |
| Attrition flag, seeded tie-break RNG | `src/TheRisingAttrition.ts` |
| Adversary stacking policy | `src/TheRisingAdversary.ts` |
| Player-facing copy | `src/help-content.json`, `src/TheRisingHelpContent.ts`, `README.md` |

## Loser attenuation (build-time flag, on by default)

A lost face-off no longer has to remove every participating card. Under
`VITE_RISING_FACE_OFF_LOSER_ATTENUATION` (default **on**) the losing side
absorbs a strength reduction equal to the **winning** side's summed base
strength — the mirror of the attrition aftermath — applied to its
contested-slot stack first (weakest member first) and then to its contributing
adjacent-slot supporters in seeded-random order. A card reduced to zero leaves
play; every other participating card stays on the board at its reduced strength,
and the reduction is persisted on the placement (`strengthReduction`) so later
face-offs, the tooltip and a save/load round trip read the reduced value. Damage
left once every participating card is exhausted is discarded. With the flag on
it **replaces the support-sweep removal** for the losing side (supporters are
reduced, not swept); a surviving loser keeps its contested slot, so a slot-0
loss leaves both the winner and the surviving loser in slot 0 and the timeline
does **not** shift. An exact tie keeps today's mutual-destruction removal. A
**wiped winner** still scores nobody and is still recorded in `wipedSlots`; the
wiped winner's whole stack leaves, and this ruleset attenuates the losing side
instead of sweeping its supporters, so a strength-retaining supporter survives.
With the flag **off**, the legacy behaviour is unchanged: an exact tie is a
mutual destruction and so is an attrition wipe (both stacks leave, plus the
whole-stack sweep described above, plus the support sweep). The rule is
implemented once (`applyLoserAttenuation`) and shared
by `resolveBoardFaceOffs` and the immediate path, so the two cannot drift.
