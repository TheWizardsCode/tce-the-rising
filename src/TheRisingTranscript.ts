/**
 * 1916: The Rising — transcript recording.
 *
 * Extends the shared {@link TranscriptRecorderBase} with The Rising's event
 * vocabulary so a session can be replayed, debugged or validated headlessly.
 * Every significant action is recorded as a structured, JSON-serialisable
 * event (RISE-0MV75X0CS0059QL1 draw-or-play vocabulary):
 *
 *   - `draw` — a card was drawn from the spirit draw deck (free, no Memory
 *     spent in the confirmed loop);
 *   - `placement-attempted` — a shared-board play was attempted (legal or
 *     illegal, with the rejection reason when illegal);
 *   - `face-off` — one slot of a face-off resolution resolved (the
 *     three-state outcome, winner/loser, totals and VP deltas — a drawn duel
 *     names no winner);
 *   - `discard` — a hand card was discarded to its side's face-up discard
 *     pile (the escape hatch when no legal placement exists);
 *   - `retire` — a whole own stack was retired from an **uncontested**
 *     timeline slot to its side's face-up discard pile (the timeline-side
 *     counterpart of the hand discard, RISE-0MWKLL1DN003563D);
 *   - `adversary-played` — the adversary played its next card under the
 *     deterministic shared-board policy;
 *   - `vp-awarded` — victory points were awarded to the player or adversary;
 *   - `immediate-face-off` — one step of a `progressiveFaceOff` cascade
 *     resolved the moment a placement contested a slot (RISE-0MVM8CS9S004ADDS;
 *     the step's three-state outcome names both what scored and which cards
 *     left — a tie leaves two and scores none, RISE-0MVRMID1B0098HAY);
 *   - `both-card-vp` — a slot-0 resolution scored the winner for **both**
 *     cards (the conveyor-shift both-card rule);
 *   - `timeline-shift` — a slot-0 resolution cleared both cards and compacted
 *     the timeline to the front (the surviving row re-opens at slot 0);
 *   - `card-disposal` — a resolved card left the board for its owner's zone:
 *     the loser to the face-up discard pile, and under `instantFaceOff` the
 *     winner to the **bottom** of its draw deck (RISE-0MVPXOD4E009V20N);
 *   - `game-end` — the session ended (a side could make no legal action at
 *     all, or a single side completed the whole-timeline wall; most victory
 *     points wins, or the wall rule decides).
 *
 * The retired resource vocabulary — `counter`, `wrong-play`,
 * `question-chosen` and `insight-awarded`, plus the conversation/Memory/
 * Insight snapshot fields — is gone with the redesign.
 *
 * The recorder is renderer-free and deterministic, so it can be exercised in
 * Node. When a {@link TranscriptStore} is attached the transcript is
 * auto-saved (via {@link autoSaveTranscript}) on every recorded key event.
 *
 * @module src/TheRisingTranscript
 */

import {
  TranscriptRecorderBase,
  autoSaveTranscript,
  type BaseTranscript,
  type TranscriptStore,
} from '@core-engine/transcript';
import type {
  BoardSlot,
  FaceOffDirection,
  FaceOffOutcome,
  FaceOffRecord,
  ResolvedStackMember,
  RisingState,
} from './TheRisingState';
import { BOARD_SLOT_COUNT, stackDepth } from './TheRisingState';
import {
  evaluateMatchOutcome,
  type CardDisposal,
  type ImmediateFaceOffResolution,
  type ImmediateFaceOffStep,
  type MatchDecisionReason,
  type SlotDamageExchange,
  type SupportBonus,
} from './TheRisingRules';

/** The match outcome recorded in a transcript (`in-progress` while running). */
export type RisingRaceOutcome = 'in-progress' | 'won' | 'lost' | 'tie';

/** The game-type identifier used for transcripts and save games. */
export const THERISING_GAME_TYPE = 'the-rising';

/**
 * The transcript format version.
 *
 * Bumped from `1` to `2` when the adversary vocabulary was added
 * (F5, RISE-0MV54DVX7006PDC1): the snapshot/result gained the adversary deck,
 * row, timeline and both victory-point totals, and the event union gained
 * `adversary-played`, `counter`, `wrong-play` and `vp-awarded`.
 *
 * Bumped from `2` to `3` when the session end migrated from the retired
 * timeline-completion / Insight-target outcome to the victory-point race
 * (F4, RISE-0MV5DTSJY0084R2F): `game-end` and the result now carry the race
 * `outcome` (`won`/`lost`/`tie`) and the legacy `reason` is gone.
 *
 * Bumped from `3` to `4` by the core-loop redesign (RISE-0MV75X0CS0059QL1):
 * the vocabulary gained `draw`, `face-off` and `board-swept`; the retired
 * `counter`/`wrong-play`/`question-chosen`/`insight-awarded` events and the
 * adversary response row are gone; the snapshot carries the shared board,
 * both hands and both decks; VP sources are `adversary-play` and `face-off`.
 *
 * The discard action (RISE-0MVLJDX0J0070QXV) adds the `discard` event to the
 * union **additively** — no bump (`4` stays), mirroring the state's additive
 * discard fields: the snapshot and result are unchanged, a transcript written
 * before the discard action simply contains no `discard` events, and the
 * event is appended only when a discard actually happens.
 *
 * The `progressiveFaceOff` presentation surface (RISE-0MVM8CS9S004ADDS) adds
 * the `immediate-face-off`, `both-card-vp` and `timeline-shift` events and two
 * `RisingVpSource` values **additively** — again no bump (`4` stays): the
 * snapshot and result are unchanged, the existing single-source `vp-awarded`
 * shape is untouched, and a mechanic without the cascade simply never contains
 * the new events.
 *
 * The supporting-actors bonus (RISE-0MVPWOZV9002B0OX, parent AC5) adds the
 * per-side support read-out (`playerSupport` / `adversarySupport`) to the
 * `immediate-face-off` event **additively** — no bump (`4` stays): the event
 * union, snapshot and result are unchanged, and a transcript written before
 * the support fields existed simply carries events without them.
 *
 * The `instantFaceOff` disposal (RISE-0MVPXOD4E009V20N) adds the
 * `card-disposal` event **additively** — again no bump (`4` stays): the event
 * union gains one member, the snapshot and result are unchanged, and a
 * transcript recorded under a mechanic that keeps its winner on the board
 * (`progressiveFaceOff`, `instantFaceOff`) simply never contains the event.
 *
 * Stacking (RISE-0MVSRUG2000570ON, parent AC4) widens the existing events
 * **additively** — still no bump (`4` stays): a `placement-attempted` event
 * may carry the play's member list, the resulting stack depth and the stack's
 * summed base strength (plus the acting `side`), and a face-off event may
 * carry each side's stack membership and summed base strength (read from the
 * resolution record). A transcript written before stacking simply carries
 * events without the new optional fields; no existing field changes shape.
 *
 * Bumped from `4` to `5` when the retired +1 chronological bonus left the
 * event shapes (RISE-0MVTU0HG7002DZWM): `placementBonus` is removed from
 * {@link RisingFaceOffEvent} and {@link RisingImmediateFaceOffEvent} — a
 * **removal**, so the module convention bumps (additive extensions never do).
 *
 * Attrition (RISE-0MVXY8JUX004RBAK) adds the `attrition` and `attrition-wipe`
 * events **additively** — still no bump (`5` stays): a won face-off under the
 * attrition ruleset reports the damage its victor paid, and a wipe is recorded
 * as its own distinguishable entry. A flag-off match, or one played before the
 * ruleset existed, simply contains neither.
 *
 * Bumped from `5` to `6` when the timeline-victory ruleset (RISE-0MW2AYWD3002KEV6)
 * gave the match a **second decision reason**: `game-end` and the result gained
 * the optional `decidedBy` field naming the rule that settled the match
 * (`timeline-control` or `victory-points`). The bump records the meaning
 * change — an outcome is no longer always a victory-point grade — while the
 * field stays optional so a transcript written before it existed still parses
 * and simply reports no decision reason. The field is only written when the
 * timeline-control rule decided, so a flag-off transcript keeps the pre-feature
 * event shape (the attrition precedent).
 *
 * Retiring (RISE-0MWKLL1DN003563D, plan decision PD1) adds the `retire` event
 * **additively** — still no bump (`6` stays): the snapshot and result are
 * unchanged, a transcript recorded before retiring existed simply contains no
 * `retire` events, and the event is appended only when a retire actually
 * happens. A distinct record (rather than reusing `discard`) keeps the
 * transcript honest — a retired card came off the timeline, not out of the
 * hand — while the phase, the settle and the auto-save machinery are reused
 * verbatim.
 *
 * Bumped from `6` to `7` for key moments (RISE-0MWR1A414003RSF3): a moment in
 * hand is now playable, so a new `moment-played` event records which moment
 * landed on which board figure for which signed value. The marker names the
 * meaning change (a transcript can now carry a moment play) while the added
 * event stays purely additive — a transcript recorded before moments were
 * playable simply contains no `moment-played` events.
 */
export const THERISING_TRANSCRIPT_VERSION = 7;

/** The board snapshot captured before any action (the transcript's initial state). */
export interface RisingTranscriptSnapshot {
  /** The session seed. */
  readonly seed: number;
  /** Per-slot occupancy of the shared 5-slot board, both sides. */
  readonly board: readonly BoardSlot[];
  /** Player spirit ids in hand at session creation. */
  readonly playerHand: readonly string[];
  /** Player spirit ids still in the draw deck, in draw order (front drawn next). */
  readonly drawDeck: readonly string[];
  /** Adversary ids in hand at session creation. */
  readonly adversaryHand: readonly string[];
  /** Adversary ids still to be drawn, in deterministic gameplay order. */
  readonly adversaryDeck: readonly string[];
  /** Player victory points at the start of the session. */
  readonly playerVp: number;
  /** Adversary victory points at the start of the session. */
  readonly adversaryVp: number;
}

/** A card was drawn from the spirit draw deck (free in the confirmed loop). */
export interface RisingDrawEvent {
  readonly type: 'draw';
  readonly turn: number;
  readonly spiritId: string;
  readonly spiritName: string;
  readonly memoryCost: number;
  readonly memoryRemaining: number;
}

/** A shared-board play was attempted (legal or illegal). */
export interface RisingPlacementAttemptedEvent {
  readonly type: 'placement-attempted';
  readonly turn: number;
  readonly spiritId: string;
  readonly slotIndex: number;
  readonly legal: boolean;
  /** The rejection reason when the placement was illegal. */
  readonly reason?: string;
  /**
   * Which side made the play (`player` or `adversary`).
   *
   * Optional so a transcript written before stacking still reads unchanged;
   * the turn controller always sets it, so balance analysis can attribute a
   * play without inferring the side from the card id.
   */
  readonly side?: 'player' | 'adversary';
  /**
   * Every card in the play, in the order it was laid (bottom → top).
   *
   * One event per play — never one per card — so a single-card play is a
   * one-member list and a multi-card play lists every member. Present on a
   * legal play (and on a rejected attempt, where it names the cards the player
   * tried to lay together); absent from a transcript written before stacking.
   */
  readonly cards?: readonly string[];
  /**
   * The resulting stack's depth at the slot after a **legal** play (the slot's
   * own-side member count). Absent on a rejected attempt, where no stack
   * resulted, and on a pre-stacking transcript.
   */
  readonly stackDepth?: number;
  /**
   * The resulting stack's **summed base strength** at the slot after a legal
   * play (`Σ member base strength`, read through the shared `stackStrength`
   * accessor). Absent on a rejected attempt and on a pre-stacking transcript.
   */
  readonly stackTotal?: number;
}

/**
 * One contested slot's face-off resolved (outcome, winner/loser, VP deltas).
 *
 * The battle is **three-state** (RISE-0MVRMID1B0098HAY): an exact-strength tie
 * is a mutual destruction, so `outcome` is the branch key and `winner`/`loser`
 * are `null` for it — the record never names a side that did not win. The
 * retired `playerWon` boolean survives only as a derived convenience
 * (`outcome === 'player'`) for consumers written against the two-state shape;
 * it is `false` on a tie and must never be read as "the adversary won".
 */
export interface RisingFaceOffEvent {
  readonly type: 'face-off';
  readonly turn: number;
  readonly slotIndex: number;
  readonly spiritId: string;
  readonly adversaryId: string;
  readonly spiritStrength: number;
  readonly playerTotal: number;
  readonly adversaryTotal: number;
  /** The three-state result — `'tie'` when the two totals were exactly equal. */
  readonly outcome: FaceOffOutcome;
  /** The winning side, or `null` on a tie (neither side won the slot). */
  readonly winner: 'player' | 'adversary' | null;
  /** The losing side, or `null` on a tie (both cards left the board). */
  readonly loser: 'player' | 'adversary' | null;
  /** Derived: `outcome === 'player'` — always `false` on a tie. */
  readonly playerWon: boolean;
  /**
   * Which side's card left the board — `null` on a tie, where **both** cards
   * left and there is no single side to name.
   */
  readonly loserRemoved: 'player' | 'adversary' | null;
  readonly playerVp: number;
  readonly adversaryVp: number;
  readonly direction: 'player-play' | 'adversary-play';
  /**
   * The player stack's membership, bottom to top, read straight from the
   * resolution record rather than re-derived from the board.
   */
  readonly spiritMembers?: readonly ResolvedStackMember[];
  /** The adversary stack's membership, bottom to top (from the record). */
  readonly adversaryMembers?: readonly ResolvedStackMember[];
  /** The player stack's summed base strength (`Σ spiritMembers[].strength`). */
  readonly spiritBaseStrength?: number;
  /** The adversary stack's summed base strength (`Σ adversaryMembers[].strength`). */
  readonly adversaryBaseStrength?: number;
  /**
   * Every card id this face-off removed from the board
   * (RISE-0MWKP0U1U008KN6T AC5). Optional so a transcript written before the
   * damage-based award still reads unchanged.
   */
  readonly removedCardIds?: readonly string[];
  /**
   * The opposing cards whose base strengths produced
   * {@link RisingFaceOffEvent.playerVp} / {@link RisingFaceOffEvent.adversaryVp}
   * (RISE-0MWKP0U1U008KN6T AC5) — empty when the record scores nothing.
   */
  readonly vpBasisCardIds?: readonly string[];
  /**
   * The slot's **symmetric damage exchange** (parent AC2/AC4): each side's
   * participating strength (damage dealt) and every member the opposing damage
   * touched, in absorption order, plus any discarded remainder. Optional so a
   * transcript written before the symmetric model still replays unchanged.
   */
  readonly exchange?: SlotDamageExchange;
}

/**
 * The fields a caller supplies to record a timeline face-off.
 *
 * A persisted {@link FaceOffRecord} satisfies this shape as-is (it carries the
 * three-state `outcome`). A caller written against the older two-state shape
 * may instead supply `playerWon` and `loserRemoved`, and the outcome is
 * re-derived from them: `loserRemoved: null` means a tie (both cards left).
 * `winner`/`loser`/`loserRemoved` are always re-derived from the outcome, so a
 * record can never name a winner the outcome does not have.
 */
export type RisingFaceOffInput = Omit<
  RisingFaceOffEvent,
  'type' | 'turn' | 'outcome' | 'winner' | 'loser' | 'playerWon' | 'loserRemoved'
> & {
  /** The three-state outcome; derived from `playerWon`/`loserRemoved` when absent. */
  readonly outcome?: FaceOffOutcome;
  /** The legacy two-state player win flag (a tie reads `false`). */
  readonly playerWon?: boolean;
  /** Which side's card left; `null` (or omitted with `playerWon: false`) means a tie. */
  readonly loserRemoved?: 'player' | 'adversary' | null;
};

/**
 * A moment card was played onto a board slot (RISE-0MWR1A414003RSF3; slot-bound
 * by RISE-0MX0J5RV4003ZQDF).
 *
 * A moment is bound to the owner's side of the slot it was played on rather than
 * attaching to a figure, so the record names the **slot** it was bound to.
 * `signedValue` is the authored value of the moment's aura, read from the
 * card's own side through `momentSignedValueForCard` (so a spirit-side
 * **concession** moment reads `+value` for its allied spirits, with the
 * opposing-side `−value` debuff carried by the slot aura), so a balance pass
 * can read the effect without re-deriving the polarity.
 */
export interface RisingMomentPlayedEvent {
  readonly type: 'moment-played';
  readonly turn: number;
  /** Which side played the moment (`player` or `adversary`). */
  readonly side: 'player' | 'adversary';
  /** The moment card id. */
  readonly momentId: string;
  /** The moment card's title, for a readable transcript. */
  readonly momentTitle: string;
  /** The board slot the moment was bound to. */
  readonly slotIndex: number;
  /** The base-strength change the play applied (signed, from the card's side). */
  readonly signedValue: number;
}

/**
 * A slot-bound moment was swept from play to its owner's face-up discard pile
 * with no battle, when the enemy placed a character onto a slot holding no
 * allied characters (RISE-0MX0J5U5Y001ZI8G).
 */
export interface RisingMomentSweptEvent {
  readonly type: 'moment-swept';
  readonly turn: number;
  /** Which side owned the swept moment (`player` or `adversary`). */
  readonly side: 'player' | 'adversary';
  /** The swept moment card id. */
  readonly momentId: string;
  /** The swept moment card's title, for a readable transcript. */
  readonly momentTitle: string;
  /** The board slot the moment was bound to. */
  readonly slotIndex: number;
}

/** A hand card was discarded to its side's face-up discard pile (RISE-0MVLJDX0J0070QXV). */
export interface RisingDiscardEvent {
  readonly type: 'discard';
  readonly turn: number;
  /** Which side discarded: `player` or `adversary`. */
  readonly side: 'player' | 'adversary';
  /** The discarded spirit or adversary card id. */
  readonly cardId: string;
}

/**
 * A whole own stack was retired from an uncontested timeline slot to its side's
 * face-up discard pile (RISE-0MWKLL1DN003563D, parent AC5).
 *
 * One record per retired card, in stack order (bottom to top), carrying the
 * `slotIndex` it left so the transcript never claims a retired card came from
 * the hand (plan decision PD1).
 */
export interface RisingRetireEvent {
  readonly type: 'retire';
  readonly turn: number;
  /** Which side retired: `player` or `adversary`. */
  readonly side: 'player' | 'adversary';
  /** The retired spirit or adversary card id. */
  readonly cardId: string;
  /** The shared-board slot the card was retired from. */
  readonly slotIndex: number;
}

/** The adversary played its next card to a shared-board slot. */
export interface RisingAdversaryPlayedEvent {
  readonly type: 'adversary-played';
  readonly turn: number;
  readonly adversaryId: string;
  readonly adversaryName: string;
  readonly strength: number;
  /** Adversary victory points gained by the play itself. */
  readonly adversaryVpGained: number;
  /** The running adversary victory-point total after the play. */
  readonly adversaryVpTotal: number;
  /** How many adversary cards sit on the shared board after the play. */
  readonly adversaryTimelineSize: number;
}

/**
 * The source of a victory-point award, for auditability.
 *
 * Extended additively by the `progressiveFaceOff` presentation surface
 * (RISE-0MVM8CS9S004ADDS AC3): `immediate-face-off` marks a face-off that
 * resolved the moment a placement contested a slot, and `slot-0-both-card`
 * marks the slot-0 conveyor-shift award (the winner scored **both** cards).
 * The existing `vp-awarded` event shape is unchanged — only the source union
 * grows, so transcripts written before the extension stay readable and the
 * single-source contract holds.
 */
export type RisingVpSource =
  | 'adversary-play'
  | 'face-off'
  | 'immediate-face-off'
  | 'slot-0-both-card';

/** Victory points were awarded to one side. */
export interface RisingVpAwardedEvent {
  readonly type: 'vp-awarded';
  readonly turn: number;
  readonly side: 'player' | 'adversary';
  readonly amount: number;
  readonly playerVpTotal: number;
  readonly adversaryVpTotal: number;
  readonly source: RisingVpSource;
}

/**
 * One step of an immediate-resolution cascade resolved on placement
 * (`progressiveFaceOff`, RISE-0MVM8CS9S004ADDS AC3).
 *
 * A contested slot resolves the moment a placement (or a shift) forms it:
 * the battle arithmetic, the winning side and the losing card's departure. An
 * **exact-strength tie** is a mutual destruction — `outcome: 'tie'`,
 * `tie: true`, `winner: null`, `loser: null`, `loserCardId: null`, **both**
 * tied cards listed in `removedCardIds` and **no** victory points to either
 * side (RISE-0MVRMI9F0007HXBW). No `vp-awarded` and no `both-card-vp` event is
 * recorded for it, so a drawn duel reads as a stalemate rather than as a win
 * (RISE-0MVRMID1B0098HAY). A **slot-0** step clears both cards and compacts
 * the timeline to the front — the shift itself is recorded separately as a
 * {@link RisingTimelineShiftEvent}; the own-stack `both-card-vp` detail is
 * **retired** (Q9/AC4), so no such event is ever recorded. Victory points are
 * recorded through the
 * existing {@link RisingVpAwardedEvent} with the `immediate-face-off` or
 * `slot-0-both-card` source, so the single-source `vp-awarded` shape stays
 * compatible.
 */
export interface RisingImmediateFaceOffEvent {
  readonly type: 'immediate-face-off';
  readonly turn: number;
  /** The slot that resolved (always `0` on a shift step). */
  readonly slotIndex: number;
  /** The player's spirit id in the battle. */
  readonly spiritId: string;
  /** The adversary id in the battle. */
  readonly adversaryId: string;
  /** The player's base strength (before the support bonus). */
  readonly spiritStrength: number;
  /** The adversary's base strength (before the support bonus). */
  readonly adversaryStrength: number;
  /** The player's support: helper ids, base strengths, per-member strengths and the bonus (parent AC5). */
  readonly playerSupport: SupportBonus;
  /** The adversary's support: helper ids, base strengths, per-member strengths and the bonus (parent AC5). */
  readonly adversarySupport: SupportBonus;
  /** The player's total strength (base + support). */
  readonly playerTotal: number;
  /** The adversary's total strength (base + support). */
  readonly adversaryTotal: number;
  /** The player stack's membership, bottom to top (from the resolution record). */
  readonly spiritMembers: readonly ResolvedStackMember[];
  /** The adversary stack's membership, bottom to top (from the resolution record). */
  readonly adversaryMembers: readonly ResolvedStackMember[];
  /** The player stack's summed base strength (`Σ spiritMembers[].strength`). */
  readonly spiritBaseStrength: number;
  /** The adversary stack's summed base strength (`Σ adversaryMembers[].strength`). */
  readonly adversaryBaseStrength: number;
  /** Whether the battle was a tie — both stacks left and nobody scored. */
  readonly tie: boolean;
  /**
   * The three-state result (RISE-0MVRMID1B0098HAY): the winning side, or
   * `'tie'` when both totals are exactly equal. This is the branch key — a
   * consumer reads the tie off `outcome` and never off a nullable `winner`.
   */
  readonly outcome: FaceOffOutcome;
  /** The winning side, or `null` on a tie (there is no winner to present). */
  readonly winner: 'player' | 'adversary' | null;
  /** Whether the player won the battle — derived: `outcome === 'player'`. */
  readonly playerWon: boolean;
  /** The losing side (the side whose card left the board), or `null` on a tie. */
  readonly loser: 'player' | 'adversary' | null;
  /**
   * Which side's card left the board — `null` on a tie, where **both** tied
   * cards are struck down and no side is left to name.
   */
  readonly loserRemoved: 'player' | 'adversary' | null;
  /** The losing **stack**'s representative member id, or `null` on a tie. */
  readonly loserCardId: string | null;
  /**
   * Every card id this step removed from the board — the losing stack on a
   * decided battle, **both** tied stacks on a tie. A drawn duel is therefore
   * recorded as two removals with no VP award (RISE-0MVRMID1B0098HAY AC1).
   */
  readonly removedCardIds: readonly string[];
  /**
   * The damage-based victory points this step awarded (RISE-0MWKP0U1U008KN6T
   * AC1/AC5): the winner's side scores the summed base strength of the opposing
   * cards the exchange actually removed. `0` on a tie, on a loss and on a
   * **mutual wipe** (the step destroyed the winning side's own contested stack
   * too, Q8).
   */
  readonly playerVp: number;
  /** The adversary's damage-based victory points for this step (see `playerVp`). */
  readonly adversaryVp: number;
  /**
   * The opposing cards whose base strengths produced this step's VP award
   * (RISE-0MWKP0U1U008KN6T AC5) — empty when the step scores nothing, so the
   * figure can always be re-derived from the record.
   */
  readonly vpBasisCardIds: readonly string[];
  /**
   * The slot's **symmetric damage exchange** (parent AC2/AC4): each side's
   * participating strength (damage dealt) and every member the opposing damage
   * touched, in absorption order, plus any discarded remainder. Optional so a
   * transcript written before the symmetric model still replays unchanged.
   */
  readonly exchange?: SlotDamageExchange;
  /**
   * **Retired** (Q9/AC4): the legacy slot-0 both-card own-stack award is gone,
   * so this is always `false` and no `both-card-vp` event is recorded.
   */
  readonly bothCardVp: boolean;
  /** Whether this step's resolution compacted the timeline to the front. */
  readonly shifted: boolean;
  /** The 0-based index of this step inside the cascade. */
  readonly cascadeStep: number;
  /** Which play triggered the cascade. */
  readonly direction: FaceOffDirection;
}

/**
 * One member an attrition step's damage touched, in absorption order
 * (RISE-0MVXY8JUX004RBAK).
 *
 * Copied verbatim from the rules layer's `AttritionAbsorption`, so the
 * transcript reports the member's id, owner, stack position, the strength it
 * fought at, the strength it keeps (`0` exactly when it left play) without
 * re-running the absorption loop.
 */
export interface RisingAttritionAbsorption {
  /** The absorbed member's spirit or adversary id. */
  readonly cardId: string;
  /** The side that owns the member — the side that paid the damage. */
  readonly side: 'player' | 'adversary';
  /** The member's position within its stack (`0` = bottom, ascending). */
  readonly stackIndex: number;
  /** The member's effective strength as the damage reached it. */
  readonly strengthBefore: number;
  /** The strength left after absorption (`0` when removed). */
  readonly strengthAfter: number;
  /** Whether the member was removed from play (`strengthAfter === 0`). */
  readonly removed: boolean;
}

/** The fields every attrition entry carries, whichever branch recorded it. */
export interface RisingAttritionRecord {
  readonly turn: number;
  /** The slot whose won face-off the damage followed. */
  readonly slotIndex: number;
  /** The 0-based index of the step inside an immediate-resolution cascade. */
  readonly cascadeStep: number;
  /** The side that **paid** the damage — the side that won the contest. */
  readonly side: 'player' | 'adversary';
  /** The damage absorbed: the losing stack's summed base strength. */
  readonly damage: number;
  /** Every member the damage touched, in absorption order (weakest first). */
  readonly absorbed: readonly RisingAttritionAbsorption[];
  /**
   * The members the **damage** removed from play (`strengthAfter === 0`), in
   * absorption order. The losing stack's departure is the resolution event's
   * own removal list, so it is not repeated here.
   */
  readonly removedCardIds: readonly string[];
}

/**
 * A **won** face-off's attrition damage, paid by a victor that survived at its
 * reduced strength (RISE-0MVXY8JUX004RBAK).
 *
 * Recorded only when the attrition ruleset is on and the slot was **won**: an
 * exact-strength tie has no winner to pay, so it records no attrition entry.
 * A victor the damage destroyed is recorded as a distinguishable
 * {@link RisingAttritionWipeEvent} instead, so a wipe can never be read as an
 * ordinary damaged win.
 */
export interface RisingAttritionEvent extends RisingAttritionRecord {
  readonly type: 'attrition';
}

/**
 * A **won** face-off whose victor the damage **wiped out** — a mutual
 * destruction (RISE-0MVXY8JUX004RBAK).
 *
 * The slot itself is tie-equivalent (both stacks leave, nobody scores), so this
 * entry is what distinguishes a wipe from an exact-strength tie: it names the
 * side that won the totals and was then destroyed by the damage it absorbed.
 */
export interface RisingAttritionWipeEvent extends RisingAttritionRecord {
  readonly type: 'attrition-wipe';
  /** Always `true` — a wipe is the branch key. */
  readonly wiped: true;
}

/**
 * A disposed card's standing in the battle it left.
 *
 * `winner` → the redeployed winner (its owner's draw deck); `loser` → the
 * losing card (its owner's discard pile); `tie` → a card of a **drawn duel**,
 * where both tied cards leave for their owners' discard piles and no side won
 * (RISE-0MVRMID1B0098HAY).
 */
export type RisingDisposalDisposition = 'winner' | 'loser' | 'tie';

/**
 * One resolved card's disposal out of a cascade step (`instantFaceOff`,
 * RISE-0MVPXOD4E009V20N).
 *
 * Under `instantFaceOff` **every** resolved card leaves the board: the losing
 * card is pushed to its owner's face-up discard pile and the winning card is
 * appended to the **bottom** of its owner's draw deck (so it can be drawn and
 * replayed later). One event is recorded per disposed card, carrying the
 * owner (`side`) and the zone it moved to, so the interaction/browser specs can
 * assert the presentation without re-deriving the rules. Under the shipped
 * mechanics the winner stays on the board and no disposal event is recorded.
 *
 * On a **tie** neither card won, so both disposals carry `disposition: 'tie'`
 * (both tied stacks go to their owners' discard piles — there is no winner to
 * redeploy).
 */
export interface RisingCardDisposalEvent {
  readonly type: 'card-disposal';
  readonly turn: number;
  /** The 0-based index of this step inside the cascade. */
  readonly cascadeStep: number;
  /** The slot the card left. */
  readonly slotIndex: number;
  /** The disposed card's id. */
  readonly cardId: string;
  /** The side that owns the card (its owner's zone received it). */
  readonly side: 'player' | 'adversary';
  /** Whether the card won, lost or tied the face-off it left on. */
  readonly disposition: RisingDisposalDisposition;
  /** `deck` — the bottom of the owner's draw deck (drawn last); `discard` —
   * the owner's face-up discard pile. */
  readonly destination: 'deck' | 'discard';
}

/**
 * The slot-0 both-card victory-point award of one cascade step
 * (`progressiveFaceOff`, RISE-0MVM8CS9S004ADDS AC3).
 *
 * **Retired** (Q9/AC4, RISE-0MWKP0U1U008KN6T): the winner's own-stack award no
 * longer exists, so this event is never recorded. The type and the recorder are
 * retained so a transcript written while the award existed still parses.
 */
export interface RisingBothCardVpEvent {
  readonly type: 'both-card-vp';
  readonly turn: number;
  /** The slot that resolved (always `0` under the both-card rule). */
  readonly slotIndex: number;
  /** The winning side (the side whose **own** card also scored). */
  readonly side: 'player' | 'adversary';
  /** The winner's own card id (scored for itself). */
  readonly winnerCardId: string;
  /** The losing card id (scored for the winner by the loser-strength rule). */
  readonly loserCardId: string;
  /** Victory points the winner gained for its own card alone. */
  readonly ownStrengthVp: number;
  /** The player's running victory-point total after this step. */
  readonly playerVpTotal: number;
  /** The adversary's running victory-point total after this step. */
  readonly adversaryVpTotal: number;
  /** The 0-based index of this step inside the cascade. */
  readonly cascadeStep: number;
}

/**
 * A `progressiveFaceOff` conveyor shift: the timeline compacted to the front
 * (RISE-0MVM8CS9S004ADDS AC3).
 *
 * After a slot-0 both-card resolution both cards leave the board and every
 * remaining card moves towards the present by the whole leading gap — the
 * lowest occupied slot becomes slot 0, so the rightmost slot empties
 * (RISE-0MW0VSK2Z0082YMF). `clearedCardIds` names every card the resolving step removed — the
 * two slot-0 stacks and, with the support-sweep ruleset on, the losing side's
 * contributing adjacent-slot supporters, which left **before** the shift
 * (RISE-0MW3FPMTK004KAT5); the shift itself vacates the rightmost slot.
 */
export interface RisingTimelineShiftEvent {
  readonly type: 'timeline-shift';
  readonly turn: number;
  /** The 0-based index of the cascade step whose resolution shifted. */
  readonly cascadeStep: number;
  /** Every card the resolving step removed (the slot-0 stacks and any swept supporter stacks). */
  readonly clearedCardIds: readonly string[];
  /** The slot that emptied as a result of the shift (the pre-shift last slot). */
  readonly vacatedSlot: number;
  /** Whether the shift re-contested slot 0 and further steps follow. */
  readonly cascaded: boolean;
}

/**
 * The session ended: a side could make no legal action (immobility), or a side
 * completed the whole-timeline wall (timeline control,
 * `VITE_RISING_TIMELINE_VICTORY` on) — the two shipped ends
 * (RISE-0MW7V58ZP0058NMI).
 */
export interface RisingGameEndEvent {
  readonly type: 'game-end';
  readonly turn: number;
  /**
   * The match outcome: `won`/`lost`/`tie`/`in-progress`.
   *
   * A **level victory-point standing** at the end of the match is a player win
   * (the match rule, RISE-0MVPAGZP0003EKZU D2) — a different rule from a drawn
   * **duel**, which destroys both tied cards and scores nobody
   * (RISE-0MVRMID1B0098HAY). A timeline-control win with level VP totals is
   * graded decisively (`won`/`lost`), never as `tie`: the composed outcome
   * ({@link evaluateMatchOutcome}) decides the grade, and `tie` only survives
   * when the victory-point rule settled a level standing.
   */
  readonly outcome: RisingRaceOutcome;
  /** The player's final victory-point total. */
  readonly playerVp: number;
  /** The adversary's final victory-point total. */
  readonly adversaryVp: number;
  /**
   * The rule that settled the match, when it was not the victory-point race.
   *
   * Optional for backward compatibility (a transcript recorded before the
   * timeline-victory ruleset parses unchanged) and absent for a
   * `victory-points` decision, so a flag-off recording keeps the pre-feature
   * event shape. Present as `timeline-control` when a side held every slot of
   * the timeline.
   */
  readonly decidedBy?: MatchDecisionReason;
}

/** Every event The Rising records. */
export type TheRisingTranscriptEvent =
  | RisingDrawEvent
  | RisingPlacementAttemptedEvent
  | RisingMomentPlayedEvent
  | RisingMomentSweptEvent
  | RisingFaceOffEvent
  | RisingDiscardEvent
  | RisingRetireEvent
  | RisingAdversaryPlayedEvent
  | RisingVpAwardedEvent
  | RisingImmediateFaceOffEvent
  | RisingAttritionEvent
  | RisingAttritionWipeEvent
  | RisingCardDisposalEvent
  | RisingBothCardVpEvent
  | RisingTimelineShiftEvent
  | RisingGameEndEvent;

/** The final result recorded when the transcript is finalized. */
export interface RisingTranscriptResult {
  /** The match outcome (`won`/`lost`/`tie`, or `in-progress`). */
  readonly outcome: RisingRaceOutcome;
  readonly turn: number;
  /** Player cards on the shared board at the end. */
  readonly spiritsPlaced: number;
  /** The player's final victory-point total. */
  readonly playerVp: number;
  /** The adversary's final victory-point total. */
  readonly adversaryVp: number;
  /** Adversary cards on the shared board at the end. */
  readonly adversariesPlayed: number;
  /**
   * The rule that settled the match, when it was not the victory-point race.
   *
   * Optional and only written for a `timeline-control` decision (see
   * {@link RisingGameEndEvent.decidedBy}), so a flag-off result keeps the
   * pre-feature shape and an older result parses unchanged.
   */
  readonly decidedBy?: MatchDecisionReason;
}

/** The Rising's concrete transcript shape. */
export interface TheRisingTranscript
  extends BaseTranscript<RisingTranscriptSnapshot, TheRisingTranscriptEvent, RisingTranscriptResult> {}

/** Snapshot the serialisable fields of a state for the transcript's initial board. */
export function snapshotRisingState(state: RisingState): RisingTranscriptSnapshot {
  return {
    seed: state.seed,
    // Copy each side's stack so the snapshot cannot alias the live board's
    // per-side arrays (RISE-0MVSRU8Y3001CZGD).
    board: state.board.map((slot) => ({
      player: [...slot.player],
      adversary: [...slot.adversary],
    })),
    playerHand: [...state.hand],
    drawDeck: [...state.drawDeck],
    adversaryHand: [...state.adversaryHand],
    adversaryDeck: [...state.adversaryDeck],
    playerVp: state.playerVp,
    adversaryVp: state.adversaryVp,
  };
}

/**
 * Records a The Rising session's events.
 *
 * The recorder owns a mutable transcript object (the base class's protected
 * field) and exposes typed `record*` helpers. Attach a {@link TranscriptStore}
 * with {@link attachAutoSave} to persist the transcript on every key event — a
 * discard, a retire and the finalized game end.
 *
 * The game end is resolved through the composed match rule
 * ({@link evaluateMatchOutcome}): {@link recordGameEnd} and
 * {@link buildResult} derive the match `outcome` and its `decidedBy` reason
 * from the finalized state's board, victory-point totals and terminal flag, so
 * the transcript can never disagree with the live state or the other consumer
 * surfaces.
 */
export class TheRisingTranscriptRecorder extends TranscriptRecorderBase<TheRisingTranscript> {
  /** Event types that trigger an auto-save (the significant milestones). */
  private static readonly AUTO_SAVE_EVENT_TYPES: ReadonlySet<TheRisingTranscriptEvent['type']> =
    new Set<TheRisingTranscriptEvent['type']>(['discard', 'retire']);

  private store: TranscriptStore | null = null;
  private storeGameType: string = THERISING_GAME_TYPE;
  private autoSaveEnabled = true;

  constructor(initialState: RisingState) {
    super({
      version: THERISING_TRANSCRIPT_VERSION,
      gameType: THERISING_GAME_TYPE,
      startedAt: new Date().toISOString(),
      endedAt: '',
      initialState: snapshotRisingState(initialState),
      events: [],
      results: null,
    });
  }

  /**
   * Attach a {@link TranscriptStore} so the transcript is auto-saved on every
   * recorded key event (via {@link autoSaveTranscript}).
   *
   * Passing `null` detaches auto-save.
   */
  attachAutoSave(store: TranscriptStore | null, gameType: string = THERISING_GAME_TYPE): void {
    this.store = store;
    this.storeGameType = gameType;
  }

  /** Enable or disable auto-save without detaching the store. */
  setAutoSaveEnabled(enabled: boolean): void {
    this.autoSaveEnabled = enabled;
  }

  /** Append a raw event, auto-saving when it is a key milestone. */
  recordEvent(event: TheRisingTranscriptEvent): TheRisingTranscriptEvent {
    this.transcript.events.push(event);
    if (TheRisingTranscriptRecorder.AUTO_SAVE_EVENT_TYPES.has(event.type)) {
      this.persistIfEnabled();
    }
    return event;
  }

  /** Record that a card was drawn from the draw deck (free in the confirmed loop). */
  recordDraw(
    turn: number,
    spiritId: string,
    spiritName: string,
    memoryCost: number,
    memoryRemaining: number,
  ): RisingDrawEvent {
    return this.recordEvent({
      type: 'draw',
      turn,
      spiritId,
      spiritName,
      memoryCost,
      memoryRemaining,
    }) as RisingDrawEvent;
  }

  /**
   * Record a timeline face-off and its outcome.
   *
   * The face-off fields, including each side's stack membership and summed
   * base strength, are copied verbatim from the resolution record — the
   * transcript never re-derives a total (RISE-0MVSRUG2000570ON AC2).
   *
   * Accepts a persisted {@link FaceOffRecord} as well as the transcript's own
   * event fields. The record is **three-state** (RISE-0MVRMID1B0098HAY):
   * `outcome` is the branch key, and a tie (`outcome: 'tie'`) names **no**
   * winner or loser because both tied cards left the board and neither side
   * scored. `winner`, `loser`, `loserRemoved` and the legacy `playerWon`
   * convenience flag are derived from the outcome here, so a caller can never
   * record a draw as a player win. A caller written against the older
   * two-state shape (`playerWon` + `loserRemoved`) is still accepted, and its
   * outcome is re-derived from those two fields.
   */
  recordFaceOff(turn: number, faceOff: RisingFaceOffInput): RisingFaceOffEvent {
    const { outcome: requested, playerWon, ...rest } = faceOff;
    const outcome: FaceOffOutcome = requested
      ?? (rest.loserRemoved === null ? 'tie' : playerWon === true ? 'player' : 'adversary');
    const isTie = outcome === 'tie';
    const loser: 'player' | 'adversary' | null = isTie
      ? null
      : outcome === 'player' ? 'adversary' : 'player';
    return this.recordEvent({
      type: 'face-off',
      turn,
      ...rest,
      outcome,
      winner: isTie ? null : outcome,
      loser,
      playerWon: outcome === 'player',
      loserRemoved: loser,
    }) as RisingFaceOffEvent;
  }

  /**
   * Record a placement attempt (legal or illegal).
   *
   * One event per **play**, never one per card: `details.cards` lists every
   * card of the play (a single-card play is a one-member list), and on a legal
   * play `details.stackDepth` / `details.stackTotal` record the resulting
   * stack's depth and summed base strength so balance analysis can measure
   * both stacking and combined play from the transcript alone
   * (RISE-0MVSRUG2000570ON AC1/AC3).
   */
  recordPlacementAttempted(
    turn: number,
    spiritId: string,
    slotIndex: number,
    legal: boolean,
    reason?: string,
    details?: {
      readonly side: 'player' | 'adversary';
      readonly cards: readonly string[];
      readonly stackDepth?: number;
      readonly stackTotal?: number;
    },
  ): RisingPlacementAttemptedEvent {
    const event: RisingPlacementAttemptedEvent = {
      type: 'placement-attempted',
      turn,
      spiritId,
      slotIndex,
      legal,
      ...(reason ? { reason } : {}),
      ...(details
        ? {
            side: details.side,
            cards: [...details.cards],
            ...(details.stackDepth === undefined
              ? {}
              : { stackDepth: details.stackDepth }),
            ...(details.stackTotal === undefined
              ? {}
              : { stackTotal: details.stackTotal }),
          }
        : {}),
    };
    return this.recordEvent(event) as RisingPlacementAttemptedEvent;
  }

  /** Record a moment played onto a board slot (RISE-0MWR1A414003RSF3). */
  recordMomentPlayed(
    turn: number,
    side: 'player' | 'adversary',
    momentId: string,
    momentTitle: string,
    slotIndex: number,
    signedValue: number,
  ): RisingMomentPlayedEvent {
    return this.recordEvent({
      type: 'moment-played',
      turn,
      side,
      momentId,
      momentTitle,
      slotIndex,
      signedValue,
    }) as RisingMomentPlayedEvent;
  }

  /**
   * Record a slot-bound moment swept to its owner's discard pile
   * (RISE-0MX0J5U5Y001ZI8G).
   */
  recordMomentSwept(
    turn: number,
    side: 'player' | 'adversary',
    momentId: string,
    momentTitle: string,
    slotIndex: number,
  ): RisingMomentSweptEvent {
    return this.recordEvent({
      type: 'moment-swept',
      turn,
      side,
      momentId,
      momentTitle,
      slotIndex,
    }) as RisingMomentSweptEvent;
  }

  /** Record a discard of one hand card to its side's face-up discard pile. */
  recordDiscard(
    turn: number,
    side: 'player' | 'adversary',
    cardId: string,
  ): RisingDiscardEvent {
    return this.recordEvent({
      type: 'discard',
      turn,
      side,
      cardId,
    }) as RisingDiscardEvent;
  }

  /**
   * Record the retirement of one timeline card to its side's face-up discard
   * pile (RISE-0MWKLL1DN003563D, parent AC5).
   *
   * One record per retired card, carrying the slot it left: the distinct
   * record keeps the transcript honest about where the card came from, while
   * the auto-save set treats it exactly like a `discard`.
   */
  recordRetire(
    turn: number,
    side: 'player' | 'adversary',
    cardId: string,
    slotIndex: number,
  ): RisingRetireEvent {
    return this.recordEvent({
      type: 'retire',
      turn,
      side,
      cardId,
      slotIndex,
    }) as RisingRetireEvent;
  }

  /** Record that the adversary played its next card to a shared-board slot. */
  recordAdversaryPlayed(
    turn: number,
    adversaryId: string,
    adversaryName: string,
    strength: number,
    adversaryVpGained: number,
    adversaryVpTotal: number,
    adversaryTimelineSize: number,
  ): RisingAdversaryPlayedEvent {
    return this.recordEvent({
      type: 'adversary-played',
      turn,
      adversaryId,
      adversaryName,
      strength,
      adversaryVpGained,
      adversaryVpTotal,
      adversaryTimelineSize,
    }) as RisingAdversaryPlayedEvent;
  }

  /** Record a victory-point award to one side of the race. */
  recordVpAwarded(
    turn: number,
    side: 'player' | 'adversary',
    amount: number,
    playerVpTotal: number,
    adversaryVpTotal: number,
    source: RisingVpSource,
  ): RisingVpAwardedEvent {
    return this.recordEvent({
      type: 'vp-awarded',
      turn,
      side,
      amount,
      playerVpTotal,
      adversaryVpTotal,
      source,
    }) as RisingVpAwardedEvent;
  }

  /** Record the session's end. */
  recordGameEnd(state: RisingState): RisingGameEndEvent {
    const outcome = evaluateMatchOutcome(state);
    return this.recordEvent({
      type: 'game-end',
      turn: state.turn,
      outcome: this.matchOutcome(state),
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      ...(state.gameOver && outcome.decidedBy === 'timeline-control'
        ? { decidedBy: outcome.decidedBy }
        : {}),
    }) as RisingGameEndEvent;
  }

  // ── progressiveFaceOff immediate-resolution vocabulary (AC3) ─────
  //
  // The conveyor-belt cadence records three things per resolved step: the
  // immediate face-off itself, the slot-0 both-card VP detail, and the
  // timeline shift. Victory points keep flowing through the existing
  // single-source `vp-awarded` event (whose `source` union gained
  // `immediate-face-off` / `slot-0-both-card`), so no consumer of the old
  // shape has to change.

  /** Record one immediate face-off step of a cascade. */
  recordImmediateFaceOff(
    turn: number,
    step: ImmediateFaceOffStep,
    cascadeStep: number,
    direction: FaceOffDirection,
  ): RisingImmediateFaceOffEvent {
    const isTie = step.outcome === 'tie';
    return this.recordEvent({
      type: 'immediate-face-off',
      turn,
      slotIndex: step.slotIndex,
      spiritId: step.playerId,
      adversaryId: step.adversaryId,
      spiritStrength: step.playerStrength,
      adversaryStrength: step.adversaryStrength,
      playerSupport: step.playerSupport,
      adversarySupport: step.adversarySupport,
      playerTotal: step.playerTotal,
      adversaryTotal: step.adversaryTotal,
      spiritMembers: step.playerMembers,
      adversaryMembers: step.adversaryMembers,
      spiritBaseStrength: step.playerBaseStrength,
      adversaryBaseStrength: step.adversaryBaseStrength,
      tie: step.tie,
      // `outcome` is the branch key (RISE-0MVRMID1B0098HAY): a tied step has
      // no winner and no losing side, so the event records both as `null`
      // instead of picking a side out of a nullable `winner`.
      outcome: step.outcome,
      winner: isTie ? null : step.outcome,
      playerWon: step.outcome === 'player',
      loser: isTie ? null : step.outcome === 'player' ? 'adversary' : 'player',
      loserRemoved: isTie ? null : step.outcome === 'player' ? 'adversary' : 'player',
      loserCardId: step.loserCardId,
      removedCardIds: [...step.removedCardIds],
      playerVp: step.playerVp,
      adversaryVp: step.adversaryVp,
      vpBasisCardIds: [...(step.vpBasisCardIds ?? [])],
      // The symmetric exchange rides on the entry itself (parent AC4): each
      // side's dealt damage and every absorption, in absorption order, so a
      // replayer reads one record instead of the retired winner-only attrition
      // detail. Never re-derived here — copied verbatim from the step.
      exchange: step.exchange,
      bothCardVp: step.bothCardVp,
      shifted: step.shifted,
      cascadeStep,
      direction,
    }) as RisingImmediateFaceOffEvent;
  }

  /**
   * Record one attrition aftermath of a cascade step (RISE-0MVXY8JUX004RBAK).
   *
   * **Retired from new transcripts.** The symmetric damage exchange is recorded
   * on the `immediate-face-off` entry's `exchange` field
   * ({@link RisingImmediateFaceOffEvent.exchange}), which describes **both**
   * sides' dealt damage, absorptions and removals; no winner-only attrition
   * entry is emitted any more. This method is retained so a consumer replaying
   * an older transcript (and any external caller) still gets a coherent entry.
   *
   * A **won** face-off under the symmetric damage exchange costs the winner the
   * damage the losing side dealt: this records who paid, how much, and every
   * member the damage touched (its strength before and after, and whether it
   * left play). A victor whose contested stack the damage destroyed entirely is
   * recorded as the distinguishable `attrition-wipe` entry.
   *
   * Returns `null` — recording nothing — when the slot tied, or the winner
   * absorbed no damage at all.
   *
   * The figures come straight from the rules resolution (`step.exchange`), so
   * the transcript never re-derives the damage and the same seed always records
   * the same absorption order.
   */
  recordAttrition(
    turn: number,
    step: ImmediateFaceOffStep,
    cascadeStep: number,
  ): RisingAttritionEvent | RisingAttritionWipeEvent | null {
    const side = step.winner;
    if (side === null) return null;
    const half = step.exchange[side];
    if (half.absorbed.length === 0) return null;
    const members = side === 'player' ? step.playerMembers : step.adversaryMembers;
    const wiped = members.length > 0 && members.every((member) =>
      half.absorbed.some(
        (entry) =>
          entry.removed
          && entry.slotIndex === step.slotIndex
          && entry.cardId === member.cardId
          && entry.stackIndex === member.stackIndex,
      ),
    );
    const record: RisingAttritionRecord = {
      turn,
      slotIndex: step.slotIndex,
      cascadeStep,
      side,
      damage: half.absorbed.reduce(
        (total, entry) => total + (entry.strengthBefore - entry.strengthAfter),
        half.discarded,
      ),
      absorbed: half.absorbed.map((entry) => ({
        cardId: entry.cardId,
        side: entry.side,
        stackIndex: entry.stackIndex,
        strengthBefore: entry.strengthBefore,
        strengthAfter: entry.strengthAfter,
        removed: entry.removed,
      })),
      removedCardIds: half.absorbed
        .filter((entry) => entry.removed)
        .map((entry) => entry.cardId),
    };
    return wiped
      ? (this.recordEvent({ type: 'attrition-wipe', ...record, wiped: true }) as RisingAttritionWipeEvent)
      : (this.recordEvent({ type: 'attrition', ...record }) as RisingAttritionEvent);
  }

  /**
   * Record one resolved card's disposal out of a cascade step
   * (`instantFaceOff`, RISE-0MVPXOD4E009V20N).
   *
   * The destination comes straight from the rules step record
   * ({@link ImmediateFaceOffStep.disposals}) — the transcript never re-derives
   * which zone a card went to, so the presentation and the state fold cannot
   * disagree.
   */
  recordCardDisposal(
    turn: number,
    step: ImmediateFaceOffStep,
    disposal: CardDisposal,
    disposition: RisingDisposalDisposition,
    cascadeStep: number,
  ): RisingCardDisposalEvent {
    return this.recordEvent({
      type: 'card-disposal',
      turn,
      cascadeStep,
      slotIndex: step.slotIndex,
      cardId: disposal.cardId,
      side: disposal.side,
      disposition,
      destination: disposal.destination,
    }) as RisingCardDisposalEvent;
  }

  /**
   * Record the slot-0 both-card VP detail of one cascade step.
   *
   * **Retired** (Q9/AC4, RISE-0MWKP0U1U008KN6T): the own-stack both-card award
   * no longer exists, so `step.bothCardVp` is always `false` and this recorder
   * always returns `null`. Kept so an older record with the flag still yields a
   * coherent entry rather than a shape error.
   */
  recordBothCardVp(
    turn: number,
    step: ImmediateFaceOffStep,
    cascadeStep: number,
    playerVpTotal: number,
    adversaryVpTotal: number,
  ): RisingBothCardVpEvent | null {
    // The both-card award belongs to a **won** slot-0 battle: a tie has no
    // winner, so nothing scored and no award is recorded
    // (RISE-0MVRMI9F0007HXBW, RISE-0MVRMID1B0098HAY). `outcome` is the branch
    // key — a tied step is never read as a player win.
    if (!step.bothCardVp || step.outcome === 'tie' || step.loserCardId === null) {
      return null;
    }
    const winner = step.outcome;
    return this.recordEvent({
      type: 'both-card-vp',
      turn,
      slotIndex: step.slotIndex,
      side: winner,
      winnerCardId: winner === 'player' ? step.playerId : step.adversaryId,
      loserCardId: step.loserCardId,
      ownStrengthVp: step.ownStrengthVp,
      playerVpTotal,
      adversaryVpTotal,
      cascadeStep,
    }) as RisingBothCardVpEvent;
  }

  /** Record a slot-0 conveyor shift after a both-card resolution. */
  recordTimelineShift(
    turn: number,
    clearedCardIds: readonly string[],
    cascadeStep: number,
    cascaded: boolean,
  ): RisingTimelineShiftEvent {
    return this.recordEvent({
      type: 'timeline-shift',
      turn,
      cascadeStep,
      clearedCardIds: [...clearedCardIds],
      vacatedSlot: BOARD_SLOT_COUNT - 1,
      cascaded,
    }) as RisingTimelineShiftEvent;
  }

  /**
   * Record a whole immediate-resolution cascade, step by step (AC3/AC5).
   *
   * Emits, in resolution order, one `immediate-face-off`, a single-source
   * `vp-awarded` for every step that scored (source `immediate-face-off`, or
   * `slot-0-both-card` on a shift step), the `both-card-vp` detail on a scored
   * shift step and the `timeline-shift` itself. A **drawn duel** scored
   * nothing, so it records its battle (both cards removed, zero VP) and no
   * award (RISE-0MVRMID1B0098HAY). Under `instantFaceOff` each step
   * additionally emits one `card-disposal` per resolved card (right after its
   * `immediate-face-off`), naming the owner and destination zone; the shipped
   * mechanics record none. The running totals are accumulated
   * from `startingPlayerVp`/`startingAdversaryVp` so the events can never
   * disagree with the state the controller settles.
   *
   * Presentation-independent: the controller calls this synchronously when a
   * cascade resolves, so reducing motion or skipping every animation still
   * leaves a complete transcript (AC5).
   */
  recordImmediateResolution(
    turn: number,
    resolution: ImmediateFaceOffResolution,
    options: {
      /** Which play triggered the cascade. */
      readonly direction: FaceOffDirection;
      /** The player's VP total before the cascade. */
      readonly startingPlayerVp: number;
      /** The adversary's VP total before the cascade. */
      readonly startingAdversaryVp: number;
    },
  ): void {
    let playerVpTotal = options.startingPlayerVp;
    let adversaryVpTotal = options.startingAdversaryVp;
    resolution.steps.forEach((step, cascadeStep) => {
      playerVpTotal += step.playerVp;
      adversaryVpTotal += step.adversaryVp;
      this.recordImmediateFaceOff(turn, step, cascadeStep, options.direction);
      // The symmetric damage exchange is carried **on the entry itself** (the
      // `immediate-face-off` event's `exchange` field), so no separate
      // winner-only attrition entry is recorded. The retired `recordAttrition`
      // recorder is retained only so a transcript written before the symmetric
      // model still replays.
      // `outcome` is the branch key throughout (RISE-0MVRMID1B0098HAY): a
      // **tied** step has no winner, so both cards are disposed of as ties and
      // no VP/both-card award is recorded for it.
      const isTie = step.outcome === 'tie';
      // Under `instantFaceOff` every resolved card leaves the board; record a
      // disposal per card, in the step's own (winner → deck, loser → discard)
      // order. The shipped mechanics record an empty list and add nothing.
      const winnerId = step.outcome === 'player' ? step.playerId : step.adversaryId;
      for (const disposal of step.disposals) {
        this.recordCardDisposal(
          turn,
          step,
          disposal,
          isTie ? 'tie' : disposal.cardId === winnerId ? 'winner' : 'loser',
          cascadeStep,
        );
      }
      // A drawn duel scores nothing, so no zero-amount award is recorded (the
      // `immediate-face-off` event above still records the battle, both
      // removed cards and the zero VP).
      const amount = step.outcome === 'player' ? step.playerVp : step.adversaryVp;
      if (amount > 0 && !isTie) {
        this.recordVpAwarded(
          turn,
          step.outcome,
          amount,
          playerVpTotal,
          adversaryVpTotal,
          step.bothCardVp ? 'slot-0-both-card' : 'immediate-face-off',
        );
      }
      this.recordBothCardVp(turn, step, cascadeStep, playerVpTotal, adversaryVpTotal);
      if (step.shifted) {
        this.recordTimelineShift(
          turn,
          step.removedCardIds,
          cascadeStep,
          resolution.steps.length > cascadeStep + 1,
        );
      }
    });
  }

  /**
   * Finalize the transcript: stamp the end time and record the result.
   *
   * Auto-saves one last time so the finalized transcript is persisted.
   */
  finalize(result: RisingTranscriptResult): TheRisingTranscript {
    this.transcript.endedAt = new Date().toISOString();
    this.transcript.results = result;
    this.persistIfEnabled();
    return this.getTranscript();
  }

  /** Build the finalized result record for a state via the match outcome. */
  buildResult(state: RisingState): RisingTranscriptResult {
    const occupied = (side: 'player' | 'adversary'): number =>
      Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).filter(
        (slot) => stackDepth(state.board, slot, side) > 0,
      ).length;
    const playerCards = occupied('player');
    const adversaryCards = occupied('adversary');
    const outcome = evaluateMatchOutcome(state);
    return {
      outcome: this.matchOutcome(state),
      turn: state.turn,
      spiritsPlaced: playerCards,
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      adversariesPlayed: adversaryCards,
      ...(state.gameOver && outcome.decidedBy === 'timeline-control'
        ? { decidedBy: outcome.decidedBy }
        : {}),
    };
  }

  /**
   * Resolve the state's match outcome.
   *
   * A match ends when a side can make no legal action, or when a single side
   * completes the whole-timeline wall (`state.gameOver`).
   * While it is still running the outcome is `in-progress`; once over, the
   * **composed match outcome** ({@link evaluateMatchOutcome}) decides the
   * grade, so the transcript can never disagree with the sting, the dialog
   * title or the `game-end` event. A `timeline-control` win is graded
   * decisively even when the VP totals are level (it is not a VP tie); a
   * `victory-points` decision keeps the canonical rule — most victory points
   * wins, and a **level victory-point standing** is a player win — so `tie`
   * survives only for a level VP standing. This is the match-level rule only:
   * a drawn **duel** is no one's win and scores nothing
   * (RISE-0MVRMID1B0098HAY).
   */
  private matchOutcome(state: RisingState): RisingRaceOutcome {
    if (!state.gameOver) {
      return 'in-progress';
    }
    const outcome = evaluateMatchOutcome(state);
    if (outcome.decidedBy === 'victory-points' && outcome.tie) {
      return 'tie';
    }
    return outcome.winner === 'player' ? 'won' : 'lost';
  }

  private persistIfEnabled(): void {
    if (!this.autoSaveEnabled || !this.store) return;
    autoSaveTranscript(this.store, this.storeGameType, this.getTranscript());
  }
}
