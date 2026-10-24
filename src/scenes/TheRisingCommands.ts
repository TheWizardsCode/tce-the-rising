/**
 * 1916: The Rising — undo/redo commands for a turn.
 *
 * Under the draw-or-play round model the controller commits a player play as a
 * single undo step:
 *
 *   - a plain play is a {@link PlaceSpiritCommand} — the play itself
 *     (hand → shared-board slot) which also replays the place animation;
 *   - a play that **fills the board** is a {@link CompoundCommand} of the
 *     placement and a {@link ResolveBoardCommand}, so one undo reverses the
 *     placement **and** the whole compound board resolution (all five
 *     face-offs, the victory-point deltas and the death-date clock/sweep)
 *     exactly.
 *
 * The clock is advanced by the confirmed end-of-board resolution;
 * {@link AdvanceClockCommand} remains a reusable, reversible HUD-only clock
 * step (applied through a HUD-only refresh so an in-flight placement animation
 * is not destroyed) and is still exercised by the command unit tests.
 *
 * This module is deliberately renderer-free: it depends only on the `Command`
 * contract and a minimal {@link RisingCommandHost}, so it can be unit-tested in
 * Node without a Phaser scene.
 *
 * @module src/scenes/TheRisingCommands
 */

import type { Command } from '@core-engine';
import type { RisingState } from '../TheRisingState';
import type { BoardFaceOffResolution, FillTriggeredResolution } from '../TheRisingRules';

/** The controller surface the turn commands drive. */
export interface RisingCommandHost {
  /** Apply a full state change (rebuilds the board and repaints). */
  applyState(state: RisingState): void;
  /** Apply a HUD-only state change (no card-row rebuild). */
  applyStateHudOnly(state: RisingState): void;
  /** Animate a just-placed spirit from its captured source position. */
  animatePlacement(spiritId: string, source: { x: number; y: number } | undefined): void;
  /**
   * Commit a resolved board: sweep the removed cards, repaint, paint the
   * per-slot feedback and pop the clock/VP totals.
   */
  applyBoardResolution(
    before: RisingState,
    after: RisingState,
    resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ): void;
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
 * A reversible HUD-only clock step.
 *
 * Applies the state through a HUD-only refresh so an in-flight placement
 * animation is not destroyed by a full card-row rebuild. The confirmed loop
 * advances the clock inside the end-of-board resolution, so the controller no
 * longer composes this command; it remains available and is covered directly by
 * the command unit tests.
 */
export class AdvanceClockCommand implements Command {
  readonly description: string;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    private readonly after: RisingState,
  ) {
    this.description = 'Advance the Rising clock';
  }

  execute(): void {
    this.host.applyStateHudOnly(this.after);
  }

  undo(): void {
    this.host.applyStateHudOnly(this.before);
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

/**
 * A reversible board-resolution command (the second half of a turn that fills
 * the board — or resolves through the grace turn's fill trigger).
 *
 * Swaps the whole {@link RisingState} before/after the compound resolution
 * (per-slot battles/auto-wins, VP deltas, the monotonic clock and the death
 * sweep), and repaints the resolution feedback on execute (the sweep
 * animation, the per-slot markers and the clock/VP pops) so a redo replays it
 * identically. Grouped with the placement inside a `CompoundCommand` it makes
 * one undo step restore the board, VP and clock exactly (AC4).
 */
export class ResolveBoardCommand implements Command {
  readonly description: string;

  constructor(
    private readonly host: RisingCommandHost,
    private readonly before: RisingState,
    private readonly after: RisingState,
    private readonly resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ) {
    this.description = 'Resolve the board';
  }

  execute(): void {
    this.host.applyBoardResolution(this.before, this.after, this.resolution);
  }

  undo(): void {
    this.host.applyState(this.before);
  }
}
