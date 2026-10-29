/**
 * 1916: The Rising — undo/redo commands for a turn.
 *
 * Under the draw-or-play round model the controller commits a player action as
 * a single undo step: a play is a {@link PlaceSpiritCommand} (hand →
 * shared-board slot plus the immediate face-off cascade it may trigger) and a
 * discard is a {@link DiscardSpiritCommand}. Both swap the whole state, so one
 * undo reverses the action — and every cascade fold it caused — exactly.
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

/**
 * A reversible placement command (the placement half of a turn).
 *
 * Swaps the whole {@link RisingState} before/after the placement (hand →
 * timeline + Insight). `execute()` also replays the place animation from the
 * captured source position, so both the original placement and a redo animate
 * identically.
 */
export class PlaceSpiritCommand implements Command {
  readonly description: string;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    private readonly after: RisingState,
    private readonly spiritId: string,
    private readonly source: { x: number; y: number } | undefined,
  ) {
    this.description = `Place ${spiritId} on the board`;
  }

  execute(): void {
    this.host.applyState(this.after);
    this.host.animatePlacement(this.spiritId, this.source);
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
