# Card stacking design

The card-stacking epic (RISE-0MVOHRK1Z008MEN2) lets a **slot hold a stack** of
one side's cards instead of a single card, and lets the player (and the
adversary) lay **several hand cards together as one action**. This note records
the rule as it ships, the worked arithmetic the resolver is pinned to, the
whole-stack sweep consequence and the balance considerations a designer needs
when tuning the 1–3 strength scale.

> **Retirement note.** `instantFaceOff` was retired as a shipped mechanic
> (RISE-0MWZC2BGA003NWKR, [decision
> record](./balance/instantFaceOff-retirement-decision.md)). The
> `instantFaceOff` comparisons below document the retained, measurement-only
> internal path — they are that mechanic's history, not a selectable ruleset.
> Every shipped game plays `progressiveFaceOff`.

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
must still share an adult year with **every member of the opposing stack** and
with **every existing member of the placing side's own stack** in that slot,
but the play's cards **need not share an adult year with each other**
(RISE-0MY67343I006PUSX). That is what lets two spirits whose own lifetimes never
meet — Thomas Meagher (adult 1843–1867) and Anna Parnell (adult 1872–1911) — be
laid together into a slot held by William Monsell (adult 1832–1894): each of
them can meet every member of the opposing stack on its own, so combining force
there is one decisive action rather than two refused ones.

**The whole opposing stack is checked.** The contested gate reads **every**
member of the opposing stack, not only its top card: a play is legal only when
each of its cards could have coexisted with every card already in the slot on
the opposing side. A play that meets the top card but not a buried member is
therefore refused before it lands, so an **impossible contest can no longer be
formed** and the void-slot guard below is a defensive backstop rather than a
route real play can reach (RISE-0MY67343I006PUSX, parent RISE-0MY64VLOY006PHWN).

**Why this exception exists.** The every-pair rule is there so a same-side
stack reads as figures who could all have been alive at the same time. A
face-off is already a contest between individuals: the stack there is a claim
about which figures can meet every member of the opposing stack, not a claim
that its members shared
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
is **raw occupancy**, not whether the opposing members resolve from the shipped
rosters: a slot holding an unresolvable figure is still a face-off.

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

**A moment is a slot occupant, not a character.** A slot-bound moment
(`docs/key-moments-design.md`) occupies **its owner's side of the slot**,
alongside that side's stack rather than as a member of it, and at most one
moment may occupy a slot across both sides. It is **not a character**: it does
not count as a stack member, it never counts towards the whole-timeline wall or
any "character in every slot" end condition, and it never lends support or
enters the support bonus. Its aura adjusts the **base strength** of the figures
on the slot — every allied character on the owner's side gains the authored
value, the own-side key figure doubles its printed strength in place of that
bonus, and a two-person moment's named enemy loses the value on the opposing
side — and an undefended moment is swept face-up to its owner's discard pile
with no battle when an enemy character is placed there.

## What the slot year span means

Every **occupied** slot displays one large line of text — the years in which a
further card could legally join or contest it. It is the **running intersection
of every occupant's adult window** — `from = max(all window.from)`, `to = min(all
window.to)` over the slot's cards (both sides' cards when the slot is contested)
— so it names the handful of years in which **every** card there was an adult at
once. A slot whose occupants share a year reads `YYYY–YYYY` with a UK-English en
dash (U+2013) and inclusive years, for example `1850–1867`; the label is plain
text.

The label is painted on the **empty half** of the slot: the adversary half (above
the slot's centre line) when the player's stack is there, and the player half
(below it) when only the adversary's stack is. That keeps a large, legible span
out of the artwork of whichever side holds cards — it reads inside the slot
rather than in the thin band above the hand. A **contested** slot fills both
halves, so there is no empty space; the label then keeps the adversary half so
the player's own stack — the cards they are matching a hand card against — is
never covered.

The value is computed **once**, by the shared helper
(`src/TheRisingSlotYearSpan.ts`): `slotAdultWindowSpan` resolves the running
adult intersection, reading occupants only through the state's stack accessors
and each window only through the shared `adultWindow` helper, and
`formatSlotYearSpanLabel` formats the answer. The renderer paints the helper's
text and re-derives no arithmetic of its own, so the span can never disagree
with the placement gate about what "adult" means or duplicate the date
arithmetic the stacking rules use.

**Why an occupied slot can read `No contemporaries`.** A contested slot relaxes
the play-internal pair rule (see [the rule](#the-rule)): the cards laid together
need not share an adult year with **each other**, only each with the opposing
stack and with every existing member of the placing side's own stack. So the
slot's occupants need not share one common adult year even though every
individual play was legal — Thomas Meagher (adult 1843–1867) and Anna Parnell
(adult 1872–1911) may sit opposite William Monsell (adult 1832–1894), each
meeting him on its own lifetime, and the intersection of all three is empty. The
helper therefore separates "nothing to show" (an empty slot, `null`) from
"occupants with no common year" (an empty window, `from > to`), and the
formatter renders the latter as the `No contemporaries` message rather than an
empty string.

## Worked arithmetic examples

A stack fights as one body: `total = Σ member base strengths + support (the full
base strength of every contributing neighbouring stack, read once per stack)`.
The retired +1 chronological bonus is gone (RISE-0MVTU0HG7002DZWM), so support is
the only modifier. The higher total wins, and the winner's side scores the summed
base strength of the opposing cards the resolution removed — the losing contested
stack plus any contributing supporter the damage or the support sweep also took.
The losing contested stack leaves the board **whole**. An **exact tie** is a
**mutual destruction**: **both stacks leave the board** and **neither side
scores** (RISE-0MVPAGZP0003EKZU) — a level **match-level** VP standing at the end
of the match is a different rule and is still a player win (decision D2).

The contest is also a **symmetric damage exchange**: each side deals damage
equal to its total, absorbed by the opposing contested champion stack first
(weakest member first) and then by the opposing contributing supporters (weakest
first). A winning member the damage takes to zero leaves play, and a survivor
keeps its reduced strength; see
[Symmetric damage exchange](#symmetric-damage-exchange). A **mutual wipe** — the
exchange destroyed the winning side's own contested stack as well — scores
nothing (Q8).

| Example | Player total | Adversary total | Outcome |
|---------|--------------|-----------------|---------|
| `[2,3]` vs `3` | `2 + 3 = 5` (end slot: no support) | `3` | Player wins **3 VP**; the adversary contested card is removed. |
| `[2,2]` vs `[3]` | `2 + 2 = 4` | `3` | Player wins **3 VP** (the removed opposing base strength). The flanking helpers' adult windows do not overlap the champion, so neither side gains support. |
| `[2,2]` unopposed | `4` | — | No battle and **no VP**: the stack stays in play whole. (The old fill-triggered auto-win was retired with the death-date clock, RISE-0MVRZKAKN002SFWM.) |
| `[1,1,1]` vs `[4]` | `1 + 1 + 1 = 3` | `4` | Adversary wins **3 VP**; the player contested stack is removed whole. |
| `[2]` vs `[2]` + helper `1` | `2` | `2 + 1 = 3` | Adversary wins the totals, but the attacker's 2 damage takes the defending champion (2) to zero: **both champions leave** (a mutual wipe, **0 VP** each), and the untouched helper stays in its own slot. |

These examples are the fixtures the rules tests pin
(`tests/the-rising/TheRisingRules.test.ts`; `tests/the-rising/stackFixtures.ts`;
the supported 2 vs 2 + 1 mutual wipe in
`tests/the-rising/TheRisingRules.face-off-support.test.ts` and
`tests/the-rising/TheRisingImmediateResolution.test.ts`).
A one-member stack reads exactly as a card did before stacking existed: summed
arithmetic with a one-card stack equals the historical per-card arithmetic, so
the shipped single-card balance is unchanged.

## Whole-stack removal and the representative year

A **defeat** removes the losing contested stack **whole** — never half of it —
and that stack is what the winner's damage-based award prices. The winning side's
own contested members, and either side's contributing supporters, are removed
**individually** when the symmetric exchange takes them to zero, and a survivor
keeps the reduced strength the damage left it with (see
[Symmetric damage exchange](#symmetric-damage-exchange)). On a defeat the
build-time support-sweep ruleset also removes the losing side's contributing
supporter stacks whole; the winning side's supporters are only removed by
damage.

**Slot 0.** Slot 0 scores exactly like every other slot — there is no own-stack
award (Q9/AC4). The shipped build plays slot 0 as an ordinary slot. A build may
enable the slot-0 shift ruleset (`VITE_RISING_SLOT0_SHIFT`): a slot-0 resolution
whose exchange cleared both stacks then removes them and compacts the remaining
cards to the front — they shift to the first occupied slot, closing the whole
leading gap (cascading while slot 0 is contested again). A slot-0 winner the
exchange leaves alive holds slot 0 at its reduced strength, so nothing shifts
and the cascade stops with slot 0 still occupied (RISE-0MW6MIT3K006ODLN).

The **void-slot guard** is widened with the stack shape: a contested slot whose
two stacks contain **any** impossible pair (one member of each that could never
have coexisted) resolves **void** — no battle, no victory points either side and
neither stack removed. The placement gate checks the whole opposing stack too,
so a legal play cannot form an impossible contest; the guard stands as the
resolver's defensive backstop. Cards without a birth year (legacy or synthetic
fixtures) stay contestable, because they cannot be proven impossible. When a
confirmed contest resolves void, the player is not left with a silent no-op
behind the slot's `No contemporaries` label: the transient rejection message
explains that the slot was voided because the stacks cannot coexist, naming the
blocking figures from the rules layer's shared reason helper
(`describeVoidedContestReason`, which reuses the coexistence predicate; parent
RISE-0MY64VLOY006PHWN, child RISE-0MY673591002LH6H).

**Documented timeline consequence.** A defeated stack leaves whole, and its
timeline year is its latest member death year. While it is on the board an
**early-dying card riding a later-dying stack-mate therefore stays in play past
its own death year** — the stack's date is the surviving pair's date, not the
earliest member's. This is the confirmed rule, and it is why a neighbouring
stack binds the ordering rule by its representative year (its latest member
death year) rather than each member's own year.

## Symmetric damage exchange

A contested slot is one **simultaneous exchange**, and every build plays it
(parent RISE-0MWKP0SOS003607R). Each side deals damage equal to its
**participating strength** — its contested champion stack's summed base strength
plus the full base strength of every contributing supporter — to the other,
**whether it won or lost** the total comparison. The two halves are computed
before either side's removals are applied, so neither side's damage depends on
what the other lost.

- **Champion first.** Incoming damage is absorbed by the opposing contested
  **champion stack first**, weakest member first. Only once that stack is
  exhausted does the remainder spill to the opposing **contributing supporters**,
  weakest first across every contributing stack.
- **Removed at zero.** A member the damage takes to zero leaves play — a
  supporter **individually**, not as a whole stack. A survivor keeps the
  strength the damage left it with, so later face-offs, the board, the tooltip
  and a save/load round trip read the reduced figure. Damage left once every
  participating card is exhausted is discarded.
- **Equal strengths are a seeded tie-break.** When two damaged members share the
  weakest strength, which one absorbs first is random but deterministic from the
  session seed: the caller derives the stream with
  `createFaceOffRng(seed, slotIndex, step)` and injects it as `options.rng`, or
  passes the session seed (`options.seed`) so each cascade step has its own
  draw sequence. Nothing reads `Math.random()`, so the same match seed replays
  the same cascade.
- **The reduction is a board fact and it persists.** A surviving member's damage
  is stored on its board placement (`SpiritPlacement.strengthReduction` /
  `AdversaryPlacement.strengthReduction`, additive and optional) by the
  `resolve-slot` fold, so it survives the rest of the match and a save/load
  round trip. It is never written to `ROSTER`/`ADVERSARIES`: every rules read
  sees `authored − strengthReduction` through `stateBoardToLoopBoard` (floored
  at 0), and a card that leaves the board for a zone (a deck, a discard pile,
  the Clouded area) leaves its damage behind — replayed later, it returns at
  authored strength (A2). No state-version bump is due: a checkpoint written
  before the field existed loads as a reduction-free board.
- **One implementation.** The absorption loop lives once, in
  `absorbFaceOffDamage`, and `resolveBoardFaceOffs` — the shared resolver behind
  the immediate per-slot path and any legacy full-board caller — applies it. The
  immediate path copies the per-slot record and the reduced board verbatim, so a
  step never re-derives the damage and a cascaded, already-damaged stack fights
  at the strength the board carries rather than at its authored strength.

Worked examples (pinned by the rules tests):

| Contest | Exchange | Aftermath |
|---------|----------|-----------|
| spirit `3` vs adversary `2` | spirit deals 3, adversary deals 2 | The spirit wins **2 VP** and survives at **1**; the adversary contested card is removed. |
| adversary `3 + 2` vs spirit `3` | adversary deals 5, spirit deals 3 | The adversary wins **3 VP**; its strength-`2` member absorbs 2 and is removed, its strength-`3` member absorbs the last 1 and survives at **2**; the player contested stack is removed whole. |
| spirit `3` with a strength-`1` supporter (total 4) vs adversary `5` | 4 vs 5 | The adversary wins **4 VP** (the removed champion 3 plus the removed supporter 1); the adversary champion survives at **1**. |

**How the damage is shown.** The per-slot face-off summary card that used to
state each side's strength before and after the exchange (`3 → 1`) plus a
`-N STR` read-out was **removed** by RISE-0MY645K3P000CRV1: the producer ruled
the duel animation is the presentation and the transcript/events log the written
record. The exchange is still recorded in full — the `face-off` and
`immediate-face-off` events carry each side's dealt damage and every absorption
— and the duel animation plays it (the arena reveal, the exchange, the VP
fly-in, the discard flight and the SFX). On the settled board a surviving
member's badge paints its **reduced** strength and carries a damage-coloured
stroke, and its tooltip states `reduced from N`. Under `instantFaceOff` every
resolved card leaves the board on the same beat, so the events log and the
settled state are the record.

**A drawn clash is shown, not just resolved (RISE-0MX0HVOMS0079JFA).** A mutual
destruction presents on the same arena stage as a decided stand-off: the two
tied cards lunge and strike each other in one mutual exchange whose slash
strokes are painted **above** the arena backdrop and the row cards, the
`DRAWN` panel stays readable while the stage is up, and both cards crumble and
leave together. The clash is paced like the first exchange of a decided duel,
so a draw reads with the same weight as a win or a loss — never as "the cards
silently vanished" — while still awarding no VP and treating neither side as a
winner.

**Entry badge, then the exchange (RISE-0MWNE4ZH3008AACX).** Below the panel, the
card badges follow the same record in reveal order. The settled repaint has
already folded the attrition into the board, so a live sprite is built at its
**post-attrition** value; the Face-Off reveal therefore paints each staged
card's badge back to the strength it holds **going in** — the resolution
record's pre-resolution `playerMembers` / `adversaryMembers` strength — before
the first exchange. The existing per-exchange repaint then carries the badge
down to the recorded reduced strength at the exchange that applies the damage.
So a `2`-strength winner that will survive at `1` reads `2` when the Skirmish
opens and drops to `1` only when the blow lands, never the other way around, and
the badge can never contradict the recorded `2 → 1` exchange. The rule holds on
the single face-off path: the full-screen arena when the renderer can stage it,
and the static settlement onto the resolved board when it cannot — the retired
in-place duel beat no longer exists.
Under reduced motion the entry repaint is skipped, so the static path settles on
the recorded final value with no countdown. Every painted value — entry and
intermediate alike — comes from the resolution record, never an invented one.

**Duel staging follows the absorption record (parent AC5).** The arena walks the
exchange's own `absorbed` lists rather than pairing the two rows by position: one
exchange per absorbed damage point, in absorption order, with the winner side's
card lunging and the loser side's card counter-striking. Every hit therefore
lands on the card the record damages at that point — a member that absorbs
several points is struck several times (the recorded `3 → 2 → 1` survivor), a
point that spills to a contributing supporter is struck on that supporter, and no
card the record leaves undamaged is ever staged as a stand-in for another. The
pair carries the point's own `strengthBefore` → `strengthAfter`, so the badge
counts down exactly as the record did; the stage clear then returns the
survivors and lets the cards the record removed leave with their exit beat. A
step that reports no exchange (a tie, or a fixture built before the exchange
existed) falls back to the pre-record row pairing.

**A mutual wipe's card leaves visibly too (RISE-0MX4X34EN009SCCL).** When the
exchange destroys the winning side's own contested stack, that removed winner is
as destroyed as the loser: its strength falls to zero on the recorded exchange
and it plays the shared crumple-and-throw exit beat beside the losing card,
rather than blinking away when the arena stage clears. A decided step where the
winner survives is unchanged — one crumble, the winner repainted to its recorded
reduced strength — and a draw still plays its single mutual clash with both
cards crumbling.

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

**Right-click route (RISE-0MWO84H4V000ESXO).** The same whole-stack move and
retire actions are offered by the right-click menu
(`src/TheRisingContextMenu.ts`): a right-click on **any** member of a player
stack resolves the whole stack and lists **Move up** / **Move down** only when
the respective adjacent slot is a legal destination
(`canMoveStackOnTimeline`) and **Discard** (retire) only when the
`retire-spirit` transition accepts the uncontested slot. **Move up** moves the
stack one slot to the **right** on the drawn timeline (the row reads earlier →
later, left → right) — the next **higher-numbered** slot, a later time period,
so a stack in slot 3 moves up into slot 4 — and **Move down** moves it one slot
to the **left**, the next lower-numbered one (an earlier time period). This
matches the producer's correction on RISE-0MWJNMYZ4002CK5V, and the copy names
the on-screen direction so the labels cannot be read as the slot numbers being
reordered. The entries dispatch
through the same turn-controller seams as the tap and drag gestures, so the
menu, the highlights and the click/drag paths cannot disagree, and the whole
stack is the unit whichever member was right-clicked. The menu model is
renderer-free and unit-tested headlessly (`src/TheRisingContextMenu.ts`,
`tests/the-rising/TheRisingContextMenu*.test.ts`). Painting the menu at the
cursor, keeping it inside the viewport, focus, every dismissal path (Escape, an
outside click, another card's right-click, a repaint, the target leaving play,
window blur or a hidden tab), the canvas-scoped native-menu suppression and the
teardown all belong to the **engine's shared component**, `ui/ContextMenu`
(`ContextMenuView` / `ContextMenuSceneController`), adopted by
RISE-0MX231P5D002GSYL — this repository owns only the menu's content (the
detail lines) and its verbs (the dispatch commands). The scene translates its
model request into the engine's content request and resolves a chosen entry's
stable id back into a game command; `core/` is never edited from here.

**Interim host glue (RISE-0MX4IYV2L0004ZHG).** The engine release does not yet
consume a mouse press/release that lands on its own entries, and Phaser listens
for `mousedown`/`mouseup` on the window
(`src/scenes/TheRisingContextMenuPressGuard.ts`): without consumption an entry
press is hit-tested against the game world — selecting the card behind the
menu, and repainting (which dismisses the menu) before the entry's own `click`
runs, silently losing the chosen action. The scene therefore installs a
capture-phase guard that default-prevents and stop-propagates a press inside an
open menu only; it is deleted when the engine absorbs it
(`CG-0MXGTEAXF006334J`). Right-click
never arms a stack or starts a drag — a secondary-button press is never a
selection.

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
    the support it lends its neighbours and the damage it would absorb.
    `scoreDenialAttack` prices such an attack **net** of the VP a lost play
    concedes, every own card it commits and the damage a surviving winner
    absorbs, and `hasFollowUpPlan` is the admission predicate:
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
  deep stack cannot multiply support. Support contributes its **full** summed base strength — no cap and no
  halving (RISE-0MWKP0SOS003607R) — so a `3 + 1 + 1` side totals 5; it never
  scores VP by itself, and whether a defeat also removes a helper is the
  flag-gated support sweep's decision (RISE-0MW0VQ6NL0017E5T — see
  `balance/support-sweep-ruleset-decision.md`).
  The **presentation** names the stack's cards individually — `+5 (3+1+1)` for
  a 3/1/1 helper — in the events log (the face-off summary card's support line
  is retired with the card, RISE-0MY645K3P000CRV1), while the
  bonus still reads the summed strength once per stack and the arena stages
  every member of the stack. Naming the members is what keeps the read-out
  honest and one-to-one with the cards the arena stages, so a summed figure
  never reads to the player as one card's worth of help
  (RISE-0MWJPCUQY001WV1G, documented RISE-0MWJP9I3F002SR5B).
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
  (the drag fan, discard flight, resolution indications, illegal-move toast,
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
- **A moment joins the hand selection, but plays alone
  (RISE-0MY63YK7H0082GWW).** A moment card toggles into the pending hand
  selection like any other card, so several moments — or a mixed clog of
  moments and spirits — can be selected together and discarded in **one**
  atomic batch action (`discard-spirit`, one undo step, one settle, every card
  appended to the face-up pile in hand order, each moment face painted by its
  own ghost). The single-card **play** rule is unchanged and now explicit: a
  play gesture (slot click or drag) over a selection holding a moment plus
  anything else is refused atomically with one player-facing reason and the
  selection is never narrowed silently; `selectedMomentId()` still resolves
  only a single selected moment. Presentation follows: a selection containing
  a moment never fires the "no legal slot for this selection" explanation,
  its drop-slot highlights stay clear because no slot accepts it, and the
  compatible-hand highlight remains collapsed as for any moment selection.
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
  resolution indications, the discard flight, the multi-card drag fan, the
  illegal-move toast and the game-over modal). The step is a fraction of a depth
  unit so a full five-card row still fits under the resolution indication layer
  while keeping its own
  left-to-right order (a card to the right still renders above its left
  neighbour). The depth is re-applied after every `HandView.setCards` rebuild,
  so a repaint never drops a hand card back onto the board's depth. Presentation
  only: no rule, state or save behaviour reads it.
- **The board fan's tilt stops at the face-off stage (RISE-0MX0I0IIQ001I4Z7).**
  A card lifted into an arena row is seated **upright**: `stageReveal` tweens
  the member's `rotation` to 0 over `RISING_ARENA_CARD_LIFT_DURATION` (and the
  reduced-motion snap seats it at 0), so a face-off staged from a multi-member
  stack reads as two straight opposing ranks rather than a jumble of leaning
  cards. The change is **transient** — the animator captures each card's
  pre-lift rotation and `stageClear` restores it on the flight home (tweened in
  full motion, snapped under reduced motion) — because the settled repaint runs
  *before* the arena beats and nothing repaints after the clear, so an
  unrestored 0 would leave a returned stack member standing upright inside its
  fan. The board fan itself is untouched (a card that stays on the timeline
  keeps its tilt), and only the arena rows are affected: hand and board cards
  keep their rotations, the stand-in ghosts (`createDisposalFlightGhost`) are
  fresh containers that are upright by default, and the lunge/slash/crumble
  beats move position only. Presentation only: no rules state, VP, transcript
  or undo/redo behaviour changes.
- **A returned stack member lands on its fan offset (RISE-0MXC9YP6L0019ZAL).**
  `presentArenaStep` captures each staged card's pre-lift `x`/`y` — the settled
  fanned resting position — and supplies it as the `ArenaReturnMove`'s `to`, so
  a survivor of a stacked face-off returns to its own member of the fan rather
  than the slot centre and the pile settles straight back into its run instead
  of briefly overlapping until the next repaint. The position is captured in
  the controller (the animator stays geometry-free), keyed by side and card id
  so a conveyor shift cannot carry a stale slot index, and the same `to` serves
  the full-motion tween and the reduced-motion snap (`stageClear`). A
  single-member stack's offset is `0`, so it still lands on the slot centre;
  the board fan itself is unchanged. Presentation only: no rules state, VP,
  transcript, save or undo/redo behaviour changes.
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
  chevron and below the resolution indication layer and drag fan) are exported, documented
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
dwell — 1 s of resting on the same face with a mouse, 0.5 s for a touch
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
  the representative year). The face-off summary card that also painted each
  side's total plus its `×N` member count was **removed** by
  RISE-0MY645K3P000CRV1 — the duel animation is the presentation and the
  transcript/events log the written record — so the tooltip is the on-board
  strength surface and removing the face total loses no information.
- **A slot-bound moment is a card face on the slot (RISE-0MX2DW63R0026YEP).**
  A moment bound to a slot is not a rules stack member (it never counts towards
  depth, strength or the end-condition wall), but visually it joins its side's
  fan as the top card — `renderMomentFace('board', …)` at the same side offset
  as the figures and in the same left → right = bottom → top paint order, with
  no explicit depth, so the at-rest z-order contract holds. It replaces the
  earlier attachment chip on figures. Every allied figure on that slot keeps
  the moment's full details in its tooltip (title, figures, value, historical
  text and polarity rule) appended after the stack summary
  (RISE-0MWTXTO86004BKXJ), and each figure the slot's moment affects paints an
  adjacent signed bonus icon below its strength badge showing the rules-layer
  contribution to that character (a plain allied `+value`, a key figure's
  doubled printed strength, or a two-person moment's named-enemy `−value`),
  cleared and rebuilt on every repaint. Presentation only — no rules, state or
  save-format change.
- **The support read-out names a helper's members (RISE-0MWJP9I3F002SR5B).**
  When a contributing neighbour is a **stack**, the events log names its cards
  individually in stack order — `+5 (3+1+1)` for a 3/1/1 helper — with the arena
  staging **every member** of that stack. The bonus still reads the stack's
  summed base strength **once**, and the summed `strength` remains the fallback
  for a record without per-member detail, so a one-member helper still reads
  exactly its own figure. The face-off panel's support line was removed with the
  summary card (RISE-0MY645K3P000CRV1) and its now-unused text builder
  (`formatSupportReadOut`, `src/TheRisingDamageReadout.ts`) was retired; the
  `SupportBonus` record stays the events log's source (RISE-0MWJPCUQY001WV1G).
- **The strength badge sits top-left.** Every card face (player hand, board,
  adversary hand and adversary board) paints the circular strength badge in the
  **top-left** corner — the one an overlapping stack neighbour never covers —
  so a covered member's strength is never lost behind the next card. The space
  the count pill vacated below the badge is deliberately left **empty**: the
  badge centre/radius, the portrait art region, the accent strip, the name and
  dates bands and the stack-fan geometry are unchanged.

All of this is presentation only: the stack arithmetic, the play order and the
summed totals the rules and the tooltip use stay exactly as the rules above
describe.

## The face-off stage is presentation only

The staging preview, the `Initiate Face-Off?` confirmation gate and the
all-participant arena rows (RISE-0MXUB0ULW007RC7A, RISE-0MXUB0TD90093OOV,
RISE-0MXUB0V7M0068KB9, RISE-0MXUB0VTY000H4T8; parent RISE-0MXU9ZQ8Q004QFNP)
change what the player **sees** before and during a face-off, and nothing about
what it **means**.

**The face-off summary card is removed (RISE-0MY645K3P000CRV1).** The per-slot
face-off indication panel — the container named `face-off-indicator-<slot>` that
printed both sides' totals, each stack's `×N` member count, the per-side support
and damage read-outs, the `WON` / `LOST` / `DRAWN` verdict and the `+N VP`
badge — is gone in normal and reduced motion alike. The producer ruled the duel
animation (the arena reveal, the exchange, the VP fly-in, the discard flight
and the ToneForge SFX) is the presentation and the transcript/events log the
written record. `showFaceOffIndication`, `clearFaceOffIndications` and
`FaceOffIndicationView` are retired; the resolution-indication clear path is
`clearResolutionIndications`, and the shared depth/backdrop constants stay for
the auto-win, both-card VP and final-chance indications, which are unchanged.

**Where the participants come from.** The arena rows and the confirmation preview
read the resolution's own records rather than the display list. A side's
contested members come from the `ImmediateFaceOffStep`'s stack members, and its
supporting cards from `evaluateSupportBonus`'s `SupportBonus.helpers`, expanded
to **every member** of each contributing stack from the record's
`memberStrengths` (bottom → top), with the record's summed `strength` as the
fallback for a one-member helper or a record without per-member detail. The
lower members of a multi-card helper take their **real** card ids from the
resolution record (the exchange's absorption entries and the pre-resolution
mechanics state), so live sprites, ghosts, badges and recorded damage all agree
on the card that took part; the derived `-low` / `-low-<n>` ids remain only a
**presentation-only naming fallback** for a record with neither source, and no
derived id ever feeds the rules layer. A supporter the resolution removes is
staged like any participant and flagged, so the card that took part is visible
and its removal still plays.

**A stack still fights as one body.** A stacked helper contributes its summed
base strength **once**, exactly as the rule above describes; the arena simply
stages each of its members so every card that took part is visible, and the
support read-out still names the stack as `+5 (3+1+1)`.

**The staging fan is the shared stack fan.** The supporting cards do not pile
onto the contested slot: each side fans its own supporters about the slot
centre with the same tilted stack-fan geometry the board's stacks use
(`stackFanSpreads`), budgeted by `supportPreviewFanBudget` from the viewport
edge so the outermost tilted card stays inside the screen. Every staged card
therefore keeps a visible sliver with its top-left strength badge and the
fan's tilt, is raised above the board in fan order while staged, and returns to
its captured resting position, rotation and depth on `No`.

**The confirmation surface is compact and scrim-free**
(RISE-0MY64FNEJ002XHLK). The `Initiate Face-Off?` dialog is a game-local
compact surface in `TheRisingScene`, not the shared `createOverlayDialog`
helper: a small opaque box (`RISING_FACE_OFF_DIALOG_WIDTH` ×
`RISING_FACE_OFF_DIALOG_HEIGHT`, ≈ 400×116) in the lower band below the staged
support fan, with **no** full-screen scrim and no dimming of the tableau. It
opens only after the staging slide has settled (`stageSupportPreview`'s
completion hook), so the staged support cards at the contested slot — both
sides, every member — stay visible while the player answers. Inside it the
contract is unchanged: the exact title `Initiate Face-Off?`, exactly
`[ Yes ]` and `[ No ]`, the box itself interactive so a click inside it never
leaks to the board, and the controller's resolution gate still refusing board,
hand and drag input while it is open.

**What the change does not touch.**

- the **face-off arithmetic** — base strength plus full-strength support, a
  stack's summed member strengths, the total comparison and the exact-tie
  mutual-destruction rule;
- the **symmetric damage exchange** and its absorption order (opposing contested
  stack weakest member first, remainder spilling to contributing supporters);
- **victory points** — the winning side still scores the summed base strength of
  the opposing cards the exchange actually removed, and a mutual wipe still
  scores nothing;
- the **removal scope** — a supporter leaves individually, a survivor keeps its
  reduced strength, and no card is removed wholesale by the presentation;
- the **support sweep** ruleset (`VITE_RISING_FACE_OFF_SUPPORT_SWEEP`) — a swept
  helper is now staged and then leaves visibly, which changes neither whether it
  is swept nor when;
- the **adversary policy** — it never contests a slot whose opposing stack
  contains a member it could never have met, prefers a winnable contemporary
  slot, then an empty slot, then a losing contemporary slot; it is never asked
  to confirm and never stages a preview;
- **undo/redo, the transcript, the autosave cadence and the save format**.

**Cancelling a contest costs nothing.** On `No`, every staged supporting card
returns to the slot it came from, the played card stays at its hand position,
and board, hand, deck, VP, turn state, undo stack and transcript are
**byte-for-byte equal** to the pre-drop snapshot, with no undo command, no
transcript event and no autosave write. The gate is therefore a question about
*whether* to spend the turn, never a change to what a contest would do — and a
stack's eligibility, ordering and summed total are decided before the dialog
opens and are unaffected by the answer.

**Reduced motion loses no information.** The dialog and both of its actions stay
fully operable with no scheduled animation timers, the staged participant set is
the same one the animated path stages, and every attack beat the arena shows in
full motion is carried by the settled paint.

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
| `hold` | Durability: the surviving stack's face-off total (base + support) beats the strongest single adversary champion plus that champion's full-strength support; **`0` under `instantFaceOff`**, where a resolved contest disposes of both sides | `0.25` |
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
| Build flags: support sweep, slot-0 shift, seed for the equal-strength tie-break | `src/TheRisingSupportSweep.ts`, `src/TheRisingSlot0Shift.ts`, `src/TheRisingRules.ts` |
| Adversary stacking policy | `src/TheRisingAdversary.ts` |
| Player-facing copy | `src/help-content.json`, `src/TheRisingHelpContent.ts`, `README.md` |
