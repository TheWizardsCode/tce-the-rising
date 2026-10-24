/**
 * 1916: The Rising — help / rules content.
 *
 * The copy lives in `src/help-content.json` so it can be authored and reviewed
 * without touching scene code, and is adapted here into the shared
 * {@link HelpSection} shape consumed by the in-game help panel. The copy states
 * the **ordered-placement** rule (non-decreasing death years per side, gaps and
 * equal years allowed, illegal slots not highlighted) and the **discard**
 * escape hatch (consumes the turn, face-up discard pile, draw again next turn,
 * legal during the grace turn where it ends the round)
 * (RISE-0MVLJE04R001BR4G). Dynamic values (the clock years and the face-off
 * victory-point constant) are interpolated from the live rules constants so
 * the help never drifts from the implementation — the retired Memory/Insight
 * values are gone with the confirmed core loop (RISE-0MV75X0CS0059QL1).
 *
 * Section order follows the Gym scene pattern: Features, Controls, Usage
 * Example and Test Plan, alongside the game-specific How to Play and
 * Win / Loss Conditions sections (AC6).
 *
 * @module src/TheRisingHelpContent
 */

import type { HelpSection } from '@ui/HelpPanel';
import helpContentJson from './help-content.json';
import { RISING_FINAL_YEAR, RISING_START_YEAR } from './TheRisingState';
import { FACE_OFF_VP_PER_STRENGTH } from './TheRisingRules';

/**
 * The dynamic values interpolated into the help copy.
 *
 * The Memory/Insight economy is retired by the confirmed core loop (AC2), so
 * the only live values are the clock years and the face-off VP constant.
 */
export interface RisingHelpValues {
  /** The starting clock year. */
  readonly startYear: number;
  /** The final clock year (1916). */
  readonly finalYear: number;
  /** Victory points the winner of a face-off scores per point of the loser's strength. */
  readonly faceOffVpPerStrength: number;
}

/** A raw help section as authored in `help-content.json`. */
interface RawHelpSection {
  readonly heading: string;
  readonly body: string;
}

/** The parsed shape of `help-content.json`. */
interface RawHelpContent {
  readonly version: number;
  readonly sections: readonly RawHelpSection[];
}

/** The default interpolation values. */
export function defaultRisingHelpValues(): RisingHelpValues {
  return {
    startYear: RISING_START_YEAR,
    finalYear: RISING_FINAL_YEAR,
    faceOffVpPerStrength: FACE_OFF_VP_PER_STRENGTH,
  };
}

/**
 * Replace `{{key}}` placeholders in `text` with the supplied values.
 *
 * Unknown placeholders are left untouched, so adding a value later is safe.
 */
export function interpolateHelpText(
  text: string,
  values: Partial<Record<keyof RisingHelpValues, number>>,
): string {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = values[key as keyof RisingHelpValues];
    return value === undefined ? match : String(value);
  });
}

/**
 * Build the ordered help sections from the JSON copy, interpolating the
 * supplied dynamic values.
 */
export function buildRisingHelpSections(
  values: RisingHelpValues = defaultRisingHelpValues(),
): HelpSection[] {
  const content = helpContentJson as RawHelpContent;
  return content.sections.map((section) => ({
    heading: section.heading,
    body: interpolateHelpText(section.body, values),
  }));
}

/** The help sections. */
export const THERISING_HELP_SECTIONS: readonly HelpSection[] = buildRisingHelpSections();

/** The heading of every section, in order, as authored in the JSON. */
export const THERISING_HELP_HEADINGS: readonly string[] = (
  helpContentJson as RawHelpContent
).sections.map((section) => section.heading);
