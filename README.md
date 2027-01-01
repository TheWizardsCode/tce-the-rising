# 1916: The Rising

_1916: The Rising_ is a single-game distribution of the
[Tableau Card Engine](https://github.com/TheWizardsCode/Tableau-Card-Engine):
a commemorative solitaire timeline game played across the span of Irish
history. This repository builds a launcher that contains exactly one playable
example game — **1916: The Rising** — alongside the core-owned **Gym** (always
present in the engine's game selector).

A playable web build is published automatically to:

**https://thewizardscode.github.io/tce-the-rising/**

See [DEPLOYMENT.md](DEPLOYMENT.md) for how the Pages site is built, released and
verified.

You are a *seanchaí* — a keeper of memory. The spirits of Ireland's past will
speak to someone who listens, but you do not face the Rising alone. An active
**adversary**, drawn from the same 1169–1916 history, contests a **shared
five-slot board** with you. Both sides begin with a **hand of three** cards
(cap five); with the shipped **turn-draw** default each turn opens with the
front card already drawn (when the hand is below the cap and the deck is not
empty), and a turn is settled by a **play, discard, retire or End turn**
action — though a discard leaves the turn open, so you may discard again
before ending it; placement splits on the slot you aim at: an **empty slot** must be **opened
in order** — the card's death year keeps the **whole shared timeline**, player
**and** adversary cards together, in **non-decreasing order left → right** —
while a slot the **other side already holds** is a **face-off**, legal whenever
every card of the play and every member of the opposing stack are contemporaries
— their adult lifetimes overlap — even when that leaves the combined row out of
date order. Every **occupied slot** shows, in its **empty half**, the
years every one of its occupants shares as an adult — `YYYY–YYYY`, or
`No contemporaries` when a legal contest leaves no single common year. The **discard** action is the escape hatch
when no card in hand can be legally placed: **selecting several cards —
moments included — and discarding discards them all as one action**, via a pile
click or by dragging any selected card onto the pile — the drag carries the
selection exactly as it does for a play — and you may discard again (spirits or
moments) before ending your turn. A contested slot resolves **the moment it is formed**, inside the same action:
both sides deal damage equal to their total strength, incoming damage is
absorbed champion-first and then by the contributing supporters, and the higher
total wins. The winner's side scores the summed base strength of the opposing
cards the resolution removed in **victory points**, while the losing side scores
nothing and a **mutual wipe** scores nothing either; an **exact tie** is a
**mutual destruction** — **both cards leave the board** and **neither side
scores**. A drawn stand-off is **presented as a visible mutual clash** on the
arena — both tied cards strike each other and leave together, with the `DRAWN`
read-out painted above the stage — so an exact tie reads as a fight rather than
a silent removal. **Slot 0** scores exactly like every other slot, with no own-card
award; when a build enables the slot-0 shift ruleset, a resolution whose
exchange cleared both slot-0 stacks also compacts the surviving row to the
front — every remaining card shifts to the first occupied slot, closing the
whole leading gap — cascading until slot 0 is uncontested or empty, and a **tie
at slot 0** clears both cards with **no victory points** to either side.
The match ends only when a side can make **no
legal action at all** — no card to place, draw or discard, so its hand and deck
are both empty — and the side with the most **victory points** wins; a level
victory-point standing at that point is a **player win** (the separate
match-level rule, see
[Victory and defeat](#victory-and-defeat)).

## The game

### The adversary

`src/data/adversaries.json` ships **68 adversaries** — one per spirit, grouped
across the same seven era chapters in chronological order (see
[`docs/era-chapters.md`](docs/era-chapters.md)) — each with a
**strength** of 1–3 and a documented date range
inside 1169–1916. Every adversary cites a resolvable source, and a pure
`validateAdversaries` enforces the 1:1 bijection between adversaries and
spirits, and the spirits and adversaries form **one id namespace**: every
figure id must identify exactly one figure, so an adversary whose id equals a
spirit id is rejected with the `id-collides-with-spirit` code. (The two
Ormond figures show the rule: the 3rd Earl spirit is `james-butler-ormond`,
the 1st Duke adversary is `james-butler-1st-duke-ormond`.) Each adversary is
drawn from the occupation's side — Norman and
English invaders, lords deputy, Cromwellian and Williamite commanders, and the
Hanoverian and Victorian administrators, churchmen and informers who upheld
the conquest — so every countered spirit faces the power that opposed it
rather than a figure who fought alongside it. In play the adversary holds a
hand under the same five-card cap, draws for free from its own seeded deck,
and places by a documented deterministic policy under the same
**contested-vs-empty** placement gate as the player: a face-off answers to the
**contemporary-only contest** rule — it never plays into a slot whose opposing
stack contains a member it could never have met, even when its strength would
win the face-off — while
its empty-slot placements stay in shared-timeline order. Inside that limit it
prefers a slot it would win against a contemporary, then an empty (uncontested)
slot, and only when nothing better is legal a slot it would lose against a
contemporary — the player faces no such win-first restraint. It stacks within a
slot it already holds where a stack changes that slot's outcome, and answers a
**contested** slot with one card — except where the player's stack there is
**deep** (two or more cards) and a combined play would **win** that face-off,
the narrowed contest appetite measured in
[`docs/balance/ai-contest-stacking-decision.md`](docs/balance/ai-contest-stacking-decision.md);
a one-card occupant is still answered one card at a time. Its hand
is **hidden information**: held cards render face-down with the adversary's own
orange deck back — the same back its draw deck paints — and are revealed only
once played to the shared board. The same rule covers both sides: a face-down
card paints the back of the deck it came from, so the player's hand and the
deal overlay that flies a drawn spirit into it both show the green player back,
and the adversary's hand and deal overlay both show the orange adversary back.
A card therefore looks the same in the hand as on the deck it came from. Dev
builds add a session-only "Reveal AI Cards" entry to the
Settings panel's Debug Tools section so the hand can be inspected while
debugging; production builds omit it. It keeps the win-first rule (it never
passes over a winning placement, draws only while no placement can win and a
draw is legal, and **discards** when no hand card has a legal placement and no
draw is legal, or while it cannot draw and the best legal placement would lose
its face-off — giving up a card it can never field first, with the
lowest-strength card as the tie-break). Between the draw rung and the discard
rung it may **retire** one of its own **uncontested** timeline stacks to its
discard pile when that retirement unblocks a hand card with no legal ordered
placement **and** the freed slot is likely to be refilled within a short,
documented horizon — a deterministic retake estimate over the remaining deck
(the wall is a win condition, so giving up a slot it cannot replace is worse
than discarding a card it could never play). When the freed slot cannot be
replenished the AI keeps its wall and takes the discard instead. Inside that
rule it reads the five slots as a timeline running
towards 1916: a card whose death year falls in a
slot's date band goes there, its own adjacent death years stay non-decreasing
(support-readable adjacency — the retired +1 chronological bonus is gone), and it treats blocking as a
weighted objective — a winning card whose death date would sweep your placed
cards away outranks a win that merely denies one of them, which in turn
outranks an unblocking placement. The four weights are exported, documented
constants that balance tooling can override without touching policy code.

Where none of the win-first, moment, denial or `instantFaceOff` sacrifice rungs
applies, the adversary no longer settles for a one-ply static ranking: its
fallback placement is chosen by a **bounded, deterministic, reply-aware search**
(`src/TheRisingAdversarySearch.ts`) that walks the adversary's play, the
player's best reply and the adversary's follow-up under a hard per-decision
visit budget, pricing the reply before it commits. It leans towards the card's
own timeline epoch band (an early-slot placement pays an extra epoch penalty,
because a recent card parked early blocks the early cards to its right) and
towards building strength on an own stack (a convex force-concentration term
rewards stacking strength on one slot over spreading cards thin), while the
acting play's placement score enters the search at every ply. The search sees
only public information (it never reads the player's hand or either deck
order), stays pure and deterministic (no `Math.random()`), and reuses the shared
face-off arithmetic and placement gate, so the rules themselves are unchanged.
The design record — analysis, algorithm, cost and fairness contract — lives in
[`docs/ai-adversary-design.md`](docs/ai-adversary-design.md), with the
before/after figures recorded in
[`docs/balance/ai-strength-2026-12-19.md`](docs/balance/ai-strength-2026-12-19.md).

### Core loop

The ordered steps below are the **shipped loop**. One progression mechanic,
`progressiveFaceOff`, ships in the game. The mechanic is still chosen at build
time with the `VITE_RISING_PROGRESSION_MECHANIC` build variable, so two players
of the same build always play the same loop and there is no in-game switch and
no saved preference (see
[Build-time gameplay configuration](#build-time-gameplay-configuration)). It is
**immediate**: a contested slot resolves as it is formed, so there is no grace
turn and no end-of-board resolution. The
[Progression mechanics](#progression-mechanics) section below states its rules.

Under the shipped **turn-draw** default (`VITE_RISING_TURN_DRAW`, on) a turn
opens with the front card of the draw deck **already drawn** into your hand,
whenever your hand is below the cap of five and the deck is not empty. The
automatic draw parks the turn for your whole action window — every action that
was legal at the start of a turn stays legal, including **moving a timeline
stack** and **playing a moment** — and a drawn turn is settled by a **play**, a
**discard**, a **retire**, a **timeline move** or **End turn** (the
**End turn** pass that hands the round to the adversary without acting), so a turn is
never stuck after the draw and never spent clicking the deck. The turn-draw
flag composes with — without depending on — the **draw-and-play** default
(`VITE_RISING_DRAW_AND_PLAY`, on): each flag resolves independently, and the
End turn pass is a general pass that always settles a live turn. The **legacy
build** (`VITE_RISING_TURN_DRAW=false`) keeps the **manual deck click** and has
no End turn button: the draw is a manual action again — under draw-and-play it
does not end the turn, and with that flag off it settles the turn. The actions
are:

1. **Draw** — under the shipped turn-draw default the front card is drawn into
   your hand automatically when your turn opens, gated only by the deck holding
   a card and your hand being below the cap of five (a hand at five must play
   or discard before it can draw again; an empty deck draws nothing and the
   turn opens normally). The deck click is superseded: after the automatic draw
   a second draw in the same turn is refused with the reason that you have
   already drawn this turn. The **legacy build** (`VITE_RISING_TURN_DRAW=false`)
   keeps the **manual deck click** as the draw path: clicking the **draw deck**
   draws the front card into your hand for free, and under the draw-and-play
   default the draw does not end the turn so you may still play or discard
   (with draw-and-play off the draw settles the turn as before).
2. **Play** — select a hand card and click (or drag it onto) a **highlighted
   slot** on the shared board — an empty slot or one that already holds a card.
   What the slot accepts depends on what is already there:
   - **Empty slot (free on both sides)** — you are opening it, so the **shared
     timeline** still binds: the card's death year must keep the **whole board**
     in **non-decreasing order left → right** — later than (or equal to) every
     card to its left and earlier than (or equal to) every card to its right,
     **whichever side placed them**, so the adversary's cards constrain an
     opening placement exactly as yours constrain its. Gaps and equal death
     years are allowed; a slot that would place the card out of order is **not
     highlighted**, and a click or drop there is rejected with a reason naming
     the card that blocks it — from either side of the board.
   - **Contested slot (the other side already holds it)** — this is a
     **face-off**, gated by the
     [contemporary rule](#who-may-contest-a-slot) **alone**: you may contest it
     whenever each card you lay there could have been alive at the same time as
     every member of the opposing stack, win or
     lose, **even when the row around it is out of date order**. A legal
     contemporary contest may therefore leave the combined timeline
     non-monotonic — that is intended (the operator's rule), and it is the one
     case where the row is allowed to read out of order. A contest **you start** is
     confirmed before it resolves and can be cancelled for nothing — see
     [Confirming a contested placement](#confirming-a-contested-placement).
   - **Stacking and combined plays** — a slot you already hold is not closed to
     you: you may lay one card onto your own stack, or lay **several hand cards
     together** into the same slot as the turn's **single action**, whenever
     every card joining the stack overlaps every member already there — and, in
     an uncontested slot, every other card in the play. A slot you already hold
     is a **stack target** gated by that adult-lifetime overlap alone, so the
     death years of cards in other slots never veto the addition — a legal one
     may leave the row out of date order, exactly as a legal contest may (see
     [Stacking and combined plays](#stacking-and-combined-plays)). A **contested**
     slot relaxes only that play-internal pair: each card must still overlap
     **every member of the opposing stack** and your own stack there, but the
     cards of the play need not overlap each other, and a play that cannot meet
     any opposing member is refused before it lands. A multi-card play must land in **one** slot; cards
     spread across different slots cost one action each.

   Existing cards are never re-sorted.
   Clicking the selected card again **deselects** it (a legal no-op) and returns
   you to the draw action, so you can change your mind mid-turn.

   **Guidance, for click and drag alike.** While a card is selected for a click
   or held for a drag, every slot that accepts it is highlighted and every slot
   that does not stays dark. The mark matches what the slot already holds: an
   **empty** legal slot keeps the **full-cell highlight**, while an occupied
   legal slot is marked **above the cards** — an outline glow around the top
   card and a chevron over the cell — whether it holds **your own spirit** (a
   stack target) or an **adversary figure** (a face-off target), so the guidance
   reads the same at any stack depth. The two input paths share one legality
   source (`getValidDropSlots` → `applyPlay`), so they can never disagree. A card that
   **no** slot can take — common under ordered placement — is explained as soon
   as it is picked up, so an empty highlight set is never mistaken for a broken
   control. Releasing a dragged card back over your hand cards cancels the move
   (the card returns, with no rejection feedback); releasing it anywhere else
   that is not a slot or the discard pile explains where a card can go.

   **Compatible hand cards.** While one or more cards are selected, every
   **other** card in your hand whose adult years overlap **all** of the
   selected cards is softly highlighted — a fainter gold variant of the
   selection mark, so a stacking partner reads at a glance without being
   mistaken for another selection. The highlight appears the moment a card is
   selected, survives repaints while the selection is held, and clears the
   moment the selection does; it is presentation only and never changes where
   a play is legal.
3. **Discard** — select one or more hand cards and click your **discard pile**
   (to the right of your hand), or drag **any selected card** onto it: **selecting
   several cards and discarding discards them all as one action**, and the drag
   carries the selection exactly as it does for a play. A moment joins the
   selection like any other card, so several moments — or a mixed clog of
   moments and spirits — can be discarded in one action (a moment is still
   **played** alone, never as part of a multi-card play). A discard does **not**
   consume your turn: the cards move face-up to your discard pile, where they
   stay — never reshuffled into the deck and never counted towards deck
   exhaustion — so your next turn can draw normally, including after discarding
   from the hand cap. After each discard you may discard again (spirits or
   moments) before ending your turn. The discard is the escape hatch when no card
   in hand can be legally placed; a single-card discard is the one-card case of
   the same action, and each card is **animated** to the pile (see
   [Card animations](#card-animations)), so the discard is seen and heard.
4. **Retire** — with no hand card selected, click the **card face** of one of
   your own timeline stacks to select the **whole** stack, then click your
   **discard pile** — or drag the card onto it — to retire the whole stack
   face-up to your discard pile as that turn's single action. Retiring **spends
   your turn**: the cards never return to the deck and never count towards deck
   exhaustion, and your next turn proceeds normally. A **contested** slot's card
   cannot be retired — its slot is settled by the face-off, so the retire is
   refused with the reason. An **empty** slot area still plays your pending hand
   selection, while dragging a hand card onto your own slot still stacks it
   there; the hand selection and the timeline selection are mutually exclusive
   (see
   [Moving or retiring a stack on the timeline](#moving-or-retiring-a-stack-on-the-timeline)).
5. **End turn** — the **End turn** button (above your discard pile) exists
   when the turn-draw ruleset is on. It is a **general pass**: press it when
   nothing in hand is worth placing and you do not want to discard a card you
   want to keep, and your turn settles and the round passes to the adversary
   without drawing or moving a card (one undo step restores the previous turn).
   It is enabled whenever it is your turn and no draw, discard, retire or
   face-off presentation is in flight, and a press while one of those is still
   playing is refused with the reason. The legacy build has no End turn button.
6. **Adversary turn** — after your action settles, the adversary draws, plays or
   discards by its deterministic policy, obeying the same hand cap and the same
   contested-vs-empty placement gate; it discards when no hand card has a legal
   placement and no draw is legal, or while it cannot draw and the best legal
   placement would lose its face-off.
7. **Immediate resolution** — a contested slot resolves **the moment it is
   formed**, inside the same action and with no grace turn and no end-of-round
   beat: each side's **stack** compares **total strength** — the **summed base
   strength** of its members plus the **full base strength** of every
   contributing adjacent same-side stack (see
   [Supporting actors](#supporting-actors) and
   [Stacking and combined plays](#stacking-and-combined-plays)) — and the
   higher total wins. The contest is a **simultaneous damage exchange**: each
   side deals damage equal to its total to the other, win or lose. Incoming
   damage is absorbed by the opposing contested **champion stack first**
   (weakest member first), and any remainder spills to the opposing
   **contributing supporters** (weakest first); a member reduced to zero leaves
   the board (a supporter individually) and a survivor keeps its reduced
   strength. The **losing contested stack leaves whole**, and the winner's side
   **scores its summed base strength** — plus any contributing supporter the
   damage or the build-time **support sweep** also removed — in victory points
   at one point per point of strength. The losing side scores nothing, and a
   **mutual wipe** — the exchange destroyed the winning side's own contested
   stack too — scores nothing either. On a defeat the support sweep additionally
   removes the losing side's contributing supporter stacks (see
   [Supporting actors](#supporting-actors)). An **exact tie** is a **mutual
   destruction**: **both stacks leave the board** and **neither side scores**.
   **Slot 0** scores exactly like every other slot — there is no own-stack
   award. When a build enables the slot-0 shift ruleset, a slot-0 resolution
   whose exchange cleared both stacks also **shifts every remaining card to the
   first occupied slot** — the surviving row compacts to the front (closing the
   whole leading gap, so slot *n* moves to slot *n*−*k* and the top *k* slots
   empty); if that shift contests slot 0 again it resolves again, **cascading**
   until slot 0 is uncontested or empty. A **tie at slot 0** removes both stacks
   with **no victory points** to either side and still shifts when the ruleset
   is on. A stack that sits alone in a slot scores nothing on its own: points
   come only from won face-offs.

### Reordering your hand

Drag a single hand card **left or right inside the hand row** — keeping the pointer on the row, not over a timeline slot or the discard pile — and release it over a different slot to reorder your hand. The row previews where the card will land, the cards slide into their new places on release, the order is kept for the rest of the session (and in the save), and releasing on the card's own slot changes nothing. Reordering is **purely presentational**: it never spends your turn, never plays or discards a card, and is distinct from drag-to-play (release on a highlighted slot) and the drag-back-to-hand cancel (release with no target). One undo restores the previous order.

### Stacking and combined plays

A slot may hold a **stack** of one side's cards — several of your spirits, or
several of the adversary's — rather than a single card. Two or more same-side
cards share a slot when every pair of them could have been alive at the same
time: each candidate must share an adult year with every card already in the
stack and — in an **uncontested** slot — with every other card in the play (the
same `birth + 20` → `death` windows as the
[contemporary rule](#who-may-contest-a-slot)). A **contested** slot (one the
other side already holds) is a face-off, and there only the **play-internal
pair** is relaxed: every card of the play must still share an adult year with
**every member of the opposing stack** and with **every member of your own
stack** in that slot, but the cards laid together need not share one with each
other. The gate checks the **whole opposing stack**, not just its top card, so a
play that cannot meet a buried member is refused before it lands and an
**impossible contest can no longer be formed**. The rule
is **symmetric** — the adversary plays by the same gate — and an uncontested
stack still reads as figures who could all have been alive at the same time.
There is **no depth cap** — only the hand, the deck and the five-slot board
limit a stack.

**One action, one slot.** Select two or more hand cards and click the target
slot — the exposed cell **or** the card(s) already standing in it, which
answer exactly like the slot they occupy (RISE-0MWBX8G3M004PTKD) — or drag any
one of the selected cards onto it, to lay them **all at
once** as the turn's **single action** — the extra cards are not free, and a
play never spreads across slots (playing into two different slots stays one
action per card). The play is **atomic**: if any card fails a gate, nothing is
placed and the hand is unchanged. The members are laid in a fixed order —
strength descending, the later-dying card on top of an equal-strength pair,
then card id — so the stack, its undo step and the adversary's own stack are
reproducible.

**One body, one bonus.** A stack fights as one: its **base strength is the
sum of its members' strengths**, and a neighbouring stack lends
[support](#supporting-actors) once with its summed base strength (the retired
+1 chronological bonus is gone, RISE-0MVTU0HG7002DZWM). The winner's side
scores the summed base strength of the opposing cards the resolution removed
in victory points.

**The exchange decides what leaves.** The losing contested stack leaves
**whole** — never half of it — and the symmetric exchange then removes the
winning side's members, and either side's contributing supporters,
**individually** as the damage takes them to zero: weakest member first, and a
survivor keeps the reduced strength the damage left it with. On a defeat the
build-time support sweep also removes the losing side's contributing supporter
stacks (see [Supporting actors](#supporting-actors)); a card the damage already
removed is never swept twice. A stack counts as **one occupant** of its slot
for the end condition. Its timeline year is its **latest member death year**
(`max` over the members), so an early-dying card riding a later-dying
stack-mate stays in play past its own death year.

**How the surfaces read.** Your hand is a **straight, non-overlapping row** of
full card faces — no fan, no tilt, no card covering another — so every hand
card's name, dates and strength badge are readable at rest. The **timeline
row** spreads the five slots across the board band with a reserved margin at
each end, so the row fills the space the band already owns and an end slot's
stack still stays clear of the band edge; the band is itself centred on the
viewport, so the row's envelope midpoint sits on the viewport midpoint (like
the hand rows it lines up with — RISE-0MW0UUYAT008JYDD). A board slot's **stack** is what
fans: it lays out as the engine's **centred hand row**, so a three-deep stack
puts its middle member upright on the slot centre with the outer cards fanned
equal and opposite either side, and a two-deep stack fans one card left and one
right about the centre. Every member is **tilted** in proportion to its offset
from the row centre (0° on the centre, up to 19° at the ends — the shipped 4°
cap plus the producer's "another 15 degrees"), so the stack reads as a fanned
pile. The step aims at **twice** the strength badge's width (the producer's
"double their spacing") and is clamped by the slot cell, the inter-slot gap and
the band's end margin, so a shallow fan spreads as far as the row allows and
deeper stacks close up — never leaving the slot cell or overlapping a
neighbouring slot's cards. **Every card in a stack — the top card included —
shows its own
strength** in its top-left badge, and no card face carries a count pill, so each
card reads as its own contributor instead of part of a summed blob. The stack's
**summed strength** and its depth stay discoverable in the card **tooltip**
(hover any member: every member's strength, the total and the representative
year), and the events log names each contributing helper the same per-member
way — `+5 (3+1+1)` when a 3/3/1 neighbour stack lends +2 — so dropping the face
total loses no face-off information. (The per-slot face-off summary card that
used to repeat these totals is removed, RISE-0MY645K3P000CRV1.)
At rest every overlapping grouping follows one pinned **z-order contract**:
**left → right = back → front** — a hand row (either side) steps its depth by
index, a stack fan's members ascend left → right with the top member painted
last, and the timeline slots paint left → right — so the rightmost card is
always the one on top and readable at a glance; the only exception is a card
deliberately popped forward by hover to view it (RISE-0MWBXMJXW0089NDF).
Presentation only: the straight hand and the fanned stack never change the
rules, the hand cap, the deck column or the board.

### Moving or retiring a stack on the timeline

A stack already on the shared board can be **moved to an adjacent slot** or
**retired to your discard pile** as the turn's action. Click or tap your own
stack's **card face** to select it — an **empty** slot area still plays your
pending hand selection, and dragging a hand card onto your own slot still stacks
it there; the two selections are mutually exclusive. The selected stack is
outlined, every **adjacent completely-empty slot** — one slot earlier or one
slot later, with no card from
either side — is highlighted as a move target, and, while the stack is
**uncontested**, cyan rings mark every member a retire would remove. The
**destination** then decides the action:

- **Move** — tap a highlighted slot, or drag the stack onto it. Both gestures
  route through the same `move-timeline-card` legality seam
  (`canMoveStackOnTimeline` / `moveStackOnTimeline`), so a tap and a drop can
  never disagree.
- **Retire** — click your **discard pile**, or drag the stack onto it. Both
  gestures route through the same `retire-spirit` transition and its shared
  eligibility predicate, so the drop acceptance, the ring affordance and the
  click rejection cannot disagree either.

Both destinations are read from the same legality seam, so the highlight, the
drop acceptance and the click rejection always agree about which gesture a
position offers, and a release anywhere else explains both destinations rather
than guessing.

Either gesture **replaces** your play or discard for that turn — it is your one
action. A move is legal only into a **directly adjacent, completely empty** slot:
a slot holding any card, yours or the adversary's, is rejected with the reason,
and an adversary stack is never yours to move. A **multi-card stack moves as a
unit** (no partial-stack moves) and the slide animates every member together. A
retire needs an **uncontested** stack — a contested slot is settled by its
face-off, so a retire there is refused with that reason — and the **whole stack**
flies, in stack order, face-up to your discard pile, where it stays: never
reshuffled into the deck and never counted towards deck exhaustion. Tapping the
selected stack again (or pressing **Escape**) cancels. Like a play, both gestures
are refused while an end-of-round resolution is still playing. Each is one undo
step, neither triggers a cascade, and each is recorded in the same turn history
as a placement.

### Right-click menu

Right-clicking one of your own cards opens a menu **at the cursor** that shows
that card's details and offers only the actions the rules allow, so reading and
acting on a card no longer needs a remembered gesture. It is the pointer route
to the same facts the card tooltip carries and the same transitions the click
and drag paths commit: the model is `src/TheRisingContextMenu.ts` and the
overlay, placement, focus, dismissal and teardown are the engine's shared
`ui/ContextMenu` component (`ContextMenuView` / `ContextMenuSceneController`), so
neither re-implements a rule.

- **Hand card** — the menu repeats the tooltip's facts (name, dates, era,
  strength, description) and lists one **Play to Slot N** entry for each slot
  the pending play may legally occupy, followed by **Discard**. Slot labels are
  **1-based**: `Slot 1` is timeline index 0. When the right-clicked card is part
  of a pending multi-card selection, the whole selection is the unit — the same
  rule the drag and click paths apply.
- **Timeline stack** — the menu shows the top card's facts plus the stack
  summary (every member's strength, the summed total and the representative
  year) and lists **Move up** and/or **Move down** when the adjacent slot is a
  legal destination, plus **Discard** (retire) when the uncontested stack may
  retire. **Move up** moves the stack one slot to the **right** on the
  timeline — the next **higher-numbered** slot, a later time period (a stack in
  Slot 3 moves up into Slot 4) — and **Move down** moves it one slot to the
  **left**, the next lower-numbered one (an earlier time period); the whole
  stack is the unit, whichever member is right-clicked.

Choosing an entry applies exactly the same state transition, undo step,
transcript entry, animation and settle as the equivalent click or drag, then
closes the menu; a rejected action surfaces the existing reason above the board
and leaves state unchanged. The game consumes its own mouse press and
release inside an open menu (`src/scenes/TheRisingContextMenuPressGuard.ts`,
an interim guard until the engine's component does it), so the press on an entry
never reaches the game input layer beneath it: the card behind the menu is not
selected and the choice is never lost to a pass-through repaint. The menu
dismisses **without changing state** on
**Escape**, a left- or right-click outside it, a right-click on another card
(which re-opens for that card), a board repaint or the card leaving play, and
window blur or a hidden tab. It is always clamped fully inside the viewport —
the tooltip's flip-and-clamp rule — and right-click never starts a drag, changes
the hand selection, arms a timeline stack or spends a turn. The native context
menu is suppressed over the board, adversary cards and face-down backs offer no
menu, and the help panel's **Right-click Menu** section carries the same copy.

### Progression mechanics

The progression mechanic is chosen when the game is built, so it is identical
for every player of a build. Exactly one mechanic is selectable,
`progressiveFaceOff`; the build variable keeps its single-value plumbing so a
future mechanic can be added without a new in-game switch. The rules layer
stays pure and deterministic, which is what makes seeded matches and balance
sweeps reproducible.

**`progressiveFaceOff`** (the shipped mechanic) — the immediate conveyor loop:
there is
**no grace turn, no end-of-board resolution and no clock**. A slot contested by
a placement resolves the moment it is formed: the higher total strength wins
and the winner's side scores the summed base strength of the opposing cards the
resolution removed at one victory point per point of strength, while the losing
side scores nothing and a mutual wipe scores nothing either. Both sides also
deal damage equal to their total strength, absorbed champion-first and then by
the contributing supporters (see [Core loop](#core-loop)). An **exact tie is a
mutual destruction**: **both cards leave the board** and **neither side
scores**. **Slot 0** scores exactly like every other slot, with no own-card
award. When a build enables the slot-0 shift ruleset, a slot-0 resolution whose
exchange cleared both stacks removes them and the surviving row compacts to the
front — every remaining card shifts to the first occupied slot (closing the
whole leading gap, so slot *n* moves to slot *n*−*k* and the top *k* slots
empty); if the shift contests slot 0 again it resolves again, cascading until
slot 0 is uncontested or empty. A **tie at slot 0** removes both cards with **no
victory points** to either side, and the shift still happens when the ruleset
is on.

**`instantFaceOff`** is retired. The disposal mechanic used to be selectable
behind the same build variable, but it measured a **0.908** player win rate and
a **13.44** VP spread — far outside the accepted envelope (win-rate floor 0.38,
VP-spread ceiling 1.9) — and the retune epic's lever search found no authorised
lever that reaches the 0.40–0.60 band without collapsing the victory-point
economy. The producer ruled it **retired, not retuned**: a build that sets
`VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff` plays `progressiveFaceOff` and
reports one diagnostic that names the retirement. The mechanic's rules and
committed evidence are retained as measurement-only history, never as a
description of the shipped game; the ruling, the lever frontier and the
reversal path are recorded in
[`docs/balance/instantFaceOff-retirement-decision.md`](docs/balance/instantFaceOff-retirement-decision.md).

The in-game **Help → Progression Mechanics** and **Help → Face-off Damage
Exchange** pages state the same rules with the live constants of the build.

### Who may contest a slot

A slot may only be **contested** by figures that could have been alive at the
same time: each card of the contesting play and **every member of the opposing
stack** must share an adult year. Each figure's **adult lifetime** is the
inclusive window from `birth + 20` to `death` — from the year the figure turns
twenty until its death year, with no upper age cap (RISE-0MVXW2HRT000GO5E) — and
two lifetimes count as overlapping when they share even a single year, the
`birth + 20` and `death` boundary years included. A figure who died before
turning twenty has an empty window and can never contest a slot.

**Contested placements answer to this rule alone** (RISE-0MVPAAGM3008OJAB): a
face-off is legal whenever each contested card's lifetime overlaps **every
member of the opposing stack**, whatever the death years of the cards in other
slots — so a contemporary contest may leave the combined row reading out of date
order (Anna Parnell d. 1911, Michael Davitt d. 1906 contesting the slot beside
her, Edward Carson d. 1916 beyond). The death-year ordering rule binds
**empty** slots only: the row you *open* is the timeline the reader follows, and
a face-off is decided by whether the contested cards and every member of the
opposing stack could have met. Because the gate reads the whole opposing stack,
an **impossible contest can no longer be formed**. See [Core loop](#core-loop)
for the placement rules themselves.

The rule is **symmetric**: it gates the player's `canPlaceFromHand` and the
adversary's `adversary-play` transition alike, and both sides refuse an
impossible contest with the same reader-facing reason. It decides only whether
they could have met, never who would win — the player may contest any slot whose
opposing stack they could have met in full, win or lose. The adversary
additionally never plays into a slot whose opposing stack contains a member it
could never have met, even when its strength would win the face-off; inside that
limit it prefers a slot it would win against a contemporary, then an empty
(uncontested) slot, and only when nothing better is legal a slot it would lose
against a contemporary.

**Stacks and coexistence.** A stack accepts a new card only when the
coexistence gate passes **member against member**: the candidate must overlap
the adult lifetime of **every** card already in the stack it joins and, in an
uncontested slot, every other card of the same play. In a **contested**
slot the play's cards instead each have to overlap the opposing stack and your
own stack there — the cards of the play need not overlap each other — so a
single impossible required pair makes the whole play illegal either way. The
**void-slot** guard is widened the same way: a contested slot whose two stacks
contain any impossible pair resolves **void**, with no battle, no victory points
to either side and neither stack removed.

**Birth-year semantics.** A card's `dateRange.from` is its birth year — the
figure's documented year of birth, or a flagged estimate — and `dateRange.to`
is its death year. An estimated birth is always displayed circa-marked (a
`c. ` prefix on the card face, e.g. `c. 1211–1261`), and the `birthEstimated`
flag and the label must agree in both directions, so a guess is never presented
as a record and a record is never hedged as a guess. The card face renders
`dateRange.label` as authored on both spirit and adversary faces, so the circa
marker the data carries is exactly what the player sees.

**Void-slot legacy guard.** The placement gates make a non-contemporary
contest unplayable in normal play, but face-off resolution still defends
against a legacy save or a hand-built board that predates the rule: a contested
pair that could not have coexisted resolves as **void** — no battle, no victory
points to either side and neither card removed. A board card without a birth
year (a legacy or synthetic
fixture) cannot be proven impossible, so it is treated as contestable.

### Supporting actors

A champion facing off can call on its neighbours: each **immediately adjacent**
card on the **same side** — one slot left or right, so at most two helpers for
a middle slot and one for an end slot — whose adult lifetime overlaps the
champion's own adult lifetime (the same `birth + 20` to `death` windows as the
[contemporary rule](#who-may-contest-a-slot)) lends its **full base strength**
to the champion. There is **no cap and no halving**: two strength-1 helpers add
2, one strength-3 helper adds 3, and a `3 + 1 + 1` side totals **5**. A
neighbouring stack contributes **once** with its summed base strength (a 3/1/1
neighbour lends 5). It is the **only face-off modifier** — the +1 chronological
bonus is retired (RISE-0MVTU0HG7002DZWM) — it applies to the adversary's
champions exactly as it applies to the player's, and the adversary policy
evaluates the same bonus when it judges a slot, so the AI's winning and losing
judgements never disagree with the resolver.

**Support is participation, not rescue.** The credited strength is part of the
side's total **and** of the damage that side deals to the opponent, so
supporting cards are active participants: the damage exchange can remove a
supporter individually, and a survivor keeps its reduced strength. Support never
scores VP by itself — only the winning side scores, from the opposing cards the
resolution removed. On a defeat the build-time **support sweep** ruleset
(`VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, on by default — no in-game switch, no
saved preference) also sweeps the losing side's contributing adjacent-slot
supporter stacks whole; the **winning** side's supporters are only removed by
damage. A card the damage already removed is never swept twice.

Worked examples (pinned by the rules tests): a champion of strength 3 with two
strength-1 helpers totals **5** and deals 5 damage; an adversary champion of
strength 4 with one strength-3 helper totals **7** and deals 7 damage back. A
champion of 3 with a single strength-3 helper totals **6** — the full helper
strength, not the retired `ceil(3 / 2) = 2`. A strength-2 attacker facing a
strength-2 champion with a strength-1 helper is a **mutual wipe**: the defender
totals 3 and wins, yet the attacker's 2 damage takes the defending champion to
zero, so **both champions leave**, the untouched helper stays in its own slot,
and neither side scores.

**How the read-out names a helper.** The events log names each contributing
helper's **per-member** strengths in stack order — `+5 (3+1+1)` for a 3/1/1
neighbour stack — rather than one summed figure, so the recorded read-out
matches the arena, which stages every member of that stack
(RISE-0MWJPCUQY001WV1G; the face-off panel's support line was removed with the
summary card, RISE-0MY645K3P000CRV1). A stacked neighbour still contributes
**once** with its **summed base strength**, and a one-member helper still reads
exactly its own strength. The read-out is presentation only — the totals, the
victory points and every removal rule are unchanged.

**Balance note.** Full-strength support and the symmetric exchange were
introduced together (`RISE-0MWKP0SOS003607R`). Producer ruling A
(RISE-0MVZEOVQG0075XSU) set the accepted envelope for the current game to a
player win-rate floor **0.38** and an average VP-spread ceiling **1.9**. On the
shipped symmetric damage-exchange ruleset the only selectable mechanic,
`progressiveFaceOff`, measures **0.524** win rate with a **1.40** VP spread —
inside the envelope. The retired `instantFaceOff` measured **0.908** with a
**13.44** spread; that breach is recorded as **resolved by retirement**
(RISE-0MWXFK94X0035KEA) and belongs to the retired mechanic's own era, never to
today's reading (see
[`docs/balance/instantFaceOff-retirement-decision.md`](docs/balance/instantFaceOff-retirement-decision.md)).
The earlier
final-tree figures (0.348 / 0.580) predate that rules change and are kept as
history in [`docs/balance/contested-slot-gate-cadence-decision.md`](docs/balance/contested-slot-gate-cadence-decision.md).
See [`docs/balance/README.md`](docs/balance/README.md) for the regenerated
tables and
[`docs/balance/face-off-damage-exchange-decision.md`](docs/balance/face-off-damage-exchange-decision.md)
for the ruleset replacement itself.

### Confirming a contested placement

A face-off **you start** is confirmed before it happens
(RISE-0MXUB0TD90093OOV, parent RISE-0MXU9ZQ8Q004QFNP). When the play you drop is
a **prospective** contest — the target slot already holds adversary cards and
your play joins them — `TheRisingTurnController` applies the play to a
**provisional** state, reads both sides' contributing support through the rules
layer's own `evaluateSupportBonus`, and only then decides. An uncontested
placement commits straight through `commitLegalPlay` exactly as before; a
contested one opens the gate **before any state, transcript, undo or
presentation work**.

- **Staging preview** — every member of both sides' contributing support stacks
  (`SupportBonus.helpers`, expanded bottom → top) slides from its own slot to the
  contested slot, **fanned per side around the slot centre** through the shared
  stack-fan geometry (`stackFanSpreads`, budgeted by `supportPreviewFanBudget`
  against the viewport edge), so each supporting card reads as its own card —
  its sliver, its top-left strength badge and the fan's tilt — instead of
  stacking behind its neighbours. The staged cards are raised above the board
  in fan order while staged; the preview is rules-sourced: the staged set **is**
  the set the resolution will read, never a reading of the display list. The
  dialog opens only once the staging slide has settled
  (`stageSupportPreview`'s completion hook), so every staged card is in place
  when the question appears.
- **The dialog** — `Initiate Face-Off?` is a compact, scrim-free confirmation
  surface (RISE-0MY64FNEJ002XHLK) rather than a full-screen modal: one
  HUD-parented container holding a small opaque box
  (`RISING_FACE_OFF_DIALOG_WIDTH` × `RISING_FACE_OFF_DIALOG_HEIGHT`, ≈ 400×116)
  anchored in the lower band below the staged support fan, with **no**
  full-screen scrim, so every staged support card at the contested slot stays
  visible while you answer. It carries exactly `[ Yes ]` and `[ No ]` actions,
  its box stays interactive so pointer input inside it never leaks to the
  board, and it is destroyed as a unit on either choice and on scene shutdown.
  Board, hand and drag input is refused while it is open.
- **`Yes`** stops the preview tweens and continues through the existing
  `presentContestedPlacement` sequencer unchanged — the same beats, transcript,
  VP, damage, removals and autosave behaviour.
- **`No`** plays the return beats (`returnSupportPreview`): every staged card goes
  back to the slot it came from, the played card stays at its hand position and
  the gate is released. Board, hand, deck, VP, turn state, undo stack and
  transcript are unchanged, no undo command is created, no `placement` or
  `face-off` transcript event is recorded and there is **no autosave write**.
  Cancelling costs nothing, so the turn can be spent differently.
- **The adversary does not ask.** The gate is conditional on player initiation; an
  adversary-initiated face-off keeps its existing direct sequence and the
  sequencer's initiator parity still holds.
- **Reduced motion** keeps the dialog and both actions fully operable with no
  scheduled animation timers, and stages the same participant set statically, so
  no information depends on motion (RISE-0MXUB0VTY000H4T8).

The headless harness installs no `onFaceOffConfirmation` hook and so keeps the
direct sequence: the gate asks a question about spending the turn, and is never a
rule.

### Key moments

A **moment** is a second card type that records *something a figure did* — a
point in time at which a spirit or an adversary acted — and is played onto a
**timeline slot**, where it strengthens the characters there. Each side has
its **own moments deck**, and drawing from your deck may yield **either a
figure or a moment** (see
[`docs/key-moments-design.md`](docs/key-moments-design.md) for the mechanic's
full design, its card anatomy, the worked arithmetic and the adversary's
moment judgement).

Playing a moment is the turn's **single action** — it replaces draw, play or
discard, and a play gesture over a selection holding a moment plus anything else
is refused (a moment is never stacked into a multi-card play). A moment still
joins the pending hand selection like any other card, though, so several
unusable moments (or a mixed clog of moments and spirits) can be **discarded**
together in one action. A moment is placed under the same **year** rules as a
character: its
authored year is a **single-year window** (`[year, year]`, with no maturity
offset), so it may open an empty **timeline slot** in shared timeline order or
join a slot its owner already holds, but it may **not** be placed into a slot
held by the enemy — a moment cannot contest a face-off. A moment occupies its
owner's side of the slot, and at most **one moment per slot** may stand
(across both sides).

**A moment on a slot lifts every allied character there.** Its authored value
is added to **every allied character on that slot** — including characters
played there later — and the bonus is recomputed from the slot's current
occupants. The moment's **key figure** — its named participant on the card's
own side — has its own printed base strength **doubled** in place of that
bonus, and a two-person moment's **named enemy** — the other participant —
loses the authored value from its base strength when it stands on that slot's
opposing side. A **single-person** moment is **positive-only**: every allied
character on its slot gains its value and never loses strength, and a
single-person moment names no enemy, so it debuffs no one. A **concession**
moment is a spirit-side card naming one **adversary actor**: every allied
character on its slot gains `+N` strength, and **every adversary on the slot**
— the named actor and every other adversary there — loses `N` strength from
base.

**A moment is not a character.** It never counts towards the whole-timeline
wall victory and it never lends support. It is **not a face-off modifier** and
never enters the support bonus (see [Supporting actors](#supporting-actors));
its adjustment is a change to the affected figures' **base strength**, in the
same way stacking sums its members' base strengths, so it raises the victory
points a losing card concedes and is consumed by the symmetric damage exchange
on the same terms (a figure reduced to zero leaves the board).

**An undefended moment is swept when the enemy takes the slot.** When an enemy
character is placed onto a slot that holds a moment and **no allied
characters** of the moment's owner, the moment is **swept from play to its
owner's face-up discard pile with no battle** — no face-off is resolved and no
victory points are awarded. A moment on a slot where an allied character
stands is not swept: the enemy placement resolves as a normal face-off. A
moment whose last allied character leaves through a face-off stays on its
slot (inert) until the next placement.

**Polarity is read from the card's own side.** A two-person moment's own-side
participant is the **key figure**, whose printed strength is doubled in place
of the bonus, and the opposing participant is the **named enemy**, which
loses the authored value when it stands on the slot's opposing side — so a
**spirit card** reads key figure spirit doubled / named enemy adversary `−N`
and an **adversary card** mirrors it key figure adversary doubled / named
enemy spirit `−N`. A **concession** moment is spirit-side and has no key
figure: its allied spirits on the slot read `+N` and its adversaries there
(the named actor among them) read `−N`.

The adversary plays moments too, under its existing win-first deterministic
policy: it never passes over a winning placement to play a moment, and
otherwise it plays the moment its **weighted-score judgement** prices highest
(slot-targeted: the allied aura swing, the key-figure doubling, the
named-enemy debuff and a sweep penalty on an undefended slot), with the
moment's **mirrored polarity** read from the card as written.

**The shipped decks.** Each side's moments deck ships a curated 10–15 sourced
moment cards (24 in total — 13 spirit / 11 adversary until the two replacement
adversary cards land) spanning all seven era chapters — see
`src/data/moments.json`, mirrored as `MOMENT_CARDS` in `src/TheRisingContent.ts`
and validated by `validateMomentCards`. The deck is deliberately scarcer than
the 68 figures per side: mostly single-person `+1` boosts, with a minority of
`+2`, a few two-person `+N`/`−N` cards and one spirit-side **concession** card
(`moment-peel-emancipation`), and no figure appears on more than
one card.

**In play.** A session's deck is a composed draw stream: a side's seeded figure
shuffle with that side's moments interleaved at deterministic seeded positions
(`composeDrawStream`). Because each side's deck is 68 figures plus its own
moments deck (13 spirit / 11 adversary until the replacement adversary cards
land), roughly **one draw in six** yields a moment, so the second card type is a real
presence in every match rather than a rules-only concept. The same seed
reproduces the same composed deck, and filtering the moments out restores the
figure order unchanged.

**The card face and tooltip.** A moment card reuses the figure card's 132×163
face and badge/portrait/text-band anatomy, but has **no dates band** — a moment
is an event, not a lifespan. Its top-left badge shows the signed value (`+N`,
or `±N` for a two-person or concession moment); its art region shows the participant
portrait(s), with a single participant filling the region and a two-person
moment splitting it into side-by-side portraits — spirit left with `+N`,
adversary right with `−N`. The text band carries the moment text with the value
written into it. Resting the pointer on the card (or pressing and holding, on
touch) shows the card tooltip after the shared hover-intent dwell — 1 s with a
mouse, 0.5 s for a touch hold, so sweeping across faces never flashes tooltip
text (RISE-0MWNEACUU009KOTH): the full historical text, the figures involved and
the polarity rule. Once it is up, the tooltip keeps following the pointer across
the same card while the pointer stays on it. Once a moment is played onto a
slot, it stands on that slot **as a card face in its side's stack/fan** — below
the slot centre for the player and above it for the adversary, in the same fan
order and z-order as every other card there — rather than as an attachment chip
on a figure (RISE-0MX2DW63R0026YEP). Every allied figure on that slot still
carries the moment's details in its own tooltip — appended after the figure's
facts and, in a stack, after the stack summary — so a player can read what the
slot's moment does without a separate surface (RISE-0MWTXTO86004BKXJ). Each
figure a slot-bound moment affects also paints a small signed `+N`/`−N` bonus
icon directly below its strength badge, listing the value the rules-layer aura
contributes to **that specific character** (the plain allied `+value`, a key
figure's doubled printed strength, or a two-person moment's named-enemy `−value`
on the opposing side), for both the player and the adversary; the main badge
keeps the figure's own base strength (`authored − attrition damage`, the moment
not folded in). The shared metrics live in `src/scenes/TheRisingCardFace.ts`,
the aura read in `src/TheRisingRules.ts` (`slotMomentContributionForFigure`)
and the tooltip composition in `src/TheRisingCardTooltip.ts`.

The in-game **Help → Key Moments** page states the same rule in player-facing
language (RISE-0MWJ74O1E009NYXW).

### Victory and defeat

How a match ends is part of the shipped `progressiveFaceOff` rules (see
[Progression mechanics](#progression-mechanics)): a side can make **no legal
action at all** — no card to place, draw or discard, so it has an empty hand
and an empty deck — or a single side completes the **whole-timeline wall** (a
character in every slot; RISE-0MW7V58ZP0058NMI). The old last-slot trigger is
gone. A completed wall no longer ends the match on the action that builds it:
the opponent is granted **exactly one final turn** to break it (the *final
chance*, RISE-0MX1TBYQ4005NWI3). A face-off **win or an exact tie** into a wall
slot breaks the wall and play continues; a loss, or any turn that leaves the
wall standing, forfeits and the match settles at the end of that turn — the wall
both ends and decides the match only once it is unanswered.

Victory points come from **won face-offs**: a won face-off scores the summed
base strength of the opposing cards the resolution removed (each member 1–3 —
the support bonus never scores VP), which is the losing contested stack plus any
contributing supporter the damage or the support sweep also removed. The losing
side scores nothing, a **mutual wipe** scores nothing, and slot 0 scores exactly
like every other slot. Neither side scores merely for playing a card, and a
stack sitting alone in a slot scores nothing. The side with the most victory points wins, and
a **level victory-point standing** at the end of the match is a **player win** —
the **match-level** outcome rule, which is **distinct from** a drawn duel: a
drawn face-off was already resolved on the board as a **mutual destruction**
(both cards gone, neither side scoring), so it never carries over into this
standing. Both totals render in the HUD. The confirmed match outcome is
the pure `evaluateConfirmedMatchOutcome`; the retired timeline-completion and
Insight-target solitaire helpers, the Memory/Insight economy and the
conversation mechanic have all been removed.

A build can also play the **timeline-victory** ruleset
(`VITE_RISING_TIMELINE_VICTORY`, on by default — see
[Build-time gameplay configuration](#build-time-gameplay-configuration)). A
side that holds **at least one of its own characters in every slot** then wins
the match **regardless of the victory-point balance**. A completed wall grants
the opponent **one final turn** to break it (RISE-0MX1TBYQ4005NWI3): a face-off
**win or an exact tie** into a wall slot breaks the wall and play continues,
while a turn that leaves the wall standing ends the match at its end — building
the whole timeline (“a wall across history”) is a near-win the opponent can
still answer, not an instant result. When both sides control the timeline, or
neither does, the victory-point rule above decides — including the level
standing as a player win — while a timeline-control win is decisive even with
level totals.

The **expected balance effect** of the drawn-duel rule is recorded in
[`docs/balance/tie-neutral-disposal-decision.md`](docs/balance/tie-neutral-disposal-decision.md):
mutual destruction **thins the board** faster and **removes the player-favoured
stalemate** (a draw used to hand the player the slot and its VP), measured on the
committed 1,000-seed sweep
([`rising-sweep-1000-progressiveFaceOff-tie-neutral.md`](docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.md)).

The shared board's card faces span seven era chapters, from the Norman landing
(1169) to the Road to the Rising (1913–1916) — the canonical chapter ids,
titles and spans are listed in [`docs/era-chapters.md`](docs/era-chapters.md) —
and the roster deliberately mixes
Gaelic, Old English and Anglo-Irish figures across communities.

### End-of-match dialog

When the match ends — a side can make no legal action at all (an empty hand
and an empty deck), or a completed whole-timeline wall that survived the
opponent's single final chance — the
result is presented in a **dialog centred on the game
viewport**. The dialog appears only after the deciding face-off beats finish, so
the face-offs stay readable first (see
[Face-off resolution feedback](#face-off-resolution-feedback)).

It is built from the shared engine overlay (`createGameOverOverlay`) rather
than a game-local layout: a full-viewport, input-blocking backdrop, a box
centred on the 1280×720 logical viewport, a **Victory** or **Defeat** title,
the settled end-state copy (`risingEndStateCopy`) with both sides' final
victory-point totals, and two actions that sit fully on-screen and reachable
inside the box:

- **[ Play Again ]** — starts a fresh match immediately. It does so in every
  mode, including from a replay-mode end-of-match dialog, and the finished
  session's checkpoint has already been cleared, so the new match is never
  offered a resume of the game that just ended.
- **[ Menu ]** — returns to the game selector.

Both actions are ordinary interactive overlay buttons: they respond to a
pointer (mouse, pen or touch) with the hand cursor and hover styling of the
shared overlay button, and they can be reached without reloading the page.

The dialog is **presentation-only**: the outcome is already decided by
`evaluateConfirmedMatchOutcome`, and its copy and totals are read from the
settled state, so no rules or scoring run twice. When the composed outcome
reports that the **timeline-control** rule decided the match, the copy names the
side holding every slot of the timeline instead of the victory-point wording
(see [Victory and defeat](#victory-and-defeat)); a timeline-control win is a
decisive win, so the dialog never words it as a VP tie. It is mounted under the HUD's
container, so it renders above the board and the HUD controls, and it adds no
animation variants of its own — the shared overlay is static, so reduced-motion
play is unaffected.

### Saving and resuming

The game saves automatically after **every state-changing card action** —
drawing, playing, discarding, an adversary play or discard, a face-off
resolution, and undo/redo — to a single
local save slot. Saves
are fire-and-forget: a storage failure never interrupts play, so closing the
tab never loses your progress.

When you next open the game and an **unfinished** session is stored, a
**Resume Saved Game?** prompt offers two choices:

- **Resume** restores the checkpointed session exactly — turn, phase,
  victory points, the remaining draw and adversary decks, both hands and the
  shared board.
- **New Game** clears the checkpoint and starts a fresh session.

While the prompt is up the table waits for your choice: the fresh session is
built but inert — no card is drawn, no animation plays and no turn opens — and
the prompt's interactive backdrop keeps board clicks (the draw deck, hand,
board slots, context menu, End turn) from reaching the table behind it. With
no saved game the prompt is skipped and the fresh session opens straight into
its first turn, automatic draw included.

A finished game (a decided match) and choosing New Game both clear the
checkpoint, so a completed session is never offered for resume. Replay mode
neither reads nor writes the player's checkpoint. Persistence reuses the shared
`SaveLoadStore` / `CheckpointManager` over the single `turn-start` run slot.

### Session seeds and deck order

Every **new** session — first boot, **[ Play Again ]** and **New Game** — draws a
fresh 31-bit session seed from `Math.random` (`newSessionSeed()` in
`src/TheRisingState.ts`) and deals both decks from it, so no two matches open on
the same shuffle. The seed is stored in `state.seed` and the match transcript
snapshots the dealt orders, so a reported match can be replayed exactly.
**Resume** restores the checkpoint's saved seed and deck orders unchanged — the
decks are never re-rolled on resume.

An interactive session's spirit and adversary decks are shuffled from
**different** derived streams: the adversary deck uses
`createDecorrelatedAdversaryDeck()`, which mixes the session seed with the
`0x9E3779B9` golden-ratio constant, so a spirit and its canonical counter
adversary no longer land at the same deck position by construction.

Headless callers stay deterministic and unchanged: `createInitialState()` with
no seed still defaults to seed `0`, and its explicit/default seed path keeps the
historical adversary-deck mapping, so the balance and cadence sweeps and the
replay tooling reproduce from an explicit or defaulted seed.

## Repository model

This repository follows the TCE multi-repo model: a game lives in its own
`tce-<game>` repository with its source at repo-root `src/`, and composes the
engine as a `./core` git submodule. The core never submodules games; the
distribution composes this repository as a **sibling** checkout
(`../tce-the-rising`) via `configs/*.json` presets.

## Prerequisites

- **Node.js 20** and npm.
- **Git**, with the `./core` submodule initialised.
- A browser for the browser test profile (the unit profile runs headless in
  Node).

Clone with the submodule in one step:

```bash
git clone --recurse-submodules git@github.com:TheWizardsCode/tce-the-rising.git
cd tce-the-rising
```

If you cloned without `--recurse-submodules`, initialise it afterwards:

```bash
git submodule update --init --recursive
```

## Install, test and build

```bash
npm install        # install the dependency tree
npm test           # full unit suite (vitest run --project unit, ~8 min: 250-seed evidence sweeps)
npm run test:dev   # fast feedback profile (vitest run --project fast, ~25 s)
npm run test:smoke # browser smoke spec only (headless Chromium, retry-once, ~30 s)
npx tsx core/scripts/vitest-run-with-retry.ts --project browser --timeout-ms 2400000  # browser suite (headless Chromium, retry-once)
npm run build      # type-check (tsc --noEmit) + production bundle into dist/
```

The unit and browser suites are separate vitest **projects** defined in
`vite.config.ts`, plus a **`fast` feedback profile** (`npm run test:dev`):
it is the unit suite minus the measured heavy 250-seed evidence/sweep files,
so it returns in ~25 s instead of ~8 min. The exclude list and its measured
evidence live in [docs/dev/unit-test-timings.md](docs/dev/unit-test-timings.md).
`.pi/test-config.json` additionally declares a `browser` `group` so that
**changed-scope** validation (`implement.py finish`) runs a changed
`tests/**/*.browser.test.ts` file under `--project browser` through the same
retry runner (a dropped browser WebSocket is retried once instead of failing
the stage — see [docs/dev/pre-push-hook.md](docs/dev/pre-push-hook.md#browser-stage-retry)); a changed unit
test file selects **only that file**
(`node_modules/.bin/vitest run <file>` — there is no `unit` group re-running
the whole suite), while the pinned `suiteCommands` stay the dev-push
full-suite gate (see [docs/dev/pre-push-hook.md](docs/dev/pre-push-hook.md)).
Typed runs go through `run_tests.py --type unit|smoke|fast`; only
`--scope full --type full` (the dev-push gate) is release evidence — a fast,
smoke or unit run never counts as one.

`npm test` is the `test:unit` script (the same `vitest run --project unit`
command, so `npm test` and `npm run test:unit` are interchangeable). Every
`package.json` script and repo-local script capability is documented in
[docs/dev/npm-scripts-reference.md](docs/dev/npm-scripts-reference.md).

`npm run test:smoke` runs `scripts/run-smoke-tests.sh`, a thin repo-local
wrapper around the browser smoke spec
(`tests/the-rising/the-rising-smoke.browser.test.ts`) — the same command as
`/skill:test --type smoke`, pinned together by
`tests/the-rising/smoke-script-wiring.test.ts`. It is *not* the engine's
`core/scripts/run-smoke-tests.sh`: that script needs a `smoke` vitest project
and repo-root helper scripts this repository does not have. Reach for it for a
~30 s behavioural check of the scene shell, decks, board, hands and HUD.

**Browser specs drive pointer drags through the shared completion-driven
helper** `tests/the-rising/dragGestures.ts` (`dragGesture` / `startDragGesture` /
`moveDragPointer` / `releaseDragGesture`) — never a fixed sleep per beat. A
drag is a *frame-loop* event (the 5 px `DRAG_THRESHOLD` for `dragstart`, the
200 ms snap-back and 240 ms reorder tweens for the outcome), so on a
CPU-starved host a `setTimeout` beat races the loop and the same spec passes
on an idle machine and fails on a loaded one
(RISE-0MXHG3T32005V1FY, RISE-0MX7O0XGD004UTIA). The helper waits for the
gesture's own observable progress (`TheRisingTurnController.isCardDragInFlight`,
then the pressed card's tweens), fails loudly when a drag never starts, and
spends **one** 30 s budget per gesture so a wedged loop fails as an assertion
instead of hanging to the browser project's 240 s `testTimeout` — and the
browser project's teardown hooks carry an explicit 300 s `hookTimeout` (above
the test budget) so host contention cannot fail them on Vitest's 30 s
browser-mode default — see
[docs/dev/unit-test-timings.md](docs/dev/unit-test-timings.md#browser-suite-pointer-drags).

Run the game locally in watch mode:

```bash
npm run dev       # Vite dev server on http://localhost:3000
```

### The `./core` engine checkout

`npm run dev` composes the **latest engine `dev` tip** before Vite starts.
`dev` is `npm run engine:sync && vite --host`, and `engine:sync` runs the
engine-owned sync script (`node ./core/scripts/engine-sync.mjs sync`) — this
repository wires it up but keeps no copy of the policy. The sync advances the
`./core` submodule to the tip of the branch `.gitmodules` declares
(`branch = dev`), so a forgotten git step can no longer leave you debugging
against a stale engine.

- **Local engine edits are never clobbered.** If `./core` has uncommitted
  changes the sync refuses (`refusing to sync (never clobber)`), exits
  non-zero, and the `&&` chain stops `npm run dev` before Vite starts. Commit,
  stash or discard the engine work first.
- **Offline development still works.** When the engine remote is unreachable
  the sync warns (`WARNING remote unreachable`) and keeps the current
  checkout, exiting 0, so the dev server starts against the engine you already
  have.
- **The engine bump stays deliberate.** In an unpinned repo (no
  `configs/engine-pin.json`) the sync advances `./core` and **stages** the
  new gitlink in the index — never invents a pin file, never commits. Review
  the bump with `git diff --cached --submodule=log core` so it is one
  ready-to-commit change. `git restore --staged core` unstages the bump while
  keeping the advanced checkout; `git checkout -- core` restores the previous
  engine. A repository that does carry a pin has the pin and the gitlink
  rewritten and staged together.
- **Opting out.** To start the dev server against exactly the checkout you
  have, bypass the sync: `npx vite --host`.

`git submodule update --init --recursive` still initialises the submodule, and
`git submodule update --remote core` remains available for a manual bump. The
submodule tracks the engine's `dev` branch explicitly (`branch = dev` in
`.gitmodules`), so `--remote` resolves `dev` rather than whatever the remote's
default `HEAD` happens to be.

If `core/node_modules` is ever left broken (an `npm install` run inside a
worktree's `core` leaves a self-referential `core/node_modules/node_modules`
tree), `npm run core:deps` runs `scripts/bootstrap-core-deps.mjs` — the
`bootstrap-core-deps` repair command. It rebuilds the tree from an existing
engine install, verifies every declared dependency, is a no-op on a healthy
tree, and refuses to build inside a worktree; see
[docs/dev/npm-scripts-reference.md](docs/dev/npm-scripts-reference.md#core-deps-and-bootstrap-core-deps).

Serve the production bundle locally:

```bash
npm run build
npm run preview
```

`build` and `build:electron` are unchanged by the dev-time sync: release
builds stay pinned, and only the dev entry point follows the engine's `dev`
tip.

### Git hooks

This repository ships its hooks in `.githooks/`, including the dev-push
pre-push hook that runs the full test suite for a push to `dev` or `main` and
refuses a red tree. Point git at them once per clone:

```bash
git config core.hooksPath .githooks
```

See [docs/dev/pre-push-hook.md](docs/dev/pre-push-hook.md) for the full
contract — which refs gate, runner resolution, bypasses, and how the gate's
cache entry becomes readable evidence for the post-push verification and the
audit.

### Balance tooling

The 68-spirit roster and 68-adversary deck must stay balanced: equal strength
points per deck (140 each), a bell-shaped 1/2/3 distribution in every era
chapter on both sides, a per-era Spirit-vs-Adversary point difference of at
most 1, and a women's mean strength slightly above the men's
(`0 < difference <= 0.5`). The solver and its invariants live in
`src/TheRisingBalance.ts`; `npm run balance:strength` is the designer-facing
command that reports what is out of balance and what the fix would be.

```bash
npm run balance:strength                  # dry run: report only, writes nothing
npm run balance:strength -- --write       # persist the solver's re-assignment
npm run balance:strength -- --json        # machine-readable report
```

The report shows the ranked invariants on the current data (deck totals, per-era
bell curve, gender tilt, per-era Spirit-vs-Adversary parity, change direction
and minimal change), the per-card before/after diff, the per-era summary
(1/2/3 counts, points, delta, bell-curve pass/fail per side and each era's
Spirit-vs-Adversary delta), the deck totals and the women's/men's means.

On already-balanced data the command prints "No changes needed", writes
nothing and exits `0`, so it is safe to run repeatedly.

| Flag | Meaning |
|------|---------|
| `--write` | Persist the re-assignment to `src/data/spirit-strengths.json` and the `strength` fields of `src/data/adversaries.json`. Only the strength numbers change — key order, formatting and every other field are preserved (a minimal textual diff), and a file whose values already match is not rewritten. |
| `--target-total <n>` | Target strength points per deck (default `136`). A grown deck should pass the deck-size-derived target (`targetTotalForDeckSize(deckSize)` in `src/TheRisingBalance.ts`): the 67-card roster targets `138`. |
| `--json` | Print the report as JSON instead of text. |
| `--data-dir <dir>` | Read and write the two strength files in `<dir>` instead of `src/data` (used by the tests, and handy for a scratch copy). |
| `-h`, `--help` | Show the command usage. |

Exit codes:

| Code | Meaning |
|------|---------|
| `0` | The decks are already balanced, or `--write` persisted the fix. |
| `1` | The dry run found an out-of-balance deck (safe to use as a CI gate). |
| `2` | The solver reports the target infeasible; the report names the first unsatisfiable priority rank. |
| `3` | A usage or input error (bad flag, unreadable or malformed data file). |

When a roster grows, run the dry run first: it names every era chapter that is
no longer bell-shaped and the exact cards the re-assignment would move.

`npm run balance:drift-report` (shared with the sibling main-street tooling)
prints the balance drift report for the current data; the full script surface
is indexed in
[docs/dev/npm-scripts-reference.md](docs/dev/npm-scripts-reference.md#balance-and-measurement).

### Spread tooling

The two figure decks must also stay evenly spread across the seven era
chapters: each chapter should hold within ±1 card of that deck's derived mean
(`deckSize / eraCount`). `src/TheRisingEraSpread.ts` derives the per-chapter
counts straight from `ERAS`, `SPIRITS` and `ADVERSARIES` (no literal deck size
or per-chapter count anywhere), and `npm run balance:spread` is the
designer-facing command that reports the current spread.

A chapter named in the authored `ERA_SPREAD_ALLOWANCE` table (also in
`src/TheRisingEraSpread.ts`) gets that many cards of extra headroom on top of
the base band. `fenians-land-war-home-rule` carries a one-card allowance so the
11-card Pat Nally / W. E. Forster chapter passes at the 68-card mean of 9.71;
every other chapter is still held to the base ±1 band.

```bash
npm run balance:spread            # human-readable report
npm run balance:spread -- --json  # machine-readable report
```

The report shows, for each deck, the per-chapter count, the derived mean, the
±1 tolerance, each chapter's signed deviation and its pass/fail verdict, plus
the combined verdict.

| Flag | Meaning |
|------|---------|
| `--json` | Print the report as JSON instead of text. |
| `-h`, `--help` | Show the command usage. |

Exit codes:

| Code | Meaning |
|------|---------|
| `0` | Every chapter of every deck is within its tolerance (base ±1 plus any authored chapter allowance). |
| `1` | At least one chapter is out of tolerance (safe to use as a CI gate). |
| `3` | A usage or input error (unknown flag). |

### Build-time gameplay configuration

Two different concerns are configured at build time:

| File | Decides |
|------|---------|
| `configs/game.json` | **Which** games a build composes (the single-game preset, read by the game-discovery plugin). |
| Vite environment variables | **How** a game plays, when the choice must not change at runtime. |

Gameplay switches that must be identical for every player of a build are Vite
variables, baked into the bundle and read once at startup by a typed resolver
in `src/`. They have no Settings Panel entry and no persisted user preference —
changing one requires a new build:

| Variable | Values | Default |
|----------|--------|---------|
| `VITE_RISING_PROGRESSION_MECHANIC` | `progressiveFaceOff` | `progressiveFaceOff` |
| `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` | `true`, `false` | `true` (on) |
| `VITE_RISING_TIMELINE_VICTORY` | `true`, `false` | `true` (on) |
| `VITE_RISING_SLOT0_SHIFT` | `true`, `false` | `false` (off) |
| `VITE_RISING_DRAW_AND_PLAY` | `true`, `false` | `true` (on) |
| `VITE_RISING_TURN_DRAW` | `true`, `false` | `true` (on) |

`progressiveFaceOff` resolves contested slots immediately; slot 0
plays as an ordinary slot unless the **slot-0 shift** flag
(`VITE_RISING_SLOT0_SHIFT`, **off by default**) is on, which restores the
established timeline shift (see
`src/TheRisingProgression.ts` and the rules layer). Its adversary win-first
ladder values a **slot-0** contest or claim while the slot-0 shift flag is on
(the shared
`SLOT_ZERO_CONTEST_WEIGHT` in `src/TheRisingAdversary.ts`) and, when the
timeline-victory ruleset is on, whole-timeline coverage
(`TIMELINE_COVERAGE_WEIGHT`) instead of the retired last-slot push.
`instantFaceOff` is **retired** and no longer selectable, so a build that still
sets it plays `progressiveFaceOff` and receives one diagnostic that names the
retirement. Any other value — including one an old build script still passes —
is likewise not a selectable mechanic: the resolver falls back to the default
and reports one diagnostic (see below).

Set the variable in the environment or in a `.env`/`.env.local` file before
building or serving:

```bash
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npm run build
npm run dev     # .env.local is picked up by Vite in dev too
# The retired `instantFaceOff` is not selectable: setting it plays
# `progressiveFaceOff` and reports one retirement diagnostic.
```

The variable is parsed by `src/TheRisingProgression.ts` only. An unset, blank
or unrecognised value falls back to `progressiveFaceOff` and reports one
diagnostic; parsing never throws, so a mis-typed build still runs the default
mechanic. The retired `instantFaceOff` value takes the same fallback with a
diagnostic that names the retirement rather than an unknown value.

**Face-off damage exchange (not a flag).** The symmetric damage exchange is part
of the shipped rules, so every build plays it: there is no attrition flag and no
loser-attenuation flag. Each side deals its participating strength as damage, the
opposing champion stack absorbs first and any remainder spills to the
contributing supporters, the losing contested stack leaves whole, and a survivor
keeps its reduced strength (see [Core loop](#core-loop) and
[Supporting actors](#supporting-actors)). The two retired flags
(`VITE_RISING_FACE_OFF_ATTRITION` and
`VITE_RISING_FACE_OFF_LOSER_ATTENUATION`) no longer exist in the code, so a build
script that still sets them is ignored.

**Timeline victory (`VITE_RISING_TIMELINE_VICTORY`).** A third, independent
boolean build-time flag — **on by default** — adds a **second win condition**: a
side that holds **at least one of its own characters in every slot** of the
timeline wins the match **regardless of the victory-point balance**. An opposing
character in a slot does not break control; only the side's own coverage counts.

It adds **one new end trigger**: the immobility end (a side can make no legal
action) and — when a single side completes it and the opponent's one final
chance fails to break it — the whole-timeline **wall**
(RISE-0MW7V58ZP0058NMI, extended by the final chance RISE-0MX1TBYQ4005NWI3: a
completed wall grants the opponent one turn to break it with a face-off win or
an exact tie; an unanswered wall ends the match on timeline control). When **both** sides
control the timeline, or **neither** does, the canonical victory-point rule
decides (most VP wins; a level standing is a player win, decision D2), while a
timeline-control win is reported as **decisive** even when the VP totals are
level — it is not a VP tie.

Every consumer surface reads the one composed outcome (`evaluateMatchOutcome`):
the end-of-match dialog names the side holding every slot, and the `game-end`
event and transcript carry the reason that settled it (`decidedBy:
'timeline-control'`), so the flag-off shape is unchanged. With the flag on the
adversary also values covering its own empty slots (the exported
`TIMELINE_COVERAGE_WEIGHT` in `src/TheRisingAdversary.ts`, overridable through
`AdversaryTurnOptions`).

Accepted values are `true` and `false` (trimmed, case-insensitive); unset, blank
and anything else resolve to **on** with one diagnostic and never throw, so a
build that says nothing gains the second win condition. There is no Settings
Panel entry and no saved preference — changing it requires a new build. It is
parsed by `src/TheRisingTimelineVictory.ts` only (`getTimelineVictory()` is the
single read point, with `parseTimelineVictory` for the pure parse), and a
flag-off build is byte-identical to today's game (pinned by regression tests).

```bash
VITE_RISING_TIMELINE_VICTORY=false npm run build
# it composes with the shipped mechanic, e.g.:
VITE_RISING_TIMELINE_VICTORY=false \
  VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npm run build
```

**Slot-0 shift (`VITE_RISING_SLOT0_SHIFT`).** An independent boolean
build-time flag — **off by default** — selects whether a resolved slot 0 plays
the legacy "shift left" mechanic: with the flag **on**, a slot-0 resolution
whose exchange cleared both stacks removes them, shifts the surviving timeline
to the front (closing the whole leading gap, so slot 4 empties) and cascades any
contest the shift re-forms at slot 0; the award is the same damage-based award
as every other slot, with no own-card bonus. A slot-0 tie still removes both
stacks and shifts, awarding nobody. With the flag **off** (the shipped default)
slot 0 resolves exactly like any other slot: the losing contested stack leaves,
the winner keeps slot 0 if it survives, and a tie still removes both stacks (the
shared tie rule) but nothing shifts and nothing cascades. The advisor's slot-0
contest weight (`SLOT_ZERO_CONTEST_WEIGHT`) is gated on the same flag, and its
own lookahead evaluations flow through the rules layer, so it plays the flag
automatically.

The flag is **orthogonal** to every other `VITE_RISING_*` variable and composes
with the shipped progression mechanic and all other rulesets. Accepted values
are
`true` and `false` (trimmed, case-insensitive); unset, blank and anything else
resolve to **off** with one diagnostic and never throw, so a build that says
nothing plays slot 0 as an ordinary slot. There is no Settings Panel entry and
no saved preference — changing it requires a new build. It is parsed by
`src/TheRisingSlot0Shift.ts` only (`getSlot0Shift()` is the single read point,
with `parseSlot0Shift` for the pure parse); setting it restores the legacy
behaviour byte-for-byte (pinned by a regression suite behind the override).

```bash
VITE_RISING_SLOT0_SHIFT=true npm run build
# it composes with the shipped mechanic, e.g.:
VITE_RISING_SLOT0_SHIFT=true \
  VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npm run build
```

**Draw and play (`VITE_RISING_DRAW_AND_PLAY`).** An independent boolean
build-time flag — **on by default** — selects whether a side may **draw a card
and then act** in the same turn. With the flag **on** a drawn turn may be
followed by a play or by one or more discards: the manual draw remains a legal
action, but a drawn turn must be followed by a play or a discard (a draw is
never a standalone turn), and a side cannot draw twice. It composes with the
shipped **turn-draw** default (`VITE_RISING_TURN_DRAW`, on): with both on, the
turn opens with the draw already done and the drawn turn is settled by a play,
a discard, a retire or **End turn** (the general pass that always settles a
live turn).
The existing draw legality is unchanged — a draw is refused while the hand is at
the five-card cap or the deck is empty, so at the cap the turn is play or
discard only. The adversary follows the same two-step turn: it draws first when
the draw is legal, then plays its best placement or discards (at the cap or with
an empty deck it acts without drawing). With the flag **off** the legacy
one-action turn is kept: draw, play, or retire is the turn, a draw ends the
turn, and the drawn card stays inert until the next turn; discard remains the
exception, since each discard leaves the turn open so you may discard again
before ending it. The adversary's one-action decision ladder is unchanged.

The flag is **orthogonal** to every other `VITE_RISING_*` variable. Accepted
values are `true` and `false` (trimmed, case-insensitive); unset, blank and
anything else resolve to **on** (the default) with one diagnostic and never
throw, so a build that says nothing ships draw-and-play. There is no Settings
Panel entry and no saved preference — changing it requires a new build. It is
parsed by `src/TheRisingDrawAndPlay.ts` only (`getDrawAndPlay()` is the single
read point, with `parseDrawAndPlay` for the pure parse); the rules, adversary
and turn controller read it through that resolver, so a flag-off build restores
the legacy turn byte-for-byte (pinned by a regression suite behind the
override).

```bash
# Build the legacy one-action turn:
VITE_RISING_DRAW_AND_PLAY=false npm run build
# It composes with the shipped mechanic and the other flags:
VITE_RISING_DRAW_AND_PLAY=false \
  VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npm run build
```

**Turn draw (`VITE_RISING_TURN_DRAW`).** An independent boolean build-time flag
— **on by default** — decides how a turn opens. Both of its behaviours are
gated by the one flag, never separately:

- **On (the shipped default)** — the turn-draw ruleset. Your turn opens with
the front card of the draw deck **already drawn** into your hand whenever your
hand is below the cap of five and the deck is not empty (at the cap or with an
empty deck the turn opens normally with no draw and no refusal), and an **End turn**
button (above your discard pile) is available as a **general pass** so you can settle a drawn
turn without acting — the escape hatch for when nothing in hand is worth
placing and you do not want to discard a card you want to keep. End turn never
draws and never moves a card; it is one undo step. The manual deck click is
superseded: no second draw is possible in a turn.
- **Off (`VITE_RISING_TURN_DRAW=false`)** — the legacy **manual-draw** ruleset.
The player clicks the draw deck to draw, no card is drawn automatically at the
turn start, and **no End turn button exists**, so a turn settles only through
a play, discard, retire or legacy draw.

The flag is **orthogonal** to every other `VITE_RISING_*` variable and composes
with — without depending on — the **draw-and-play** flag
(`VITE_RISING_DRAW_AND_PLAY`): each resolves independently, so either flag can
be set without the other (both on is the shipped default; `turn-draw` on with
`draw-and-play` off still opens each turn with the automatic draw and the End
turn pass, while `turn-draw` off restores the manual deck click whatever
draw-and-play says). Accepted values are `true` and `false` (trimmed,
case-insensitive); unset, blank and anything else resolve to **on** (the
default) with one diagnostic and never throw, so a build that says nothing
ships the turn-draw ruleset. There is no Settings Panel entry and no saved
preference — changing it requires a new build. It is parsed by
`src/TheRisingTurnDraw.ts` only (`getTurnDraw()` is the single read point, with
`parseTurnDraw` for the pure parse); the rules, adversary and turn controller
read it through that resolver, and a flag-off build restores the legacy
manual-draw behaviour (pinned by a regression suite behind the override).

```bash
# Build the legacy manual-draw turn (manual deck click, no End turn button):
VITE_RISING_TURN_DRAW=false npm run build
# It composes with the other flags without depending on draw-and-play:
VITE_RISING_TURN_DRAW=false \
  VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npm run build
```

## Project layout

| Path | Purpose |
|------|---------|
| `main.ts` | Launcher entry point (Phaser boot + Game Selector). |
| `index.html` | HTML shell for the web build. |
| `src/` | Game code: content, rules, economy, adversary turn, scene, renderer, animator and turn controller. |
| `src/TheRisingAdversary.ts` | The pure, deterministic adversary turn (hand, free draw, contested-vs-empty placement gate and unplayable-first discard). |
| `src/TheRisingProgression.ts` | The build-time progression-mechanic resolver: reads `VITE_RISING_PROGRESSION_MECHANIC` once and exposes `getProgressionMechanic()` as the single source of truth (see "Build-time gameplay configuration"). |
| `src/TheRisingTimelineVictory.ts` | The build-time timeline-victory resolver: reads `VITE_RISING_TIMELINE_VICTORY` once and exposes `getTimelineVictory()` as the single source of truth for the second win condition (a completed whole-timeline wall grants the opponent one final turn; an unanswered wall wins the match on timeline control; see "Build-time gameplay configuration"). |
| `src/TheRisingDrawAndPlay.ts` | The build-time draw-and-play resolver: reads `VITE_RISING_DRAW_AND_PLAY` once and exposes `getDrawAndPlay()` as the single source of truth for the two-step turn (a draw followed by a play or a discard; on by default — see "Build-time gameplay configuration"). |
| `src/TheRisingTurnDraw.ts` | The build-time turn-draw resolver: reads `VITE_RISING_TURN_DRAW` once and exposes `getTurnDraw()` as the single source of truth for the turn-draw ruleset (the turn opens with the draw already done and the HUD End turn pass is available; off keeps the manual deck click and has no End turn button; on by default — see "Build-time gameplay configuration"). |
| `src/TheRisingSlot0Shift.ts` | The build-time slot-0 shift resolver: reads `VITE_RISING_SLOT0_SHIFT` once and exposes `getSlot0Shift()` as the single source of truth for the legacy slot-0 "shift left" mechanic (both-stack removal, the left shift and the cascade; the award stays damage-based; off by default — see "Build-time gameplay configuration"). |
| `src/TheRisingSupportSweep.ts` | The build-time support-sweep resolver: reads `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` once and exposes `getFaceOffSupportSweep()` as the single source of truth for whether a defeat sweeps the losing side's contributing supporters (on by default — see "Build-time gameplay configuration"). |
| `src/layouts/rising.layout.json` | The SLL layout document that positions the whole board: the shared five-slot board row spread across the board band with a reserved end margin at each side (so an end slot's fanned, tilted stack stays clear of the band edge), a single left-hand deck column (the player's deck in the bottom-left corner, level with the player hand; the adversary's deck at the left edge, level with the adversary hand), both full-width centred hands and both VP totals. The `endTurn` zone sits directly above the player's discard pile and carries the `endTurn.center` anchor (normalised `x` 0.94, `y` 0.7065 — horizontally centred on the discard pile's column, vertically centred in the gap below the timeline row), which positions the **End turn** button above your discard pile when `VITE_RISING_TURN_DRAW` is on (RISE-0MXN5P81T0097O33; producer review 2026-12-28). Each side's face-up discard pile sits to the **right** of its own hand in the far-right margin of its row (anchor `x` 0.94, the mirror of the `x` 0.06 deck column, so a pile is the same distance from the right screen edge as its row's draw deck is from the left edge), so each row reads `deck → hand → discard` (RISE-0MX5UZAX4001TQ8K; producer review 2026-12-28, RISE-0MXN027SG002QVJ9). The board band is centred on the viewport (its `left`/`center`/`right` anchors are 0.1125/0.5/0.8875), so the timeline row's envelope midpoint sits at the viewport midpoint (RISE-0MW0UUYAT008JYDD). |
| `src/data/sources.json` | Machine-readable historical source citations. |
| `src/data/adversaries.json` | Machine-readable adversary deck (68 cards, 1:1 with the spirits). |
| `src/help-content.json` | In-game help copy. |
| `tests/` | Vitest unit and browser suites. |
| `public/assets/` | Audio and thumbnail assets bundled into the build. |
| `configs/game.json` | The single-game preset (Gym + 1916: The Rising). |
| `core/` | Git submodule pointing at the Tableau Card Engine. |

## Card animations

The scene's animator (`src/scenes/TheRisingAnimator.ts`) drives every
player-facing card action with the shared engine movement helpers
(`dealCard`, `placeCard`, `discardCard`) so movement is both visible and
audible. Eight game-specific notes:

- **One fight, either initiator** — an adversary-initiated face-off is
  presented and resolved **identically** to the player's
  (RISE-0MWMPAW9P002DGZF, RISE-0MWMRBSHP003UMNO): both contested placements run
  the **one shared sequencer**, so the pairing repaint, any placement flight
  and hold, the settled repaint and the cascade beats play in the same order,
  and the same `sfx-card-swap` / `sfx-slash-impact` / `sfx-card-discard` sound
  beats fire (see [Audio](#assets-and-attribution)). The only per-initiator
  difference is the **recorded** `direction` — `player-play` or
  `adversary-play` — that the transcript carries; the rules arithmetic stays
  side-agnostic (`ImmediatePlacement.side` is declared but deliberately never
  read, RISE-0MWMRBQCM008VZC6). The adversary's hidden hand adds one prelude,
  turning its card over in the hand before sliding it face-up, which is a
  property of its hidden hand rather than a separate face-off beat. The
  player's contested hand→slot flight is the same shipped beat, not a separate
  one: every card of the batch flies from its captured hand position through
  the one `placeOnBoard` entry point (RISE-0MWMCVM1E005MS54).
- **Animated draw** — a drawn spirit flies **face-down** from the draw deck to
  its hand slot and then flips **face-up in place** (the reveal), while the
  adversary's drawn card flies face-down with no reveal. The flip is a
  container-safe `scaleX` close/open tween (spirit/adversary cards are custom
  `Container`s with no `setTexture()` component, so the Image/Sprite-only
  shared `flipCard` helper cannot be used); its midpoint callback swaps the
  visible face. Durations are exported as `RISING_FLIP_DURATION` and the
  derived `RISING_DEAL_FLIP_MS`.
- **Animated placement** — a played card moves from the hand to the slot it
  was played into, for **both** sides: the player's card from the selected hand
  card, and the adversary's from its position in the adversary hand row to the
  slot its round decision chose. The slide goes through the one animator entry
  point (`placeOnBoard`, over the shared `placeCard` tween at
  `RISING_ANIM_DURATION` with `sfx-card-swap`), so their pace and audio cannot
  diverge. An adversary card played out of a **face-down** hand is turned over
  **in the hand first** — the same container-safe `flipCard` reveal, raised to
  `RISING_HAND_TURN_DEPTH` so a neighbouring hand card cannot hide it — and
  then slides **face-up** onto the slot; the full beat is
  `RISING_PLACE_REVEAL_MS` (`RISING_FLIP_DURATION` + `RISING_ANIM_DURATION`),
  with no landing flip. With the dev-only *Reveal AI Cards* toggle on, the
  flight stays face-up and adds no flip — a revealed hand is never forced back
  to a card back (RISE-0MVN2IDVL002NA9C, re-ordered by RISE-0MWBX68GF0066W77).
- **Moment flight** — a played moment flies from its captured hand position
  onto its target figure, for **both** sides: the player's
  (`animateMomentPlacement`) and the adversary's (`presentAdversaryMomentFlight`)
  both run through the one named moment-flight entry point
  (`placeMomentOnBoard`, RISE-0MY6NIPGX0072ZSP), which is `placeOnBoard`
  underneath — the same shared `placeCard` slide, the same
  `RISING_ANIM_DURATION` pace and the same `SPIRIT_PLACE` beat — so **every**
  hand → destination play (figure **and** moment, both sides) animates with
  one rhythm and one sound. Under reduced motion the moment snaps to its slot
  with no travel and no added delay, while the placement beat still plays
  exactly once — the animator plays it itself because the shared helper's
  reduced-motion branch is silent. Fire-and-forget: the rules state settles
  independently, and a missing sprite degrades to the settled repaint instead
  of hanging.
- **Drag-drop flight origin** — an accepted drag-drop placement's landing
  flight starts at the pointer's release position (the drop position), not at
  the card's pre-drag resting seat, so the card the player dragged is the card
  that lands: a hand card dragged onto a timeline slot or the discard pile
  flies from where it was released, a multi-card fan flies each card from its
  own position in the drop-time fan (the pressed card at the drop position,
  followers at their fan offsets), and a dragged timeline stack slides from
  the drop position (the held member; its fanned siblings keep their
  source-slot seats). The drop position reuses `DragDropPayload.pointer` — the
  same pointer the hand reorder already reads. A click/menu path with no
  pointer keeps the captured resting-hand origin, a refused drop still
  snap-backs to its captured origin with the usual illegal-move feedback and
  toast, and reduced motion still snaps to the destination with no flight
  tween (RISE-0MY6442S0002MTIK).
- **Presentation only, never a gate** — the rules state settles first; every
  flight is safety-net fire-and-forget with a **contested** exception: a
  contested placement — **either** side — is **flown** from the hand to the
  contested slot (the attack is an event, not a repaint) through the one
  `placeOnBoard` entry point: one shared slide at `RISING_ANIM_DURATION`
  (380 ms) with the `SPIRIT_PLACE` beat, so the two sides cannot diverge in
  pace or audio (RISE-0MWMCVM1E005MS54). The pair then stays on the slot for
  the face-off hold (`RISING_CASCADE_HOLD` from
  `src/scenes/TheRisingAnimator.ts`) before the settled outcome repaints and
  the face-off beats play, in the fixed **interim paint → flight → hold →
  settled repaint** order. The landing offset is **derived**, never a
  hardcoded millisecond window: `RISING_ANIM_DURATION` +
  `RISING_CASCADE_HOLD` + the cascade cadence helpers (`cascadeStepOffset` /
  `cascadeReleaseOffset`). Under reduced motion both placements snap to the
  slot with no travel and the hold collapses — the settled outcome and the
  face-off beats land on the same tick, with no added delay.
  (RISE-0MVXBSR4I008N0PF, RISE-0MVXBSRH4005HTCD.)
- **Adversary thinking pause** — every adversary turn is visibly paced to last
  at least **two seconds** from the player's action settling to the adversary's
  card movement becoming visible (RISE-0MY63WWQP004FUXQ). A gap-filling
  "thinking" pause is inserted at the settle → adversary seam, sized as
  `max(0, RISING_ADVERSARY_TURN_MIN_DURATION_MS − elapsed)` — the floor is the
  exported `RISING_ADVERSARY_TURN_MIN_DURATION_MS` (2000 ms) constant beside
  the other pacing constants in `src/scenes/TheRisingAnimator.ts`. Existing
  animation that already reaches the floor (a gated end-of-round or cascade
  presentation) adds no extra wait, and the pause never stretches the pinned
  `RISING_END_ROUND_*` / `RISING_CASCADE_*` cadence budgets: it is additive at
  the seam only. The seam inspects no decision, so draw, play, discard, retire
  and moment rounds all get the same pacing; it is presentation only — the
  rules state settles first, so no rules outcome is gated. Under reduced
  motion the pause collapses to zero, so a reduced-motion turn is never
  artificially delayed.
- **Reduced motion** — the draw, the reveal, the placement and the discard
  settle instantly
  (the card lands painted correctly with no overlay, no travel and no added
  delay) while the deal/reveal/place/discard SFX still play in order; the
  animator
  plays them itself because the core helper's reduced-motion branch is silent.
  A contested **face-off resolves on one tick too** (RISE-0MWC4CA23006YAD7):
  no flights, no slash strokes and no crumble — the face-off
  indication panel lands instantly carrying every strength value and outcome
  (each side's base strength, support bonus and total, plus the result), the
  decided combats still play their slash and VP-pop audio beats, and the
  settled repaint paints the removals, so nothing is lost. The crumple's
  defeat sound is the one deliberate audio exception: because the crumple never
  runs under reduced motion, its `sfx-crumble-defeat` sting is **not** played
  at all (RISE-0MX0NRLXB007DVJJ, parent AC4) — a crumple sound would announce a
  motion that never happens — while the other beats keep their audio.
- **Discard flights** — a discard is **seen and heard**: the discarded card
  flies from where the player saw it — its hand position is captured **before**
  the repaint destroys the sprite — to its owner's discard pile centre, and the
  pile's new top only appears when it lands. The beat is the winged Slice 2
  animator entry point `TheRisingAnimator.discardToPile`
  (RISE-0MW3MG6H30017F24), which flies the card over the shared `discardCard`
  helper's destination path and returns a **`landing` promise**; the player and
  adversary wiring (RISE-0MW3MGTLS004TFFE, RISE-0MW3MIO0F003BLPL) defer the
  round's settle and the adversary round to that landing, hold the pile until
  the last card arrives, and refuse a second discard mid-flight (the
  `discardPresentationActive` guard). The player's card lands face-up with no
  forced flip, the adversary's flies showing the face-down back and reveals on
  landing (a dev-revealed hand is never given a back), and reduced motion
  settles instantly with no travel and no flip. The discard is audible through
  `THERISING_SFX_KEYS.SPIRIT_DISCARD` = `sfx-card-discard`, loading
  `card-discard.wav` (a copy of the shared default, like the rest of the
  baseline SFX — no new sound design); the animator plays it exactly once
  itself on both the animated and the reduced-motion path, because the helper's
  destination path is silent. Timing is exported, never a hardcoded window:
  `RISING_DISCARD_FLIGHT_DURATION` and the derived total
  `RISING_DISCARD_REVEAL_MS` (flight + the landing flip), asserted to fit the
  per-slot beat budget the way `pairBeatFits` pins the attack beat. The
  retired, measurement-only `instantFaceOff` path (RISE-0MW3MIV5U0031FK9) uses
  the same beat for its **disposal flights**, but it is not reachable from a
  shipped build: each resolved step's `discard`-destination losers
  are captured **before** the settled repaint and fly from their board position
  to their **owner's** pile on that step's beat — one flight per disposal, with
  no flight for `deck`-destination disposals or for a tied step.

## Rejection feedback

Every refused action explains itself. The rules layer already writes a
player-facing sentence for each illegality (`LegalityResult.reason`, from
`illegalAction(...)`); `TheRisingAnimator.rejectPlacement(target, reason)` hands
that sentence, verbatim, to the **shared engine illegal-move routine**
(`shakeIllegalMove({ reason })` in `core/src/ui/shakeIllegalMove.ts`), which
renders it as a **transient toast above the board** alongside the familiar shake
and `sfx-illegal-move`. The copy is never re-worded at the UI layer: it lives in
`src/TheRisingOrdering.ts` (out-of-order placements) and `src/TheRisingRules.ts`
(non-contemporary contests).

- **One choke point, every path.** Hand-card click → slot click, board-slot
  click with a selected card, drag-and-drop onto a slot (via the drag-drop
  `onIllegal` hook and its per-zone `illegalReason` resolvers), a refused draw
  and a refused discard all reach the routine through
  `TheRisingAnimator.rejectPlacement`, so no rejection path is silent. A card
  that no slot can take is explained at pickup through the same routine
  (`rejectPlacement(null, reason)`: toast only, nothing to shake), and a drag
  released away from every drop target is explained by the draggable's
  `illegalReason` resolver unless the player put the card back over their own
  hand cards, which is a cancel rather than a refusal.
- **Every feedback branch.** The toast is rendered independently of the shake
  branch, so it appears for tintable sprites, for the container-safe
  position-shake used by the `Container` spirit cards, and under reduced motion
  (where the shake — and the card movement — is suppressed but the toast still
  appears, unobscured, for its full dwell with no slide or fade).
- **Timing and placement** are engine constants, not game pixels:
  `ILLEGAL_MOVE_TOAST_DWELL_MS = 2500`, `ILLEGAL_MOVE_TOAST_Y = 520`,
  `ILLEGAL_MOVE_TOAST_DEPTH = 1900` (above the board and HUD, below modal
  overlays and the game-over screen) in `core/src/ui/constants.ts`.
- **Replace, never stack.** A repeat rejection inside the dwell window replaces
  the text and restarts the timer, so at most one toast is ever live. It can be
  dismissed early with `dismissIllegalMoveToast(scene)`, is destroyed on scene
  shutdown, and is purely ephemeral — never persisted and never part of
  undo/redo or the transcript (which keeps its own
  `recordPlacementAttempted(..., reason)` record).
- **Not the toast's own implementation.** The behaviour is engine capability,
  authored under the paired core work item `CG-0MVPXFHBZ004LGEB` (documented in
  `core/docs/DEVELOPER.md` and `core/docs/ui-animations.md`); this repository
  supplies the reason and bumps the `core/` submodule pointer.

## Assets and attribution

- **Card art** — every spirit and adversary card face carries a dedicated
  140×190 portrait resolved from `src/data/portraits.json`: a sourced
  public-domain historical likeness, or an original in-house CC0 emblem where
  no suitable public-domain likeness exists. The artwork is displayed
  fit-inside the portrait region without cropping or distortion, and each
  asset's source, author and licence is recorded in
  [`public/assets/CREDITS.md`](public/assets/CREDITS.md) **and shown in the
  game**: every card tooltip ends with that card's `Source:`, `Author:`,
  `Licence:` lines and then the artwork's original source, derived at runtime
  from the manifest by `src/TheRisingAttribution.ts`. A sourced portrait ends
  the block with its archive record (`Portrait URL:`, percent-decoded for
  display so `%27` reads as `'` and `%C3%A9` as `é`, then wrapped in full); an
  in-house emblem has no external source and ends the block with
  `Origin: Original in-house artwork created for this project (no external
  source)` — never a repository link passed off as a source. The shared card back
  is preloaded during the scene's `preload()` through the core library's shared
  card-asset helper (`preloadCardAssets`, at the rising card size) for core UI
  and other card games that still paint it; the player's selected card design is
  honoured there. The hands and the deal overlay no longer use it: each side's
  back covers that side's deck, hand and deal overlay, so a face-down card always
  matches the deck it came from. The two game-specific CC0 backs are green for
  the player (`assets/games/the-rising/card-back-player.svg`) and orange for the
  adversary (`assets/games/the-rising/card-back-adversary.svg`), loaded by the
  scene and resolved for every face-down card through the single `deckBackKey`
  helper. The
  core `ensureCardTextureFallbacks`, the game's `ensureDeckBackFallbacks` and
  the game's own `ensurePortraitTextureFallbacks` helpers cover runs where the
  artwork cannot be fetched (headless tests, asset-less distributions). The
  deck counts are shown as bare numerals — there are no band captions.
- **Card faces and strength badge** — spirit and adversary faces share one
  132×163 px layout (the wider portrait format chosen by the producer in
  2026-10-24: it spends the 1280×720 screen's previously empty side margins
  and still fits the three stacked card rows), top to bottom: an era
  accent band, the portrait region, the name and the dates. Every
  inner region and font scales proportionally with the card (see
  `src/scenes/TheRisingCardFace.ts`). **Era timeline strip**: the band across
  the top of every face is one consistent slate track — the same on spirit and
  adversary faces — divided into **seven positions, one per era chapter**, in
  the order the eras are authored in `ERAS` (oldest first). The card's **own
  era position is shaded with an era block**, so an era reads from *where* the
  block sits rather than from a hue: a spirit and an adversary of the same era
  shade the same position, and a face-off reads at a glance as same-era vs
  same-era. The block's **colour carries the side** — the Irish tricolour
  green (`#169B62`) on spirit faces and the Irish tricolour orange (`#FF883E`)
  on adversary faces, the same anchors the emblems use — so ownership reads
  from the highlight and era from its position. The track and the divider
  ticks are identical on both sides and for every era. The strip starts to the
  right of the strength badge so all seven positions stay visible, and a card
  with an unknown era id still paints the plain track
  (`src/TheRisingEraPalette.ts` is the single model the renderer reads). The in-house emblems keep a per-era **side tint** — a spirit emblem
  green, an adversary emblem orange — so a portrait still reads as "ours" or
  "theirs". The character description no longer paints on the face: resting
  the pointer (or pressing and holding, on touch) **anywhere on the card face**
  — the portrait art, the accent band, the name, the dates,
  the strength badge or the border — shows a tooltip with all the information
  about that card: name, dates, era, strength and description — plus, on the
  board, the stack summary when the card sits in a stack and the full details
  of any key moment bound to its slot — via the engine's
  shared tooltip (`core/src/ui/Tooltip.ts`; the tooltip can be disabled with the
  Tooltips toggle in Settings). The tooltip is gated on **hover intent**
  (RISE-0MWNEACUU009KOTH): it appears only once the pointer has rested on the
  same face for **1 s** (mouse) or **0.5 s** (touch press-and-hold), so
  sweeping the pointer across the hand or the board never flashes tooltip text
  for cards merely passed over, and a pointer that leaves before the dwell ends
  never produces a tooltip. Both timings are host configuration on the manager,
  not a user setting. The trigger region is the whole face rectangle
  on both spirit and adversary **faces**, in the hand and on the timeline; it is
  derived from the shared card metrics
  (`RISING_CARD_W`/`RISING_CARD_H`, `src/scenes/TheRisingCardFace.ts`) rather
  than hard-coded pixels, so a future card resize keeps the whole face live.
  Adversary card **backs** stay silent by design — they hide information, and a
  tooltip would give it away. Strength is shown as a circular badge in
  the top-left corner containing only the numeral: **1** on green, **2** on
  amber and **3** on crimson, with a numeral/background contrast of at least
  4.5:1 on both faces (see [`docs/spirit-strength-design.md`](docs/spirit-strength-design.md)).
  The top-left corner is the one an overlapping stack neighbour never covers,
  so a covered member's strength stays readable in a fan.

  The seven era positions, oldest (leftmost on the strip) first. The block
  position is the same on both sides; the block colour is the side's anchor
  (spirit `#169B62`, adversary `#FF883E`). The per-era tints below are the
  **emblems'** representative side tint, not the strip:

  | # | Era | Spirit emblem | Adversary emblem |
  |---|-----|---------------|------------------|
  | 1 | Norman Lordship | `#1A3D2A` | `#6B3418` |
  | 2 | Gaelic Resurgence | `#1C4A33` | `#7E3E1D` |
  | 3 | Plantation & Cromwell | `#1F593D` | `#924A23` |
  | 4 | Penal Law & United Irishmen | `#226947` | `#A65729` |
  | 5 | Union, Emancipation & Famine | `#267B52` | `#BB6530` |
  | 6 | Fenians, Land War & Home Rule | `#2A8E5D` | `#CF7337` |
  | 7 | Road to the Rising | `#169B62` (Pantone 347) | `#FF883E` (Pantone 151) |
- **Audio** — the SFX under `public/assets/audio/the-rising/` follow the shared
  `sfx-` key convention (see `core/docs/SFX_CONVENTION.md`). The ten baseline
  SFX (including `sfx-card-discard`'s `card-discard.wav`) are copies of the
  shared default set; the four face-off SFX
  (`sfx-slash-impact`, `sfx-face-off-reveal`, `sfx-float-in-whoosh`,
  `sfx-land-tick`) and the defeat `sfx-crumble-defeat`
  (`crumble-defeat.wav`, `tf generate --recipe card-combo-break --seed 48`)
  are ToneForge-generated and committed as WAV assets. The
  immediate-resolution presentation schedules `sfx-slash-impact` (the attack
  beat) and `sfx-crumble-defeat` (the crumple's start, once per defeated card,
  silent under reduced motion); the other three stay in the catalogue — loaded
  by the scene and playable through `SoundManager` — but are no longer
  scheduled, because the board-end sequence that played them is gone
  (RISE-0MVPY83CA00335W3).

  A face-off plays the same **face-off key sequence** whichever side starts it
  (RISE-0MWMPAW9P002DGZF): `sfx-card-swap` on the placement,
  `sfx-slash-impact` once per decided pair, `sfx-card-discard` on a discard (or,
  in the retained measurement-only `instantFaceOff` path, a disposal), and the
  shared VP-pop score reveal — so an
  adversary-initiated fight is audible exactly like the player's, never a
  second, quieter class.

  **Every asset is cached under its namespace-scoped key** —
  `the-rising:sfx-slash-impact`, not `sfx-slash-impact` — because
  `initSoundSystem(..., { namespace: THERISING_AUDIO_NAMESPACE })` registers
  each SFX against the scoped asset key and `SoundManager.play` skips any key
  its `exists()` guard cannot find in the Phaser audio cache. `risingSfxAssetKey`
  (`src/scenes/TheRisingSfx.ts`) is that one rule, used by `preloadRisingSfx`
  and by the animator's bare-scene `safePlaySound` fallback; game code keeps
  addressing the bare logical key (`THERISING_SFX_KEYS`) and never the cache
  key. A bare-key preload silently muted the whole game
  (RISE-0MWMQAPZO004JMH6), so `tests/the-rising/TheRisingSfx.test.ts` pins the
  two key shapes against one another.

### Regenerating the face-off SFX

The face-off resolution sounds and the defeat sting are generated
deterministically with the ToneForge CLI (`tf generate`, pinned recipes and
seeds) so the committed WAVs are reproducible:

```bash
# Slash/impact — played when the winning card's slash lands on the loser
# (the per-pair attack beat; the only one of the four currently scheduled)
tf generate --recipe card-combo-hit --seed 45 \
  --output public/assets/audio/the-rising/slash-impact.wav

# Face-off reveal/impact sting (catalogue asset; not currently scheduled)
tf generate --recipe card-treasure-reveal --seed 42 \
  --output public/assets/audio/the-rising/face-off-reveal.wav

# Card-flight whoosh (catalogue asset; not currently scheduled)
tf generate --recipe whoosh-air-swish --seed 43 \
  --output public/assets/audio/the-rising/float-in-whoosh.wav

# Card-landing tick (catalogue asset; not currently scheduled)
tf generate --recipe card-timer-tick --seed 44 \
  --output public/assets/audio/the-rising/land-tick.wav

# Defeat sting — played once at the start of a defeated card's crumple phase
# (silent under reduced motion). A descending dissonant tone plus a noise
# burst — the card-combo-break interruption signature for a card destroyed.
tf generate --recipe card-combo-break --seed 48 \
  --output public/assets/audio/the-rising/crumble-defeat.wav
```

The keys live in `THERISING_SFX_KEYS` (`src/scenes/TheRisingConstants.ts`),
load through `preloadRisingSfx` (`src/scenes/TheRisingSfx.ts`) via
`audioPathWithFallback` under the namespace-scoped cache key from
`risingSfxAssetKey`, and are played only through `SoundManager`/`safePlaySound`.

### Face-off resolution feedback

A contested slot resolves the moment a placement forms it, and its pair is
presented as one **lunge → slash → indication reveal** beat, paced slowly
enough that each stage can be followed:

- **Lunge** — the winning card lunges at the losing card over
  `RISING_ATTACK_LUNGE_DURATION` (~320 ms).
- **Pause** — a short `RISING_ATTACK_STAGE_GAP` (250 ms) separates consecutive
  fight stages, so the lunge, the hit and the withdrawal read as three beats
  instead of a blur (RISE-0MVOHUSQB000BVD6).
- **Slash** — a bright slash stroke crosses the loser (the `sfx-slash-impact`
  hit fires) and fades over `RISING_ATTACK_SLASH_DURATION` (~320 ms). The
  loser is removed by the resolution itself; nothing waits on the animation.
- **Withdraw** — after a second 250 ms pause the winner returns to its rest
  position over `RISING_ATTACK_RETURN_DURATION` (~320 ms). The whole fight is
  `RISING_ATTACK_BEAT_DURATION` (1,460 ms).
- **Indication reveal** — the per-slot face-off summary card that used to scale
  in over `RISING_END_ROUND_REVEAL_DURATION` (600 ms) — both sides' totals
  (base + support), a divider, the winner highlight and a `+N VP` badge — is
  **removed** (RISE-0MY645K3P000CRV1): the duel animation is the presentation
  and the transcript/events log the written record. The reveal tween still
  scales in the slot-0 both-card VP indication
  (`RISING_END_ROUND_REVEAL_DURATION`, 600 ms). Each pair's beat still stays
  inside the per-slot interval (`RISING_END_ROUND_PAIR_BEAT_BUDGET`, 1,800 ms);
  the final pair may also borrow the read hold
  (`RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET`). The sequence never grows to make
  room for the fight.
- **Damage exchange** — every decided contest reports the symmetric exchange, not
  just the winner: the `face-off` and `immediate-face-off` events record each
  side's dealt damage and every absorption (the per-slot summary card that also
  stated each side's before/after strength and a `-N STR` read-out is removed,
  RISE-0MY645K3P000CRV1), and the duel animation plays the exchange. On the
  settled board a survivor's badge paints its **reduced** strength with a
  damage-coloured stroke, and the card tooltip states `reduced from N` beside
  it. In the retained measurement-only `instantFaceOff` path the events log and
  the settled state are the record, because the resolved cards leave the board
  on the same beat.
- **Cascade** — when the slot-0 shift ruleset is on, a slot-0 resolution whose
  exchange cleared both stacks also removes them and compacts every remaining
  card to the front (shifting to the first occupied slot, closing the whole
  leading gap); a shift that re-contests slot 0 resolves and presents in turn,
  one per-slot interval apart (`RISING_CASCADE_STEP_INTERVAL`, 1,800 ms), with
  the shift sliding over `RISING_TIMELINE_SHIFT_DURATION` (760 ms), and the
  controller releases its queued continuations after the last step plus the
  shift and the `RISING_END_ROUND_REVEAL_HOLD` read hold (1,400 ms) —
  `cascadeReleaseOffset` is therefore ~11.2 s across a full five-slot cascade.
  Slot 0's award is damage-based like every other slot; the won VP pops settle
  on the same path.  The won VP pops settle on the same path.
- **The duel** (RISE-0MWBX02H2005S77V) — a decided step whose winner keeps a
  live board card and whose loser can be staged presents as a paced duel of
  shrinking exchanges instead of a single lunge-and-slash: the winner lunges
  and draws a slash across the loser, the loser counter-strikes, both cards'
  strength badges repaint to their **truthful** reduced values, a readable
  pause separates exchanges, and the exchange that takes a card to zero
  **crumples** it out (scales down and fades over `RISING_CRUMBLE_DURATION`,
  1,500 ms) and then **throws** it clear of the screen over
  `RISING_THROW_DURATION` (1,000 ms) before the beat settles. That is the one
  exit contract, `RISING_DEFEAT_EXIT_MS` (2,500 ms): a 1.5 s crumple followed
  by a 1 s throw of `RISING_THROW_DISTANCE` — the canonical viewport height
  plus one card height, so the card always ends fully off screen — away from the
  board in the defeated card's own direction (player → down, adversary → up).
  The contested
  step budget charges that whole exit for every card it removes. The duel is
  **derived from the resolution record** (`duelExchangePlan`): the loser falls
  one point per exchange to
  zero, the winner falls only by the damage it actually absorbed, and the
  exchange count is the loser's point swing — so the animation can never
  disagree with the rules. The cadence is a named, tested schedule, not
  ad-hoc arithmetic: the first exchange is the longest (`RISING_EXCHANGE_DURATION_FIRST`,
  600 ms), each later one is `× RISING_EXCHANGE_SHRINK_FACTOR` (0.7) shorter,
  floored at `RISING_EXCHANGE_DURATION_MIN` (200 ms) so a long duel
  accelerates without blurring, with `RISING_EXCHANGE_PAUSE` (150 ms) between
  exchanges; the step's total is asserted against `RISING_FACEOFF_STEP_BUDGET`
  (7,000 ms) via `duelStepFitsBudget` **before** any tween runs, so a future
  re-tune fails loudly instead of silently lengthening the face-off. The
  recorded budget derives from the cadence itself: the four exchanges the
  shrinking schedule produces (600 + 420 + 294 + 205.8 ms), their three 150 ms
  pauses, and two full 2,500 ms defeat exits for a mutual wipe total 6,969.8 ms,
  recorded as 7,000 ms. Both sides' support helpers are staged in the arena
  rows beside their champions
  for the duel, so their base strength reads throughout, and the survivors
  return home with the clear. Presentation only: the settled board,
  the VP award, the transcript and the end-condition evaluation are exactly
  what the rules layer produced — the choreography never mutates them (the
  state-parity contract the unit tests pin).

- **Exit beat** (RISE-0MWOW7KL1003UFAW) — every card a face-off removes leaves
  with the same visible exit a paired duel defender plays, so no card ever just
  blinks away. A card struck down in an exchange already **crumples and is
  thrown** (see *The duel*); this beat covers the cards an exchange never
  reaches.
  `fadeFlightlessRemovedCards` fades each removed card that has no disposal
  flight where it stood — a removed card the all-participant arena rows could
  not seat (the rows stage every participant, so this is the fallback for a
  record with no participant to stage) — through the same `crumbleCards`
  two-phase exit (`RISING_CRUMBLE_DURATION` crumple then
  `RISING_THROW_DURATION` throw, 2,500 ms in all), matching a duelled defender
  exactly. Every card carries its
  own side into the batch, so two rows' cards are thrown in opposite
  directions. It
  runs on the arena tail (`presentArenaStep`'s stage clear), which skips the
  cards the arena already staged — under the all-participant rows
  (RISE-0MXUB0ULW007RC7A) a swept supporter is staged and leaves through the
  arena's own duel/straggler exit, so this beat is the fallback rather than a
  swept supporter's only exit.
  Its start is audible: `sfx-crumble-defeat` (a ToneForge `card-combo-break`
  sting, recipe seed 48) plays once per card as its crumple begins, through the
  animator's `playSfx` path so mute/failure handling is unchanged — and it is
  silent under reduced motion, where there is no crumple. A
  `discard`-destined disposal flight keeps its own pile exit, a tie's own
  contesting cards keep the mutual-destruction beat (a swept helper is staged
  and paired too), survivors are never faded, a card
  whose sprite cannot be resolved is skipped gracefully, and under reduced
  motion the settled repaint still paints the removal with no new travel.
  Presentation only: the VP award, the damage exchange, the settled board, the
  transcript and save/load state are unchanged.

- **The arena** (RISE-0MWER4KHI0004GF4) — every full-motion face-off, decided
  **or drawn**, is presented on a **full-screen stage** instead of in place on
  the board, so a face-off takes one path whichever initiator struck and
  whatever its outcome (charted by `tests/the-rising/TheRisingFaceOffPathChart.test.ts`).
  The contesting cards
  — each side's entire stack **plus the supporting cards that contributed** —
  lift into two opposing rows (the adversary's above, the player's below) on a
  black backdrop framed by a two-tone border: the top half Irish-tricolour
  orange (`RISING_ARENA_BORDER_TOP_COLOUR`, `#FF883E`, the adversary side) and
  the bottom half green (`RISING_ARENA_BORDER_BOTTOM_COLOUR`, `#169B62`, the
  player side). The rest of the tableau stays behind the obscured screen
  (`RISING_ARENA_BACKDROP_DEPTH` 30, below the rows at
  `RISING_ARENA_ROW_DEPTH` 40).
  - **Reveal** — `stageReveal` fades the backdrop in over
    `RISING_ARENA_REVEAL_FADE_DURATION` (500 ms) while every staged card lifts
    into its row seat over `RISING_ARENA_CARD_LIFT_DURATION` (700 ms) and
    **straightens upright** — the lift tweens the card's `rotation` to 0, and
    the reduced-motion snap seats it at 0 — so a card lifted out of a fanned
    stack (up to the 19° fan tilt) faces off in a straight rank rather than at a
    lean; the two motions run in parallel and settle on
    `RISING_ARENA_STAGE_REVEAL_MS` (700 ms), a derived constant asserted against
    the stage budget (`stageRevealFitsBudget`) at module load.
    (RISE-0MX0I0IIQ001I4Z7)
  - **Rows** — `composeArenaRows` derives both rows from the resolution record
    (never from visual state), ordered **weakest → strongest with the weakest at
    the left**; every participant is staged — every member of both contested
    stacks and every member of each contributing support stack on both sides,
    including the supporters the resolution removes (flagged so their removal
    still plays visibly) — and unequal-width rows centre on the same row band.
  - **Duels follow the record** — `arenaDuelSequence` stages the fight the record
    describes: a decided step is derived from the exchange's `absorbed` lists,
    one exchange per absorbed damage point in absorption order, so every hit
    lands on the card the record damages at that point — a member that absorbs
    several points is struck several times, a supporter the spill reached is
    struck where it stands, the recorded strength-3 member counts down 3 → 2 →
    1, and no card is ever staged as a stand-in for another. A record with no
    exchange (a tie, or a pre-exchange fixture) falls back to pairing each row's
    left-most cards, weakest pair first.
    `duelPairs` plays each pair with the existing exchange beat (no new fight
    motion), counting each card down from the point's recorded
    `strengthBefore` to its `strengthAfter` (`arenaRowFinalStrength` reads the
    record's reduction; nothing is invented), and the loser leaves through the
    two-phase crumple-and-throw exit.
    Once the last pair resolves, every removed **straggler** — a card the record
    removes that no exchange stages — is consumed with that same
    crumple-and-throw exit where it stood, thrown away from its own row, so it
    leaves exactly like a paired defender instead of
    vanishing when the stage clears; a straggler the record keeps is never
    faded, and one whose sprite cannot be resolved is skipped gracefully. A
    **draw** presents here too: `arenaDuelSequence` reports `tie: true` **with
    pairs** — a tie destroys both stacks, so both tied cards end on zero — and
    `duelPairs` plays each tied pair as one **mutual clash** through the same
    exchange beat: both sides lunge and strike (the attack slash sounds) and
    **both** cards crumple and are thrown together. A draw is therefore never a
    second, quieter
    class of face-off, and its single clash keeps it inside
    `RISING_FACEOFF_STEP_BUDGET` however strong the tied cards are.
  - **Everyone attacks** (RISE-0MXUB0V7M0068KB9) — once the last recorded pair
    resolves, **every remaining participant** — a supporting member, a card the
    exchange absorbs no damage on, a survivor — plays one **support attack beat**
    (`playSupportAttackBeat`): a lunge
    (`RISING_SUPPORT_ATTACK_LUNGE_DURATION`, 240 ms), a readable hold
    (`RISING_SUPPORT_ATTACK_HOLD_DURATION`, 120 ms), a slash stroke with the
    impact SFX (`RISING_SUPPORT_ATTACK_SLASH_DURATION`, 200 ms) and the withdrawal
    (`RISING_SUPPORT_ATTACK_RETURN_DURATION`, 240 ms) — one named beat
    (`RISING_SUPPORT_ATTACK_BEAT_MS`, 800 ms) per participant, ordered after the
    absorbed exchanges and before a removed straggler's own exit. A participant the
    record removes attacks before it leaves, and with no standing foe the beat
    still plays towards the opposite row's anchor, so **every card staged in the
    arena rows attacks at least once** per face-off. `arenaSequenceFitsBudget`
    bounds the whole sequence before a single tween runs: each recorded pair is
    still charged to `RISING_FACEOFF_STEP_BUDGET` on its own, and the support
    beats to the participant-derived `RISING_FACEOFF_SUPPORT_BUDGET_MS`
    (`RISING_MAX_ARENA_PARTICIPANTS` 10, derived from the two sides' five-card
    cap), so an over-budget sequence fails loudly instead of silently stretching
    the cadence. A support beat repaints no strength and removes nothing: the
    resolution record stays the only authority on damage, strengths and outcomes,
    and under reduced motion the beats simply do not travel — the settled paint
    already carries the same information.
  - **Clear** — `stageClear` fades the backdrop out over
    `RISING_ARENA_CLEAR_FADE_DURATION` (500 ms) while the **surviving** cards fly
    home to their timeline slots and depths over
    `RISING_ARENA_CARD_RETURN_DURATION` (600 ms), **regaining the rotation they
    held before the lift** (tweened home in full motion, snapped under reduced
    motion) and landing on their **fanned resting positions** — the stack
    member's own fan offset, not the slot centre (RISE-0MXC9YP6L0019ZAL): the
    controller captures each card's pre-lift fan position and supplies it as
    the return target, while the animator keeps each card's resting rotation
    from the lift and consumes it on the return, so the arena never leaves the
    timeline fan flattened or overlapping — settling on
    `RISING_ARENA_STAGE_CLEAR_MS` (600 ms). Only the
    survivors fly home — a card
    the record removed never returns. It has already left with its exit beat
    (the crumple and throw above, or a disposal flight), so the clear reveals a
    tableau
    with no silently-discarded card.
  - **Reduced motion** — the arena is still shown, statically: reveal, outcome,
    every strength value and the audio beats all present, with **no** fade,
    lift, slash, crumple, throw or flight (`RISING_ARENA_REDUCED_MOTION_TRAVEL_MS` is 0
    by contract), so the whole sequence lands on one tick. The one audio
    exception is the crumple's own defeat sting (`sfx-crumble-defeat`), which
    does not play at all under reduced motion — there is no crumple to sound
    (RISE-0MX0NRLXB007DVJJ, parent AC4); the slash/impact and VP-pop beats still
    play.
  - **Presentation only** — the sequence is choreography derived from the
    resolution record; the settled board, VP, transcript and end-condition
    evaluation are byte-identical to the un-staged resolution, and undo/redo
    (`ResolveBoardCommand`) still replays deterministically. The backdrop asset
    is the committed `public/assets/games/the-rising/arena-backdrop.svg`, with a
    deterministic texture fallback for headless or asset-less runs.

With **reduced motion** enabled the resolution is instantaneous — no lunge and
no slash stroke: the winner does not move, each loser disappears immediately
with no crumple or throw tween (the settled repaint paints the removal on the
commit tick, exactly as for every other reduced-motion beat) and the beat
completes at once, while the slash/impact SFX still plays so the outcome is
never lost. All
presentation is fire-and-forget on `SoundManager`/`safePlaySound` paths and
never mutates rules state, so undo/redo (`ResolveBoardCommand`) replays
deterministically.

**Content and sourcing.**

- **Thumbnail** — `public/assets/games/the-rising/thumbnail.png` is an in-house
  placeholder.
- **Historical sources** — every spirit card cites at least one published
  reference. The canonical citation table is `src/data/sources.json`, mirrored
  for attribution in the core repository's
  [`public/assets/CREDITS.md`](core/public/assets/CREDITS.md).

All content is commemorative and source-backed rather than partisan.

## Event log (debug feed)

Every significant action is emitted once, at the point the rules commit it,
through the engine's typed `GameEventEmitter`. The vocabulary **mirrors the
session transcript 1:1** (draw, legal and rejected placement with its reason,
discard, adversary play, per-slot face-off with both totals, VP award, the
`progressiveFaceOff` cascade steps, game end, and
`undo` / `redo` reusing the engine's names), so the live feed and the durable
record cannot drift: each action is recorded **and** emitted from one shared
helper call (`TheRisingEventLog`), never from an animation callback.

**Support records carry per-member detail.** The `playerSupport` and
`adversarySupport` fields of every `face-off` and `immediate-face-off` event
are the resolver's own `SupportBonus` record, so beside the helper ids, the
summed `totalStrength` and the capped `bonus` they also carry the per-member
`helpers[].memberStrengths` in stack order. That is the same detail the
events log records (and the transcript's `playerSupport` / `adversarySupport`
inherit the identical shape), so replay and transcript readers read the record
instead of re-deriving the sum (RISE-0MWJP9I3F002SR5B).

**Where to see it.** In a development build open the Settings panel → Debug
Tools → **Game Events**. The overlay reads the engine's `GlobalEventBuffer`,
so it shows the whole session from start-up — including events that fired
before the panel was opened — and adds nothing to production builds (the
buffer subscription is behind `import.meta.env.DEV`; the emitter is a no-op
when nothing is listening). The session export (Debug Tools → **Export
Session**) carries the durable transcript of the same actions.

**Colour coding.** Each row's `[eventName]` token is coloured by category, with
a short ASCII tag beside it so the feed still reads when colours are hard to
tell apart (colour-blindness, glare, a greyscale screenshot):

| Category | Tag | Events | Default | Colour-blind safe |
| --- | --- | --- | --- | --- |
| Placement | `PLACE` | `placement-attempted`, `adversary-played` | green `#169B62` | `#009E73` |
| Draw | `DRAW` | `draw`, `adversary-draw` | amber `#FFB347` | `#E69F00` |
| Discard | `DISCARD` | `discard` | `#C792EA` | `#CC79A7` |
| Contest | `CONTEST` | `face-off`, `immediate-face-off`, `attrition`, `both-card-vp`, `timeline-shift` | red `#FF6B6B` | `#E76F00` |
| Wipe | `WIPE` | `attrition-wipe` | `#FF3B30` | `#FF4D2E` |
| Score | `SCORE` | `vp-awarded` | `#4FC3F7` | `#56B4E9` |
| Lifecycle | `END` | `game-end` | `#FFD700` | `#F0E442` |
| Engine | `ENGINE` | `turn-started`, `turn-completed`, `undo`, `redo` | `#9E9E9E` | `#BBBBBB` |

The dim timestamp and the neutral pretty-printed payload never change colour.
The `[ Palette: … ]` control beside Clear/Pause cycles **Default** and
**Colour-blind safe** (the Okabe–Ito set); the choice is remembered across
reopen and page reload via the engine's `SettingsStore`. Every colour clears
4.5:1 contrast (WCAG AA) against the overlay background `#1a1a2e`. The data
lives in
[`src/TheRisingEventPalette.ts`](src/TheRisingEventPalette.ts); the engine
overlay itself stays game-agnostic.

**Event catalogue.** The authoritative table — name, payload, when it is
emitted, and who consumes it — lives next to the code in
[`src/TheRisingEvents.ts`](src/TheRisingEvents.ts) (`THERISING_EVENT_CATALOGUE`),
with a compile-time exhaustive catalogue test. Game-only names that have no
transcript peer are documented there explicitly: the adversary draw (the
transcript schema is out of scope) and the engine round boundaries
(`turn-started` / `turn-completed`) plus `undo` / `redo`.

**Adding an event.** Declare it in `TheRisingEventMap` (the module augments the
engine's `GameEventMap`, so `emit` / `on` stay fully typed), add a catalogue
row, and add **one** `TheRisingEventLog` method that records the transcript
peer and emits in the same call. The engine-side contract for game-specific
events — interface augmentation plus the catch-all `onAny` subscription that
feeds `PhaserEventBridge` and the debug buffer — is documented in the core
repository's `docs/DEVELOPER.md` (§ *Engine Event System → Game-specific
events*).

## Licensing

This project is released under the [MIT licence](package.json). All assets are
permissive (MIT/Apache-2.0/CC0 or similar); see
[`core/public/assets/CREDITS.md`](core/public/assets/CREDITS.md) for the full
attribution list.

## Related

- [Tableau Card Engine](https://github.com/TheWizardsCode/Tableau-Card-Engine) —
  the shared engine and toolchain composed here as `./core`.
