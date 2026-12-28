/**
 * 1916: The Rising — colour palette for the Game Events debug feed
 * (RISE-0MW0V2CQ2006JDQV).
 *
 * The Rising owns this data; the engine stays game-agnostic. The debug overlay
 * (`@ui/debug`'s `createGameEventLogTool`) renders the `[eventName]` token of
 * each row in the colour a supplied {@link EventLogPalette} assigns and prints
 * a short ASCII category tag beside it. This module declares **two** palettes —
 * `Default` and `Colour-blind safe` — and the category → tag mapping they share.
 *
 * ## Category defaults with per-event overrides
 *
 * Every event name The Rising can emit is assigned a category. A category owns
 * a default colour (one per palette); an explicit per-event override can
 * replace both its colour **and** its tag. Today the only override is
 * `attrition-wipe`: it belongs to the *contest* family but is a strictly
 * stronger event, so it renders as its own `WIPE` tag in a deeper red.
 *
 * | Category | Events | Tag | Default | Colour-blind safe |
 * | --- | --- | --- | --- | --- |
 * | Placement | `placement-attempted`, `adversary-played` | `PLACE` | `#169B62` (spirit green) | `#009E73` |
 * | Draw | `draw`, `adversary-draw` | `DRAW` | `#FFB347` (amber) | `#E69F00` |
 * | Discard | `discard`, `retire` | `DISCARD` | `#C792EA` | `#CC79A7` |
 * | Moment | `moment-played`, `moment-swept` | `MOMENT` | `#26C6DA` | `#4DD0E1` |
 * | Contest | `face-off`, `immediate-face-off`, `attrition`, `both-card-vp`, `timeline-shift`, `attrition-wipe` | `CONTEST` | `#FF6B6B` | `#E76F00` |
 * | Score | `vp-awarded` | `SCORE` | `#4FC3F7` | `#56B4E9` |
 * | Lifecycle | `game-end` | `END` | `#FFD700` | `#F0E442` |
 * | Engine | `turn-started`, `turn-completed`, `undo`, `redo` | `ENGINE` | `#9E9E9E` | `#BBBBBB` |
 * | **Wipe override** | `attrition-wipe` | `WIPE` | `#FF3B30` | `#FF4D2E` |
 *
 * The producer's three examples are pinned by test: **card placement green**,
 * **draw orange**, **face-off red**.
 *
 * ## Colour-blind safety and contrast
 *
 * The `Colour-blind safe` palette uses the Okabe–Ito hues, the standard
 * colour-vision-deficiency-safe set. Two parent-draft hexes failed the AC5
 * contrast gate against the overlay background `#1a1a2e` and were replaced by
 * passing alternatives: contest `#D55E00` (4.41:1) → `#E76F00` (5.42:1) and
 * wipe `#B33A00` (2.86:1) → `#FF4D2E` (5.16:1). Every colour in **every**
 * palette clears 4.5:1 (WCAG AA), asserted by test.
 *
 * Colour is never the sole signal: the shared ASCII tag is rendered identically
 * in both palettes, so a colour-blind user (or a greyscale screenshot) can
 * still categorise each row.
 *
 * ## Adding an event
 *
 * Add the name to its category's `events` list (or add an override). The
 * exhaustive palette test compares {@link THERISING_EVENT_NAMES} with
 * {@link THERISING_EVENT_CATALOGUE} plus the engine names The Rising emits, so
 * a new event without a colour/tag fails loudly instead of rendering a silent
 * grey row.
 *
 * @module TheRisingEventPalette
 */

import type { EventLogPalette } from '@ui/debug';

/** The Rising's event categories. */
export type TheRisingEventCategory =
  | 'placement'
  | 'draw'
  | 'discard'
  | 'moment'
  | 'contest'
  | 'score'
  | 'lifecycle'
  | 'engine';

/** One category's default colours, tag and the events it covers. */
export interface TheRisingEventCategorySpec {
  /** Category id (documentation only — the flat maps are what the overlay reads). */
  readonly id: TheRisingEventCategory;
  /** Short ASCII tag rendered beside the coloured name. */
  readonly tag: string;
  /** `Default` palette colour for the category's events. */
  readonly defaultColour: string;
  /** `Colour-blind safe` palette colour for the category's events. */
  readonly colourBlindSafeColour: string;
  /** The event names this category covers by default. */
  readonly events: readonly string[];
}

/** A per-event override of its category's colour and/or tag. */
export interface TheRisingEventOverride {
  /** Short ASCII tag rendered beside the coloured name. */
  readonly tag: string;
  /** `Default` palette colour. */
  readonly defaultColour: string;
  /** `Colour-blind safe` palette colour. */
  readonly colourBlindSafeColour: string;
}

/**
 * The overlay background the AC5 contrast gate measures against.
 *
 * Mirrors `createOverlayDialog`'s `boxColor` used by the Game Events overlay.
 */
export const EVENT_LOG_BACKGROUND_COLOUR = '#1a1a2e';

/**
 * Category defaults. Order is documentation-only; the flat maps below are what
 * the overlay reads.
 *
 * `attrition-wipe` is listed under *contest* so it inherits that category's
 * default before {@link THERISING_EVENT_OVERRIDES} replaces its colour and tag.
 */
export const THERISING_EVENT_CATEGORIES: readonly TheRisingEventCategorySpec[] = [
  {
    id: 'placement',
    tag: 'PLACE',
    defaultColour: '#169B62',
    colourBlindSafeColour: '#009E73',
    events: ['placement-attempted', 'adversary-played'],
  },
  {
    id: 'draw',
    tag: 'DRAW',
    defaultColour: '#FFB347',
    colourBlindSafeColour: '#E69F00',
    events: ['draw', 'adversary-draw'],
  },
  {
    id: 'discard',
    tag: 'DISCARD',
    defaultColour: '#C792EA',
    colourBlindSafeColour: '#CC79A7',
    events: ['discard', 'retire'],
  },
  {
    id: 'moment',
    tag: 'MOMENT',
    defaultColour: '#26C6DA',
    colourBlindSafeColour: '#4DD0E1',
    events: ['moment-played', 'moment-swept'],
  },
  {
    id: 'contest',
    tag: 'CONTEST',
    defaultColour: '#FF6B6B',
    colourBlindSafeColour: '#E76F00',
    events: [
      'face-off',
      'immediate-face-off',
      'attrition',
      'both-card-vp',
      'timeline-shift',
      'attrition-wipe',
    ],
  },
  {
    id: 'score',
    tag: 'SCORE',
    defaultColour: '#4FC3F7',
    colourBlindSafeColour: '#56B4E9',
    events: ['vp-awarded'],
  },
  {
    id: 'lifecycle',
    tag: 'END',
    defaultColour: '#FFD700',
    colourBlindSafeColour: '#F0E442',
    events: ['game-end'],
  },
  {
    id: 'engine',
    tag: 'ENGINE',
    defaultColour: '#9E9E9E',
    colourBlindSafeColour: '#BBBBBB',
    events: ['turn-started', 'turn-completed', 'undo', 'redo'],
  },
];

/**
 * Per-event overrides. A wipe is a *contest* by family but strictly stronger,
 * so it gets its own tag and a deeper red.
 */
export const THERISING_EVENT_OVERRIDES: Readonly<Record<string, TheRisingEventOverride>> = {
  'attrition-wipe': {
    tag: 'WIPE',
    defaultColour: '#FF3B30',
    colourBlindSafeColour: '#FF4D2E',
  },
};

/** Every event name the palette must cover, in category order. */
export const THERISING_EVENT_NAMES: readonly string[] = THERISING_EVENT_CATEGORIES.flatMap(
  (category) => category.events,
);

/**
 * The colour-independent tag map shared by both palettes.
 *
 * Built from the category defaults, then overlaid with the per-event overrides,
 * so both palettes carry byte-identical tags (parent AC4).
 */
export const THERISING_EVENT_TAGS: Readonly<Record<string, string>> = (() => {
  const tags: Record<string, string> = {};
  for (const category of THERISING_EVENT_CATEGORIES) {
    for (const name of category.events) tags[name] = category.tag;
  }
  for (const [name, override] of Object.entries(THERISING_EVENT_OVERRIDES)) {
    tags[name] = override.tag;
  }
  return tags;
})();

/**
 * Build one palette's flat `eventName → colour` map from the category defaults
 * and per-event overrides.
 */
function buildPaletteColours(
  key: 'defaultColour' | 'colourBlindSafeColour',
): Readonly<Record<string, string>> {
  const colours: Record<string, string> = {};
  for (const category of THERISING_EVENT_CATEGORIES) {
    for (const name of category.events) colours[name] = category[key];
  }
  for (const [name, override] of Object.entries(THERISING_EVENT_OVERRIDES)) {
    colours[name] = override[key];
  }
  return colours;
}

/** Fallback colour for an event name the palette does not map. */
const RISING_EVENT_COLOUR_FALLBACK = '#cccccc';

/** The `Default` palette: the era's green/amber language with a neutral base. */
export const THERISING_DEFAULT_PALETTE: EventLogPalette = {
  id: 'default',
  label: 'Default',
  fallback: RISING_EVENT_COLOUR_FALLBACK,
  colours: buildPaletteColours('defaultColour'),
  tags: THERISING_EVENT_TAGS,
};

/** The `Colour-blind safe` palette: Okabe–Ito hues, contrast-checked. */
export const THERISING_COLOUR_BLIND_SAFE_PALETTE: EventLogPalette = {
  id: 'colour-blind-safe',
  label: 'Colour-blind safe',
  fallback: RISING_EVENT_COLOUR_FALLBACK,
  colours: buildPaletteColours('colourBlindSafeColour'),
  tags: THERISING_EVENT_TAGS,
};

/**
 * The palettes offered by the on-overlay `[ Palette: … ]` cycler, in cycle
 * order. Index 0 is the default, so an unstored preference lands here.
 */
export const THERISING_EVENT_PALETTES: readonly EventLogPalette[] = [
  THERISING_DEFAULT_PALETTE,
  THERISING_COLOUR_BLIND_SAFE_PALETTE,
];
