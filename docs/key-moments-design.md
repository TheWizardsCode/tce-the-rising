# Key moments (design)

> **Status: key moments shipped.** This page records the key-moments card type
> for the GDD. The moment card **data and content** ship
> (`src/data/moments.json` + `MOMENT_CARDS` / `validateMomentCards` in
> `src/TheRisingContent.ts`, RISE-0MWJ74D7Z001TDJ3), the moment **card face and
> tooltip** ship (the shared metrics in `src/scenes/TheRisingCardFace.ts`, the
> renderer face in `src/scenes/TheRisingRenderer.ts` and the tooltip
> composition in `src/TheRisingCardTooltip.ts`, RISE-0MWJ74HD700475S1), the
> **slot-bound moment rule** ships (placement on a timeline slot under the
> single-year gate, the allied slot aura with the key-figure doubling and
> named-enemy debuff, the one-moment-per-slot cap, the no-battle sweep and the
> v8→v9 save migration — RISE-0MX0J5RV4003ZQDF, RISE-0MX0J5T04005WR00,
> RISE-0MX0J5U5Y001ZI8G), the **deck and play plumbing** ships (composed draw
> streams and moment-aware draws for both sides, RISE-0MWJ74HWP002J54C), the
> **adversary's moment-aware judgement** ships (the slot-targeted weighted-score
> moment chooser in `src/TheRisingAdversary.ts`, RISE-0MWJHR4IQ000MHPU,
> re-priced by RISE-0MX0J5VB7006NJHW), and the **in-game help entry** ships (a
> **Key Moments** section in `src/help-content.json` mirroring this page's
> confirmed rule, RISE-0MWJ74O1E009NYXW). The shipped rules are the README's
> § *The game* (see the [Key moments](#relationship-to-the-shipped-rules)
> section below); this page records the shipped decision rule an implementing
> work item promoted from design intent.
>
> **Story arcs build on moments.** A moment that carries a `storylineId` opens
> an authored story arc when it is played; the mechanic is designed in
> [`story-arc-design.md`](./story-arc-design.md).

A **moment** is a second, narrative card type that records *something a person
did*: a point in time at which a figure acted. It is placed onto a **timeline
slot** and lifts the characters there: every allied character on the slot gains
its authored `+value`, the card's own-side **key figure** doubles its printed
base strength in place of that bonus, and a two-person moment's **named enemy**
loses the authored value on the slot's opposing side. This note records the
confirmed rule (producer decisions Q1–Q3, see RISE-0MWEZ0CMM0077MKM; the
slot-bound re-decision is RISE-0MX0HMVWT002YPMC), the eligibility and targeting
constraints, the card anatomy, the deck sourcing, the worked arithmetic the
rule implies, and the balance considerations a designer needs now the mechanic
ships. Where the producer has not chosen a rule, the page records an **open
design decision** rather than locking a number.

## The rule

- **A moment is a card.** Each side has its **own moments deck**, and drawing
  from your deck may yield **either a figure or a moment** — the moment cards
  are part of the draw stream, not a separate market or a free action. Both
  sides play moments: the adversary plays moments too, under its existing
  win-first, deterministic policy (see
  [The adversary's moments](#the-adversarys-moments)).
- **Playing a moment is the turn's single action.** It replaces draw, play or
  discard — a turn never plays a moment *and* does something else.
- **Placement — a timeline slot under the single-year window.** A moment is
  placed onto a **timeline slot** and occupies its owner's side of it, gated by
  the same single placement gate as a character. Its authored `year` is its
  whole window — a **single-year window** `[year, year]`, with no `+20` adult
  offset — and its timeline death year is that same year: it may open an empty
  slot in shared timeline order or join a slot its owner already holds, but it
  may **not** be placed into a slot held by the enemy (a moment cannot contest).
  **At most one moment per slot** may stand, across both sides.
- **Effect — the allied slot aura.** Every **allied** character on the moment's
  side of the slot gains the authored `+value` — including characters played
  there later — and the adjustment is recomputed from the slot's current
  occupants. The moment's **key figure** — its named participant on the card's
  own side — doubles its own printed base strength (`2 × authored strength`)
  in place of that bonus. A two-person moment's **named enemy** — its other
  participant — loses the authored `value` from its base strength when it
  stands on the slot's opposing side.
- **Not a character, not a modifier.** A moment is **not a character**: it
  never counts towards the whole-timeline wall victory or any "character in
  every slot" end condition, and it never lends support. It is **not a
  face-off modifier** and never enters the support bonus — the support bonus
  remains *the only face-off modifier*; a moment is a change to the affected
  figures' base strength, in the same way stacking sums its members' base
  strengths.
- **Polarity — read from the card's own side.** A **single-person** moment is
  **positive-only**: every allied character on its slot gains its value and
  never loses strength, and a single-person moment names no enemy, so it debuffs
  no one. A **two-person** moment's own-side participant is the **key figure**
  (printed strength doubled in place of the bonus) and its opposing participant
  is the **named enemy** (loses `value` on the slot's opposing side) — so a
  spirit card reads key figure spirit doubled / named enemy adversary `−N`, and
  an adversary card mirrors it. A **concession** moment is a spirit-side card
  naming exactly one **adversary actor** (the historical figure whose change of
  heart the moment records, `figures[0]`): it has no key figure, every allied
  spirit on the slot gains `+value`, and **every adversary on the slot** — the
  named actor and every other adversary there — loses `value` (RISE-0MY9CVSG3001I9Y5).
  `validateMomentCards` rejects a concession card that is not spirit-side or
  whose named figure is not an adversary (`concession-sides-mismatch`).
- **No-battle sweep of an undefended moment.** When an enemy character is
  placed onto a slot that holds a moment and **no allied characters** of the
  moment's owner, the moment is **swept** from play to its owner's face-up
  discard pile with **no battle** — no face-off is resolved and no victory
  points are awarded. A moment on a slot an allied character defends is not
  swept: the enemy placement resolves as a normal face-off. A moment whose last
  allied character leaves through a face-off stays on its slot (inert) until the
  next placement.
- **Effective strength.** The aura is applied **before** any persisted
  face-off reduction, so a figure's effective strength is
  `max(0, authored + adjustment − reduction)`; a figure reduced to zero leaves
  the board under the same "reduced to zero leaves play" rule as the face-off
  damage exchange, rather than through a parallel damage track.

## Eligibility and targeting constraints

| Constraint | Rule |
|---|---|
| Target | A moment is placed onto a **timeline slot**, on its owner's side; it may open an empty slot or join a slot its owner holds, never a slot held only by the enemy (a moment cannot contest). |
| Year window | The moment's authored `year` is a single-year window `[year, year]` (no maturity offset): it must keep the shared timeline in non-decreasing death-year order on an empty-slot opening, and it is its own timeline death year. |
| One action | Playing a moment consumes the turn's single action (replaces draw/play/discard). |
| Binding | A moment stays bound to the slot it was played on; it is not a figure and does not move between slots. |
| Cap | At most one moment per slot, across both sides. |
| Aura | Every allied character on the moment's side of the slot gains `+value`; the card's own-side key figure doubles its printed strength in place of the bonus; a two-person moment's named enemy loses `value` on the opposing side; a concession moment shaves `value` from every adversary on the opposing side. |
| Not a character | A moment does not count towards the whole-timeline wall (or any "character in every slot" end condition) and never lends support. |
| Sweep | An enemy character placement onto a slot with the other side's moment and no allied characters of the moment's owner sweeps the moment face-up to its owner's discard pile with no battle. |
| Single-person polarity | Positive-only: adds strength to allied characters, never reduces, and names no enemy. |
| Concession polarity | Spirit-side, naming exactly one adversary actor; allies `+value`, every adversary on the slot `−value`, no key-figure doubling. |

**One-moment-per-slot cap (shipped).** A slot holds at most **one** moment,
across both sides (RISE-0MX0J5RV4003ZQDF): a second moment played onto the same
slot is rejected. The cap keeps the arithmetic bounded (see
[Balance considerations](#balance-considerations)) and keeps the slot aura a
single, readable rule. The historical figure-attached cap
(RISE-0MWJH85S0002N6J3) was superseded when moments became slot cards.

## Card face and tooltip (implemented)

The moment card face and its tooltip are **implemented** (RISE-0MWJ74HD700475S1);
the layout, art, value presentation and tooltip fields below are the shipped
ones, produced by the three design forks the producer resolved:

- **Face fields.** The moment card reuses the figure card's 132×163 face and
  family anatomy — a top-left value badge, a portrait art region, a name band
  and a text band — but has **no dates band** (a moment is an event, not a
  lifespan). The name band carries the moment title; the moment text occupies
  the band a figure spends on its dates. The metrics live in
  `src/scenes/TheRisingCardFace.ts` and are renderer-free and unit-tested
  (containment, non-overlap, portrait aspect).
- **Value presentation (producer Q1: both).** The `+N` / `−N` value reads as a
  **badge** like the figure strength badge *and* as part of the moment text. One
  shared formatter (`formatSignedMomentValue`, `+N` / `−N` with U+2212) feeds
  the badge, the moment text and the tooltip, so they can never disagree. A
  single-person moment badges `+N`; a two-person moment (and a concession
  moment) badges `±N` and writes its polarity phrase into its text **read from
  the card's own side** (RISE-0MXSTT9P7006MGNO): a spirit card writes
  `+N spirit / −N adversary`, an adversary card mirrors it
  `+N adversary / −N spirit`, and a concession card writes
  `allies +N / adversaries −N on the slot` — all agreeing with the rules reading
  (`momentSignedValueForCard`).
- **Art (producer Q2: reuse manifest).** The art region shows the involved
  figure's portrait from the existing portrait manifest
  (`src/TheRisingPortraits.ts`, `src/data/portraits.json`) — a sourced portrait
  or its emblem fallback. A single-person moment shows one portrait; a
  two-person moment shows **both participants side by side** (producer Q3),
  the spirit participant on the left and the adversary on the right, each
  labelled with the value the card's own side applies to that participant: a
  two-person moment's own-side participant is the key figure, whose printed
  strength doubles in place of the `+N` bonus and so reads `×2`, while the
  opposing participant (the named enemy) reads `−N`; a single-person moment is
  positive-only and reads `+N` on either side (RISE-0MXSTT9P7006MGNO), so the
  polarity fork reads on the face. A concession moment has one figure (its
  named adversary actor), whose portrait fills the region and reads `−N`. Each side-by-side region keeps
  the canonical 140:190 portrait aspect ratio.
- **Tooltip fields.** The tooltip composes the **full historical text**, the
  **figures involved** (each tagged as the key figure or the named enemy where
  it has that role) and the **polarity rule** (place on a timeline slot;
  single-person: positive-only, every allied character adds the value and the
  key figure doubles its printed strength in place of the bonus, with no named
  enemy; two-person: the key figure — the card's own-side participant — doubles
  its printed strength in place of the bonus and the named enemy — the opposing
  participant — is reduced by the value, so an adversary card mirrors the spirit
  wording, RISE-0MXSTT9P7006MGNO; concession: every allied character on the slot
  adds `+value` and every adversary on the slot is reduced by `value`,
  RISE-0MY9CVSG3001I9Y5), width-wrapped inside the shared
  `CARD_TOOLTIP_MAX_WIDTH_PX` budget. The composition lives in `src/TheRisingCardTooltip.ts`
  (`momentTooltipContent` / `momentPolarityRule`).
- **Slot-moment tooltip block on allied figures (RISE-0MWTXTO86004BKXJ).**
  Once a moment is bound to a slot, every allied figure on that slot carries the
  moment's full details in its tooltip — its title, figures, value, historical
  text and polarity rule — appended after the figure's own facts and, when the
  figure sits in a stack, after the stack summary. The block is the moment's
  own composition with a labelled header (`Moment played: <title>`) and lives
  in `src/TheRisingCardTooltip.ts` (`attachedMomentLines`); the renderer feeds
  it from the slot's moment id and the context menu repeats it, so the hover
  tooltip and the right-click detail block can never disagree.
- **Slot-card placement (RISE-0MX2DW63R0026YEP).** A moment bound to a slot is
  painted **as a card face on that slot**, like any other card: the side's own
  moment paints through `renderMomentFace('board', …)` at the same side offset
  as the figures (below the slot centre for the player, above it for the
  adversary), joining the side's stack/fan as its top card and following the
  same left → right = bottom → top paint order with no explicit depth, so the
  at-rest z-order contract (`RISE-0MWBXMJXW0089NDF`) is preserved. A slot
  holding only a moment paints that single upright card; a moment-bearing slot
  no longer paints an attachment chip on its figures.
- **Per-face bonus icon (RISE-0MX2DW63R0026YEP, re-sourcing the moment bubble
  of RISE-0MXN08L9B000GJVM).** Every character the slot's moment affects paints
  a small **bonus icon** directly below its main strength badge, in the free
  top-left stamp column — the badge itself is untouched and the icon is
  additive and adjacent. The numeral is the moment's **contributed value for
  that specific character**, read from the rules-layer aura
  (`slotMomentContributionForFigure` in `src/TheRisingRules.ts`) so the
  renderer never re-derives it: a plain allied figure reads its side's
  `+value`; the moment's **key figure** reads its own printed strength (the
  doubling, e.g. `+2` for a strength-2 key figure instead of the `+1` value);
  and a two-person moment's **named enemy** on the opposing side reads
  `−value`. A figure the moment does not affect paints no icon. The label
  renders through `formatSignedMomentValue` (`momentBubbleLabel`), the same
  formatter the moment face and tooltip consume. The same rule applies to the
  adversary side, and the icon is cleared and rebuilt with its face on every
  repaint (never duplicated, never stale), while the mid-duel in-place badge
  repaint (`repaintStrengthBadgeOn`) leaves it untouched as a sibling group.
  - **Arithmetic split (unchanged badge).** The main badge deliberately keeps
    the shipped value `authored − strengthReduction` (`cardBadgeStrength`,
    attrition damage only); the moment's adjustment is **not** folded into it.
    The bonus icon is the moment contribution, and the two read together for
    the rules total (`authored + moment − reduction`, shown in the face-off
    panel and tooltip): a strength-2 spirit on a slot carrying a `+1` moment
    badges `2` and `+1`, and a damaged strength-2 spirit (reduction 1) badges
    `1` and `+1`, which sums to the rules total `2`.
  - **Geometry and names.** The geometry is renderer-free in
    `src/scenes/TheRisingCardFace.ts` (`MOMENT_BUBBLE_RADIUS`,
    `momentBubbleCentre(index)`, `momentBubbleRegion(index)`) and unit-tested
    for containment and non-overlap with the badge, era band, portrait, name
    band and dates band. The layout helper is indexed so a future multi-moment
    slot lays one icon per moment without redesign; the shipped
    one-moment-per-slot cap means one icon paints today. The icon group, circle
    and numeral carry the stable names `moment-bubble-group-<cardId>`,
    `moment-bubble-<cardId>` and `moment-bubble-numeral-<cardId>`
    (`momentBubbleNames`), and the moment palette keeps the icon visually
    distinct from authored strength.
  - **Tooltip agreement.** The slot-moment tooltip block's value phrase and
    the icon route through the same signed formatter and are pinned to agree
    per card side (`momentValuePhrase`, `attachedMomentLines`). The face
    phrase, tooltip `Value:` line, polarity-rule sentence and per-participant
    portrait labels read from the card's own side too, and an
    all-shipped-cards agreement test pins every card's copy against the rules
    helper (RISE-0MXSTT9P7006MGNO).

## Deck sourcing

Each side has its **own moments deck**, drawn exactly like figures: a draw
from the deck yields **either a figure or a moment**, so the moment cards share
the figure draw stream rather than forming a market row or a free action. The
moment deck is a **separate deck from the figures** — the two are not shuffled
together — and its cards, like figure cards, are never shuffled back into the
deck after discard.

**Deck composition — shipped (RISE-0MWR1A414003RSF3).** Each playable session's
deck is a **composed draw stream**: the side's seeded figure shuffle with that
side's moment ids inserted at deterministic seeded positions by
`composeDrawStream`. Filtering the moments out restores the figure order
unchanged, so composition never reorders a figure, and the same session seed
reproduces the same composed deck. Both sides compose independently (the
player's `side: 'spirit'` moments, the adversary's `side: 'adversary'`), and
explicit deck/hand overrides still bypass composition for a figures-only
fixture. The **opening hand** is dealt from the figure front of the composed
stream (moments skipped, keeping their deck positions), so the first turn is
always a playable placement hand; a moment reaches the hand through the normal
draw. With 68 figures and each side's own moments deck (13 spirit / 11
adversary until the replacement adversary cards land, RISE-0MYAI57RU000WDQC),
**roughly one draw in six is a
moment** — the "scarcer than figures" cadence above. The historical headless
balance baselines (cadence, evidence, legacy) are still measured on figures-only
decks and are re-baselined **with** moments by the balance sweep
(RISE-0MWJ74OJI001RR53).

**Draw path — both kinds are drawable (RISE-0MWT53JRE0080EAK).** A draw yields
**either** kind and the whole draw path understands that: a moment at the front
of the deck is drawn into the hand under the same free, cap-gated rules as a
figure, is presented the same way (the flight from the deck centre into the
hand, then a reveal of its moment face, `hand-moment-<id>`), and is recorded in
the `draw` event under its own id and title. "The draw deck is empty." is
reported only for a genuinely empty deck; every refused draw is explained by a
toast, so a click on the deck can never be silently swallowed. The adversary's
draw path already handled both kinds (it records the raw drawn id and animates
through `adversary-<id>`, which a moment's hand back uses) and is pinned by a
regression test.

**Discard surfaces — shipped (RISE-0MWSD32PZ002W1TY).** A moment that reaches a
discard pile is legible there: the pile's top paints the **moment face** — the
same `renderMomentFace` the hand and the board use — instead of the blank deck
back a moment id used to fall back to. The pile's count label and its
hold-during-flight treatment are unchanged, so a moment only appears on the pile
once its discard flight has landed, exactly as a figure does.

**A moment can be discarded — shipped (RISE-0MWSJOXOJ004S00L).** The discard
escape hatch covers every card in hand, the moment included: selecting a moment
and clicking the discard zone (or dragging it there) discards it through the
same `discard-spirit` transition as a figure, as one undoable step, and its
flight paints the moment face. A moment is unplayable until a timeline slot
accepts its single-year window, so this is what keeps a moment-heavy hand from
having no legal action.

**Multiple moments can be discarded together — shipped (RISE-0MY63YK7H0082GWW).**
A moment joins the pending hand selection like any other card: `handleHandCardClick`
toggles it in and out, so several moments — or a mixed clog of moments and
spirits — can be selected at once and thrown away in **one** discard action (one
`discard-spirit` transition, one undo step, one settle, every card appended to
the face-up pile in hand order, each moment face painted by its own ghost). The
play gate is unchanged in spirit and now explicit: `selectedMomentId` still
resolves only a **single** selected moment, and a play gesture (slot click or
drag) over a selection holding a moment plus anything else is refused
atomically with one player-facing reason through the rejection choke point —
the selection is never silently narrowed. The presentation seams follow: a
selection containing a moment never fires the "no legal slot" explanation,
the compatible-hand highlight stays collapsed, and a mixed selection clears the
drop-slot highlights because no slot can accept it.

**Multiple discards per turn — shipped (RISE-0MX0HTUAO0023VIJ).** A discard
action leaves the phase in `discard`, which allows further discard actions
(spirits and moments) in the same turn without ending it. Only `end-turn`
transitions back to `idle`. This turns the discard escape hatch from a
single-swap option into a true hand-clearing tool for unwieldy hands.

**The moment play flight — shipped (RISE-0MY6NIPGX0072ZSP).** A played moment
no longer repaints silently onto its slot: both sides' moment plays hand the
card to the animator's one named moment-flight entry point
(`placeMomentOnBoard`, `placeOnBoard` underneath), which flies it from its
captured hand position onto its target figure at the shared
`RISING_ANIM_DURATION` pace and the existing `SPIRIT_PLACE` beat — one rhythm
and one sound with every placement, and the placement SFX plays exactly once
per play (also on redo, which replays the flight). The flight is
fire-and-forget: the rules state settles on the commit tick and a missing
sprite degrades to the settled repaint; under reduced motion the moment snaps
with no travel and no added delay. A **dragged** moment starts its flight at
the pointer's release position (the drop position), the same drag-drop
flight-origin rule every placement follows (RISE-0MY6442S0002MTIK).

**Test coverage — shipped (RISE-0MWSD365I008AC70).** Every moment surface is
pinned by a test, so a regression that paints a moment as a figure fails the
suite: the hand face, the hidden adversary hand, the board slot-card face and
bonus icon and the discard-pile top are covered by the browser interaction
suite
(`tests/the-rising/the-rising-interaction.browser.test.ts`, a live Phaser
scene), and the renderer-free routing behind them — each surface's display name,
`isMomentId`/`findMomentById` for every shipped card, and the discard-top
routing — by `tests/the-rising/TheRisingMomentFaceRouting.test.ts`.

**Card counts and strength values — shipped.** Each side's moments deck ships
**10–15** sourced moment cards (24 in total, `src/data/moments.json` — 13
spirit / 11 adversary until the two replacement adversary cards land,
RISE-0MYAI57RU000WDQC), moments
scarcer than the 68 figures per side. Strength values stay in the **1–2**
range on the existing **1–3** figure scale — mostly single-person `+1` boosts,
a minority of `+2`, a few two-person `+N`/`−N` cards and one spirit-side
concession card — so a `+3` moment
never duplicates the top of the figure scale and inflates face-off totals. The
concrete values are shipped deck, not an open decision; the balance sweep for
the 1–2 range (RISE-0MWJ74OJI001RR53) measures whether they stay (see
[Open design decisions](#open-design-decisions)).

## The adversary's moments

The adversary **draws moments too** (producer answer Q2): its composed draw
stream yields moments into its hand under the same hand cap — shipped by
RISE-0MWJH83S10088RXN. **Whether and when it plays one is a shipped rule**
(RISE-0MWJHR4IQ000MHPU): it follows the **existing win-first, deterministic
policy** and spends its single action on a moment only when a **weighted-score
judgement** says the moment improves a slot's outcome.

- **Rung position — strictly below the winning-placement rung.** The moment
  rung sits **directly below the winning-placement rung** and **above** the
  denial / sacrifice / draw / retire / discard rungs. A winning placement is
  never passed over for a moment; the chooser returns no play while a winning
  placement exists.
- **Mirrored polarity read from the card as written.** The moment's authored
  value is read from the card (never hard-coded) through the same slot-aura
  read the resolver uses: every allied character on the moment's slot gains
  `+value`, the key figure's printed base strength is doubled in place of that
  bonus, and a two-person moment's named enemy loses `value` when it stands on
  the slot's opposing side — the adversary's mirror of the player's aura.
- **Weighted-score judgement.** Each candidate moment play — a held moment
  crossed with each board slot, where the slot passes the shared placement
  gate and carries no moment yet — is priced as
  `net = MOMENT_VERDICT_FLIP_WEIGHT × verdictSteps +
  MOMENT_STRENGTH_DELTA_WEIGHT × strengthDelta +
  MOMENT_DENIAL_VALUE_WEIGHT × namedEnemyDebuff − sweepPenalty`: a **verdict flip**
  (`loss` 0 → `tie` 1 → `win` 2), a **strength delta** (the summed
  allied aura movement including the key-figure doubling and the named-enemy
  debuff read from the rules layer's slot aura) and a **denial-like value**
  (the named-enemy debuff magnitude). A slot holding **no allied characters**
  carries the sweep penalty (`MOMENT_SWEEP_PENALTY`, shipped `1`) because the
  moment buffs nobody and is swept with no battle when the enemy places there.
  The play is **admissible** when the net **exceeds** the documented threshold
  (`MOMENT_NET_THRESHOLD`, shipped `1` — re-tuned on the committed 250-seed
  `rising-moment-adversary` batch, RISE-0MX0J5VB7006NJHW), and the best
  admissible play becomes the turn's single action. The re-tune held the
  shipped weights at `MOMENT_VERDICT_FLIP_WEIGHT = 2`,
  `MOMENT_STRENGTH_DELTA_WEIGHT = 1` and `MOMENT_DENIAL_VALUE_WEIGHT = 1`.
  The balance sweep for the 1–2 range (RISE-0MWJ74OJI001RR53) measures its
  fairness.

## Worked arithmetic examples

The examples below are the arithmetic the slot-aura tests pin
(`tests/the-rising/TheRisingMomentSlotAura.test.ts`,
`tests/the-rising/TheRisingPlayMoment.test.ts`). A moment's adjustment joins the
affected figure's **base strength**, so the support bonus (every contributing
helper's full base strength, and the only face-off modifier) is computed
**after** the moment's adjustment and never includes it.

**1. A slot aura boosting an allied champion.** A strength-2 spirit champion
alone in a slot with a single-person `+1` moment whose key figure is absent
gains the plain `+1` aura: its base strength becomes `2 + 1 = 3`. It faces an
adversary champion of strength 3 with no support: totals `3` (spirit) vs `3`
(adversary) — an **exact tie**, resolved as a **mutual destruction**: both
figures leave the board and neither side scores. The moment's `+1` turned a
losing contest (2 vs 3) into a level one; the tie rule, not the moment, decides
the aftermath.

**2. The key figure doubles its printed strength.** With the same `+1`
single-person moment, a strength-2 spirit that is the moment's **key figure**
doubles its own printed base strength to `2 × 2 = 4` (not `2 + 1 = 3`). Another
allied strength-2 spirit on the same slot still takes the plain `+1` aura and
reads 3 — every allied character is lifted, and the key figure's doubling
replaces its `+1` rather than adding to it.

**3. A two-person moment weakening its named enemy.** A spirit two-person
moment `+1 / −1` sits on a slot the spirit holds. The adversary later places
the moment's **named enemy** (authored strength 2) onto that slot's opposing
side, so the enemy reads `2 − 1 = 1`. A strength-2 spirit champion facing it now
totals `2` vs `1` and **wins**, scoring the adversary's **reduced** base
strength of **1 VP** — the debuff is a change to base strength, so the VP award
reads the reduced value, exactly as the damage exchange's reductions do.

**4. Interaction with full-strength support, and a boost-then-loss VP award.**
A strength-2 spirit champion with a strength-3 helper adjacent lends the
helper's **full 3** support (the shipped support rules are full-strength, with
no cap and no halving, RISE-0MWKP0SOS003607R). A `+1` slot moment raises the
champion's **base strength** to 3, so the champion totals `3 + 3 = 6` against a
strength-3 adversary champion: the moment sits in the base-strength column and
never in the support one (the bonus stays 3, not 4). The champion **wins** the
comparison, but the shipped symmetric damage exchange deals the adversary's 3
back onto the boosted base of 3, so both contested stacks leave play: a
**mutual wipe** scores nothing (RISE-0MWKP0U1U008KN6T), and the `+1` decides the
contest without paying out.

If instead the adversary champion is strength 4 backed by a strength-3 helper —
totalling `4 + 3 = 7` — the moment-boosted champion **loses** and concedes its
**moment-boosted** base strength: the player's summed base strength is now 3
(after the moment), so the adversary survives the returning 3 damage (4 − 3 = 1)
and scores **3 VP**, not the authored 2. (No shipped adversary exceeds base
strength 3, so the 4 is a hypothetical that keeps the adversary above the
player's returned damage; against a 3-strength adversary the exchange wipes both
stacks and scores nothing, exactly as in the first half of this example.) The
moment's added strength is consumed by a loss exactly like authored base
strength: it raises the VP a losing card concedes and is attackable by the
damage exchange on the same terms.

**5. Order with the persisted reduction.** A strength-2 spirit on a slot with a
`+1` aura that has taken one point of face-off reduction reads
`max(0, 2 + 1 − 1) = 2` — the aura is added to the base **first**, then the
accumulated exchange reduction is subtracted.

## Balance considerations

- **Tie / mutual-destruction interaction.** Adding strength to either side of a
  slot can move a face-off into or out of the exact-tie band. Example 1 above
  shows a moment *creating* a tie; the shipped exact-tie rule (both figures
  leave, neither side scores, RISE-0MVPAGZP0003EKZU) already applies to
  moment-modified totals, so no new tie rule is needed — but balance sweeps
  should watch whether `+N` moments cluster totals on equal values and increase
  tie frequency.
- **Damage-exchange interaction.** Because a moment adjusts **base strength**,
  every rule that reads base strength reads the adjusted value: the symmetric
  exchange absorbs against the raised member (weakest first, a card reduced to
  zero leaves play), a loss concedes the raised figure, and the flag-gated
  support sweep sweeps supporters over the raised totals. The moment is consumed
  by the exchange exactly like authored base strength; a moment never shields a
  figure from it. Concretely, a figure's effective strength is
  `max(0, authored + adjustment − totalReduction)`: the moment's adjustment is
  applied to the base **first**, then the accumulated exchange reduction is
  subtracted, so a moment raises the ceiling a figure can absorb and a figure
  reduced to zero still leaves play.
- **Per-slot cap.** Without a cap, moments could pile onto one slot and inflate
  face-off totals far beyond the 1–3 scale (a `+value` aura per member plus
  stacking key-figure doublings, and a named-enemy debuff on top). The shipped
  cap of **one moment per slot** keeps the arithmetic within the existing
  summed-base-strength envelope and keeps the sweep rule simple.
- **Key-figure doubling.** Doubling a printed strength (up to `3 → 6`) is a
  large swing relative to the 1–2 moment values, so the re-measured cadence and
  fairness bands (RISE-0MX0J5XKM009W3CA) carry the balance decision.
- **VP inflation.** A two-person moment lowering the named enemy's base
  strength also lowers the VP its loss concedes (example 3), and a `−N`
  reduction that takes a figure to zero removes it from the board without a
  separate removal rule — consistent with the damage exchange's "reduced to
  zero leaves play". Sweeps for the 1–2 range should measure both the VP effect
  and the removal rate.
- **Concession polarity and the Peel re-cast.** `moment-peel-emancipation`
  ("Peel's Change of Heart") was the least-played adversary moment (×5 of 263
  in [`rising-sweep-250-key-moments`](balance/rising-sweep-250-key-moments/key-moments.md)),
  and it told a spirit victory from the adversary's side. It is now a
  spirit-side **concession** card at `value: 1` (allied spirits `+1`, every
  adversary on the slot `−1`, no key-figure doubling) — a stronger swing than a
  two-person named-enemy shave, kept at value 1 so it stays inside the 1–2
  envelope; the adversary deck drops to 11 cards (inside the 10–15 contract)
  until RISE-0MYAI57RU000WDQC restores 13/13 parity. The committed sweeps
  re-recorded for this item confirm the adversary's win rate does not collapse:
  in the moments arm of the key-moments sweep the adversary's win rate moved
  from 14.8% to 20.8% (player 85.2% → 79.2%), and the moment-adversary batch
  from 11.6% to 10.8% (player 88.4% → 89.2%).
- **Adversary fairness.** The slot-targeted moment judgement ships (see
  [The adversary's moments](#the-adversarys-moments)); its weights and
  threshold were re-tuned on the 250-seed batch (RISE-0MX0J5VB7006NJHW), and the
  cadence re-measurement (RISE-0MX0J5XKM009W3CA) measures the finished
  mechanic's fairness.

## Open design decisions

| Decision | Shipped value / remaining default | Status |
|---|---|---|
| Moment strength values | **1–2** on the existing 1–3 figure scale (`src/data/moments.json`) | Shipped |
| Card counts per side's moments deck | **10–15 per side** (24 in total), moments scarcer than figures | Shipped |
| Per-slot moment cap | **One moment per slot**, across both sides (RISE-0MX0J5RV4003ZQDF) | Shipped |
| Slot placement and no-battle sweep | Single-year window `[year, year]`; enemy placement onto an undefended moment slot sweeps it with no battle (RISE-0MX0J5RV4003ZQDF, RISE-0MX0J5U5Y001ZI8G) | Shipped |
| Key-figure doubling and named-enemy debuff | Key figure doubles its printed strength in place of the bonus; the two-person named enemy loses `value` on the opposing side (RISE-0MX0J5T04005WR00) | Shipped |
| Concession polarity | Spirit-side card naming one adversary actor: allies `+value` / every adversary on the slot `−value`; re-casts `moment-peel-emancipation` (RISE-0MY9CVSG3001I9Y5) | Shipped |
| Card face layout and tooltip fields | Implemented (see [Card face and tooltip](#card-face-and-tooltip-implemented)) | Shipped |
| Adversary moment policy detail | Win-first, deterministic; mirrored polarity, weighted-score judgement, rung below the winning rung (RISE-0MWJHR4IQ000MHPU) | Shipped |

## Relationship to the shipped rules

- **Shipped and delivered:** the README § *The game* **Key moments** section
  states the shipped slot-bound rule (own moments deck per side, a draw may
  yield either a figure or a moment, playing a moment is the turn's single
  action onto a timeline slot under the single-year `[year, year]` window, at
  most one moment per slot and never into an enemy-held slot; every allied
  character on the slot gains the authored `+value`, the card's own-side key
  figure doubles its printed strength in place of the bonus, a two-person
  moment's named enemy loses `value` on the opposing side; a moment is not a
  character — no wall credit and no support — and never enters the support
  bonus; an undefended moment is swept to its owner's discard pile with no
  battle when an enemy character is placed there; both sides play moments).
  That section is the **shipped rulebook copy**, and this page never contradicts
  it — where the two documents both state a rule, they state the same rule.
- **Shipped, previously design intent:** the slot-bound moment mechanic and the
  adversary's **moment-aware judgement** — the concrete decision rule for which
  moment the adversary plays, on which slot and when — are now shipped
  (RISE-0MX0J5RV4003ZQDF, RISE-0MX0J5T04005WR00, RISE-0MX0J5U5Y001ZI8G,
  RISE-0MX0J5VB7006NJHW, RISE-0MWJHR4IQ000MHPU). The balance sweeps for the 1–2
  range have run (RISE-0MWJ74OJI001RR53): their baseline-comparison evidence
  lives in
  [`docs/balance/rising-sweep-250-key-moments/`](balance/rising-sweep-250-key-moments/key-moments.md).
  The cadence re-measurement for the finished slot-bound mechanic is
  RISE-0MX0J5XKM009W3CA.

## Where the mechanic lives (shipped vs remaining follow-up)

The work items that implement this GDD expansion are tracked from
RISE-0MWEZ0CMM0077MKM and reference this page as the design source of truth.
The shipped slices are listed with their item; the remaining follow-up is the
250-seed cadence re-measurement (RISE-0MX0J5XKM009W3CA).

| Follow-up | Scope | Status |
|---|---|---|
| Moment card data and content | The concrete moment cards, their historical text, figures, years and values (RISE-0MWJ74D7Z001TDJ3) | Shipped |
| Moment card face layout and art | The card face, strength presentation and tooltip fields (RISE-0MWJ74HD700475S1) | Shipped |
| Deck plumbing | A draw may yield either a figure or a moment; per-side moments decks (RISE-0MWJH83S10088RXN) | Shipped |
| Draw path for both kinds | A moment at the deck front draws, is presented and is recorded like a figure; every refusal is a toast (RISE-0MWT53JRE0080EAK) | Shipped |
| Play-moment transition | The retired figure-attached play action, polarity, one-moment cap and base-strength arithmetic (RISE-0MWJH85S0002N6J3) | Superseded by slot placement |
| Slot placement, aura and v8 save | Timeline-slot placement under the single-year window, the allied slot aura and the slot-bound save shape (RISE-0MX0J5RV4003ZQDF) | Shipped |
| Key figure doubling and named-enemy debuff | The own-side key figure doubles its printed strength; the two-person named enemy loses `value` on the opposing side (RISE-0MX0J5T04005WR00) | Shipped |
| No-battle moment sweep | Enemy placement onto an undefended moment slot sweeps it face-up to its owner's discard pile with no battle (RISE-0MX0J5U5Y001ZI8G) | Shipped |
| Adversary (AI) moment policy | The win-first, deterministic, slot-targeted moment judgement and re-tuned threshold (RISE-0MWJHR4IQ000MHPU, RISE-0MX0J5VB7006NJHW) | Shipped |
| In-game Help → Key Moments copy | Player-facing help section mirroring this design (RISE-0MWJ74O1E009NYXW) | Shipped |
| Board moment card + bonus icon | Slot-bound moment paints as a card face in its side's stack/fan (replacing the figure attachment chip), and each affected figure paints a signed `+N`/`−N` bonus icon below its strength badge from the rules-layer per-character aura read; badge keeps `authored − reduction` (RISE-0MX2DW63R0026YEP) | Shipped |
| Mirrored polarity copy | Two-person face phrase, tooltip value line, polarity rule and portrait labels read from the card's own side, pinned against `momentSignedValueForCard` (RISE-0MXSTT9P7006MGNO) | Shipped |
| Concession polarity and Peel re-cast | Third polarity (spirit-side, allies `+value` / every adversary on the slot `−value`), `moment-peel-emancipation` re-cast on the spirit side, face/tooltip/help/doc copy through the shared signed helpers (RISE-0MY9CVSG3001I9Y5) | Shipped |
| Replacement adversary moment cards | Two new adversary moments restoring 13 / 13 deck parity after the Peel re-cast (RISE-0MYAI57RU000WDQC) | Follow-on |
| Documentation sweep | README, design pages, help copy and docs contract test moved onto the slot-bound rule (RISE-0MX0J5WGE003P3L6) | Shipped |
| Balance sweeps for the 1–2 range | Measure ties, the damage exchange, VP inflation, removal rate and adversary fairness (RISE-0MWJ74OJI001RR53) | Shipped — [`rising-sweep-250-key-moments`](balance/rising-sweep-250-key-moments/key-moments.md) |
