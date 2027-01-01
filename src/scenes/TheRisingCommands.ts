/**
 * 1916: The Rising — undo/redo commands for a turn.
 *
 * Under the draw-or-play round model the controller commits a player action as
 * a single undo step: a play is a {@link PlaceSpiritCommand} (hand →
 * shared-board slot plus the immediate face-off cascade it may trigger) and a
 * discard is a {@link DiscardSpiritCommand}. Both swap the whole state, so one
 * undo reverses the action — and every cascade fold it caused — exactly.
 *
 * A **play** may lay several hand cards together into one slot as the turn's
 * single action (RISE-0MVOHRK1Z008MEN2): {@link PlaceSpiritCommand} therefore
 * carries every card of the play, so a multi-card play is still one undo step
 * and replays every card's flight on redo. A one-card play is the one-element
 * case, which keeps the single-card path unchanged.
 *
 * A **discard** may carry the whole selected batch (RISE-0MW0VJGYW006N3LQ):
 * {@link DiscardSpiritCommand} carries every card id in discard (hand) order,
 * so a multi-card discard is still one undo step and a redo re-applies the
 * whole batch. A one-card discard is the one-element case of the same shape.
 *
 * A **retire** (RISE-0MWKLL1DN003563D, plan decision PD6) mirrors the discard
 * command's shape rather than forking a second action pipeline:
 * {@link RetireSpiritCommand} is a whole-state swap with a
 * {@link RetireSpiritCommand.foldSettle | foldSettle}, so one undo reverses the
 * retire **and** its settle — the board, the whole retired stack in the pile,
 * and the phase all come back together.
 *
 * An **end turn** pass (RISE-0MXN5P6F0006N1CQ) is the same whole-state swap:
 * {@link EndTurnCommand} carries the `end-turn` transition's before/after state
 * with a {@link EndTurnCommand.foldSettle | foldSettle} for the end check, so
 * one undo restores the previous turn number, phase and every card position —
 * and the pass never moves a card in the first place.
 *
 * This module is deliberately renderer-free: it depends only on the `Command`
 * contract and a minimal {@link RisingCommandHost}, so it can be unit-tested in
 * Node without a Phaser scene.
 *
 * @module src/scenes/TheRisingCommands
 */

import type { Command } from '@core-engine';
import type { RisingState } from '../TheRisingState';
/** The controller surface the turn commands drive. */
export interface RisingCommandHost {
  /** Apply a full state change (rebuilds the board and repaints). */
  applyState(state: RisingState): void;
  /**
   * Animate a just-placed spirit from its captured source position.
   *
   * @param onLanding the landing hook threaded to `placeOnBoard`'s
   *        `onComplete`; the player's contested commit opens its face-off hold
   *        from it, exactly as the adversary's flight does.
   * @returns whether a flight was started; `false` when the played card's
   *          sprite is unavailable, so the caller degrades to the settled
   *          repaint instead of waiting on a flight that never happens.
   */
  animatePlacement(
    spiritId: string,
    source: { x: number; y: number } | undefined,
    onLanding?: () => void,
  ): boolean;
  /**
   * Fly a just-played moment from its captured hand source onto its target
   * figure through the animator's one named moment-flight entry point
   * (RISE-0MY6NIPGX0072ZSP).
   *
   * @returns whether a flight was started; `false` when the moment's board
   *          sprite is unavailable, so the caller degrades to the settled
   *          repaint instead of waiting on a flight that never happens.
   */
  animateMomentPlacement(
    momentId: string,
    source: { x: number; y: number } | undefined,
  ): boolean;
}

/** One card of a play and the hand position it flew from. */
export interface PlayPlacementFlight {
  /** The card's stable id. */
  readonly spiritId: string;
  /**
   * The card's resting hand position, captured before the play, so the commit
   * flight and a redo replay start from the same spot. Present on both the
   * uncontested and contested paths: the contested flight is presented before
   * the settled repaint, which is what keeps the card from teleporting.
   */
  readonly source?: { x: number; y: number } | undefined;
}

/**
 * A reversible placement command (the placement half of a turn).
 *
 * Swaps the whole {@link RisingState} before/after the play (hand → board
 * slot(s)) and replays the place animation from each captured source position,
 * so both the original placement and a redo animate identically. The play is
 * **one** command however many cards it lays: one undo restores the previous
 * stack and the whole hand, including every card of a batch.
 *
 * A contested play is presented **interim paint → flight → hold → settled
 * repaint**: the controller paints the pre-resolution pairing (`played.state`)
 * and flies every card from its captured hand position on the commit tick, then
 * folds the settled `cascade.next` into this same step and applies it at the
 * flight's landing plus `RISING_CASCADE_HOLD` ({@link foldSettle}). The settled
 * apply suppresses this command's flight replay — the cards already flew — so
 * the settled repaint and the cascade beats never paint over a card still in the
 * air. A redo reapplies the folded settled state and replays the flight from the
 * captured sources. This is the player's half of the one shared placement beat,
 * on the same `placeOnBoard` pace and audio as the adversary's
 * (RISE-0MWMCVM1E005MS54).
 */
export class PlaceSpiritCommand implements Command {
  readonly description: string;

  /**
   * The state `execute()` applies.
   *
   * Starts as the interim placement (the contested pre-resolution pairing) and
   * is replaced by the settled state once the flight lands
   * ({@link foldSettle}).
   */
  private after: RisingState;

  /**
   * When true the next `execute()` applies the folded state but does **not**
   * replay the flights.
   *
   * The contested landing uses this: the cards already flew on the commit tick,
   * so repainting the settled board must not start a second flight from the
   * hand. Consumed by that one execution, so a later redo replays the flight.
   */
  private skipFlightsOnce = false;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    after: RisingState,
    private readonly placements: readonly PlayPlacementFlight[],
  ) {
    this.after = after;
    const ids = placements.map((placement) => placement.spiritId);
    this.description = `Place ${ids.join(' + ')} on the board`;
  }

  /**
   * Fold the post-flight settle into this undo step.
   *
   * Called once the contested flight has landed, the `RISING_CASCADE_HOLD` has
   * played and the settled `cascade.next` is about to be applied: `execute()`
   * (a redo) then reapplies the settled state, so redo leaves the game in the
   * state the player saw — never the interim pre-resolution pairing.
   */
  foldSettle(settled: RisingState): void {
    this.after = settled;
  }

  /**
   * Suppress this command's flight replay on its next `execute()`.
   *
   * The contested landing applies the settled state through this command as
   * the one undo step, but the cards already flew on the commit tick; without
   * this the settled repaint would start a second flight from the hand. The
   * suppression is one-shot, so a later redo replays the flight normally.
   */
  skipFlightReplayOnce(): void {
    this.skipFlightsOnce = true;
  }

  execute(): void {
    // Apply the state this command currently represents — the settled state on
    // a redo, or the interim pre-resolution pairing on the contested commit
    // (folded to the settled state at the landing) — then replay each card's
    // placement flight through the one entry point. The contested landing
    // suppresses that replay because the cards already flew on the commit tick,
    // preserving interim paint → flight → hold → settled repaint on both sides
    // (RISE-0MWMCVM1E005MS54).
    this.host.applyState(this.after);
    if (this.skipFlightsOnce) {
      this.skipFlightsOnce = false;
      return;
    }
    for (const placement of this.placements) {
      this.host.animatePlacement(placement.spiritId, placement.source);
    }
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}

/**
 * A reversible moment-play command (RISE-0MWR1A414003RSF3 AC4).
 *
 * Swaps the whole {@link RisingState} before/after a player moment play (a
 * moment hand card → a board figure, with its base-strength change and any
 * reduction-to-zero removal): `execute()` reapplies the play, `undo()` restores
 * the previous hand, board and phase exactly. The state swap repaints the
 * board and hand through {@link RisingCommandHost.applyState}, so the moment's
 * slot-card face and bonus icon appear and disappear with the command — one undoable step,
 * on the same footing as {@link PlaceSpiritCommand}.
 *
 * The command also carries the moment's **captured hand source**, so
 * `execute()` replays the named moment flight ({@link
 * RisingCommandHost.animateMomentPlacement}) after the repaint: the commit
 * tick and every redo animate identically, and a missing board sprite degrades
 * to the settled repaint (the flight is fire-and-forget).
 */
export class PlayMomentCommand implements Command {
  readonly description: string;

  private readonly momentId: string;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    private readonly after: RisingState,
    momentId: string,
    slotIndex: number,
    private readonly source: { x: number; y: number } | undefined = undefined,
  ) {
    this.momentId = momentId;
    this.description = `Play moment ${momentId} on slot ${slotIndex}`;
  }

  execute(): void {
    this.host.applyState(this.after);
    // Replay the named moment flight from the captured hand source — the one
    // entry point both sides' moment plays use, so a redo lands with the same
    // rhythm and sound as the original play.
    this.host.animateMomentPlacement(this.momentId, this.source);
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}

/**
 * A reversible discard command (RISE-0MVLJDY46000S9I7 AC4).
 *
 * Swaps the whole {@link RisingState} before/after a hand-card discard
 * (hand → the side's face-up discard pile): `execute()` reapplies the
 * discard, `undo()` restores the hand, the discard pile and the phase
 * exactly. The state swap repaints the board through
 * {@link RisingCommandHost.applyState}, so the pile/hand views rebuild from
 * the restored state — no bespoke pile surgery.
 *
 * The command carries the **whole ordered batch** of discarded card ids
 * (RISE-0MW0VJGYW006N3LQ): a multi-card discard is **one** command however
 * many cards it discards — one undo restores every card of the batch to the
 * hand and the pile order exactly, and a redo re-applies the whole batch.
 * A one-card batch is the one-element case, which keeps the single-card path
 * unchanged.
 *
 * The command is committed at the **commit point**, when the discard itself is
 * applied (so the hand and pile are already the post-discard ones while the
 * card flies). The player's settle (`end-turn`) is deliberately applied later,
 * when the flight lands (RISE-0MW3MGTLS004TFFE AC3), so {@link foldSettle}
 * folds the settled state into this same step: redo then reapplies the settled
 * state — the round is complete and the other side may act — exactly as a
 * one-step discard redo did before the animation existed.
 */
export class DiscardSpiritCommand implements Command {
  readonly description: string;

  /**
   * The state `execute()` applies.
   *
   * Starts as the applied discard state and is replaced by the settled state
   * once the presentation lands ({@link foldSettle}).
   */
  private after: RisingState;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    after: RisingState,
    spiritIds: readonly string[],
  ) {
    this.after = after;
    // Every card of the batch, in discard (hand) order — mirroring
    // {@link PlaceSpiritCommand}'s wording, so the undo surface never claims
    // a multi-card discard was one card.
    this.description = `Discard ${spiritIds.join(' + ')} from hand`;
  }

  /**
   * Fold the post-discard settle into this undo step.
   *
   * Called once the discard's flight has landed and the end-check has settled
   * the round: `execute()` (a redo) then reapplies the settled state, so redo
   * still leaves the game in the phase the player saw — never stranded in the
   * transient `discard` phase.
   */
  foldSettle(settled: RisingState): void {
    this.after = settled;
  }

  execute(): void {
    this.host.applyState(this.after);
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}

/**
 * A reversible end-turn (pass) command (RISE-0MXN5P6F0006N1CQ AC3).
 *
 * Swaps the whole {@link RisingState} before/after the turn-draw ruleset's
 * `end-turn` pass: `execute()` reapplies the pass (the phase back to `idle`
 * and the completed-round `turn` count) and `undo()` restores the previous
 * turn number, phase and every card position exactly. The pass never draws and
 * never mutates the hand, the deck, the piles or the board — the whole-state
 * swap carries them unchanged — and it repaints through
 * {@link RisingCommandHost.applyState}, so the hand and pile views rebuild from
 * the restored state.
 *
 * As with the discard and retire, the settle is folded into this same undo
 * step through {@link foldSettle}: the controller runs the shared progressive
 * end check and folds its settled state in, so one redo reapplies the state the
 * player saw — never the transient pre-check state.
 */
export class EndTurnCommand implements Command {
  readonly description: string;

  /**
   * The state `execute()` applies.
   *
   * Starts as the `end-turn` pass result and is replaced by the settled state
   * once the end check has run ({@link foldSettle}).
   */
  private after: RisingState;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    after: RisingState,
  ) {
    this.after = after;
    this.description = `End turn (round ${after.turn})`;
  }

  /**
   * Fold the post-pass end-check settle into this undo step.
   *
   * Called once the shared progressive end check has settled the round (a
   * final-chance grant/clear or a settled match): `execute()` (a redo) then
   * reapplies the settled state, so redo leaves the game exactly as the player
   * saw it.
   */
  foldSettle(settled: RisingState): void {
    this.after = settled;
  }

  execute(): void {
    this.host.applyState(this.after);
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}

/**
 * A reversible inside-hand reorder command (RISE-0MWCQ9MFQ00532WH AC2).
 *
 * Swaps the whole {@link RisingState} before/after a hand reorder produced by
 * {@link ../TheRisingState.reorderHand}: `execute()` applies the new order and
 * `undo()` restores the previous one, so one undo reverses the move and one
 * redo reapplies it. The swap repaints through
 * {@link RisingCommandHost.applyState}, so the hand view rebuilds from the
 * model's `hand` — the same array `refreshAll` and the save layer read — and
 * the new order survives the next repaint, autosave and reload.
 *
 * The command deliberately performs **no** animation: the drag interaction
 * owns the animated row re-layout (through the engine reorder API) and commits
 * this command for the model/history half, so animating here would double the
 * motion.
 *
 * **No transcript event.** Hand order is not part of the `TheRisingTranscript` /
 * `TheRisingEventLog` vocabulary, so there is no event to emit; the move is
 * recorded consistently wherever hand order already lives — the persisted
 * {@link RisingState.hand} snapshot — and the undo history holds it as its own
 * step.
 */
/**
 * A reversible retire command (RISE-0MWKLL1DN003563D AC4; plan decision PD6).
 *
 * Mirrors {@link DiscardSpiritCommand} rather than forking a second action
 * pipeline: it swaps the whole {@link RisingState} before/after a timeline
 * retire (a whole own stack → that side's face-up discard pile), so one undo
 * restores the board, the retired stack in the pile and the phase exactly, and
 * one redo re-applies the retire. The swap repaints through
 * {@link RisingCommandHost.applyState}, so the board and pile views rebuild
 * from the restored state.
 *
 * The command carries every retired card id in **stack order** (bottom to top),
 * so its description names the whole stack — a retire is never described as a
 * single-card move when the whole stack left the slot.
 *
 * As with the discard, the player's settle (`end-turn`) is applied when the
 * retire's presentation lands, so {@link foldSettle} folds the settled state
 * into this same undo step: redo then reapplies the settled state — the round
 * is complete and the other side may act — never stranding the game in the
 * transient `discard` phase.
 */
export class RetireSpiritCommand implements Command {
  readonly description: string;

  /**
   * The state `execute()` applies.
   *
   * Starts as the applied retire state and is replaced by the settled state
   * once the presentation lands ({@link foldSettle}).
   */
  private after: RisingState;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    after: RisingState,
    cardIds: readonly string[],
    slotIndex: number,
  ) {
    this.after = after;
    this.description = `Retire ${cardIds.join(' + ')} from timeline slot ${slotIndex}`;
  }

  /**
   * Fold the post-retire settle into this undo step.
   *
   * Called once the retire has landed and the end-check has settled the round:
   * `execute()` (a redo) then reapplies the settled state, so redo leaves the
   * game in the phase the player saw — never in the transient `discard` phase.
   */
  foldSettle(settled: RisingState): void {
    this.after = settled;
  }

  execute(): void {
    this.host.applyState(this.after);
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}

export class ReorderHandCommand implements Command {
  readonly description: string;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    private readonly after: RisingState,
    movedCardId: string,
  ) {
    this.description = `Move ${movedCardId} within hand`;
  }

  execute(): void {
    this.host.applyState(this.after);
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}

/**
 * A reversible timeline-stack reposition command (RISE-0MWKKHOJD006J5JW).
 *
 * Swaps the whole {@link RisingState} before/after a `move-timeline-card`
 * action: `execute()` (the original move and a redo) applies the moved board,
 * `undo()` restores the source slot and the consumed action exactly. The state
 * swap repaints the board through {@link RisingCommandHost.applyState}, so the
 * whole stack — every member, in its original order — reappears where it stood;
 * no bespoke per-card surgery is needed.
 *
 * The move is one action and therefore **one** undo step, like a play or a
 * discard.
 */
export class MoveTimelineStackCommand implements Command {
  readonly description: string;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    private readonly after: RisingState,
    sourceSlot: number,
    targetSlot: number,
  ) {
    this.description = `Move timeline stack from slot ${sourceSlot} to slot ${targetSlot}`;
  }

  execute(): void {
    this.host.applyState(this.after);
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}
