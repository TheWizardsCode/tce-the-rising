/// <reference types="vite/client" />
/// <reference types="vitest/globals" />

/** Build-time injected version string from package.json (e.g. "0.1.7"). */
declare const __APP_VERSION__: string;

/**
 * Build-time environment variables read by the game.
 *
 * Vite bakes these into the bundle, so they are configuration *inputs*, not
 * runtime state: changing one requires a new build. Documented alongside the
 * `configs/game.json` preset in the README ("Build-time gameplay
 * configuration").
 */
interface ImportMetaEnv {
  /**
   * Which progression mechanic this build plays.
   *
   * `progressiveFaceOff` — immediate per-slot resolution with a slot-0 shift.
   * `instantFaceOff` — **retired** (RISE-0MWZC2BGA003NWKR): retained only for
   *   internal measurement and disposal code. A build that sets this value
   *   resolves to `progressiveFaceOff` with a retirement diagnostic; it is not
   *   selectable from a shipped build. When injected through the measurement
   *   override it plays immediate resolution with both cards leaving the board
   *   (the loser to its owner's discard pile, the winner to the bottom of its
   *   owner's draw deck).
   *
   * Unset, blank or unrecognised values fall back to `progressiveFaceOff` and
   * are reported once as a diagnostic; parsing never throws. Read through
   * `src/TheRisingProgression.ts` (via `getProgressionMechanic`) — never
   * parse this variable anywhere else.
   */
  readonly VITE_RISING_PROGRESSION_MECHANIC?: string;


  /**
   * Whether this build plays the **timeline-victory** win condition.
   *
   * A standalone boolean build-time flag: `true` — and every unset, blank or
   * unrecognised value — enables the second win condition (a side holding at
   * least one of its own characters in every timeline slot wins the match
   * regardless of the victory-point balance, decided at the established
   * last-slot end trigger); `false` plays the established victory-point-only
   * endgame. The value is trimmed and matched case-insensitively; a fallback
   * is reported once as a diagnostic and parsing never throws.
   *
   * There is no Settings entry and no runtime toggle (a build-time decision
   * only). Read through `src/TheRisingTimelineVictory.ts` (via
   * `getTimelineVictory`) — never parse this variable anywhere else.
   */
  readonly VITE_RISING_TIMELINE_VICTORY?: string;

  /**
   * Whether this build plays the **support-sweep** face-off ruleset.
   *
   * A standalone boolean build-time flag: `true` — and every unset, blank or
   * unrecognised value — sweeps a defeated (or tieing) side's supporting
   * characters along with its champions, while `false` plays the established
   * ruleset in which helper cards are never removed by a face-off. The value is
   * trimmed and matched case-insensitively; a fallback is reported once as a
   * diagnostic and parsing never throws.
   *
   * It is orthogonal to `VITE_RISING_PROGRESSION_MECHANIC` and
   * `VITE_RISING_TIMELINE_VICTORY`, so it composes with the shipped progression
   * mechanic and the other ruleset. There is no
   * Settings entry and no runtime toggle (a build-time decision only). Read
   * through `src/TheRisingSupportSweep.ts` (via `getFaceOffSupportSweep`) —
   * never parse this variable anywhere else.
   */
  readonly VITE_RISING_FACE_OFF_SUPPORT_SWEEP?: string;


  /**
   * Whether this build plays the **slot-0 shift** mechanic.
   *
   * A standalone boolean build-time flag: `true` enables the slot-0
   * "shift-left" mechanic (a resolved slot 0 shifts the timeline left), while
   * `false` — and every unset, blank or unrecognised value — disables it, so
   * slot 0 plays as an ordinary slot with no extra configuration. The value is
   * trimmed and matched case-insensitively; a fallback is reported once as a
   * diagnostic and parsing never throws.
   *
   * It is orthogonal to `VITE_RISING_PROGRESSION_MECHANIC`,
   * `VITE_RISING_TIMELINE_VICTORY` and `VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, so
   * it composes with the shipped progression mechanic and the other ruleset.
   * There is no Settings entry and no
   * runtime toggle (a build-time decision only). Read through
   * `src/TheRisingSlot0Shift.ts` (via `getSlot0Shift`) — never parse this
   * variable anywhere else.
   */
  readonly VITE_RISING_SLOT0_SHIFT?: string;


  /**
   * Whether this build plays the **draw-and-play** mechanic.
   *
   * A standalone boolean build-time flag: `true` — and every unset, blank or
   * unrecognised value — lets a player who draws a card immediately place it or
   * shed a card in the same turn, so a turn spent drawing is still productive;
   * `false` plays the established ruleset in which a drawn card is inert until
   * a later turn. The value is trimmed and matched case-insensitively; a
   * fallback is reported once as a diagnostic and parsing never throws.
   *
   * It is orthogonal to `VITE_RISING_PROGRESSION_MECHANIC`,
   * `VITE_RISING_TIMELINE_VICTORY`, `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` and
   * `VITE_RISING_SLOT0_SHIFT`, so it composes with the shipped progression
   * mechanic and the other rulesets. There is no
   * Settings entry and no runtime toggle (a build-time decision only). Read
   * through `src/TheRisingDrawAndPlay.ts` (via `getDrawAndPlay`) — never parse
   * this variable anywhere else.
   */
  readonly VITE_RISING_DRAW_AND_PLAY?: string;


  /**
   * Whether this build plays the **turn-draw** ruleset.
   *
   * A standalone boolean build-time flag deciding how a turn opens: `true` —
   * and every unset, blank or unrecognised value — plays the turn-draw
   * ruleset, in which the turn opens with the draw already done and an **End
   * turn** pass is available; `false` plays the established manual-draw
   * ruleset, in which the player draws by hand and no End turn button exists.
   * The value is trimmed and matched case-insensitively; a fallback is
   * reported once as a diagnostic and parsing never throws.
   *
   * It is orthogonal to `VITE_RISING_PROGRESSION_MECHANIC`,
   * `VITE_RISING_TIMELINE_VICTORY`, `VITE_RISING_FACE_OFF_SUPPORT_SWEEP`,
   * `VITE_RISING_SLOT0_SHIFT` and `VITE_RISING_DRAW_AND_PLAY`, so it composes
   * with the shipped progression mechanic and the other rulesets. There is no
   * Settings entry and no runtime toggle (a build-time decision only). Read
   * through `src/TheRisingTurnDraw.ts` (via `getTurnDraw`) — never parse this
   * variable anywhere else.
   */
  readonly VITE_RISING_TURN_DRAW?: string;
}

/**
 * Virtual module generated by the core game-discovery plugin
 * (`scripts/vite-game-discovery-plugin.ts`).
 */
declare module 'virtual:game-registry' {
  import type Phaser from 'phaser';
  import type { GameEntry } from '@ui/GameSelectorScene';

  /** The game catalogue: Gym first, then the selected game. */
  export const GAMES: GameEntry[];

  /** Every Phaser scene class to register (Gym scenes included). */
  export const SCENES: Array<typeof Phaser.Scene>;
}
