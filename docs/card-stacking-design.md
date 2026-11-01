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
the adult lifetime of **every** card already in that stack, every other card in
the same play, and — when the slot is contested — the opposing stack. The
window is the one the contemporary contest rule already uses: `birth + 18` to
`min(birth + 70, death)`, with boundary years counting as an overlap
(`adultWindowsOverlap` in `src/TheRisingContent.ts`). Because the windows are
contiguous intervals, pairwise overlap is the same as "one year in which every
member was an adult" — a stack reads as figures who could all have been alive
at the same time. A stack has **no depth cap**: only the hand cap, the decks
and the five-slot board limit it. Both sides may stack, and a stack mixes no
sides by construction.

**One action, one slot, atomic.** The whole play is validated as one action and
applied in one state transition (`src/TheRisingRules.ts`,
`src/TheRisingState.ts`). If any card fails any gate, **nothing** is placed and
the hand is unchanged; no partial batch can reach the board.

**Ordering.** A stack's **timeline year is its latest member death year**
(`max` over the members). Adding a card or a batch is legal only when the
resulting stack's representative year keeps the **combined** timeline — player
and adversary cards together — non-decreasing left → right, checked **once per
play** on the final stack shape (`findOrderingViolations`). Adding an
earlier-dying card can never break the order; adding a later-dying card is
rejected when it would pass a later right-hand neighbour. Existing cards are
never re-sorted.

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
leaves the winning stack untouched and in play. Resolving **slot 0** removes
**both** slot-0 stacks, awards the winner its own stack's summed base strength
as well, and shifts the remaining cards one slot towards the present
(cascading while slot 0 is contested again).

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
and it is why the ordering gate checks the final stack's representative year
once rather than each member's own year.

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
- **Bonus interplay.** The `+1` chronological bonus is retired
  (RISE-0MVTU0HG7002DZWM): support is the only face-off modifier and is read
  **once per adjacent stack** with that stack's summed base strength, so a
  deep stack cannot multiply support. Support
  remains `ceil(sum / 2)` and caps at `+2 per side per slot`; it never scores
  VP and never removes a helper.
- **Mechanic parity.** Both shipped mechanics (`progressiveFaceOff` and
  `instantFaceOff`) use the same summed arithmetic and whole-stack removal.
  Under `instantFaceOff` every member of both stacks is disposed of per card —
  the losing stack's members to their owner's discard pile, the winning stack's
  to the bottom of its owner's deck.
- **Persistence.** A save written before stacking normalises each single
  placement to a one-card stack on load, so a resumed in-flight run plays on
  unchanged.

## Where the rules live

| Concern | File |
|---------|------|
| Play enumeration (subsets, bounds, order) | `src/TheRisingPlays.ts` |
| Adult-window overlap helper | `src/TheRisingContent.ts` |
| Placement gate, ordering and void guard | `src/TheRisingOrdering.ts` |
| Stack-aware state, atomic play, save normalisation | `src/TheRisingState.ts` |
| Summed resolution, support, sweep, immediate cascade | `src/TheRisingRules.ts` |
| Adversary stacking policy | `src/TheRisingAdversary.ts` |
| Player-facing copy | `src/help-content.json`, `src/TheRisingHelpContent.ts`, `README.md` |

## Presentation: the surfaces a stack (and a packed hand) read on

The arithmetic above is presentation-independent, but the **surfaces** that
surface it are part of the shipped look and are pinned by tests
(RISE-0MVSRUEZ0009O4QG, RISE-0MVTTFYF900241LO):

- **Board stacks.** A slot's side renders as a **fan**: the top (last played)
  member sits on the slot centre, each member below it is offset left so the
  stack reads as overlapping cards and stays inside its slot cell at any depth
  (`stackFanOffsets`, `TheRisingLayoutAdapter`). The top card carries the
  stack's **summed strength** badge and the **`×N` count pill**; a covered
  member paints no badge of its own, so a total is never read as one card's
  value. Deep stacks compress to the minimum offset and the `×N` pill carries
  the depth — a regression guard pins that no member is ever completely hidden.
- **The hands.** Both hand rows are **tightly packed fans** configured on the
  shared core `HandView`: an overlapping step, a fixed capacity template
  (`maxSlots`, so a card's resting slot never moves as cards are dealt, played
  or discarded) and — see below — an optional arc and tilt, all derived from
  the resolved hand band (`handFanGeometry`). Every covered card keeps a
  visible sliver (its own hit target), hovering paints it above its neighbours,
  and selecting it lifts it clear so its whole face reads. The player's fan
  carries a small read-out (count + summed strength) above the row. **The
  shipped rows are flat**: `handFanGeometry` also models an arc with a few
  degrees of tilt, but the fixed layout leaves only ~2–5 px of clearance above,
  between and below the rows, so the arc/tilt (≈10 px of vertical span) would
  push a row into the HUD or off-screen — the smoke suite pins the flat fit,
  and a theme with a taller band can opt back in via the options. All of this
  is presentation only: the stack arithmetic, the play order and the `×N`
  totals stay exactly as the rule above describes.
