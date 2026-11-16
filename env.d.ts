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
   * `instantFaceOff` — immediate resolution with both cards leaving the board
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
   * Whether this build plays the face-off **attrition** ruleset.
   *
   * A standalone boolean build-time flag: `true` — and every unset, blank or
   * unrecognised value — enables attrition (a won face-off damages the winning
   * stack, weakest member first, instead of only removing the losing stack, and
   * a slot-0 winner that survives holds slot 0 at its reduced strength), while
   * `false` plays the established ruleset. The value is trimmed and matched
   * case-insensitively; a fallback is reported once as a diagnostic and parsing
   * never throws.
   *
   * It is orthogonal to `VITE_RISING_PROGRESSION_MECHANIC`, so it composes
   * with both shipped mechanics. There is no Settings entry and no runtime
   * toggle (a build-time decision only). Read through
   * `src/TheRisingAttrition.ts` (via `getFaceOffAttrition`) — never parse this
   * variable anywhere else.
   */
  readonly VITE_RISING_FACE_OFF_ATTRITION?: string;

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
   * It is orthogonal to `VITE_RISING_PROGRESSION_MECHANIC`,
   * `VITE_RISING_FACE_OFF_ATTRITION` and `VITE_RISING_TIMELINE_VICTORY`, so it
   * composes with both shipped mechanics and both other rulesets. There is no
   * Settings entry and no runtime toggle (a build-time decision only). Read
   * through `src/TheRisingSupportSweep.ts` (via `getFaceOffSupportSweep`) —
   * never parse this variable anywhere else.
   */
  readonly VITE_RISING_FACE_OFF_SUPPORT_SWEEP?: string;

  /**
   * Whether this build plays the **loser-attenuation** face-off ruleset.
   *
   * A standalone boolean build-time flag: `true` — and every unset, blank or
   * unrecognised value — attenuates a defeated side's participating cards
   * (reducing their strength instead of removing them), while `false` plays the
   * established ruleset in which the losing champion stack and its contributing
   * supporters are swept from the board. The value is trimmed and matched
   * case-insensitively; a fallback is reported once as a diagnostic and parsing
   * never throws.
   *
   * It is orthogonal to `VITE_RISING_PROGRESSION_MECHANIC`,
   * `VITE_RISING_FACE_OFF_ATTRITION`, `VITE_RISING_TIMELINE_VICTORY` and
   * `VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, so it composes with both shipped
   * mechanics and all other rulesets. There is no Settings entry and no runtime
   * toggle (a build-time decision only). Read through
   * `src/TheRisingLoserAttenuation.ts` (via `getFaceOffLoserAttenuation`) —
   * never parse this variable anywhere else.
   */
  readonly VITE_RISING_FACE_OFF_LOSER_ATTENUATION?: string;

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
   * `VITE_RISING_FACE_OFF_ATTRITION`, `VITE_RISING_TIMELINE_VICTORY`,
   * `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` and
   * `VITE_RISING_FACE_OFF_LOSER_ATTENUATION`, so it composes with both shipped
   * mechanics and all other rulesets. There is no Settings entry and no
   * runtime toggle (a build-time decision only). Read through
   * `src/TheRisingSlot0Shift.ts` (via `getSlot0Shift`) — never parse this
   * variable anywhere else.
   */
  readonly VITE_RISING_SLOT0_SHIFT?: string;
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
