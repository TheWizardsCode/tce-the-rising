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
  /** Animate a just-placed spirit from its captured source position. */
  animatePlacement(spiritId: string, source: { x: number; y: number } | undefined): void;
}

/** One card of a play and the hand position it flew from. */
export interface PlayPlacementFlight {
  /** The card's stable id. */
  readonly spiritId: string;
  /**
   * The card's resting hand position, captured before the play, so undo/redo
   * replays the flight from the same spot. Absent when the cascade owns the
   * motion (the placed card may itself be removed or shifted).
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
 */
export class PlaceSpiritCommand implements Command {
  readonly description: string;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    private readonly after: RisingState,
    private readonly placements: readonly PlayPlacementFlight[],
  ) {
    const ids = placements.map((placement) => placement.spiritId);
    this.description = `Place ${ids.join(' + ')} on the board`;
  }

  execute(): void {
    this.host.applyState(this.after);
    for (const placement of this.placements) {
      this.host.animatePlacement(placement.spiritId, placement.source);
    }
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
 */
export class DiscardSpiritCommand implements Command {
  readonly description: string;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    private readonly after: RisingState,
    spiritId: string,
  ) {
    this.description = `Discard ${spiritId} from hand`;
  }

  execute(): void {
    this.host.applyState(this.after);
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}
