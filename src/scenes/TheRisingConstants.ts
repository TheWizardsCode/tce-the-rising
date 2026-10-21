/**
 * Shared constants for 1916: The Rising.
 *
 * SFX keys use the shared `sfx-` convention (`docs/SFX_CONVENTION.md`): common
 * keys are taken from `COMMON_SFX_KEYS`, game-specific keys are plain `sfx-`
 * prefixed strings (never game-namespaced).
 *
 * @module src/scenes/TheRisingConstants
 */

import { COMMON_SFX_KEYS } from '@core-engine/SoundManager';
import { CARD_FACE_HEIGHT, CARD_FACE_WIDTH } from './TheRisingCardFace';

/** The game's audio namespace (used to scope Phaser audio keys). */
export const THERISING_AUDIO_NAMESPACE = 'the-rising';

/** The audio asset directory for the game's own SFX. */
export const THERISING_AUDIO_DIR = 'the-rising';

/** SFX keys used by The Rising. */
export const THERISING_SFX_KEYS = {
  /** A spirit is dealt from the draw deck. */
  SPIRIT_DEAL: 'sfx-card-draw',
  /** A spirit is placed on the timeline. */
  SPIRIT_PLACE: 'sfx-card-swap',
  /** A spirit face is revealed (testimony / placement). */
  SPIRIT_REVEAL: 'sfx-card-flip',
  /** Illegal placement / unaffordable meet feedback. */
  ILLEGAL_MOVE: COMMON_SFX_KEYS.ILLEGAL_MOVE,
  /** Insight is awarded (conversation choice or placement). */
  INSIGHT_REVEAL: COMMON_SFX_KEYS.SCORE_REVEAL,
  /** Generic UI click. */
  UI_CLICK: COMMON_SFX_KEYS.UI_CLICK,
  /** The clock advances at end of turn. */
  TURN_CHANGE: COMMON_SFX_KEYS.TURN_CHANGE,
  /** The session was won. */
  GAME_WIN: 'sfx-game-win',
  /** The session was lost. */
  GAME_LOST: 'sfx-game-lost',
  /** The winning card's slash lands on the losing card (attack beat). */
  ATTACK_SLASH: 'sfx-slash-impact',
  /** The winner of a face-off is revealed (board resolution). */
  FACE_OFF_REVEAL: 'sfx-face-off-reveal',
  /** The winning card flies toward the VP counter. */
  FLOAT_IN_WHOOSH: 'sfx-float-in-whoosh',
  /** The flying card lands on the VP counter. */
  LAND_TICK: 'sfx-land-tick',
} as const;

/** Width of a rendered spirit card, in logical pixels. */
export const RISING_CARD_W = CARD_FACE_WIDTH;

/** Height of a rendered spirit card, in logical pixels. */
export const RISING_CARD_H = CARD_FACE_HEIGHT;

/** Depth of the per-slot face-off indication overlay (above the board cards). */
export const RISING_FACE_OFF_DEPTH = 20;

// ── Timeline slot placeholders (RISE-0MV2T1G9P004DOYF) ──────
//
// The Timeline band's placement targets were invisible `Zone`s; players were
// told to "click an empty slot" that was never drawn. These constants style
// the visible, card-sized outlined placeholder rendered at every insertion
// position by `TheRisingRenderer`.

/** Corner radius applied to a timeline slot placeholder (matches the cards). */
export const RISING_SLOT_RADIUS = 8;

/** Depth that keeps slot placeholders behind the placed timeline cards. */
export const RISING_SLOT_DEPTH = -1;

/** Stroke colour of an idle slot placeholder (the band-label parchment). */
export const RISING_SLOT_STROKE_COLOR = 0xb9a97f;

/** Stroke width of an idle slot placeholder, in pixels. */
export const RISING_SLOT_STROKE_WIDTH = 2;

/** Fill colour of an idle slot placeholder. */
export const RISING_SLOT_FILL_COLOR = 0xb9a97f;

/** Fill alpha of an idle slot placeholder (a faint tint, not a solid card). */
export const RISING_SLOT_FILL_ALPHA = 0.06;

/** Stroke colour of a slot placeholder highlighted as a valid drop target. */
export const RISING_SLOT_HIGHLIGHT_STROKE_COLOR = 0x8fd9a5;

/** Stroke width of a highlighted slot placeholder, in pixels. */
export const RISING_SLOT_HIGHLIGHT_STROKE_WIDTH = 3;

/** Fill colour of a highlighted slot placeholder. */
export const RISING_SLOT_HIGHLIGHT_FILL_COLOR = 0x8fd9a5;

/** Fill alpha of a highlighted slot placeholder. */
export const RISING_SLOT_HIGHLIGHT_FILL_ALPHA = 0.2;

/** Audio filenames for each SFX key, relative to the game's audio directory. */
export const THERISING_AUDIO_FILES: Readonly<Record<keyof typeof THERISING_SFX_KEYS, string>> = {
  SPIRIT_DEAL: 'card-draw.wav',
  SPIRIT_PLACE: 'card-swap.wav',
  SPIRIT_REVEAL: 'card-flip.wav',
  ILLEGAL_MOVE: 'illegal-move.wav',
  INSIGHT_REVEAL: 'score-reveal.wav',
  UI_CLICK: 'ui-click.wav',
  TURN_CHANGE: 'turn-change.wav',
  GAME_WIN: 'game-win.wav',
  GAME_LOST: 'game-lost.wav',
  // Generated with `tf generate --recipe card-combo-hit --seed 45` (ToneForge).
  ATTACK_SLASH: 'slash-impact.wav',
  FACE_OFF_REVEAL: 'face-off-reveal.wav',
  FLOAT_IN_WHOOSH: 'float-in-whoosh.wav',
  LAND_TICK: 'land-tick.wav',
};
