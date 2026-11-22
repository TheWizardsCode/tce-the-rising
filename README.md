# 1916: The Rising

_1916: The Rising_ is a single-game distribution of the
[Tableau Card Engine](https://github.com/TheWizardsCode/Tableau-Card-Engine):
a commemorative solitaire timeline game played across the span of Irish
history. This repository builds a launcher that contains exactly one playable
example game — **1916: The Rising** — alongside the core-owned **Gym** (always
present in the engine's game selector).

You are a *seanchaí* — a keeper of memory. The spirits of Ireland's past will
speak to someone who listens, but you do not face the Rising alone. An active
**adversary**, drawn from the same 1169–1916 history, contests a **shared
five-slot board** with you. Both sides begin with a **hand of three** cards
(cap five) and take a single **draw, play, discard or retire** action each turn;
placement splits on the slot you aim at: an **empty slot** must be **opened in
order** — the card's death year keeps the **whole shared timeline**, player
**and** adversary cards together, in **non-decreasing order left → right** —
while a slot the **other side already holds** is a **face-off**, legal whenever
the two figures' adult lifetimes overlap, even when that leaves the combined row
out of date order. The **discard** action is the escape hatch when no card in
hand can be legally placed: **selecting several cards and discarding discards
them all as the turn's single action**, via a pile click or by dragging any
selected card onto the pile — the drag carries the selection exactly as it does
for a play. A contested slot resolves **the moment it is
formed**, inside the same action: the higher total strength wins, the loser's
card leaves the board and the winner's side scores the loser's strength in
**victory points**; an **exact tie** is a **mutual destruction** — **both cards
leave the board** and **neither side scores**. When **slot 0** resolves the
winner scores both cards, both leave the board and the surviving row compacts
to the front — every remaining card shifts to the first occupied slot, closing
the whole leading gap — cascading until slot 0 is uncontested or empty;
a **tie at slot 0** clears both cards with **no victory points** to either side
and the shift still happens. The match ends only when a side can make **no
legal action at all** — no card to place, draw or discard, so its hand and deck
are both empty — and the side with the most **victory points** wins; a level
victory-point standing at that point is a **player win** (the separate
match-level rule, see
[Victory and defeat](#victory-and-defeat)).

## The game

### The adversary

`src/data/adversaries.json` ships **67 adversaries** — one per spirit, grouped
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
**contemporary-only contest** rule — it never plays into a slot whose occupant
it could never have met, even when its strength would win the face-off — while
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
placement. Inside that rule it reads the five slots as a timeline running
towards 1916: a card whose death year falls in a
slot's date band goes there, its own adjacent death years stay non-decreasing
(support-readable adjacency — the retired +1 chronological bonus is gone), and it treats blocking as a
weighted objective — a winning card whose death date would sweep your placed
cards away outranks a win that merely denies one of them, which in turn
outranks an unblocking placement. The four weights are exported, documented
constants that balance tooling can override without touching policy code.

### Core loop

The ordered steps below are the **shipped loop**. Two progression mechanics ship
in the same game and the **build** selects one of them —
`progressiveFaceOff` (the **default**) and `instantFaceOff` — with the
`VITE_RISING_PROGRESSION_MECHANIC` build variable, so two players of the same
build always play the same loop and there is no in-game switch and no saved
preference (see
[Build-time gameplay configuration](#build-time-gameplay-configuration)). Both
are **immediate**: a contested slot resolves as it is formed, so there is no
grace turn and no end-of-board resolution. The
[Progression mechanics](#progression-mechanics) section below states each
mechanic's rules.

Each turn is a single decision — **draw**, **play**, **discard** or **retire**:

1. **Draw** — click the **draw deck** to draw the front card into your hand for
   free. Drawing is gated only by the deck holding a card and your hand being
   below the cap of five (a hand at five must play or discard before it can
   draw again).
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
     whenever the two figures could have been alive at the same time, win or
     lose, **even when the row around it is out of date order**. A legal
     contemporary contest may therefore leave the combined timeline
     non-monotonic — that is intended (the operator's rule), and it is the one
     case where the row is allowed to read out of order.
   - **Stacking and combined plays** — a slot you already hold is not closed to
     you: you may lay one card onto your own stack, or lay **several hand cards
     together** into the same slot as the turn's **single action**, whenever
     every card joining the stack overlaps every member already there — and, in
     an uncontested slot, every other card in the play. A slot you already hold
     is a **stack target** gated by that adult-lifetime overlap alone, so the
     death years of cards in other slots never veto the addition — a legal one
     may leave the row out of date order, exactly as a legal contest may (see
     [Stacking and combined plays](#stacking-and-combined-plays)). A **contested**
     slot relaxes only that play-internal pair: each card must still overlap the
     opposing figure and your own stack there, but the cards of the play need
     not overlap each other. A multi-card play must land in **one** slot; cards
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
   (beside your deck), or drag **any selected card** onto it: **selecting several
   cards and discarding discards them all as the turn's single action**, and the
   drag carries the selection exactly as it does for a play. Discarding
   **consumes your turn**: the cards move face-up to your discard pile, where
   they stay — never reshuffled into the deck and never counted towards deck
   exhaustion — so your next turn can draw normally, including after discarding
   from the hand cap. The discard is the escape hatch when no card in hand can
   be legally placed; a single-card discard is the one-card case of the same
   action, and each card is **animated** to the pile (see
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
5. **Adversary turn** — after your action settles, the adversary draws, plays or
   discards by its deterministic policy, obeying the same hand cap and the same
   contested-vs-empty placement gate; it discards when no hand card has a legal
   placement and no draw is legal, or while it cannot draw and the best legal
   placement would lose its face-off.
6. **Immediate resolution** — a contested slot resolves **the moment it is
   formed**, inside the same action and with no grace turn and no end-of-round
   beat: each side's **stack** compares **total strength** — the **summed base
   strength** of its members plus the **support
   bonus** from adjacent same-side stacks (see
   [Supporting actors](#supporting-actors) and
   [Stacking and combined plays](#stacking-and-combined-plays)) — the higher
   total wins, the winner's side **scores the losing stack's summed base
   strength** in victory points (the support bonus never scores VP), and the
   **whole losing stack** leaves the board — the **legacy** aftermath, played
   when loser attenuation is off. With **loser attenuation on (the default)**
   the losing side's participating cards are **reduced** instead and only cards
   taken to zero leave (see
   [Face-off loser attenuation](#face-off-loser-attenuation)); when attenuation
   is off, under the support-sweep ruleset the losing side's contributing
   adjacent-slot supporters leave with it, and the legacy sweep-off ruleset
   keeps them (see [Supporting actors](#supporting-actors)). An **exact tie** is a **mutual
   destruction**: **both stacks leave the board** and **neither side scores**.
   When **slot 0**
   resolves the winner additionally scores **its own stack's summed base
   strength** (victory points for both stacks), both slot-0 stacks leave the
   board, and every remaining card **shifts to the first occupied slot** — the
   surviving row compacts to the front (closing the whole leading gap, so slot
   *n* moves to slot *n*−*k* and the top *k* slots empty); if that shift contests
   slot 0 again it resolves again, **cascading** until slot 0 is uncontested or
   empty. A **tie at slot 0** removes both stacks with **no victory points** to
   either side and still shifts. A stack that sits alone in a slot scores
   nothing on its own: points come only from won face-offs.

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
the **opposing figure** and with **every member of your own stack** in that
slot, but the cards laid together need not share one with each other. The rule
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
+1 chronological bonus is gone, RISE-0MVTU0HG7002DZWM). The winner's
side scores the **losing stack's summed base strength** in victory points.

**Whole-stack sweep (legacy aftermath).** With loser attenuation off, the
**entire losing stack leaves the board** — never half of it — while the winning
stack stays in play; with loser attenuation on (the default) the stack is
reduced and only members taken to zero leave (see
[Face-off loser attenuation](#face-off-loser-attenuation)). A stack counts as **one
occupant** of its slot for the end condition. Its timeline year is its **latest
member death year** (`max` over the members), so an early-dying card riding a
later-dying stack-mate stays in play past its own death year; a stack is never
removed member by member.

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
year) and in the **face-off panel**, which states each side's total, its `×N`
member count and its **support read-out** — the per-member form `+2 (3+3+1)`
when a 3/3/1 neighbour stack lends +2, naming each contributing card exactly
as the single representative card the helper tuck animates — so dropping the
face total loses no face-off information.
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

### Progression mechanics

The progression mechanic is chosen when the game is built, so it is identical
for every player of a build. The rules layer stays pure and deterministic under
both, which is what makes seeded matches and balance sweeps reproducible.

**`progressiveFaceOff`** (the default) — the immediate conveyor loop: there is
**no grace turn, no end-of-board resolution and no clock**. A slot contested by a
placement resolves the moment it is formed — the higher total strength wins, the
loser's card is removed, and the winner's side scores the loser's strength at one
victory point per point of strength. An **exact tie is a mutual destruction**:
**both cards leave the board** and **neither side scores**. When slot 0
resolves, the winner additionally scores **its own card's** strength (victory
points for both cards), both slot-0 cards are removed, and the surviving row
compacts to the front — every remaining card shifts to the first occupied slot
(closing the whole leading gap, so slot *n* moves to slot *n*−*k* and the top
*k* slots empty); if the shift contests slot 0 again it resolves again, cascading until
slot 0 is uncontested or empty. A **tie at slot 0** removes both cards with **no
victory points** to either side, and the shift still happens.

**`instantFaceOff`** — the immediate loop with disposal: a contested slot
resolves on placement with exactly the same arithmetic as `progressiveFaceOff`
(including the slot-0 both-card score, the left shift and the cascade), but every
resolved card then leaves the board — the losing card goes face-up to its
owner's discard pile (never reshuffled) and the winning card is appended to the
bottom of its owner's draw deck, so a resolved slot outside slot 0 is left empty
and a winner can be drawn and replayed later. Under `instantFaceOff` the
adversary may also deliberately lose a face-off when removing your card is worth
more than the card it gives up (its strategic-sacrifice objective).

Both mechanics can also play the **attrition aftermath** (on by default): an
independent build-time flag under which a **won** face-off damages the winning
stack instead of leaving it at full strength (see
[Build-time gameplay configuration](#build-time-gameplay-configuration)). With
the flag explicitly off, the descriptions above are the whole rule.

The in-game **Help → Progression Mechanics** page states the same rules with the
live constants of the build, and **Help → Face-off Attrition** describes the
attrition ruleset.

### Who may contest a slot

A slot may only be **contested** by two figures who could have been alive at
the same time. Each figure's **adult lifetime** is the inclusive window from
`birth + 20` to `death` — from the year the figure turns twenty until its death
year, with no upper age cap (RISE-0MVXW2HRT000GO5E) — and two lifetimes count as
overlapping when they share even a single year, the `birth + 20` and `death`
boundary years included. A figure who died before turning twenty has an empty
window and can never contest a slot.

**Contested placements answer to this rule alone** (RISE-0MVPAAGM3008OJAB): a
face-off is legal whenever the two lifetimes overlap, whatever the death years
of the cards in other slots — so a contemporary contest may leave the combined
row reading out of date order (Anna Parnell d. 1911, Michael Davitt d. 1906
contesting the slot beside her, Edward Carson d. 1916 beyond). The death-year
ordering rule binds **empty** slots only: the row you *open* is the timeline the
reader follows, and a face-off is decided by whether the two figures could have
met. See [Core loop](#core-loop) for the placement rules themselves.

The rule is **symmetric**: it gates the player's `canPlaceFromHand` and the
adversary's `adversary-play` transition alike, and both sides refuse an
impossible contest with the same reader-facing reason. It decides only whether
the pair could have met, never who would win — the player may contest any slot
whose occupant they could have met, win or lose. The adversary additionally
never plays into a slot whose occupant it could never have met, even when its
strength would win the face-off; inside that limit it prefers a slot it would
win against a contemporary, then an empty (uncontested) slot, and only when
nothing better is legal a slot it would lose against a contemporary.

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
champion's own adult lifetime (the same `birth + 20` to `death`
windows as the [contemporary rule](#who-may-contest-a-slot)) lends its **base
strength** to the champion. The **support bonus** is `ceil(sum of the helpers'
base strengths / 2)`, capped at the maximum of **+2 per side per slot**: two
strength-1 helpers give +1, one strength-3 helper gives +2, and two strength-3
helpers also give +2 rather than +3. It is the **only face-off modifier** — the
+1 chronological bonus is retired (RISE-0MVTU0HG7002DZWM) — and it
applies to the adversary's champions exactly as it applies to the player's,
and the adversary policy evaluates the same bonus when it judges a slot — the
AI's winning and losing judgements never disagree with the resolver.

Support changes how a face-off **totals**, never what it **scores**: the
winner's side scores the loser's **base** strength in victory points (support
never scores VP). Whether a defeat also **removes** the supporters is a build-time decision. With
loser attenuation on (the default) a lost face-off **reduces** the losing
side's participating cards instead of sweeping them, so the support sweep
applies only when loser attenuation is off. With loser attenuation off, the
build-time **support sweep** ruleset (`VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, on
by default — no in-game switch, no saved preference) decides: with it on a
losing or tieing side's contributing adjacent-slot supporters are swept with
the champion, while with it off the legacy ruleset keeps them (helpers are
**never removed**) so win or lose only the losing champion leaves the board.
Either way the **winning** side's
supporters always stay.

Worked example (from the seed): an adversary champion of strength 3 with two
strength-1 helpers totals `3 + ceil(2 / 2) = 4`, while a player champion of
strength 2 with one strength-3 helper totals `2 + ceil(3 / 2) = 4` — a pair of
weak allies and a single strong one lend the same support.

**How the read-out names a helper.** The face-off panel's support line and the
events log name each contributing helper's **per-member** strengths in stack
order — `+2 (3+3+1)` for a 3/3/1 neighbour stack — rather than one summed
figure, so the help shown matches the single **representative card** the
helper-tuck beat animates in (RISE-0MWJPCUQY001WV1G). A stacked neighbour
still contributes **once** with its **summed base strength**: the
`ceil(sum / 2)` bonus and the `+2` cap read the sum and never each member
separately, and a one-member helper still reads exactly its own strength. The
read-out is presentation only — the totals, the victory points and every
removal rule are unchanged. Support does not settle the aftermath either: a
supported 4 beating an unsupported 3 can still end in a **wipe** under the
default attrition ruleset, because the winning strength-2 champion must absorb
the loser's base strength and is destroyed by its own win (see
[Build-time gameplay configuration](#build-time-gameplay-configuration)). That
wipe plus loser attenuation is exactly the end state the face-off report
observed — the arithmetic was already correct, not a dropped bonus.

**Tuned magnitude.** The cap was chosen after the end-to-end balance
observation and is measured on the tuned tree: the accepted 250-seed sweep
([`docs/balance/rising-sweep-250-progressiveFaceOff-support-tuned/`](docs/balance/rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md))
reports a player win rate of **0.516** (ties count as wins) and an average VP
spread of **0.68** — inside the agreed envelope of **50% ± 10%** (0.40–0.60)
and `|spread| ≤ 1` — with the decision, its evidence links and the fallback
ladder recorded in
[`docs/balance/support-bonus-retune-decision.md`](docs/balance/support-bonus-retune-decision.md).

**Current game (superseding note).** The **0.40–0.60 / ≤ 1** envelope above is
the support-tune era's record. Producer ruling A (RISE-0MVZEOVQG0075XSU)
re-baselined the accepted envelope for the current game to a player win-rate
floor **0.38** and an average VP-spread ceiling **1.9**. On the current final
tree the shipped default, `progressiveFaceOff`, measures **0.348** (below the
floor) and `instantFaceOff` measures **0.580**; the split is not the cause. See
[`docs/balance/contested-slot-gate-cadence-decision.md`](docs/balance/contested-slot-gate-cadence-decision.md)
for the final-tree evidence, the attribution and the retune extension path.

### Key moments

A **moment** is a second card type that records *something a figure did* — a
point in time at which a spirit or an adversary acted — and is played onto a
figure that is **already on the board** to change its strength. Each side has
its **own moments deck**, and drawing from your deck may yield **either a
figure or a moment** (see
[`docs/key-moments-design.md`](docs/key-moments-design.md) for the mechanic's
full design, its card anatomy, the worked arithmetic and the adversary's
moment judgement).

Playing a moment is the turn's **single action** — it replaces draw, play or
discard — and it may target a figure on **either side** of the board. A figure
carries at most **one** moment; a second moment cannot be played onto a figure
that already has one. A moment's strength is **added to that figure's base
strength**: it raises the
victory points a losing card concedes, exactly as authored base strength does,
and it is consumed by loser attenuation and attrition on the same terms (a
figure reduced to zero by a moment leaves the board, mirroring loser
attenuation). A moment is **not a face-off modifier** and never enters the
support bonus or its `+2` per side per slot cap (see
[Supporting actors](#supporting-actors)); it is a change to a card's **base
strength**, in the same way stacking sums its members' base strengths. A
**single-person** moment is **positive-only** — it can only raise the figure it
is played on. A **two-person** moment is played on **either participant** at
the player's choice — `+N` strength on the spirit participant, `−N` on the
adversary participant — so the same moment can help one side of a face-off or
hurt the other. The adversary plays moments too, under its existing win-first
deterministic policy: it never passes over a winning placement to play a
moment, and otherwise it plays the moment its **weighted-score judgement**
prices highest, with the moment's **mirrored polarity** read from the card as
written (`+N` on the adversary participant, `−N` on the spirit participant of
a two-person moment, positive-only for a single-person moment).

**The shipped decks.** Each side's moments deck ships a curated 10–15 sourced
moment cards (24 in total) spanning all seven era chapters — see
`src/data/moments.json`, mirrored as `MOMENT_CARDS` in `src/TheRisingContent.ts`
and validated by `validateMomentCards`. The deck is deliberately scarcer than
the 67 figures per side: mostly single-person `+1` boosts, with a minority of
`+2` and a few two-person `+N`/`−N` cards, and no figure appears on more than
one card.

**In play.** A session's deck is a composed draw stream: a side's seeded figure
shuffle with that side's moments interleaved at deterministic seeded positions
(`composeDrawStream`). Because the deck is 67 figures plus 12 moments per side,
roughly **one draw in six** yields a moment, so the second card type is a real
presence in every match rather than a rules-only concept. The same seed
reproduces the same composed deck, and filtering the moments out restores the
figure order unchanged.

**The card face and tooltip.** A moment card reuses the figure card's 132×163
face and badge/portrait/text-band anatomy, but has **no dates band** — a moment
is an event, not a lifespan. Its top-left badge shows the signed value (`+N`,
or `±N` for a two-person moment); its art region shows the participant
portrait(s), with a single participant filling the region and a two-person
moment splitting it into side-by-side portraits — spirit left with `+N`,
adversary right with `−N`. The text band carries the moment text with the value
written into it. Resting the pointer on the card (or pressing and holding, on
touch) shows the card tooltip after the shared hover-intent dwell — 1 s with a
mouse, 0.5 s for a touch hold, so sweeping across faces never flashes tooltip
text (RISE-0MWNEACUU009KOTH): the full historical text, the figures involved and
the polarity rule. Once it is up, the tooltip keeps following the pointer across
the same card while the pointer stays on it. The
shared metrics live in `src/scenes/TheRisingCardFace.ts` and the tooltip
composition in `src/TheRisingCardTooltip.ts`.

The in-game **Help → Key Moments** page states the same rule in player-facing
language (RISE-0MWJ74O1E009NYXW).

### Victory and defeat

How a match ends is the same under both shipped mechanics —
`progressiveFaceOff` and `instantFaceOff` (see
[Progression mechanics](#progression-mechanics)): a side can make **no legal
action at all** — no card to place, draw or discard, so it has an empty hand
and an empty deck — or a single side completes the **whole-timeline wall** (a
character in every slot; RISE-0MW7V58ZP0058NMI). The old last-slot trigger is
gone; the wall both ends and decides the match.

Victory points come from **won face-offs**: a won face-off scores the **losing
stack's summed base strength** (each member 1–3 — the support bonus never scores
VP), and resolving slot 0 also scores the winner its **own stack's summed base
strength**. Neither side scores merely for playing a card, and a stack sitting
alone in a slot scores nothing. The side with the most victory points wins, and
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
the match **regardless of the victory-point balance**. It **ends the match**: a
wall completed by one side is an end trigger on its own (RISE-0MW7V58ZP0058NMI,
Q2=A), so building the whole timeline (“a wall across history”) wins the Match
immediately. When both sides control the timeline, or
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
and an empty deck) — the result is presented in a **dialog centred on the game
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
npm install       # install the dependency tree
npm test          # unit suite (vitest run --project unit)
npx vitest run --project browser  # browser interaction suite (headless Chromium)
npm run build     # type-check (tsc --noEmit) + production bundle into dist/
```

The two suites live in separate vitest **projects** (`unit` and `browser`)
defined in `vite.config.ts`. `.pi/test-config.json` additionally declares
`groups` so that **changed-scope** validation (`implement.py finish`) runs a
changed `tests/**/*.browser.test.ts` file under `--project browser` and a
changed unit test through `npm --silent test`, while the pinned
`suiteCommands` stay the dev-push full-suite gate (see
[docs/dev/pre-push-hook.md](docs/dev/pre-push-hook.md)).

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

The 67-spirit roster and 67-adversary deck must stay balanced: equal strength
points per deck (138 each), a bell-shaped 1/2/3 distribution in every era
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

### Spread tooling

The two figure decks must also stay evenly spread across the seven era
chapters: each chapter should hold within ±1 card of that deck's derived mean
(`deckSize / eraCount`). `src/TheRisingEraSpread.ts` derives the per-chapter
counts straight from `ERAS`, `SPIRITS` and `ADVERSARIES` (no literal deck size
or per-chapter count anywhere), and `npm run balance:spread` is the
designer-facing command that reports the current spread.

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
| `0` | Every chapter of every deck is within ±1 of its deck's mean. |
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
| `VITE_RISING_PROGRESSION_MECHANIC` | `progressiveFaceOff`, `instantFaceOff` | `progressiveFaceOff` |
| `VITE_RISING_FACE_OFF_ATTRITION` | `true`, `false` | `true` (on) |
| `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` | `true`, `false` | `true` (on) |
| `VITE_RISING_FACE_OFF_LOSER_ATTENUATION` | `true`, `false` | `true` (on) |
| `VITE_RISING_TIMELINE_VICTORY` | `true`, `false` | `true` (on) |
| `VITE_RISING_SLOT0_SHIFT` | `true`, `false` | `false` (off) |

`progressiveFaceOff` (the default) resolves contested slots immediately; slot 0
plays as an ordinary slot unless the **slot-0 shift** flag
(`VITE_RISING_SLOT0_SHIFT`, **off by default**) is on, which restores the
established timeline shift (see
`src/TheRisingProgression.ts` and the rules layer). `instantFaceOff` also
resolves contested slots immediately, but every resolved card leaves the board:
the loser goes to its owner's face-up discard pile and the winner to the bottom
of its owner's draw deck, so a winning card can be drawn and replayed later
(RISE-0MVN2V6YO002AHL4). It reuses the `progressiveFaceOff` end condition
(the single immobility end — a side with no legal action) and adds a
**strategic-sacrifice** objective: the adversary
will knowingly give up a card when the enemy card it removes is worth more
(the exported `SACRIFICE_*` weights in `src/TheRisingAdversary.ts`, overridable
through `AdversaryTurnOptions`). Both mechanics' adversary win-first ladder
also values a **slot-0** contest or claim while the slot-0 shift flag is on
(the shared
`SLOT_ZERO_CONTEST_WEIGHT` in `src/TheRisingAdversary.ts`) and, when the
timeline-victory ruleset is on, whole-timeline coverage
(`TIMELINE_COVERAGE_WEIGHT`) instead of the retired last-slot push. Any other
value — including one an old build script still passes — is not a selectable
mechanic: the resolver falls back to the default and reports one diagnostic
(see below).

Set the variable in the environment or in a `.env`/`.env.local` file before
building or serving:

```bash
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff npm run build
npm run dev     # .env.local is picked up by Vite in dev too
```

The variable is parsed by `src/TheRisingProgression.ts` only. An unset, blank
or unrecognised value falls back to `progressiveFaceOff` and reports one
diagnostic; parsing never throws, so a mis-typed build still runs the default
mechanic.

**Face-off attrition (`VITE_RISING_FACE_OFF_ATTRITION`).** An independent
boolean flag selects an alternative **aftermath** for a *won* face-off: the
winning stack absorbs damage equal to the **losing stack's summed base
strength** — the same quantity the victory-point award uses, so the support
bonus never adds to the damage. It is a standalone build-time flag, orthogonal
to `VITE_RISING_PROGRESSION_MECHANIC`, so attrition composes with **both**
`progressiveFaceOff` and `instantFaceOff`: comparison, the support bonus, the
victory-point award, the whole-losing-stack sweep, the `instantFaceOff`
disposal rule and a slot-0 **wipe** or exact **tie** are all unchanged, and only
the winner's aftermath and the slot-0 surviving-winner rule differ. It is **on
by default**: a build that sets nothing plays attrition, and only an explicit
`VITE_RISING_FACE_OFF_ATTRITION=false` restores the legacy aftermath (pinned by
a regression suite).

Accepted values are `true` and `false` (trimmed, case-insensitive); unset, blank
and anything else resolve to **on** with one diagnostic and never throw, so a
mis-typed build plays the attrition ruleset. There is no Settings Panel
entry and no saved preference — changing it requires a new build. It is parsed
by `src/TheRisingAttrition.ts` only (`getFaceOffAttrition()` is the single read
point, with `parseFaceOffAttrition` for the pure parse).

```bash
VITE_RISING_FACE_OFF_ATTRITION=true npm run build
# it composes with either mechanic, e.g.:
VITE_RISING_FACE_OFF_ATTRITION=true \
  VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff npm run build
```

Under the flag the aftermath follows three rules, implemented once in the shared
resolver (`resolveBoardFaceOffs`, via `applyAttritionDamage`) so the immediate
per-slot path, the slot-0 both-card/shift cascade and any legacy full-board
caller cannot drift:

1. **Weakest first, removed at zero.** Damage eats the winning stack from its
   weakest member upward: a member whose strength is fully absorbed is removed
   from play, the next weakest absorbs the remainder, and the survivor's reduced
   strength is what every later face-off, the board and the tooltip read. The
   reduction persists on the board placement (additive optional
   `strengthReduction`) and through save/load, and it is never written to the
   authored roster data.
2. **Equal strengths are a seeded tie-break.** When two damaged members share a
   strength, which one absorbs first is random but deterministic from the
   session seed: the stream is derived from `(seed, slot, step)`
   (`createAttritionRng`) and injected as `options.rng`, so the same seeds
   replay the same tie-break and nothing reads `Math.random()`.
3. **A wiped winner: mutual destruction, or a graduated defeat under loser attenuation.** When the damage is at least the winning stack's whole strength the winner cannot survive its own win, so it leaves play and **neither side scores** — recorded as a wipe (`wipedSlots`) so it is never mistaken for a level contest. What happens to the **losing** side depends on the loser-attenuation flag:
   - With loser attenuation **on** (the default) the losing side is **attenuated**, exactly as on any other loss: its contested stack absorbs the winner's summed base strength (weakest first), then its contributing supporters in seeded-random order, and only cards taken to zero leave play. The losing side's supporters are **reduced, not swept**, and the winning side's own supporters stay. The wiped winner's whole stack still leaves, and the contest still scores nobody.
   - With loser attenuation **off** (the legacy ruleset) a wipe is a **mutual destruction**: **both** stacks leave the board and **neither side scores** — exactly like an exact-strength tie, including the slot-0 shift and the `instantFaceOff` disposal rule.
4. **A slot-0 winner that survives holds the slot.** At slot 0 the winner
   usually scores its own stack's summed base strength as well and both slot-0
   stacks leave as the timeline shifts. When attrition leaves the winner
   **alive** (damage below its whole strength), only the losing stack leaves:
   the winner holds slot 0 at its reduced strength, it does **not** take the
   both-card award, and the timeline does **not** shift (so the cascade stops
   because slot 0 stays occupied). An exact **tie** is still a mutual
   destruction that both leaves and shifts, and a slot-0 **wipe** shifts under
   the legacy ruleset (both stacks leave); with loser attenuation on, the wiped
   winner's stack leaves and the losing side is reduced rather than destroyed.
   Under `instantFaceOff` the winner is disposed of too, so the legacy
   both-removed/shift/both-card-VP rule is unchanged there.

Worked examples (the two the ruleset reproduces exactly):

| Contest | Damage | Aftermath |
|---------|--------|-----------|
| spirit `3` vs adversary `2` | `2` | The spirit wins and is reduced from `3` to **`1`**. |
| adversary `3 + 2` vs spirit `3` | `3` | The adversary wins; its strength-`2` member is removed and its strength-`3` member becomes **`2`**. |

Both mechanics apply the same aftermath arithmetic; under `instantFaceOff` the
surviving (possibly damaged) winner still leaves the board for the bottom of its
owner's draw deck at the end of the resolution, so the reduction is not carried
into a replay — it is a board fact, not a roster fact, and a redrawn card
returns at its authored strength.

**Face-off loser attenuation (`VITE_RISING_FACE_OFF_LOSER_ATTENUATION`).** An
independent boolean build-time flag — **on by default** — changes a **lost**
face-off from "every participating card leaves" to a graduated aftermath: the
losing side absorbs a **strength reduction equal to the winning side's summed
base strength** (the mirror of the attrition rule; support bonuses never add to
it), applied to its contested-slot stack first (weakest member first) and then
to its contributing adjacent-slot supporters in a seeded-random order. A card
reduced to zero leaves play; every other participating card **stays on the
board at its reduced strength** and fights later face-offs at that value, with
the card tooltip showing `reduced from N`. Damage left once every participating
card is exhausted is discarded and never spills to a non-contributing card. The
winning side still pays attrition as usual, an **exact tie** still removes both
stacks, and a surviving loser keeps its contested slot (at slot 0 the winner and
loser both stay and the timeline does **not** shift). A **wiped winner** (its
whole stack paid the price) still scores nobody and is still recorded in
`wipedSlots`; under this ruleset the losing side is attenuated rather than
swept, so a strength-retaining supporter is no longer destroyed.

With the flag on it **replaces the support-sweep removal** for the losing side:
supporters are reduced, not swept. With it explicitly off, the whole shipped
aftermath (the entire losing stack removed, plus the support sweep when that
flag is on) is unchanged and pinned by a regression suite. The rule applies
identically through `resolveBoardFaceOffs` and the immediate path
(`resolveImmediateFaceOffs`/`resolveImmediateSlot`), sharing one absorption
implementation (`applyLoserAttenuation`), and the supporter order comes from the
seeded RNG so the same match seed replays the same aftermath. It is parsed by
`src/TheRisingLoserAttenuation.ts` only (`getFaceOffLoserAttenuation()` is the
single read point, with `parseFaceOffLoserAttenuation` for the pure parse), and
it is orthogonal to the progression, attrition, timeline-victory and support-sweep
flags.

**Timeline victory (`VITE_RISING_TIMELINE_VICTORY`).** A third, independent
boolean build-time flag — **on by default** — adds a **second win condition**: a
side that holds **at least one of its own characters in every slot** of the
timeline wins the match **regardless of the victory-point balance**. An opposing
character in a slot does not break control; only the side's own coverage counts.

It adds **one new end trigger**: the immobility end (a side can make no legal
action) and — when a single side completes it — the whole-timeline **wall**
(RISE-0MW7V58ZP0058NMI, Q2=A: a side that controls the whole timeline ends the
match immediately). When **both** sides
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
# it composes with either mechanic and with attrition, e.g.:
VITE_RISING_TIMELINE_VICTORY=false \
  VITE_RISING_FACE_OFF_ATTRITION=true npm run build
```

**Slot-0 shift (`VITE_RISING_SLOT0_SHIFT`).** An independent boolean
build-time flag — **off by default** — selects whether a resolved slot 0 plays
the legacy "shift left" mechanic: with the flag **on**, a won slot-0 contest
scores the winner **both** cards (its own stack's base strength in addition to
the loser's), removes **both** slot-0 stacks, shifts the surviving timeline to
the front (closing the whole leading gap, so slot 4 empties) and cascades any
contest the shift re-forms at slot 0; a slot-0 tie still removes both stacks
and shifts, awarding nobody. With the flag **off** (the shipped default) slot 0
resolves exactly like any other slot: a win removes only the losing stack and
the winner keeps slot 0, and a tie still removes both stacks (the shared tie
rule) but nothing shifts and nothing cascades. The advisor's slot-0 contest
weight (`SLOT_ZERO_CONTEST_WEIGHT`) is gated on the same flag, and its own
lookahead evaluations flow through the rules layer, so it plays the flag
automatically.

The flag is **orthogonal** to every other `VITE_RISING_*` variable and composes
with both progression mechanics and all other rulesets. Accepted values are
`true` and `false` (trimmed, case-insensitive); unset, blank and anything else
resolve to **off** with one diagnostic and never throw, so a build that says
nothing plays slot 0 as an ordinary slot. There is no Settings Panel entry and
no saved preference — changing it requires a new build. It is parsed by
`src/TheRisingSlot0Shift.ts` only (`getSlot0Shift()` is the single read point,
with `parseSlot0Shift` for the pure parse); setting it restores the legacy
behaviour byte-for-byte (pinned by a regression suite behind the override).

```bash
VITE_RISING_SLOT0_SHIFT=true npm run build
# it composes with either mechanic and with attrition, e.g.:
VITE_RISING_SLOT0_SHIFT=true \
  VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff npm run build
```

## Project layout

| Path | Purpose |
|------|---------|
| `main.ts` | Launcher entry point (Phaser boot + Game Selector). |
| `index.html` | HTML shell for the web build. |
| `src/` | Game code: content, rules, economy, adversary turn, scene, renderer, animator and turn controller. |
| `src/TheRisingAdversary.ts` | The pure, deterministic adversary turn (hand, free draw, contested-vs-empty placement gate and unplayable-first discard). |
| `src/TheRisingProgression.ts` | The build-time progression-mechanic resolver: reads `VITE_RISING_PROGRESSION_MECHANIC` once and exposes `getProgressionMechanic()` as the single source of truth (see "Build-time gameplay configuration"). |
| `src/TheRisingAttrition.ts` | The build-time face-off attrition resolver: reads `VITE_RISING_FACE_OFF_ATTRITION` once and exposes `getFaceOffAttrition()` as the single source of truth, plus the seeded `createAttritionRng` tie-break helper (see "Build-time gameplay configuration"). |
| `src/TheRisingTimelineVictory.ts` | The build-time timeline-victory resolver: reads `VITE_RISING_TIMELINE_VICTORY` once and exposes `getTimelineVictory()` as the single source of truth for the second win condition (a completed whole-timeline wall ends the match in that side's victory; see "Build-time gameplay configuration"). |
| `src/TheRisingSlot0Shift.ts` | The build-time slot-0 shift resolver: reads `VITE_RISING_SLOT0_SHIFT` once and exposes `getSlot0Shift()` as the single source of truth for the legacy slot-0 "shift left" mechanic (both-card removal/VP, the left shift and the cascade; off by default — see "Build-time gameplay configuration"). |
| `src/layouts/rising.layout.json` | The SLL layout document that positions the whole board: the shared five-slot board row spread across the board band with a reserved end margin at each side (so an end slot's fanned, tilted stack stays clear of the band edge), a single left-hand deck column (the player's deck in the bottom-left corner, level with the player hand; the adversary's deck at the left edge, level with the adversary hand), both full-width centred hands and both VP totals. The board band is centred on the viewport (its `left`/`center`/`right` anchors are 0.1125/0.5/0.8875), so the timeline row's envelope midpoint sits at the viewport midpoint (RISE-0MW0UUYAT008JYDD). |
| `src/data/sources.json` | Machine-readable historical source citations. |
| `src/data/adversaries.json` | Machine-readable adversary deck (67 cards, 1:1 with the spirits). |
| `src/help-content.json` | In-game help copy. |
| `tests/` | Vitest unit and browser suites. |
| `public/assets/` | Audio and thumbnail assets bundled into the build. |
| `configs/game.json` | The single-game preset (Gym + 1916: The Rising). |
| `core/` | Git submodule pointing at the Tableau Card Engine. |

## Card animations

The scene's animator (`src/scenes/TheRisingAnimator.ts`) drives every
player-facing card action with the shared engine movement helpers
(`dealCard`, `placeCard`, `discardCard`) so movement is both visible and
audible. Six
game-specific notes:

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
  property of its hidden hand rather than a separate face-off beat; the
  player's equivalent contested hand→slot flight is tracked separately
  (RISE-0MWMCVM1E005MS54).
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
- **Presentation only, never a gate** — the rules state settles first; every
  flight is safety-net fire-and-forget with a **contested** exception: an
  adversary placement that resolves a cascade is **flown** from the hand to
  the contested slot — the attack is an event, not a repaint — and the pair
  stays on the slot for the face-off hold (`RISING_CASCADE_HOLD` from
  `src/scenes/TheRisingAnimator.ts`) before the settled outcome repaints and
  the face-off beats play. Under reduced motion the attack snaps to the slot
  with no travel and the hold collapses — the settled outcome and the
  face-off beats land on the same tick, with no added delay. The player's
  contested placement joins the **same** sequencer, so its face-off beats
  match the adversary's; it simply has no placement flight of its own yet (tracked
  separately, RISE-0MWMCVM1E005MS54), so it settles on the commit tick and
  the cascade drives the motion rather than leaving a hole in the beat
  sequence
  (RISE-0MVXBSR4I008N0PF,
  RISE-0MVXBSRH4005HTCD).
- **Reduced motion** — the draw, the reveal, the placement and the discard
  settle instantly
  (the card lands painted correctly with no overlay, no travel and no added
  delay) while the deal/reveal/place/discard SFX still play in order; the
  animator
  plays them itself because the core helper's reduced-motion branch is silent.
  A contested **face-off resolves on one tick too** (RISE-0MWC4CA23006YAD7):
  no flights, no slash strokes, no crumble and no helper tucks — the face-off
  indication panel lands instantly carrying every strength value and outcome
  (each side's base strength, support bonus and total, plus the result), the
  decided combats still play their slash and VP-pop audio beats, and the
  settled repaint paints the removals, so nothing is lost.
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
  per-slot beat budget the way `pairBeatFits` pins the attack beat. Under
  `instantFaceOff` the same beat carries the **disposal flights**
  (RISE-0MW3MIV5U0031FK9): each resolved step's `discard`-destination losers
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
  about that card: name, dates, era, strength and description, via the engine's
  shared tooltip (`core/src/ui/Tooltip.ts`; the tooltip can be disabled with the
  Tooltips toggle in Settings). The tooltip is gated on **hover intent**
  (RISE-0MWNEACUU009KOTH): it appears only once the pointer has rested on the
  same face for **1.5 s** (mouse) or **0.5 s** (touch press-and-hold), so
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
  `sfx-land-tick`) are ToneForge-generated and committed as WAV assets. The
  immediate-resolution presentation schedules `sfx-slash-impact` (the attack
  beat); the other three stay in the catalogue — loaded by the scene and
  playable through `SoundManager` — but are no longer scheduled, because the
  board-end sequence that played them is gone (RISE-0MVPY83CA00335W3).

  A face-off plays the same **face-off key sequence** whichever side starts it
  (RISE-0MWMPAW9P002DGZF): `sfx-card-swap` on the placement,
  `sfx-slash-impact` once per decided pair, `sfx-card-discard` on a discard or
  an `instantFaceOff` disposal, and the shared VP-pop score reveal — so an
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

The four face-off resolution sounds are generated deterministically with the
ToneForge CLI (`tf generate`, pinned recipes and seeds) so the committed WAVs
are reproducible:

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
  `RISING_ATTACK_BEAT_DURATION` (1,460 ms), and the support helpers tuck in
  behind the contested card on the same beat (`RISING_HELPER_TUCK_BEAT_DURATION`,
  1,220 ms) so their base strength reads before the withdrawal.
- **Indication reveal** — the slot's face-off panel scales in over
  `RISING_END_ROUND_REVEAL_DURATION` (600 ms) to show the contest: both sides'
  total strength (base + support), a divider, the winning
  side highlighted and a `+N VP` badge on the winner. Each pair's beat ends
  exactly as its panel reveals, so the panel backdrop never covers the hit, and
  the beat stays inside the per-slot interval
  (`RISING_END_ROUND_PAIR_BEAT_BUDGET`, 1,800 ms); the final pair may also
  borrow the read hold (`RISING_END_ROUND_FINAL_PAIR_BEAT_BUDGET`). The
  sequence never grows to make room for the fight.
- **Attrition aftermath** — under `VITE_RISING_FACE_OFF_ATTRITION=true` a won
  contest also costs the victor the losing stack's summed base strength, and
  the beat says so: the panel's winning row states the victor's strength
  **before and after** the damage (`3 → 1`, `face-off-<side>-strength-<slot>`)
  plus a `-N STR` read-out (`face-off-attrition-<slot>`), a wiped victor's
  badge reads `WIPED` instead of `DRAWN` (the contest had a winner even though
  neither side scored), and the settled board shows a surviving victor's
  **reduced** strength — the badge paints the lower numeral with a
  damage-coloured stroke, and the card tooltip states `reduced from N` beside
  it. The panel read-out is the only on-screen report under `instantFaceOff`,
  where the victor leaves the board on the same beat; with the flag off none
  of this paints, so the shipped panel is unchanged.
- **Cascade** — a slot-0 resolution also scores the winner its own card, clears
  both slot-0 cards and compacts every remaining card to the front (shifting to
  the first occupied slot, closing the whole leading gap); a shift that
  re-contests slot 0 resolves and presents in turn, one
  per-slot interval apart (`RISING_CASCADE_STEP_INTERVAL`, 1,800 ms), with the
  shift sliding over `RISING_TIMELINE_SHIFT_DURATION` (760 ms), and the
  controller releases its queued continuations after the last step plus the
  shift and the `RISING_END_ROUND_REVEAL_HOLD` read hold (1,400 ms) —
  `cascadeReleaseOffset` is therefore ~11.2 s across a full five-slot cascade.
  The won VP pops settle on the same path.
- **The duel** (RISE-0MWBX02H2005S77V) — a decided step whose winner keeps a
  live board card and whose loser can be staged presents as a paced duel of
  shrinking exchanges instead of a single lunge-and-slash: the winner lunges
  and draws a slash across the loser, the loser counter-strikes, both cards'
  strength badges repaint to their **truthful** reduced values, a readable
  pause separates exchanges, and the exchange that takes a card to zero
  **crumbles** it out (scales down and fades over `RISING_CRUMBLE_DURATION`,
  500 ms) before the beat settles. The duel is **derived from the resolution
  record** (`duelExchangePlan`): the loser falls one point per exchange to
  zero, the winner falls only by the attrition it actually paid, and the
  exchange count is the loser's point swing — so the animation can never
  disagree with the rules. The cadence is a named, tested schedule, not
  ad-hoc arithmetic: the first exchange is the longest (`RISING_EXCHANGE_DURATION_FIRST`,
  600 ms), each later one is `× RISING_EXCHANGE_SHRINK_FACTOR` (0.7) shorter,
  floored at `RISING_EXCHANGE_DURATION_MIN` (200 ms) so a long duel
  accelerates without blurring, with `RISING_EXCHANGE_PAUSE` (150 ms) between
  exchanges; the step's total is asserted against `RISING_FACEOFF_STEP_BUDGET`
  (3,500 ms) via `duelStepFitsBudget` **before** any tween runs, so a future
  re-tune fails loudly instead of silently lengthening the face-off. Both
  sides' support helpers tuck in behind their champions for the duel's
  duration (the deferred-return `tuckHelpers` mode) and animate back to their
  own slots and depths once it settles. Presentation only: the settled board,
  the VP award, the transcript and the end-condition evaluation are exactly
  what the rules layer produced — the choreography never mutates them (the
  state-parity contract the unit tests pin).

- **Exit beat** (RISE-0MWOW7KL1003UFAW) — every card a face-off removes leaves
  with the same visible exit a paired duel defender plays, so no card ever just
  blinks away. A card struck down in an exchange already **crumbles** (see
  *The duel*); this beat covers the cards an exchange never reaches. On the
  in-place cascade path `finishStepPresentation` fades each removed card that
  has no disposal flight where it stood — notably a supporter the support-sweep
  ruleset takes with the lost contest — through
  `fadeFlightlessRemovedCards` and the shipped `crumbleCards` /
  `RISING_CRUMBLE_DURATION` (500 ms), matching a duelled defender exactly. A
  `discard`-destined disposal flight keeps its own pile exit, a tie keeps the
  mutual-destruction beat, survivors are never faded, a card whose sprite cannot
  be resolved is skipped gracefully, and under reduced motion the settled
  repaint still paints the removal with no new travel. Presentation only: the
  VP award, attrition, the clock, the settled board, the transcript and
  save/load state are unchanged.

- **The arena** (RISE-0MWER4KHI0004GF4) — every decided face-off is presented on
  a **full-screen stage** instead of in place on the board. The contesting cards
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
    into its row seat over `RISING_ARENA_CARD_LIFT_DURATION` (700 ms); the two
    run in parallel and settle on `RISING_ARENA_STAGE_REVEAL_MS` (700 ms), a
    derived constant asserted against the stage budget
    (`stageRevealFitsBudget`) at module load.
  - **Rows** — `composeArenaRows` derives both rows from the resolution record
    (never from visual state), ordered **weakest → strongest with the weakest at
    the left**; a supporter the contest removed is not staged, and unequal-width
    rows centre on the same row band.
  - **Weakest-first duels** — `arenaDuelSequence` pairs each row's left-most
    unpaired cards, so the weakest pair fights first and the sequence walks
    stronger until the recorded resolution is complete; `duelPairs` plays each
    pair with the existing exchange/crumble beat (no new fight motion) and each
    victor's badge repaints to its **true** recorded strength
    (`arenaRowFinalStrength` reads the record's reduction; nothing is invented).
    Once the last pair resolves, every removed **straggler** — the surplus card
    on the longer row that takes no part in an exchange — is consumed with that
    same crumble beat where it stood, so it leaves exactly like a paired
    defender instead of vanishing when the stage clears; a straggler the record
    keeps is never faded, and one whose sprite cannot be resolved is skipped
    gracefully. Ties keep the existing mutual-destruction beat.
  - **Clear** — `stageClear` fades the backdrop out over
    `RISING_ARENA_CLEAR_FADE_DURATION` (500 ms) while the **surviving** cards fly
    home to their timeline slots and depths over
    `RISING_ARENA_CARD_RETURN_DURATION` (600 ms), settling on
    `RISING_ARENA_STAGE_CLEAR_MS` (600 ms). Only the survivors fly home — a card
    the record removed never returns. It has already left with its exit beat
    (the crumble above, or a disposal flight), so the clear reveals a tableau
    with no silently-discarded card.
  - **Reduced motion** — the arena is still shown, statically: reveal, outcome,
    every strength value and the audio beats all present, with **no** fade,
    lift, slash, crumble or flight (`RISING_ARENA_REDUCED_MOTION_TRAVEL_MS` is 0
    by contract), so the whole sequence lands on one tick.
  - **Presentation only** — the sequence is choreography derived from the
    resolution record; the settled board, VP, transcript and end-condition
    evaluation are byte-identical to the un-staged resolution, and undo/redo
    (`ResolveBoardCommand`) still replays deterministically. The backdrop asset
    is the committed `public/assets/games/the-rising/arena-backdrop.svg`, with a
    deterministic texture fallback for headless or asset-less runs.

With **reduced motion** enabled the resolution is instantaneous — no lunge and
no slash stroke: the winner does not move, each loser disappears immediately
with no crumble/fade tween (the settled repaint paints the removal on the commit
tick, exactly as for every other reduced-motion beat) and the beat completes at
once, while the slash/impact SFX still plays so the outcome is never lost. All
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
panel's read-out paints (and the transcript's `playerSupport` /
`adversarySupport` inherit the identical shape), so replay and transcript
readers are documented alongside the panel instead of re-deriving the sum
(RISE-0MWJP9I3F002SR5B).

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
