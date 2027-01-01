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
  /**
   * A card is discarded onto its owner's discard pile.
   *
   * Played by {@link TheRisingAnimator.discardToPile} itself on both the
   * animated and the reduced-motion paths: the shared core `discardCard`
   * helper's destination path plays no SFX at all, and its reduced-motion
   * branch returns before any `onStart` (RISE-0MW3MG6H30017F24 AC6/AC10).
   *
   * `card-discard.wav` is the shared default, copied into
   * `public/assets/audio/the-rising/` like the other baseline SFX — no new
   * sound design, and no new file in the shared default set.
   */
  SPIRIT_DISCARD: 'sfx-card-discard',
  /** Illegal placement / unaffordable meet feedback. */
  ILLEGAL_MOVE: COMMON_SFX_KEYS.ILLEGAL_MOVE,
  /** Insight is awarded (conversation choice or placement). */
  INSIGHT_REVEAL: COMMON_SFX_KEYS.SCORE_REVEAL,
  /** Generic UI click. */
  UI_CLICK: COMMON_SFX_KEYS.UI_CLICK,
  /** Generic turn-change transition. */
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
  /**
   * A defeated card crumples out of a face-off (the defeat exit's start).
   *
   * Played once per defeated card at the start of the crumple phase by
   * {@link TheRisingAnimator.crumbleAndThrowCard}, through the animator's
   * `playSfx` helper so the shared `SoundManager`/`safePlaySound` contract and
   * mute/failure handling are honoured. It is deliberately silent under reduced
   * motion (parent AC4): the exit is instantaneous there, so the crumple's sound
   * is not played at all while the other beats keep their audio.
   *
   * `crumble-defeat.wav` is generated deterministically with ToneForge:
   * `tf generate --recipe card-combo-break --seed 48` (a descending dissonant
   * tone plus a noise burst, the recipe's `card-combo-break` signature for a
   * card being destroyed).
   */
  CRUMBLE_DEFEAT: 'sfx-crumble-defeat',
} as const;

/** Width of a rendered spirit card, in logical pixels. */
export const RISING_CARD_W = CARD_FACE_WIDTH;

/** Height of a rendered spirit card, in logical pixels. */
export const RISING_CARD_H = CARD_FACE_HEIGHT;

/**
 * Depth of the slot resolution indication layer (above the board cards) — the
 * auto-win, both-card VP, timeline-shift and final-chance indications.
 */
export const RISING_FACE_OFF_DEPTH = 20;

/**
 * Paint depth a supporting card is raised to while it is staged at the
 * contested slot for the `Initiate Face-Off?` confirmation gate
 * (RISE-0MXUB0TD90093OOV, parent RISE-0MXU9ZQ8Q004QFNP).
 *
 * Board cards all rest on Phaser's default depth `0`, so a staged card would
 * paint under the contested slot's own stack in display-list order. Raising
 * every staged card above the board (and below the hand band, the face-off
 * panel and the dialog) keeps the whole staged fan visible; the per-card step
 * orders the fan left → right = back → front.
 */
export const RISING_SUPPORT_PREVIEW_DEPTH = 2;
/** Depth step between adjacent members of the staged support preview fan. */
export const RISING_SUPPORT_PREVIEW_DEPTH_STEP = 0.01;

/**
 * Compact `Initiate Face-Off?` confirmation surface
 * (RISE-0MY6R2TXW000ALCD, parent RISE-0MY64FNEJ002XHLK).
 *
 * A small opaque box **without** a full-screen scrim, placed in the free lower
 * band of the 1280×720 viewport. The staged support fan spans y ≈ 221–547, so
 * a 116 px box anchored {@link RISING_FACE_OFF_DIALOG_BOTTOM_MARGIN} above the
 * viewport bottom (top edge y = 580) stays clear of every staged card for all
 * five contested slots — the staged commitment stays visible while the player
 * answers.
 */
export const RISING_FACE_OFF_DIALOG_WIDTH = 400;
export const RISING_FACE_OFF_DIALOG_HEIGHT = 116;
/** Gap between the dialog's bottom edge and the viewport bottom (px). */
export const RISING_FACE_OFF_DIALOG_BOTTOM_MARGIN = 24;
/** Distance from the box's top edge to the title's centre line (px). */
export const RISING_FACE_OFF_DIALOG_TITLE_INSET = 36;
/** Distance from the box's bottom edge to the actions' centre line (px). */
export const RISING_FACE_OFF_DIALOG_ACTION_INSET = 32;
/** Half the centre-to-centre spacing of the `Yes` and `No` actions (px). */
export const RISING_FACE_OFF_DIALOG_ACTION_HALF_SPACING = 84;
/** Fill colour of the compact confirmation box. */
export const RISING_FACE_OFF_DIALOG_FILL = 0x0a0d14;
/** Border colour of the compact confirmation box. */
export const RISING_FACE_OFF_DIALOG_BORDER = 0xf0c040;
/** Depth of the confirmation dialog container (above every board/HUD sprite). */
export const RISING_FACE_OFF_DIALOG_DEPTH = 2000;

/**
 * Depth of a discarded card's flight to its owner's discard pile.
 *
 * Above the hand row and the board cards (both painted at
 * {@link RISING_FACE_OFF_DEPTH}), so the travelling card is never hidden
 * behind a pile, a neighbour or a slot placeholder on its way to the pile
 * (RISE-0MW18M9NJ0094BUY AC1). The flight is presentation only, so the depth
 * is restored/settled by the landing rather than by the rules.
 */
export const RISING_DISCARD_FLIGHT_DEPTH = RISING_FACE_OFF_DEPTH + 2;

/**
 * Depth of the moment face painted on a discard pile's top card.
 *
 * The shared `PileView` paints one **texture**, so it can show a figure's
 * portrait but never a moment (whose face is a `Container`). The renderer
 * therefore overlays the moment face on the pile; this depth puts it above the
 * pile sprite (whose default depth is `0`) and below every card band, flight
 * and transient overlay, so the pile keeps reading as table furniture rather
 * than as a card in play (RISE-0MWSD32PZ002W1TY AC1).
 */
export const RISING_DISCARD_MOMENT_DEPTH = 1;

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

// ── Legal-target glow on an occupied slot (RISE-0MVWNYZBI002LA5P) ──────
//
// A card-sized placeholder that already holds a card shows only the half of
// the cell highlight the card does not cover, so a legal **occupied** slot used
// to advertise the move less clearly than an empty one. The renderer therefore
// marks the top card of every side present with an outline glow drawn **behind**
// the card face (the ring around the card stays visible, the card face is never
// tinted). Presentation only: the marker is driven by the same `getValidDropSlots`
// set the cell highlight uses, and it is never interactive.

/**
 * Margin, in pixels, the glow adds around the top card on every side.
 *
 * The glow is a ring, not a wash over the face: it is drawn one small margin
 * larger than the card so the outline reads as an outline and never covers the
 * portrait, the name band or the strength badge.
 */
export const RISING_SLOT_TARGET_GLOW_MARGIN = 6;

/** Stroke width of the legal-target glow, in pixels. */
export const RISING_SLOT_TARGET_GLOW_STROKE_WIDTH = 3;

/**
 * Stroke colour of the legal-target glow.
 *
 * The same green as the cell highlight ({@link RISING_SLOT_HIGHLIGHT_STROKE_COLOR}),
 * so an empty legal slot and an occupied one read as the same affordance.
 */
export const RISING_SLOT_TARGET_GLOW_STROKE_COLOR = RISING_SLOT_HIGHLIGHT_STROKE_COLOR;

/** Fill colour of the legal-target glow (the same green as its stroke). */
export const RISING_SLOT_TARGET_GLOW_FILL_COLOR = RISING_SLOT_HIGHLIGHT_FILL_COLOR;

/**
 * Fill alpha of the legal-target glow.
 *
 * A faint halo in the margin ring; the card face itself covers the middle of
 * the rectangle, so the wash never tints the card.
 */
export const RISING_SLOT_TARGET_GLOW_FILL_ALPHA = 0.15;

/**
 * Vertical tolerance, in pixels, added above and below each board slot's drop
 * zone.
 *
 * The drop zones tile the whole timeline row horizontally (one cell per slot,
 * edge to edge) and this padding makes a release a few pixels above or below
 * the card row land on the slot the player was aiming at. Before it, a release
 * that missed a card-sized zone by a few pixels fell through to the drag-end
 * "no drop target" branch: the card snapped back and shook without telling the
 * player why, which read as a broken drag
 * (RISE-0MVN2GP71001C6M5).
 */
export const RISING_SLOT_DROP_PADDING = 16;

/**
 * Depth anchor between a slot placeholder and the board card face.
 *
 * Board cards render at the default depth (`0`) and the slot placeholders at
 * {@link RISING_SLOT_DEPTH}; this sits between the two. The helper-tuck beat
 * that once used it is retired (the arena presents every stand-off), so the
 * constant stays only because the retained legal-target glow
 * ({@link RISING_SLOT_TARGET_GLOW_DEPTH}) still derives from it.
 */
export const RISING_HELPER_TUCK_DEPTH = RISING_SLOT_DEPTH + 0.5;

/**
 * Depth of the legal-target glow drawn around an occupied slot's top card
 * (RISE-0MVWNYZBI002LA5P).
 *
 * Between the depth anchor ({@link RISING_HELPER_TUCK_DEPTH}) and the board
 * card face: board cards render at the default depth (`0`) and the glow uses the
 * same `sprite.depth - 0.4` convention the grouped hand selection already uses
 * (`setHandSelection`), so the ring peeks out from behind the card while the
 * card face stays fully readable and never gets tinted.
 */
export const RISING_SLOT_TARGET_GLOW_DEPTH = RISING_HELPER_TUCK_DEPTH + 0.1;

// ── Legal-target chevron over an occupied slot (RISE-0MVWNZ21U003TK8S) ──────
//
// The glow marks **which card** in a legal occupied slot the incoming card will
// face off against; the chevron marks **which cell** accepts the move. One
// downward chevron is painted over every legal occupied slot, above the card
// faces (so a card never hides it) and below the resolution indication layer
// (so a slot indication always wins). Its position is derived from the resolved board band and the
// card face (`targetChevronY`, `boardSlotCellWidth`); the constants below are
// the mark's own size and styling and all fit inside the slot cell.

/** Width of the legal-target chevron, in pixels (≈ a quarter of a slot cell). */
export const RISING_SLOT_TARGET_CHEVRON_WIDTH = 56;

/** Height of the legal-target chevron, in pixels. */
export const RISING_SLOT_TARGET_CHEVRON_HEIGHT = 18;

/**
 * Margin, in pixels, kept between the chevron and its slot cell's side edges.
 *
 * The painted width is clamped to `boardSlotCellWidth - 2 × this`, so a
 * narrowed (or re-themed) board shrinks the mark instead of letting it spill
 * into a neighbouring cell.
 */
export const RISING_SLOT_TARGET_CHEVRON_MARGIN = 8;

/** Stroke width of the legal-target chevron, in pixels. */
export const RISING_SLOT_TARGET_CHEVRON_STROKE_WIDTH = 3;

/**
 * Stroke colour of the legal-target chevron.
 *
 * The same green the cell highlight and the glow use, so empty and occupied
 * legal slots read as one affordance.
 */
export const RISING_SLOT_TARGET_CHEVRON_STROKE_COLOR = RISING_SLOT_HIGHLIGHT_STROKE_COLOR;

/** Fill colour of the legal-target chevron (the shared highlight green). */
export const RISING_SLOT_TARGET_CHEVRON_FILL_COLOR = RISING_SLOT_HIGHLIGHT_FILL_COLOR;

/** Fill alpha of the legal-target chevron — solid enough to read over a portrait. */
export const RISING_SLOT_TARGET_CHEVRON_FILL_ALPHA = 0.85;

/**
 * Depth of the legal-target chevron.
 *
 * Above the board cards (default depth `0`) and strictly below the face-off
 * panel ({@link RISING_FACE_OFF_DEPTH}), so a duel panel always wins and the
 * mark is never hidden by the card it points at.
 */
export const RISING_SLOT_TARGET_CHEVRON_DEPTH = RISING_FACE_OFF_DEPTH - 1;

// ── Slot year span (RISE-0MX0I5F5N009L4KR) ──────
//
// Every **occupied** board slot paints the years in which a further card could
// legally join or contest it: the running intersection of its occupants' adult
// windows, resolved by `slotAdultWindowSpan` and formatted by
// `formatSlotYearSpanLabel` (`src/TheRisingSlotYearSpan.ts`). The renderer only
// paints the formatter's text — it never re-derives the arithmetic (parent AC2).
// Presentation only: no save, state or rules change.
//
// **Placement.** The label is centred on the **empty half** of the slot: the
// adversary half (above the slot's centre line) when the player's stack is
// occupied, and the player half (below it) when only the adversary's stack is
// there. A large, legible span therefore never covers the artwork of a card in
// the slot, and it reads inside the slot rather than in the thin band above the
// hand. A **contested** slot fills both halves, so the label keeps the
// adversary half — the player's own stack always stays clear.

/**
 * Font size of a slot's year-span label, in pixels.
 *
 * Deliberately larger than the damage readout so the span is readable at the
 * canonical 1280×720 layout without leaning in — the producer rejected the
 * original 11 px label as too small to notice (review 2026-12-14).
 */
export const RISING_SLOT_YEAR_SPAN_FONT_SIZE = 20;

/** Colour of the year-span text — the HUD's light parchment. */
export const RISING_SLOT_YEAR_SPAN_COLOUR = '#e8e2d0';

/**
 * Colour of the thin outline behind the year-span text.
 *
 * The scene's dark backdrop colour, so the light label stays legible where it
 * meets the player card's border and the arena backdrop.
 */
export const RISING_SLOT_YEAR_SPAN_STROKE_COLOUR = '#10141d';

/** Width of the year-span text outline, in pixels. */
export const RISING_SLOT_YEAR_SPAN_STROKE_WIDTH = 3;

/**
 * Distance, in pixels, from a slot's centre line to the centre of either half
 * of the slot.
 *
 * The slot placeholder is one card face tall (`RISING_CARD_H`), and the two
 * card faces tile either side of its centre line: the adversary face fills the
 * half above it and the player face the half below. Each half is therefore
 * `RISING_CARD_H / 2` tall and its centre sits a quarter of a face from the
 * centre line — the point a year-span label is centred on.
 *
 * Derived from the card face rather than an absolute pixel position, so a
 * re-sized layout keeps the label centred in the slot's empty half.
 */
export const RISING_SLOT_YEAR_SPAN_SIDE_OFFSET = RISING_CARD_H / 4;

/**
 * Depth of a slot's year-span label.
 *
 * Above the slot placeholder ({@link RISING_SLOT_DEPTH}) and every board card
 * face (default depth `0`), and strictly below the legal-target chevron
 * ({@link RISING_SLOT_TARGET_CHEVRON_DEPTH}) and the resolution indication
 * layer ({@link RISING_FACE_OFF_DEPTH}), so a target mark or a slot indication
 * always wins over the span.
 */
export const RISING_SLOT_YEAR_SPAN_DEPTH = RISING_SLOT_TARGET_CHEVRON_DEPTH - 1;

/**
 * Object-name prefix of a slot's year-span label.
 *
 * The full name is `<prefix>-<slotIndex>` (e.g. `board-slot-year-span-2`), the
 * same stable-name convention the slot placeholders (`board-slot-<n>`) use. The
 * fixtures in `tests/the-rising/slotYearSpanFixtures.ts` pin the contract.
 */
export const RISING_SLOT_YEAR_SPAN_NAME_PREFIX = 'board-slot-year-span';

/**
 * Depth of a board card raised by hover (RISE-0MW11SN8O005WV49).
 *
 * The raised face must sit above every stack-mate and above the whole
 * legal-target indicator band — the glow ({@link RISING_SLOT_TARGET_GLOW_DEPTH})
 * and the chevron ({@link RISING_SLOT_TARGET_CHEVRON_DEPTH}) — while staying
 * strictly **below** the resolution indication layer
 * ({@link RISING_FACE_OFF_DEPTH}) and the drag fan (`RISING_DRAG_FAN_DEPTH`),
 * so a slot indication always wins and a drag keeps its depth. Half a step
 * below the indication layer is above the chevron and leaves room for a future
 * indicator without moving the raised card.
 *
 * Hover-only: the value is applied when a covered member is raised and reverted
 * to the card's resting depth on leave.
 */
export const RISING_CARD_RAISE_DEPTH = RISING_FACE_OFF_DEPTH - 0.5;

// ── Card tooltip hover intent (RISE-0MWNEACUU009KOTH) ──────
//
// A card tooltip appears only after the pointer has rested on the **same**
// card face for a deliberate dwell, instead of flashing up the instant the
// pointer crosses a face — sweeping the pointer across the hand or the board
// used to pop tooltip text for every card merely passed over. Both values are
// host configuration handed to the shared engine `TooltipManager` when the
// scene builds it (`delayMs` / `touchDelayMs`, CG-0MWNGS2F90049LIG): they are
// **not** a user-facing setting, and the manager's own defaults stay `0` so
// every other TCE game is unaffected. The rule around them lives in
// {@link CardTooltipDwell}.

/**
 * Mouse hover dwell before a card tooltip appears (1 s).
 *
 * The producer's explicit choice, revised on 2026-11-21 after review shortened
 * the original 1.5 s as too long: long enough that sweeping the pointer across
 * a fan of faces never flashes a tooltip, short enough that a deliberate rest
 * still feels like a response. Hovering a covered stack card still pops that
 * card to the front **immediately** — only the overlay waits
 * (`RISING_CARD_RAISE_DEPTH`), so the readability affordance is unchanged.
 */
export const RISING_CARD_TOOLTIP_HOVER_DELAY_MS = 1000;

/**
 * Touch press-and-hold dwell before a card tooltip appears (0.5 s).
 *
 * A finger held on a card is already a deliberate gesture, so the touch path
 * uses a shorter dwell than the mouse (producer answer Q2, 2026-11-19).
 * Lifting the finger still dismisses the tooltip, and a tap that is not held
 * never shows one.
 */
export const RISING_CARD_TOOLTIP_TOUCH_DELAY_MS = 500;

// ── Hand z-layer (RISE-0MW7VDIAG0066NDK) ──────
//
// A card in a hand row must always render **above** the timeline/board cards
// (and their indicators) wherever the row and the board overlap — most visibly
// when a hand card is selected (lifted out of the row) or dragged towards the
// board. Board cards paint at the Phaser default depth (`0`), so the shared
// `HandView` used to leave each hand card at `index` (0…4): the leftmost hand
// card tied the board's depth `0` and, because `refreshAll` rebuilds the hand
// **before** the board, lost the tie and was drawn behind a board card.
//
// One explicit band fixes that. It sits above **every** board-card layer — the
// resting card (`0`), the legal-target glow/chevron
// ({@link RISING_SLOT_TARGET_GLOW_DEPTH}, {@link RISING_SLOT_TARGET_CHEVRON_DEPTH})
// and the hover raise ({@link RISING_CARD_RAISE_DEPTH}) — and strictly below
// the transient overlays that must always win over the hand (the face-off
// panel {@link RISING_FACE_OFF_DEPTH}, the discard flight
// ({@link RISING_DISCARD_FLIGHT_DEPTH}), the multi-card drag fan
// (`RISING_DRAG_FAN_DEPTH`), the illegal-move toast
// (`ILLEGAL_MOVE_TOAST_DEPTH`) and the game-over modal).
//
// The band is also the hand rows' half of the **at-rest z-order contract
// (RISE-0MWBXMJXW0089NDF)**: left → right = back → front. The per-index steps
// below ascend with the row index, so at rest a card to the right renders
// above the card to its left — the same rule the board's stack fans and slot
// order obey (via their paint order, pinned by tests). The one exception is
// the hover raise (RISE-0MW11SN8O005WV49), a deliberate pop-forward for
// viewing.

/**
 * Per-card step of the hand row's own z-order (RISE-0MW7VDIAG0066NDK).
 *
 * Both hand rows keep their left-to-right stacking order — a card to the right
 * still renders above its left neighbour — but the whole row must fit inside
 * the narrow band above the board's hover raise ({@link RISING_CARD_RAISE_DEPTH})
 * and below the resolution indication layer ({@link RISING_FACE_OFF_DEPTH}).
 * The `HAND_CAP` of five cards therefore steps by this fraction of a depth
 * unit, not by a whole unit, so `RISING_HAND_DEPTH + 4 × step` stays below the
 * panel.
 */
export const RISING_HAND_DEPTH_STEP = 0.05;

/**
 * Base rendering depth of both hand rows (RISE-0MW7VDIAG0066NDK).
 *
 * Applied to every hand sprite in {@link TheRisingRenderer} as
 * `RISING_HAND_DEPTH + index × RISING_HAND_DEPTH_STEP`, so the whole row sits
 * above the board cards and their indicators while staying below every
 * transient overlay (see the band note above). It is re-applied after **every**
 * `HandView.setCards` rebuild, so a repaint can never drop a hand card back to
 * the board's depth. The row is presentation only: no rule, state or save
 * behaviour reads it.
 */
export const RISING_HAND_DEPTH = RISING_CARD_RAISE_DEPTH + RISING_HAND_DEPTH_STEP;

/**
 * Depth of a played card while it is turned over in its hand
 * (RISE-0MWBX68GF0066W77 AC2).
 *
 * A face-down adversary card is flipped **in place at its captured hand
 * position** before it slides to the timeline, so it must render above every
 * hand card (the row's band tops out at
 * `RISING_HAND_DEPTH + (HAND_CAP − 1) × RISING_HAND_DEPTH_STEP`) and above
 * the board cards — otherwise a neighbouring hand card would hide the
 * turn-over. It sits a hair below the resolution indication layer
 * ({@link RISING_FACE_OFF_DEPTH}) so a turn-over never covers a resolved
 * slot's indication. The depth is presentation only: the animator restores
 * the card's captured resting depth once it lands on the slot, and a settled
 * repaint rebuilds the sprite from the board anyway.
 */
export const RISING_HAND_TURN_DEPTH = RISING_FACE_OFF_DEPTH - RISING_HAND_DEPTH_STEP;

// ── Arena stage (RISE-0MWGQJQK7007M6W3, parent AC1) ──────
//
// Every face-off resolution is presented on a full-screen arena: a black
// backdrop with a two-tone border — top half Irish-tricolour orange
// (adversary side), bottom half Irish-tricolour green (player side) — with
// the contesting cards standing in two opposing rows. The constants below are
// the arena's cadence: the fade durations, the two row anchors (as viewport
// fractions, mirrored by `rising.layout.json` and the layout adapter), the
// border colours and the stage budget assertion. Presentation only: no rule,
// balance, transcript, save/load or end-condition change (parent Q1: A).

/**
 * Texture key of the full-screen arena backdrop.
 *
 * Loaded by {@link TheRisingScene} from `assets/games/the-rising/` and
 * rasterised at the canonical viewport; the renderer stretches it to the
 * live viewport, so the two-tone border scales with the screen. A headless
 * or asset-less run falls back to a deterministically drawn texture via
 * {@link ensureRisingArenaBackdrop}.
 */
export const RISING_ARENA_BACKDROP_KEY = 'rising-arena-backdrop';

/**
 * Depth of the full-screen arena backdrop container.
 *
 * Above the whole tableau — board cards (`0`), the hand band, the face-off
 * panel ({@link RISING_FACE_OFF_DEPTH}) and the discard flight
 * ({@link RISING_DISCARD_FLIGHT_DEPTH}) — and strictly below the retreat of
 * the game-over modal (2000), so while the backdrop is up the rest of the
 * tableau stays behind the obscured screen. The contesting cards render above
 * it ({@link RISING_ARENA_ROW_DEPTH}).
 */
export const RISING_ARENA_BACKDROP_DEPTH = 30;

/**
 * Depth of a contesting card standing in an arena row.
 *
 * Above the backdrop ({@link RISING_ARENA_BACKDROP_DEPTH}) and below every
 * transient overlay the arena never replaces (the game-over modal), so the
 * two rows read as standing on the stage rather than behind it.
 */
export const RISING_ARENA_ROW_DEPTH = 40;

/**
 * Depth of a face-off **result marker** — the slash stroke per struck card (the
 * per-slot summary card the depth also covered was removed by
 * RISE-0MY645K3P000CRV1).
 *
 * The result markers are shared by the in-place and arena presentations, so
 * this one depth must be visible on **both**: it sits above the arena backdrop
 * ({@link RISING_ARENA_BACKDROP_DEPTH}) and the row cards
 * ({@link RISING_ARENA_ROW_DEPTH}), so the opaque stage never hides a draw's
 * slash strokes, and below the drag fan
 * (`RISING_DRAG_FAN_DEPTH`, 999) and the game-over modal root (2000), so it can
 * never re-order against an overlay it must not cover (RISE-0MX0HVOMS0079JFA
 * AC2). Separate from {@link RISING_FACE_OFF_DEPTH} on purpose: raising that
 * base depth would drag the discard flight, the slot chevron, the card raise and
 * the hand-turn depths, which are all derived from it.
 */
export const RISING_FACE_OFF_RESULT_DEPTH = 50;

/**
 * Vertical anchor (fraction of viewport height) of the adversary row.
 *
 * The adversary row stands **above** the player row, mirroring the side
 * colours of the two-tone border (adversary orange on top, player green
 * below). Mirrored by the `arenaAdversaryRow` zone in `rising.layout.json`;
 * the layout adapter's fallback anchors read it here so the shipped layout and
 * a degraded document cannot drift apart (parent AC1/AC2).
 */
export const RISING_ARENA_ADVERSARY_ROW_Y = 0.3;

/**
 * Vertical anchor (fraction of viewport height) of the player row.
 *
 * The player row stands **below** the adversary row. Mirrored by the
 * `arenaPlayerRow` zone in `rising.layout.json` (see
 * {@link RISING_ARENA_ADVERSARY_ROW_Y}).
 */
export const RISING_ARENA_PLAYER_ROW_Y = 0.7;

/**
 * Duration (ms) of the backdrop reveal fade-in (parent AC1).
 *
 * The stage fades in beneath the contesting cards; the animator reads this
 * named constant so reveal and constants cannot drift. Asserted against the
 * stage budget by {@link arenaFadeFitsBudget} at module load.
 */
export const RISING_ARENA_REVEAL_FADE_DURATION = 500;

/**
 * Duration (ms) of the backdrop clear fade-out (parent AC1).
 *
 * The stage fades out to reveal the tableau, then the survivors return to the
 * timeline. Asserted against the stage budget by {@link arenaFadeFitsBudget}
 * at module load.
 */
export const RISING_ARENA_CLEAR_FADE_DURATION = 500;

/**
 * Stage budget (ms): the longest a single arena backdrop fade may last.
 *
 * A named bound for the new stage cadence — a single fade must never stretch
 * the arena past the read cadence on its own (parent risk: *timing*). Both
 * shipped fades (500 ms) fit comfortably under it, and
 * {@link arenaFadeFitsBudget} fires if a future re-tune grows one past it.
 */
export const RISING_ARENA_MAX_FADE_DURATION = 1000;

/**
 * Whether an arena backdrop fade duration fits the stage budget (parent AC3).
 *
 * `duration` is one fade's length (ms). An over-budget duration is rejected
 * with a message naming the constant, so a re-tune cannot silently stretch the
 * arena cadence — the same fail-loud pattern the duel budgets use
 * (`duelStepFitsBudget`). Pure and Phaser-free, so unit tests can pin it.
 */
export function arenaFadeFitsBudget(duration: number): boolean {
  if (duration > RISING_ARENA_MAX_FADE_DURATION) {
    throw new Error(
      `Arena fade exceeds budget: ${duration}ms > ${RISING_ARENA_MAX_FADE_DURATION}ms ` +
      `(reveal=${RISING_ARENA_REVEAL_FADE_DURATION}ms, clear=${RISING_ARENA_CLEAR_FADE_DURATION}ms)`,
    );
  }
  return duration <= RISING_ARENA_MAX_FADE_DURATION;
}

// Fail-loud at load time: if a future re-tune grows a fade past the stage
// budget, this module import throws before any scene can paint a stretched
// stage.
if (!arenaFadeFitsBudget(RISING_ARENA_REVEAL_FADE_DURATION)) {
  throw new Error('RISING_ARENA_REVEAL_FADE_DURATION exceeds RISING_ARENA_MAX_FADE_DURATION');
}
if (!arenaFadeFitsBudget(RISING_ARENA_CLEAR_FADE_DURATION)) {
  throw new Error('RISING_ARENA_CLEAR_FADE_DURATION exceeds RISING_ARENA_MAX_FADE_DURATION');
}

// ── Stage reveal (RISE-0MWGQKRP9001R7PW, parent AC1) ──────
//
// The stage reveal is the arena's opening beat: while the backdrop fades in,
// the contesting cards lift from their board positions into the two opposing
// rows. The lift is a named duration so reveal and constants cannot drift, and
// it is budgeted the same way the fades are — a single re-tune that grows a
// lift past the stage budget fails loudly instead of silently stretching the
// arena cadence (parent AC3/child AC5).

/**
 * Duration (ms) of a contesting card's lift from its board slot into its
 * arena row.
 *
 * The lift runs **in parallel** with the backdrop fade-in (the reveal reads as
 * one motion: the stage appears while the cards rise into their rows), so the
 * reveal's wall-clock time is the longer of the two
 * ({@link RISING_ARENA_STAGE_REVEAL_MS}). It must fit the stage budget like
 * the fades do ({@link stageRevealFitsBudget} asserts it at load time), so a
 * re-tune cannot silently stretch the arena cadence.
 */
export const RISING_ARENA_CARD_LIFT_DURATION = 700;

/**
 * Total (ms) of the stage reveal: the backdrop fade-in and the card lifts run
 * in parallel, so the reveal settles once the **longer** of the two has played
 * (parent AC1). Callers and tests await this one derived constant instead of a
 * hardcoded window, so re-pacing the reveal is a one-constant change.
 */
export const RISING_ARENA_STAGE_REVEAL_MS = Math.max(
  RISING_ARENA_REVEAL_FADE_DURATION,
  RISING_ARENA_CARD_LIFT_DURATION,
);

/**
 * Whether a stage reveal fits the arena cadence budget (parent AC3, child AC5).
 *
 * `fade` is the backdrop fade-in's length and `lift` the card lift's; the
 * reveal settles at the longer of the two, so that value is what must stay
 * inside the stage budget ({@link RISING_ARENA_MAX_FADE_DURATION}). An
 * over-budget reveal is rejected with a message naming the constants, so a
 * re-tune cannot silently stretch the arena cadence — the same fail-loud
 * pattern the fades and the duel steps use. Pure and Phaser-free, so unit
 * tests can pin it.
 */
export function stageRevealFitsBudget(fade: number, lift: number): boolean {
  const total = Math.max(fade, lift);
  if (total > RISING_ARENA_MAX_FADE_DURATION) {
    throw new Error(
      `Stage reveal exceeds budget: ${total}ms > ${RISING_ARENA_MAX_FADE_DURATION}ms ` +
      `(fade=${fade}ms, lift=${lift}ms, ` +
      `reveal=${RISING_ARENA_STAGE_REVEAL_MS}ms)`,
    );
  }
  return total <= RISING_ARENA_MAX_FADE_DURATION;
}

// Fail-loud at load time, mirroring the fade gates above: if a future re-tune
// grows a lift past the stage budget, this module import throws before any
// scene can paint a stretched reveal.
if (!stageRevealFitsBudget(
  RISING_ARENA_REVEAL_FADE_DURATION,
  RISING_ARENA_CARD_LIFT_DURATION,
)) {
  throw new Error('RISING_ARENA_STAGE_REVEAL_MS exceeds RISING_ARENA_MAX_FADE_DURATION');
}

// ── Stage clear (RISE-0MWGQM4OP00977W7, parent AC4) ──────
//
// The stage clear is the arena's closing beat: once the recorded resolution is
// complete the backdrop fades out while the surviving cards fly back from their
// row seats to their timeline slots. The return has a named duration (mirroring
// the lift) and is budgeted the same way, so a re-tune cannot silently stretch
// the arena cadence (parent AC4/AC5).

/**
 * Duration (ms) of a surviving card's return from its arena row seat to its
 * timeline slot.
 *
 * The return runs **in parallel** with the backdrop fade-out (the stage clears
 * while the survivors fly home), so the clear's wall-clock time is the longer
 * of the two ({@link RISING_ARENA_STAGE_CLEAR_MS}).
 */
export const RISING_ARENA_CARD_RETURN_DURATION = 600;

/**
 * Total (ms) of the stage clear: the backdrop fade-out and the survivor returns
 * run in parallel, so the clear settles once the **longer** of the two has
 * played. Callers and tests await this one derived constant instead of a
 * hardcoded window, so re-pacing the clear is a one-constant change.
 */
export const RISING_ARENA_STAGE_CLEAR_MS = Math.max(
  RISING_ARENA_CLEAR_FADE_DURATION,
  RISING_ARENA_CARD_RETURN_DURATION,
);

/**
 * Whether a stage clear fits the arena cadence budget (parent AC4/AC5).
 *
 * `fade` is the backdrop fade-out's length and `returnDuration` the survivor
 * return's; the clear settles at the longer of the two, so that value is what
 * must stay inside the stage budget ({@link RISING_ARENA_MAX_FADE_DURATION}). An
 * over-budget clear is rejected with a message naming the constants — the same
 * fail-loud pattern the reveal and the duel steps use. Pure and Phaser-free, so
 * unit tests can pin it.
 */
export function stageClearFitsBudget(fade: number, returnDuration: number): boolean {
  const total = Math.max(fade, returnDuration);
  if (total > RISING_ARENA_MAX_FADE_DURATION) {
    throw new Error(
      `Stage clear exceeds budget: ${total}ms > ${RISING_ARENA_MAX_FADE_DURATION}ms ` +
      `(fade=${fade}ms, return=${returnDuration}ms, ` +
      `clear=${RISING_ARENA_STAGE_CLEAR_MS}ms)`,
    );
  }
  return total <= RISING_ARENA_MAX_FADE_DURATION;
}

// Fail-loud at load time, mirroring the reveal gate above: if a future re-tune
// grows the clear past the stage budget, this module import throws before any
// scene can paint a stage that overstays its welcome.
if (!stageClearFitsBudget(
  RISING_ARENA_CLEAR_FADE_DURATION,
  RISING_ARENA_CARD_RETURN_DURATION,
)) {
  throw new Error('RISING_ARENA_STAGE_CLEAR_MS exceeds RISING_ARENA_MAX_FADE_DURATION');
}

// ── All-participant attack choreography (RISE-0MXUB0V7M0068KB9,
//    parent AC5/AC6) ──
//
// Every participant staged in an arena row performs at least one visible
// attack beat per face-off: cards the absorption record pairs fight the
// recorded exchanges, and every remaining participant — a supporting card, a
// card the record absorbs no damage on — plays one **support attack beat**,
// ordered after the recorded exchanges. The beat's sub-stages are named here
// so the choreography and its derived budget cannot drift, and the derived
// support budget is asserted fail-loud at module load, mirroring the fade and
// lift pattern above. (Coordinated with RISE-0MX0HYLEK006EF4A — the
// face-off damage-clarity item — before any duel-beat re-tune.)

/**
 * The most participants the arena rows can stage in one face-off.
 *
 * Derived from the rules layer rather than a visual guess: two sides, each
 * capped at `HAND_CAP` (5) cards in the confirmed core loop
 * (`TheRisingState.HAND_CAP`), so ten staged participants is the most an
 * arena can hold. The derived support budget scales with this cap, so a side
 * that grows past it must re-derive the budget with it.
 */
export const RISING_MAX_ARENA_PARTICIPANTS = 10;

/**
 * Duration (ms) of a support attack beat's lunge towards its target.
 *
 * Shorter than the contested pair's lunge
 * (`RISING_ATTACK_LUNGE_DURATION`): a support beat reads as a show of force,
 * not a recorded blow, so it must not compete with the exchange cadence.
 */
export const RISING_SUPPORT_ATTACK_LUNGE_DURATION = 240;

/**
 * Duration (ms) a support attack beat holds after its lunge lands, before the
 * slash — the beat's own "readable stage" gap.
 */
export const RISING_SUPPORT_ATTACK_HOLD_DURATION = 120;

/** Duration (ms) of a support attack beat's slash stroke. */
export const RISING_SUPPORT_ATTACK_SLASH_DURATION = 200;

/**
 * Duration (ms) of a support attack beat's return to its rest seat, running
 * while the slash stroke fades.
 */
export const RISING_SUPPORT_ATTACK_RETURN_DURATION = 240;

/**
 * Total (ms) of one support attack beat: lunge, hold, slash and return.
 *
 * The single named contract for how long one support beat takes, derived from
 * its four sub-stages so a re-tune of either keeps the total honest. The
 * contested-step sequence budget charges this whole beat per support
 * participant.
 */
export const RISING_SUPPORT_ATTACK_BEAT_MS =
  RISING_SUPPORT_ATTACK_LUNGE_DURATION +
  RISING_SUPPORT_ATTACK_HOLD_DURATION +
  RISING_SUPPORT_ATTACK_SLASH_DURATION +
  RISING_SUPPORT_ATTACK_RETURN_DURATION;

/**
 * Derived support attack budget (ms): one support beat per possible staged
 * participant.
 *
 * Every participant the absorption record does not pair gets exactly one
 * support attack beat, so the worst case is one beat per participant the
 * arena can stage ({@link RISING_MAX_ARENA_PARTICIPANTS}). A sequence with
 * more beats than this budget covers fails loudly rather than stretching the
 * face-off silently — the same fail-loud pattern the fades, the reveal and
 * the duel steps use.
 */
export const RISING_FACEOFF_SUPPORT_BUDGET_MS =
  RISING_MAX_ARENA_PARTICIPANTS * RISING_SUPPORT_ATTACK_BEAT_MS;

/**
 * Whether `beatCount` support attack beats fit the derived support budget.
 *
 * An over-budget beat count is rejected with a message naming the constants,
 * so a re-tune cannot silently stretch the arena cadence with extra support
 * beats. Pure and Phaser-free, so unit tests can pin it.
 */
export function supportAttackBeatsFitBudget(beatCount: number): boolean {
  const total = beatCount * RISING_SUPPORT_ATTACK_BEAT_MS;
  if (total > RISING_FACEOFF_SUPPORT_BUDGET_MS) {
    throw new Error(
      `Support attack beats exceed budget: ${total}ms > ${RISING_FACEOFF_SUPPORT_BUDGET_MS}ms ` +
      `(beats=${beatCount}, beat=${RISING_SUPPORT_ATTACK_BEAT_MS}ms, ` +
      `lunge=${RISING_SUPPORT_ATTACK_LUNGE_DURATION}ms, ` +
      `hold=${RISING_SUPPORT_ATTACK_HOLD_DURATION}ms, ` +
      `slash=${RISING_SUPPORT_ATTACK_SLASH_DURATION}ms, ` +
      `return=${RISING_SUPPORT_ATTACK_RETURN_DURATION}ms, ` +
      `participants=${RISING_MAX_ARENA_PARTICIPANTS})`,
    );
  }
  return total <= RISING_FACEOFF_SUPPORT_BUDGET_MS;
}

// Fail-loud at load time, mirroring the fade/reveal/clear gates above: the
// derived support budget must cover the worst-case participant count, or a
// legitimate all-participant face-off would fail the beat assertion at runtime.
if (!supportAttackBeatsFitBudget(RISING_MAX_ARENA_PARTICIPANTS)) {
  throw new Error(
    'RISING_FACEOFF_SUPPORT_BUDGET_MS cannot cover RISING_MAX_ARENA_PARTICIPANTS support attack beats',
  );
}

/**
 * Travel (ms) the arena's static presentation may animate under reduced motion.
 *
 * Zero by contract (parent AC5, producer Q3: B): the arena is still shown — the
 * stage reveal, every strength value/outcome and the audio beats — but nothing
 * travels, so there is no fade, no lift, no slash stroke and no flight to
 * budget. The constant names the guarantee so a test can assert it and so a
 * future edit cannot quietly reintroduce travel into the reduced-motion path.
 */
export const RISING_ARENA_REDUCED_MOTION_TRAVEL_MS = 0;

/**
 * Fill colour of the arena backdrop — a plain black stage.
 *
 * Matches the two-tone border's black field: the border is drawn on top of
 * this base, so the arena reads as a black screen with the adversary-orange /
 * player-green frame (parent AC1).
 */
export const RISING_ARENA_BACKDROP_FILL = 0x000000;

/**
 * Colour of the arena border's **top** half (Irish-tricolour orange).
 *
 * The same hunger-art orange the era strip uses for the adversary side
 * (`RISING_ERA_BAND.marker.adversary` = `#FF883E`), so the top half of the
 * frame reads as “theirs” above the player's green (parent AC1, constraint:
 * matching the game's adversary-orange / player-green colour coding).
 */
export const RISING_ARENA_BORDER_TOP_COLOUR = 0xff883e;

/**
 * Colour of the arena border's **bottom** half (Irish-tricolour green).
 *
 * The same green the era strip uses for the spirit side
 * (`RISING_ERA_BAND.marker.spirit` = `#169B62`), so the bottom half of the
 * frame reads as “ours” below the adversary's orange.
 */
export const RISING_ARENA_BORDER_BOTTOM_COLOUR = 0x169b62;

/**
 * Thickness (px) of the arena backdrop's two-tone border at the canonical
 * viewport.
 *
 * The committed SVG rasterises this literally; the deterministic fallback
 * draws the same width, so the frame never changes shape between an asset
 * build and a headless run (parent constraint: no runtime procedural
 * divergence).
 */
export const RISING_ARENA_BORDER_WIDTH = 24;

/** Audio filenames for each SFX key, relative to the game's audio directory. */
export const THERISING_AUDIO_FILES: Readonly<Record<keyof typeof THERISING_SFX_KEYS, string>> = {
  SPIRIT_DEAL: 'card-draw.wav',
  SPIRIT_PLACE: 'card-swap.wav',
  SPIRIT_REVEAL: 'card-flip.wav',
  SPIRIT_DISCARD: 'card-discard.wav',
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
  // Generated with `tf generate --recipe card-combo-break --seed 48` (ToneForge).
  CRUMBLE_DEFEAT: 'crumble-defeat.wav',
};

