# Story arcs: telling a character's story for victory points (design)

> **Status: design proposal — this item ships no code.** This page is the
> reviewable design of **Story Arcs**, a second, additive victory-point source
> for *1916: The Rising*. It is written in the style of
> [`key-moments-design.md`](./key-moments-design.md) and core's
> [`storyline-game-gdd.md`](../core/docs/design/storyline-game-gdd.md). The
> mechanic is built by separate work items created from this brief; the
> `**Key Files:**` table in the work item names the seams each build item
> touches. No source, test, help-copy or README change ships here
> (RISE-0MWXLXOUV0016DJK, Assumption A1).

A **story arc** turns a moment card into something the player does rather than
something they read. Playing a story-bearing moment applies its strength exactly
as today (RISE-0MWJH85S0002N6J3) **and** opens an authored, ordered set of
**story cards** whose choices credit **story victory points (VP)**. Story VP is
added to the existing `playerVp` / `adversaryVp` totals; the win condition is
unchanged. The mechanic reuses core's game-agnostic `@story-line` engine
(`core/docs/core-engine/story-line.md`) — no new narrative engine, no forked
option grammar, no second journal or RNG.

The design is deliberately *additive*. A story is a second road to victory, not
a replacement for face-offs: a player who is behind on face-off VP can still win
by telling a better story, and a player who ignores stories loses nothing they
had before.

## The rule

### Terms

| Term | Meaning |
|---|---|
| **Story moment** | A moment card that carries a story. Playing it applies its strength exactly as today **and** opens its arc. |
| **Arc** | An authored, ordered set of **story cards** (beats) belonging to one `storylineId`, anchored on the figures its opening moment names. |
| **Story card** | A third card kind in the game's card model, alongside figures and moments. It has prose, an authored reference, options and VP, but **no strength and no slot** — it is never placed on the timeline, and it never enters the draw deck. |
| **Beat** | One story card. Its `act` field puts it in order; the highest `act` is the **epilogue**. |
| **Anchor figure** | A figure the arc names (the figures on its opening moment). The arc is *about* these characters. |
| **Story VP** | VP credited by a resolved beat straight into the side's existing `playerVp` / `adversaryVp` total. |

### Rules

- **R1 — A story moment is still a moment, and also an opener.** Playing a
  story moment is the turn's single action under the existing `play-moment`
  rule (RISE-0MWJH85S0002N6J3). Its strength is applied exactly as today — base
  strength, never a face-off modifier, never part of the support bonus — and in
  addition its arc **opens** for the playing side.
- **R2 — Opening deals the first beat, always into the hand.** On the moment's
  resolution the arc's **first beat card** (lowest `act`) is put into the
  playing side's hand. A story card **never** goes to the draw deck (the draw
  pile) or the discard pile. If that hand already holds `HAND_CAP` (5) cards,
  the playing side must discard exactly one card from that hand to its existing
  face-up discard pile **in the same transition**, and the beat then enters the
  hand; the player is prompted to choose the discard, and the adversary's
  chooser picks it deterministically. This is the only hand-full routing rule,
  and it is stated once here.
- **R3 — Playing a story card is a new single action.** Playing a story card
  from hand is the turn's single action, exactly like a placement, a moment or
  a discard. It is **legal only when** (a) the arc is open for that side, (b)
  the card is the arc's **next unresolved beat** for that side, (c) at least
  one **anchor figure** is on the board on that side, and (d) the card is in
  that side's hand. A story card is **never placed in a slot** and never
  contests one.
- **R4 — A beat offers a choice, and the choice resolves it.** On play the
  choosing side picks exactly one option from the card's authored `options`.
  The options are core's declarative model, gated by **affordability** (an
  option the side cannot pay for is omitted, never disabled) and by `#when`
  conditions. Resolution:
  1. pays the option's `#cost`,
  2. applies the option's `#extra`,
  3. writes the **journal line** — the authored `#says` prose where present,
  4. puts the option's declared **successor** into that side's hand, making
     room by the same mandatory discard at `HAND_CAP` that R2 defines for an
     opening beat — never onto the draw deck,
  5. records the resolved beat on that side's story journal (R5).
  A terminal option (empty successor) **completes** the arc.
- **R5 — Story VP is journal-derived.** A non-epilogue beat credits **the VP
  its chosen option declares**, applied to that side's `playerVp` /
  `adversaryVp` total at resolution. The **epilogue** beat credits its authored
  VP **only when** the side's story journal records every earlier beat of that
  arc and at least one anchor figure is still on the board on that side;
  otherwise the epilogue still resolves and completes the arc, but credits
  **0** story VP. Recomputing story VP from the journal must equal the live
  story VP total, beat for beat (see
  [Victory points](#victory-points)). This is the same discipline core's Long
  Erasure GDD adopts for its journey score
  (`core/docs/design/storyline-game-gdd.md` §2.10.5).
- **R6 — If an anchor figure leaves the board the arc stalls; it is never
  lost.** The successor stays where it is. A story card is illegal to play
  while no anchor figure is on the board on the playing side, and the arc
  **resumes automatically** when one returns. VP already credited is kept. No
  new discard pile, no card loss, no parallel state.
- **R7 — One telling per arc per side (proposal).** A side may tell a given
  arc at most once per match; the story journal records the telling and the
  arc cannot be re-opened. This is an **open producer decision** (default: no
  re-telling), not a locked rule — see
  [Producer decisions](#producer-decisions).
- **R8 — Victory is unchanged.** Story VP is added to the existing totals. The
  match still ends on the existing triggers — a side with **no legal action at
  all**, or a single side completing the **whole-timeline wall**
  (RISE-0MW7V58ZP0058NMI) — and the side with the most VP still wins, with a
  level standing still a **player win**. No face-off arithmetic changes.

### Rule summary table

| # | Rule | Deciding work item |
|---|---|---|
| R1 | Story moment = existing moment + arc opens | RISE-0MWJH85S0002N6J3 (moment play) + this design |
| R2 | First beat into hand always; discard one to make room at the hand cap | this design |
| R3 | Story card = new single action; never in a slot | this design |
| R4 | Choice resolves cost, extra, prose, successor | `core/docs/core-engine/story-line.md` |
| R5 | Story VP journal-derived; epilogue gated | this design; precedent `storyline-game-gdd.md` §2.10.5 |
| R6 | Stall, not loss; auto-resume | this design |
| R7 | One telling per arc per side (open) | this design (producer decision) |
| R8 | Win condition unchanged | RISE-0MW7V58ZP0058NMI; README § *Victory and defeat* |

## Data model

### `MomentCard` extension

`MomentCard` (`src/TheRisingContent.ts`) gains two optional fields:

```ts
export interface MomentCard {
  // ...existing fields unchanged...
  /** The arc this moment opens, when the card carries a story. */
  readonly storylineId?: string;
  /** The arc's display title, copied onto the opened story. */
  readonly storylineTitle?: string;
}
```

A moment with **both** fields is a **story moment**. A moment with neither is
an ordinary moment and behaves exactly as today. A moment with only one of the
two is a content error (`partial-storyline`). The 24 shipped moments keep their
current shape until the chosen story-bearing moments are marked
(RISE-0MWJ74D7Z001TDJ3 owns the moment content; this design does not add them).

### `src/data/story-arcs.json`

A new authored file holds the story cards. Its shape:

```ts
/** One authored beat of a story arc. */
export interface StoryCard {
  /** Stable id, unique across all story cards and distinct from figure/moment ids. */
  readonly id: string;
  /** The arc this beat belongs to; must be opened by at least one story moment. */
  readonly storylineId: string;
  /** Human-readable arc title. */
  readonly storylineTitle: string;
  /** 1-based beat order; the highest act is the epilogue. */
  readonly act: number;
  /** Short beat title shown on the card and in the choice dialog. */
  readonly name: string;
  /** The beat's narrative text (the card face / tooltip). */
  readonly text: string;
  /** Core's declarative option encoding (`label|successor;…` + `#cost` / `#extra` / `#when` / `#says`). */
  readonly options: string;
  /** The beat's primary historical reference, resolved against `sources`. */
  readonly primaryReference: SourceRef;
}
```

`options` is **core's existing CSV-derived grammar**, parsed by
`parseStorylineOptionsEncoding` (`@story-line`): `label|successors` heads with
optional `#cost=key:number,…`, `#extra=key:number,…`, `#when=field<op>number>successor`
(repeatable) and `#says=<escaped prose>` attributes. No new grammar, no
TypeScript registration, no `successorResolver` callback: every successor names
an authored card, so core's procedural `pushChainCard` seam is **not** used.
That is what lets a content writer author a whole arc in data.

A minimal authored arc (the worked example of
[Victory points](#victory-points)) would look like this in the file:

```json
[
  {
    "id": "story-flight-earls-i",
    "storylineId": "story-flight-earls",
    "storylineTitle": "The Flight of the Earls",
    "act": 1,
    "name": "Rathmullan Strand",
    "text": "The captains wait on the strand while the last of the households come down to the water.",
    "options": "Hold the field|story-flight-earls-ii#extra=playerVp:1#says=You hold the strand through the night, and the captains agree to sail with the dawn.",
    "primaryReference": { "id": "new-history-ireland-3" }
  },
  {
    "id": "story-flight-earls-ii",
    "storylineId": "story-flight-earls",
    "storylineTitle": "The Flight of the Earls",
    "act": 2,
    "name": "The Road to the Sea",
    "text": "The northern companies must decide whether to follow the earls to the coast or melt back to their townlands.",
    "options": "Rally the septs|story-flight-earls-iii#cost=playerVp:1#extra=playerVp:2#says=The northern companies answer your call, and the crossing is bought with the standing you have already won.;Scatter the followers|story-flight-earls-iii#extra=playerVp:0#says=You send the companies home to their townlands, and the road to the sea is quieter for it.",
    "primaryReference": { "id": "new-history-ireland-3" }
  },
  {
    "id": "story-flight-earls-iii",
    "storylineId": "story-flight-earls",
    "storylineTitle": "The Flight of the Earls",
    "act": 3,
    "name": "Sail for Spain",
    "text": "The ship clears Rathmullan and turns for the continent. What is left is the story of the departure.",
    "options": "Sail for Spain|#extra=playerVp:1#says=The ship clears Rathmullan and turns for the continent; the story of the departure is all that remains.",
    "primaryReference": { "id": "new-history-ireland-3" }
  }
]
```

The opening moment (`moment-rory-odonnell-flight-of-earls`,
`src/data/moments.json`, `+1`, figure `rory-odonnell`) gains
`"storylineId": "story-flight-earls"` and
`"storylineTitle": "The Flight of the Earls"`. The anchor figure is therefore
`rory-odonnell` (base strength 1, so the moment's `+1` raises it to 2).

### Validation invariants

A new `validateStoryArcs(cards, moments, sources)` mirrors
`validateMomentCards` (RISE-0MWJ74D7Z001TDJ3 / RISE-0MWJ74HWP002J54C). It
enforces:

| Invariant | Error code |
|---|---|
| Non-empty deck of unique, non-empty ids; a story id never collides with a figure or moment id | `empty-deck`, `duplicate-id`, `story-id-collides` |
| Non-empty `storylineId`, `storylineTitle`, `name`, `text` | `empty-field` |
| `act` is a positive integer, and each arc's acts are contiguous from `1` | `invalid-act` |
| Every `storylineId` on a story card resolves to **at least one story moment** | `unopened-storyline` |
| Every story moment's `storylineId` has **at least one** story card | `empty-storyline` |
| Every successor named by `parseStorylineOptionsEncoding` resolves to an authored card id in the **same** `storylineId` | `dangling-successor` |
| Every declared resource is `playerVp` or `adversaryVp` | `unknown-resource-key` |
| Every `#says` value is one escaped prose segment (core's parser guard) | `says-segment-count` |
| Every `#cost` / `#extra` is a non-negative number and `#cost` a positive one; only `playerVp` / `adversaryVp` | `negative-extra-effect`, `non-positive-cost` |
| Every `primaryReference` resolves into `sources` | `unknown-reference` |
| Every arc **terminates** — every path through its successor graph reaches a card with no successor | `non-terminating-arc` |
| Every story-bearing moment respects the shipped moment invariants (one moment per figure, 24 moments, 12 per side, 20 single + 4 two-person) | `moment-invariant` |

The deck is **data**, not runtime synthesis: a beat is an authored card with an
authored successor, so there is no chain naming and no `pushChainCard` call.

### Declared resources

The story-line engine adapter declares exactly two resources:

```ts
readonly resources = ['playerVp', 'adversaryVp'] as const;
```

`playerVp` reads/writes the spirit side's total and `adversaryVp` the
adversary's. Both are always present (they start at `0`), so "an absent key
reads as `0`" never fires here. No other key is declared, which is what keeps
`#cost` / `#extra` / `#when` honest: an undeclared key is an authoring error,
not a silently invented resource.

## Play flow

### A story card never enters the draw stream

Story cards share the **composed draw stream**'s card model
(`composeDrawStream`, RISE-0MWR1A414003RSF3). A story card is never dealt at
composition time and never enters the draw deck: it moves straight from its
opening moment or its resolved predecessor into the side's hand (R2/R4). The
stream's figure order is therefore untouched and filtering story cards out
restores it. Composition remains seeded and reproducible. Because a story card
can never sit in the deck, it cannot starve the draw stream (the risk recorded
in the work item is closed by construction).

### Transition shapes

The rules layer (`src/TheRisingRules.ts` / `src/TheRisingState.ts`) gains two
new transitions and extends one existing one:

```ts
// New single action: play the next beat of an open arc.
{
  readonly type: 'play-story-card';
  /** The story card id, in the playing side's hand. */
  readonly storyCardId: string;
}
// New: resolve the pending choice a played beat opened (one option).
{
  readonly type: 'resolve-story-choice';
  readonly storylineId: string;
  readonly beatId: string;
  /** The chosen option's index in the card's compiled option list. */
  readonly optionIndex: number;
  /**
   * The hand card discarded to make room for the successor when the hand is at
   * HAND_CAP. Required only then; omitting it is rejected, naming a card not in
   * hand is rejected. Never a story card.
   */
  readonly roomDiscardCardId?: string;
}
```

`play-moment` keeps its arithmetic and gains one optional field,
`storyRoomDiscardCardId` (the card discarded when the first beat would fill a
full hand); when the moment carries `storylineId`, the fold additionally opens
the arc and routes the first beat (R2). `adversary-play-moment` does the same
for the adversary, choosing its room discard deterministically. The
`resolve-story-choice` step is the only place a beat's cost, extra and
successor are applied; it is deterministic from the option index, so the
adversary and the player share it.

### Legality gates

| Action | Legal when | Rejected with |
|---|---|---|
| Play a story moment | Existing `play-moment` gates | existing reasons |
| Play a story card | arc open; card is the next unresolved beat for that side; ≥1 anchor figure on the board on that side; card in hand | `Story card is not the next beat of an open arc.` / `No figure named by this story is on the board.` |
| Resolve a story choice | a pending choice exists for that beat; option is offered (affordable + `#when` passes) | `That story option is not available.` |
| Route a beat into a full hand | the transition names one card in that side's hand to discard | `Your hand is full; discard a card to make room for the story.` |
| Re-open a told arc | never (R7, default) | `This story has already been told.` |

The gates are the same for both sides. The anchor-figure gate is the **only**
new board condition; it never reads the opponent's board, so a story can never
be blocked by the adversary's placement.

### Hand-full routing (stated once)

R2 and R4 share one helper,
`routeStoryCardToHand(state, side, cardId, roomDiscardCardId?)`:

1. if the side's hand is below `HAND_CAP` (5), push the card straight into the
   hand;
2. otherwise, discard exactly one card named by `roomDiscardCardId` from that
   hand to the side's existing face-up discard pile (`playerDiscard` /
   `adversaryDiscard`), then push the story card into the hand.

A story card is **never** put on the draw deck and is **never** itself
discarded. The hand cap is never exceeded. The discard is a **mandatory
sub-step of the turn's single action**, not a second action: `play-moment`
carries `storyRoomDiscardCardId` and `resolve-story-choice` carries
`roomDiscardCardId`. Omitting it when the hand is full is rejected with
`Your hand is full; discard a card to make room for the story.`; naming a card
that is not in the hand is rejected with the existing discard error.

- **The player** is prompted with a modal listing the hand's cards; exactly one
  must be chosen before the beat lands.
- **The adversary** picks deterministically through its existing
  `adversaryChooseDiscard` ranking (open producer decision #6): an unplayable
  card first, then lowest strength, then hand order. No RNG.

Because playing a moment or a beat removes its own card from the hand first,
the normal path already has a free slot; the discard prompt is the boundary
rule that keeps the guarantee "a story card always lands in the hand" true even
when an effect leaves the hand full. The rule is stated once here and
referenced by R2/R4; the help copy and README say "straight into the hand; if
it is already full, discard one card to make room — a story card never goes to
the deck".

### The pending choice

A played beat creates core's `PendingStorylineChoice` (the same model the
story-line engine uses). The choosing side must resolve it before any other
action; the beat's options are core's `StorylineOption[]`, already filtered by
affordability and `#when` (`isOptionAffordable` / `getStorylineOptions`). The
pending choice is **part of the turn's single action**, not a second action:
the play and its choice resolve together, so a beat costs exactly one action.

The adversary resolves its pending choice with `resolve-story-choice` as part
of its turn (see [The adversary](#the-adversary)).

## Victory points

### The journal-derived award

Each resolved beat appends a machine-readable journal entry:

```ts
/** One resolved beat, the unit of journal-derived story VP. */
export interface StoryArcJournalEntry {
  readonly side: BoardSide;
  readonly storylineId: string;
  readonly storylineTitle: string;
  readonly beatId: string;
  readonly act: number;
  readonly optionLabel: string;
  /** VP actually credited for this beat (net of cost, after the epilogue gate). */
  readonly vp: number;
  /** True when this was the arc's epilogue and its gate passed. */
  readonly epilogueCredited: boolean;
}
```

Whenever a beat resolves, the side's live story VP is
`sum(entry.vp for entry of journal[side])`. The reducer **credits the delta**
on the `resolve-story-choice` step and `storyVpFromJournal(state, side)` must
return the same number. A reconciliation test asserts
`storyVpFromJournal(state, side) === state[storyVpField(side)]` after every
transition, and a transcript record keeps both numbers so the debug feed can
prove the derivation.

Story VP is folded into the existing totals, so every VP reader
(`evaluateConfirmedMatchOutcome`, the HUD, the end-of-match dialog, the
transcript) sees one number and no second scoreboard exists.

### The epilogue credit

The epilogue is the arc's highest-`act` card. Its authored `#extra` is credited
only when **both** conditions hold at resolution:

1. the side's `StoryArcJournalEntry[]` for that arc records **every** earlier
   beat (`act` `1 … n-1`), and
2. at least one **anchor figure** is still on the board on that side.

If either fails, the epilogue resolves (journal line written, arc completed)
and credits `0`. The condition is a game-side guard, not a `#when` rule,
because it reads the journal and the board — neither is a declared resource.
A `#when` rule remains available for resource-gated branches and is used by
other arcs (for example an adversary arc gated `#when=adversaryVp>=2>`), but it
cannot express "the journal holds every prior beat".

This is the **condition-dependent branch** the worked example exercises: the
same epilogue option can credit `1` or `0` depending on the run.

### Worked example — `story-flight-earls`

The arc is opened by playing `moment-rory-odonnell-flight-of-earls` (spirit,
single-person, `+1`, figure `rory-odonnell`). That play is the turn's single
action and raises `rory-odonnell`'s base strength from 1 to 2 as today. The
arc's ceiling is **3 VP net** over four actions (moment + three beats).

| Beat | Option | Declarative cost / effect | Running VP | Successor | Gate |
|---|---|---|---|---|---|
| I (`act` 1) | Hold the field | `#extra=playerVp:1` | 1 | `story-flight-earls-ii` | — |
| II (`act` 2) | Rally the septs | `#cost=playerVp:1#extra=playerVp:2` | 2 | `story-flight-earls-iii` | affordability: needs `playerVp ≥ 1` |
| II (`act` 2) | Scatter the followers | `#extra=playerVp:0` | 1 | `story-flight-earls-iii` | — |
| III (`act` 3, epilogue) | Sail for Spain | `#extra=playerVp:1` | **3** (Rally path) / **2** (Scatter path) | — (arc complete) | credits only when the journal holds beats I+II and an anchor figure is on the board |

Arithmetic, step by step, on the ceiling path:

1. Play the moment — `rory-odonnell` base strength `1 → 2`, arc opens, beat I
   dealt into the hand. **0 VP**, one action spent.
2. Play beat I, choose *Hold the field* — pay nothing, gain `+1`. Running
   **1 VP**. Successor (beat II) into the hand.
3. Play beat II, choose *Rally the septs* — pay `1`, gain `2` (net `+1`).
   Running **2 VP**. Successor (beat III) into the hand.
4. Play beat III, choose *Sail for Spain* — the journal holds I+II and
   `rory-odonnell` is still on the board, so the gate passes: gain `+1`.
   Running **3 VP**. Arc complete.

On the cheaper branch, step 3 is *Scatter the followers* — no cost, no gain —
so the run ends at **2 VP**. The Act II fork therefore trades one VP of
guaranteed return for a net-zero cost, and the ceiling (`3`) is inside the
**≤ 3 VP net per arc** sizing rule. The four-action cost gives at most
`3 / 4 = 0.75 VP` per action, which is the number the balance sweep must
compare against the committed face-off VP-per-action baseline (see
[Balance and measurement](#balance-and-measurement)).

The table is machine-checkable: the option encodings parse with
`parseStorylineOptionsEncoding`, the running VP is the cumulative sum of
`extraEffect − cost`, and the terminal total is `3`.

## The adversary

The adversary tells stories too (Assumption A3), so the VP race stays
symmetric. Story moments are side-scoped like all moments, so the adversary
draws and plays its own; the same R1–R6 rules apply to it.

### The story rung

`adversaryChooseMoment` (`src/TheRisingAdversary.ts`, RISE-0MWJHR4IQ000MHPU)
already chooses the adversary's moment. It gains a **story rung beside the
moment rung**:

- **Position.** The story rung never passes over a **winning placement**: the
  chooser returns no play while a winning placement exists. It is evaluated
  beside the moment rung — the same pass — and the higher-priced admissible
  play wins.
- **Price.** A story card play is priced by its **highest immediate VP gain**
  among affordable, legality-passing options (`net = extraEffect.playerVp −
  cost.playerVp`, after the epilogue gate). Ties are broken in **authored
  order** (option index), so the choice is deterministic and needs no RNG.
- **Epilogue pricing.** An epilogue the adversary cannot yet afford (its
  anchor figure gone, or a prior beat missing) is priced as a **constant
  potential** — a fixed, documented value below any real immediate gain — so
  the chooser prefers a beat it can actually credit, but does not ignore an
  epilogue that is still reachable. The constant is a named build constant, not
  a magic number.
- **Symmetric award.** The adversary earns `adversaryVp` on the same terms as
  the player: its options declare `adversaryVp`, its epilogue is gated the same
  way, and its journal entries reconcile the same way.

### Determinism

The story rung is deterministic: it reads the adversary's own hand, board and
journal, uses no RNG, and breaks ties in authored order. The same seed therefore
reproduces the same story decisions. The balance sweep measures this policy's
fairness; it does not gate the ship.

## If the figure falls

The arc **stalls** — it is not lost.

- The next beat's successor stays where it is (in the hand).
- The beat is **illegal to play** while no anchor figure is on the board on the
  playing side (R3(c)), rejected with
  `No figure named by this story is on the board.`
- The arc **resumes automatically** when an anchor figure returns to that
  side's board. No player action re-opens it; the next play attempt succeeds
  once the gate passes.
- VP already credited is **kept**. A stalled arc never refunds, never discards
  a card and never creates parallel state.
- The arc counts as **open** while stalled, so it is not re-opened by a second
  story moment (R7, default).

This is why the mechanic is safe to attach to figures who can leave play: a
face-off loss can pause a story, but it cannot destroy the work already told.

## Presentation

### Choice dialog

When a story card is played, the scene opens core's pending-choice dialog
(`src/scenes/TheRisingScene.ts` / `src/scenes/TheRisingTurnController.ts`):

- **Title:** the arc's `storylineTitle` (e.g. *The Flight of the Earls*).
- **Subtitle:** the beat's `name` (e.g. *The Road to the Sea*).
- **Body:** the beat's `text`.
- **Options:** one button per offered option, labelled with the option's
  `label` and the formatted cost/extra
  (`formatOptionCost` / `formatOptionLabel` from `@story-line`), so the player
  can see the VP arithmetic before choosing. An unaffordable branch is
  **omitted**, never shown disabled.

The dialog is modal for the turn: play and choice resolve together as the
turn's single action. The adversary's equivalent is silent (its decision is
recorded in the transcript and debug feed).

### Journal

The journal overlay (`buildJournal`, `@story-line`) gains a row per resolved
beat: the arc title, the beat name, the authored `#says` prose (truncated to
one display line by `truncateOutcome`, with the full prose kept on the entry),
and the VP credited. The journal is the player-facing record of the story and
the source of the journal-derived VP; the two can never disagree because the
same entries drive both.

### Transcript and event records

A new transcript event and payload, alongside the existing events
(`src/TheRisingEvents.ts`, `src/TheRisingTranscript.ts`):

```ts
export type RisingVpSource = 'faceOff' | 'story'; // extended

export interface RisingStoryResolvedEvent {
  readonly type: 'story-resolved';
  readonly side: BoardSide;
  readonly storylineId: string;
  readonly storylineTitle: string;
  readonly beatId: string;
  readonly beatName: string;
  readonly act: number;
  readonly optionLabel: string;
  readonly optionIndex: number;
  /** VP credited for this beat (0 on a gated epilogue that failed its gate). */
  readonly vp: number;
  readonly epilogueCredited: boolean;
  /** The side's journal-derived story VP after this beat. */
  readonly storyVpTotal: number;
}
```

The debug feed renders it as a `story-resolved` line and the transcript keeps
`storyVpTotal`, so the reconciliation is visible in the session log, not just in
tests.

### Help copy — new **Story Arcs** section

`src/help-content.json` gains a **Story Arcs** section after **Key Moments**.
The exact body to ship (the build item copies it verbatim and the docs test
pins it):

> **A story is what a moment becomes.** Some moments carry a story with them:
> playing one applies its strength exactly as any moment does, and it also
> opens a **story arc** for you. The arc's first **story card** goes straight
> into your hand. If your hand is already full, you will be asked to discard
> one card to make room — a story card never goes to the deck.
>
> **A story card is a third card kind.** It has no strength and no slot; it is
> never placed on the timeline. Playing one is your turn's single action, and
> it is legal only when the arc is open, the card is the arc's next beat, and
> at least one of the figures the story is about is on your side of the board.
>
> **Each beat is a choice.** Pick one option; it pays its cost, grants its
> victory points and deals the next beat into your hand. The story keeps going
> for as long as you keep telling it.
>
> **Story victory points are added to your total.** They are earned from the
> story you actually told — every beat credits what its option declares — so a
> player behind on face-offs can still win by telling a better story. The
> **epilogue** credits only when you have told every earlier beat and one of
> the story's figures is still on your side of the board.
>
> **If a figure leaves the board, the story pauses.** It is not lost: the next
> beat waits, unplayable while none of the story's figures is with you, and
> resumes by itself when one returns. Victory points already earned are kept.
>
> The match still ends the same way and the side with the most victory points
> still wins; stories are a second road to the same victory, never a different
> one.

### README amendments — exact sentences

Two README sentences change and one section is added. The build item applies
these verbatim.

**1. § *Victory and defeat* — replace the first sentence.** From:

> Victory points come from **won face-offs**: a won face-off scores the summed
> base strength of the opposing cards the resolution removed (each member 1–3 —
> the support bonus never scores VP), which is the losing contested stack plus
> any contributing supporter the damage or the support sweep also removed.

To:

> Victory points come from **won face-offs** and from **told stories**: a won
> face-off scores the summed base strength of the opposing cards the resolution
> removed (each member 1–3 — the support bonus never scores VP), which is the
> losing contested stack plus any contributing supporter the damage or the
> support sweep also removed, and a resolved **story beat** credits the victory
> points its authored option declares (see [Story arcs](#story-arcs)).

**2. § *Key moments* — append one sentence.** After the paragraph that ends
"The in-game **Help → Key Moments** page states the same rule in player-facing
language (RISE-0MWJ74O1E009NYXW).", add:

> A story-bearing moment also **opens a story arc**: playing the moment applies
> its strength as above and deals the arc's first beat into the hand. See
> [Story arcs](#story-arcs) and
> [`docs/story-arc-design.md`](docs/story-arc-design.md).

**3. § *The game* — add a new § *Story arcs* after § *Key moments*.** The
section states the rule in one place for the rulebook, mirroring the help copy:

> Victory points come from won face-offs **and from told stories**. Some
> moments carry a story: playing one applies its strength as any moment does
> and opens its **arc**, dealing the first **story card** straight into your
> hand (if the hand is already full, discard one card to make room — a story
> card never goes to the deck). A story card has no
> strength and no slot — it is never placed on the timeline — and playing one
> is your turn's single action. It is legal only when the arc is open, the card
> is the arc's next beat, and at least one of the story's figures is on your
> side of the board. Each beat offers a choice: the option you pick pays its
> cost, credits its victory points and deals the next beat. Story VP is earned
> from the story you actually told, so a player behind on face-offs can still
> win by telling a better story; the **epilogue** credits only when every
> earlier beat is in your journal and a named figure is still with you. If an
> anchor figure leaves the board the story **pauses**, not fails: the next beat
> waits and resumes by itself when a named figure returns, and VP already
> earned is kept. The match still ends the same way and the side with the most
> victory points still wins. The full mechanic, worked arithmetic and balance
> gates are in [`docs/story-arc-design.md`](docs/story-arc-design.md); the
> adversary tells its own stories under its existing deterministic policy.

## Balance and measurement

### Sizing rule

- **≤ 3 VP net per arc.** The worked arc's ceiling is exactly 3 (see
  [Worked example](#worked-example--story-flight-earls)).
- **≤ 2 story-bearing moments per side** (so at most 4 arcs in a match, at most
  `4 × 3 = 12 VP` from stories before the face-off scoring of a real match is
  considered).
- **Story VP per action must not out-earn face-off VP per action** in the
  committed sweep. The worked arc gives at most `3 / 4 = 0.75` VP per action;
  the committed baseline puts a side's match VP in the **9–12 band** over
  **38–70 player turns**, i.e. well under **0.5 VP per action**. The two
  numbers are compared in the sweep, not asserted by hand — the design states
  the rule, the sweep supplies the measurement.

The initial proposal is therefore **≤ 3 VP net per arc and ≤ 2 story-bearing
moments per side**, which keeps stories worth at most about half a typical
match total before the face-off arithmetic is considered.

### Reproduction command

The cadence sweep that must pass before the mechanic ships is the committed one
in [`docs/balance/README.md`](./balance/README.md) — quote, do not invent:

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --json
```

For a committed evidence report (the `--script` flag is required; without it
`vite-node` consumes the script path and exits silently with no output):

```bash
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --write docs/balance/rising-sweep-250-instantFaceOff
```

> **Historical command.** `instantFaceOff` was retired as a shipped mechanic
> (RISE-0MWZC2GPP0092ANH), so this command now builds `progressiveFaceOff` with
> a retirement diagnostic and can no longer regenerate an `instantFaceOff`
> payload. The committed directory it names is that mechanic's era history —
> see [`instantFaceOff-retirement-decision.md`](./balance/instantFaceOff-retirement-decision.md).

The story arm is measured with the moments-style A/B harness, which the build
item extends from `scripts/rising-moments-sweep.ts`:

```bash
npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 \
  --compare-stories --write docs/balance/rising-sweep-250-story-arcs
```

The A/B compares a **no-stories baseline arm** against a **stories arm** (both
sides' story decks, the shipped story-aware adversary and the reference
player's own stories) on the same seeds, so the effect is attributable to the
mechanic rather than to the batch.

### Numeric gates

The implementing item must not breach the **accepted** envelope, quoted from
[`docs/balance/README.md`](./balance/README.md) (producer ruling A,
RISE-0MVZEOVQG0075XSU) rather than re-derived:

| Gate | Target | Source |
|---|---|---|
| Player win rate (ties count as wins) | **≥ 0.38** floor | `docs/balance/README.md` |
| Average VP spread (\|player − adversary\|) | **≤ 1.9** ceiling | `docs/balance/README.md` |

The `instantFaceOff` rebalance this brief referenced was **abandoned when the
mechanic was retired** (RISE-0MWXFK94X0035KEA superseded, RISE-0MWZC2GPP0092ANH),
so the design quotes **targets, not current measurements**. A fresh sweep is the
evidence; the committed figures in `docs/balance/README.md` are authoritative
if a later re-record moves them.

### Tuning order

1. **Arc VP values first.** Tune `#cost` / `#extra` inside the arcs, keeping
   each arc's ceiling at or below 3.
2. **Story-moment count second.** Reduce the number of story-bearing moments
   per side from 2 to 1 if the spread still breaches.
3. **Never the face-off arithmetic.** Face-off VP, support, the damage
   exchange and the end triggers are out of scope for this mechanic.

## Implementation seams

Every change the build item needs, with its file path and the change. Work-item
ids are given where a deciding item already exists.

| File | Change | Deciding item |
|---|---|---|
| `docs/story-arc-design.md` | This document — the design and its tables. | RISE-0MWXLXOUV0016DJK |
| `docs/key-moments-design.md` | Cross-reference to this page (one sentence + link). | this item |
| `docs/era-chapters.md` | Add this page to § *Related documents*. | this item |
| `src/data/moments.json` | Add `storylineId` / `storylineTitle` to the chosen story-bearing moments (≤ 2 per side). | RISE-0MWJ74D7Z001TDJ3 (content) |
| `src/data/story-arcs.json` | **New** authored arc deck (`StoryCard[]`, one worked arc minimum). | this design |
| `src/TheRisingContent.ts` | `MomentCard` gains `storylineId?` / `storylineTitle?`; new `StoryCard` type, `STORY_CARDS`, `isStoryId`, `findStoryById`, `validateStoryArcs`, `storyAnchorFigureIds`. | RISE-0MWJ74D7Z001TDJ3 (moment validation precedent) |
| `src/TheRisingStory.ts` | **New** — core `@story-line` engine + UI adapter wiring; declares `['playerVp', 'adversaryVp']`; `createStorylineSystem`; option compilation; `routeStoryCardToHand`; `storyVpFromJournal`. | this design |
| `src/TheRisingState.ts` | New state fields (`storyArcs: Record<BoardSide, OpenStoryArc>`, `storyJournal: Record<BoardSide, StoryArcJournalEntry[]>`, pending choice), hand-full room-discard routing for story cards (never in the draw stream), `RISING_STATE_VERSION` **7 → 8** (new card kind and new save fields). | RISE-0MWJ74HWP002J54C (v6→v7 precedent) |
| `src/TheRisingRules.ts` | `play-story-card` and `resolve-story-choice` transitions; `play-moment` extension to open the arc; journal-derived VP credit; epilogue gate. | this design |
| `src/TheRisingAdversary.ts` | Story rung beside the moment rung in `adversaryChooseMoment`; deterministic highest-immediate-VP choice; authored-order tie-break; epilogue constant potential. | RISE-0MWJHR4IQ000MHPU (moment rung) |
| `src/TheRisingEvents.ts` | `story-resolved` event and payload (RisingStoryResolvedEvent). | this design |
| `src/TheRisingTranscript.ts` | Transcript record for a resolved beat; `RisingVpSource` gains `'story'`; journal-derived VP reconciliation field. | this design |
| `src/help-content.json` | New **Story Arcs** section (exact copy in § *Help copy*). | RISE-0MWJ74O1E009NYXW (help precedent) |
| `README.md` | § *Key moments* one-sentence extension; § *Victory and defeat* first-sentence amendment; new § *Story arcs* (exact sentences in § *README amendments*). | this design |
| `tsconfig.json` | Add the missing `@story-line` path entries (`"@story-line": ["./core/src/story-line"]` and `"@story-line/*": ["./core/src/story-line/*"]`); the Vite alias already exists in `core/scripts/vite-game-discovery-plugin.ts::resolveCoreAliases`. Without this a type-checked import fails `tsc --noEmit`. | this design |
| `src/scenes/TheRisingScene.ts` | Story choice dialog and journal presentation. | this design |
| `src/scenes/TheRisingTurnController.ts` | Wire the dialog into the turn controller; adversary decision playback. | this design |
| `tests/the-rising/TheRisingStoryArcs.test.ts` | **New** — data validation, rule, stall/resume, epilogue and journal-VP reconciliation tests. | this design |
| `tests/the-rising/the-rising-docs.test.ts` | Extend the docs contract to pin the story-arc rule against the help copy and README. | RISE-0MWJHR7NA004R23E (docs contract precedent) |

> The save version bump is **required** because a story card is a new card
> kind: a v7 save has no `storyArcs` / `storyJournal` fields and no story cards
> in its draw stream, so the v7→v8 migration must initialise both to empty and
> leave every existing field unchanged. The structural guard in
> `src/TheRisingState.ts` must accept a v7 save and reject a v8 save with a
> missing field.

## Producer decisions

No rule number is silently locked. Each **open** decision is listed with its
current default and the evidence that would settle it; a decision the producer
has already settled records the ruling and its source instead.

| # | Decision | Current default | Evidence that would settle it |
|---|---|---|---|
| 1 | How many story-bearing moments ship initially | **2 per side** (≤ 2 in the sizing rule) | The story-arm cadence sweep: if the VP-spread ceiling (≤ 1.9) or the win-rate floor (0.38) breaches, drop to 1 per side and re-measure. |
| 2 | Whether Act I is dealt into the hand on the moment play, or drawn later | **Into the hand, always** — settled by producer review (audit 2026-12-03); a full hand discards one to make room and a story card never goes to the deck | Closed by the producer; the story-arm sweep still measures pacing (turns per match, story cards played per match). |
| 3 | Whether an epilogue credit requires the anchor figure to still be on the board | **Yes** — it is what makes stories *about characters* | The stall/resume rate in the sweep (how often an anchor figure leaves before the epilogue) and whether the "no figure = no epilogue VP" rule reads as a fair loss or a punishment. |
| 4 | Whether arcs may be re-told in a match | **No** — one telling per arc per side, recorded in the journal | The story-arm sweep's VP-per-action and a playtest of whether a second telling is a dominant or a dead strategy; re-telling must not raise an arc above the 3 VP ceiling. |
| 5 | Whether the story rung sits above or beside the moment rung in the adversary chooser | **Beside** — the higher-priced admissible play wins, never over a winning placement | Adversary fairness in the story-arm sweep (adversary VP share and win rate) and a determinism test of the chooser. |
| 6 | Which card the adversary discards to make room for a story card in a full hand | **`adversaryChooseDiscard`'s ranking** — an unplayable card first, then lowest strength, then hand order | The story-arm sweep's adversary VP share and a playtest of whether the automatic discard ever throws a needed card; a different rule only if the sweep shows the discard costing the adversary competitive games. |

## Testing plan

The build item writes these tests **before** its implementation code. The
design-only item writes none of them (Constraint: no test changes ship here);
the plan is the contract.

1. **Data validation — `tests/the-rising/TheRisingStoryArcs.test.ts`.**
   `validateStoryArcs` accepts the shipped deck and rejects each fault with the
   documented code: duplicate id, id collision, unopened storyline, empty
   storyline, dangling successor, unknown resource, negative extra, non-positive
   cost, empty reference, non-contiguous act, non-terminating arc. The shipped
   `story-arcs.json` validates clean against the shipped moments.
2. **Rule tests — opening.** Playing a story moment applies its strength as
   today **and** opens the arc; the first beat lands in the hand below the cap
   and, at the cap, only after a named hand card is discarded — it never enters
   the draw deck. A moment without `storylineId` opens nothing and is unchanged.
3. **Rule tests — advancing.** A story card is legal only for the next beat of
   an open arc; it is a single action; it is never placed in a slot; an
   unaffordable option is omitted; a `#when` rule removes an option; the
   successor lands in the hand (making room by a named discard if the hand is
   still full) and never on the draw deck.
4. **Rule tests — stalling and resuming.** With no anchor figure on the board
   the next beat is illegal; when an anchor figure returns the beat is legal
   again; VP already credited is unchanged; a stalled arc is still open.
5. **Rule tests — epilogue crediting.** The epilogue credits `+1` when the
   journal holds every earlier beat and an anchor figure is on the board, and
   credits `0` when either condition fails (missing beat / missing figure).
6. **Journal-VP reconciliation.** After every story transition,
   `storyVpFromJournal(state, side) === state[storyVpField(side)]`, and the
   transcript's `storyVpTotal` equals both. The worked arc's ceiling path
   reconciles to `3` and the cheaper path to `2`.
7. **Adversary determinism and fairness.** The story rung never passes over a
   winning placement; it picks the highest immediate VP, ties in authored
   order; the same seed produces the same story decisions; the adversary earns
   `adversaryVp` on the same terms.
8. **Save migration.** A v7 save loads and migrates to v8 with empty
   `storyArcs` / `storyJournal` and unchanged board, hands, decks and VP; a v8
   save with a missing story field is rejected by the structural guard.
9. **Docs contract — extend `tests/the-rising/the-rising-docs.test.ts`.** Pin
   this page's existence and its rule sections; pin the help-copy **Story Arcs**
   section against this page's terms; pin the README § *Victory and defeat*
   sentence to name **told stories** as a VP source and the § *Key moments*
   extension to link `docs/story-arc-design.md`. A change to the documented
   rule without a matching help/README change fails here.

## Relationship to the shipped rules

- **Shipped and reused unchanged:** the moment card, its play transition and
  base-strength arithmetic (RISE-0MWJH85S0002N6J3), the composed draw stream
  (RISE-0MWR1A414003RSF3), the save-version discipline (RISE-0MWJ74HWP002J54C),
  the adversary's win-first deterministic ladder (RISE-0MWJHR4IQ000MHPU), the
  help-copy pattern (RISE-0MWJ74O1E009NYXW), and core's `@story-line` engine
  (`core/docs/core-engine/story-line.md`).
- **Additive only:** story VP joins `playerVp` / `adversaryVp`. The end
  triggers, the wall win, the tie rule and every face-off number are unchanged.
- **No new narrative engine, no forked grammar, no second journal or RNG.** The
  story journal is a game-side record of core's resolved choices, not a parallel
  scoring system.
- **Not in scope:** a separate "story victory condition", per-figure story
  progression tracks and narrated audio. If wanted, they become linked work
  items created from this brief.

## References

- This design: RISE-0MWXLXOUV0016DJK.
- Moment content, card face, deck plumbing / save v7, adversary moment
  chooser, help copy: RISE-0MWJ74D7Z001TDJ3, RISE-0MWJ74HD700475S1,
  RISE-0MWJ74HWP002J54C, RISE-0MWJHR4IQ000MHPU, RISE-0MWJ74O1E009NYXW.
- Sibling GDD work: RISE-0MWEZ0CMM0077MKM (*Expand the GDD to include "key
  moments" cards*).
- Superseded balance follow-up: RISE-0MWXFK94X0035KEA (*Rebalance the
  instantFaceOff mechanic…*) — closed by the mechanic's retirement; see
  [`docs/balance/instantFaceOff-retirement-decision.md`](./balance/instantFaceOff-retirement-decision.md).
- Design precedent: [`docs/key-moments-design.md`](./key-moments-design.md),
  [`docs/card-stacking-design.md`](./card-stacking-design.md),
  [`docs/spirit-strength-design.md`](./spirit-strength-design.md).
- Engine contract: [`core/docs/core-engine/story-line.md`](../core/docs/core-engine/story-line.md);
  journal-derived scoring precedent: [`core/docs/design/storyline-game-gdd.md`](../core/docs/design/storyline-game-gdd.md) §2.10.5.
- Balance evidence and gates: [`docs/balance/README.md`](./balance/README.md).
