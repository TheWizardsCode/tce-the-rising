/**
 * 1916: The Rising — help / rules content.
 *
 * The copy lives in `src/help-content.json` so it can be authored and reviewed
 * without touching scene code, and is adapted here into the shared
 * {@link HelpSection} shape consumed by the in-game help panel. The copy states
 * the **contested, own-stack and empty-slot placement split**
 * (RISE-0MVPAAGM3008OJAB; own-stack scope RISE-0MW6M3LBD001PDSW): an
 * **empty** slot is opened in shared-timeline order (non-decreasing death years
 * across the whole board — player *and* adversary cards, so either side's cards
 * constrain an opening placement — with gaps and equal years allowed and
 * illegal slots not highlighted), a slot the **other side already holds** is a
 * **face-off** gated by the contemporary rule alone, so a legal contest may
 * leave the combined row out of date order, and a slot the **placing side
 * already holds** is a **stack target** gated by adult-lifetime overlap alone,
 * so a neighbour's death year never vetoes a stack addition. It also states the
 * **discard** escape hatch (consumes the turn, face-up discard pile, draw again
 * next turn, and **one card or the whole selection** in a single action — a
 * pile click or a drag carrying the selection, exactly as a play does)
 * (RISE-0MVLJE04R001BR4G, RISE-0MW3UHNPI003HUAZ).
 *
 * The copy also states the **contemporary-only contest** rule
 * (RISE-0MVLFQGU7002K8KY, RISE-0MVLKAMKJ0014Y8R): a slot may only be
 * contested by two figures whose adult lifetimes — from the year the figure
 * turns `birth + 20` until its death year, overlapping with boundary years
 * inclusive — could have overlapped (RISE-0MVXW2HRT000GO5E), and the adversary
 * only contests a slot it can win against a contemporary (it never plays into a
 * slot whose occupant it could never have met, even when it would win). The
 * copy deliberately describes no rule the code does not enforce, so every claim
 * stays in lockstep with the single placement gate
 * ({@link ./TheRisingOrdering.evaluatePlacementGate}) that the rules layer and
 * the state machine's `adversary-play` transition share.
 *
 * It also states the **supporting-actors** bonus
 * (RISE-0MVLHZW7B003XEHV, RISE-0MVPWP3VZ008FZ2E): a face-off's champion calls
 * on its immediately adjacent same-side neighbours whose adult windows overlap
 * its own, the bonus is
 * `min(SUPPORT_BONUS_PER_SLOT_CAP, ceil(sum of the helpers' base strengths / 2))`
 * — capped at **+2 per side per slot**
 * (RISE-0MVRN69VD006HXYF, matching
 * {@link ./TheRisingRules.evaluateSupportBonus}) — it is the only face-off
 * modifier (the +1 chronological bonus is retired) and never scores VP — with
 * the worked example the producer confirmed for player-facing copy. Removal of
 * the helpers is the separate **support sweep** ruleset
 * (`VITE_RISING_FACE_OFF_SUPPORT_SWEEP`): the copy names whether this build
 * sweeps a losing or tieing side's contributing supporters through
 * `{{faceOffSupportSweep}}` (interpolated from
 * {@link ./TheRisingSupportSweep.getFaceOffSupportSweep}), exactly as the
 * attrition and timeline-victory copy name theirs, so it never claims the
 * unconditional "helpers are never removed" legacy rule a sweeping build does
 * not play
 * (RISE-0MW0VQ6NL0017E5T, docs slice RISE-0MW3FPNK60006WMY).
 *
 * The same section documents the **per-member support read-out**
 * (RISE-0MWJPCUQY001WV1G, documented by RISE-0MWJP9I3F002SR5B): a stacked
 * helper is named card by card (`+2 (3+3+1)` for a 3/3/1 neighbour) in the
 * panel line and the events log, matching the single representative card the
 * helper-tuck beat animates, while the bonus still reads the stack's summed
 * strength once and a one-member helper still reads its own figure. It also
 * states that support never decides the aftermath — a supported 4 beating an
 * unsupported 3 can still end in a **wipe** under the default attrition
 * ruleset — so the copy never implies the support bonus rescues the champion.
 *
 * The **Stacking** section (RISE-0MVSRUGLB001KNO4, the documentation slice of
 * the card-stacking epic RISE-0MVOHRK1Z008MEN2) documents the shipped stacking
 * rule: same-side cards share a slot when every pair's adult lifetime overlaps
 * (the same window the contemporary rule uses), **one action lays several
 * cards** into a **single** slot atomically, a stack fights as one body with
 * its members' strengths summed plus the support read per
 * stack, the winner scores the losing stack's summed base strength, the
 * **whole losing stack** leaves the board and a stack is one slot occupant.
 * It also states the **contested-slot exception**
 * (RISE-0MVXY28NQ007JTYV, parent RISE-0MVWXDQ16003427T): in a face-off each
 * card of the play need only coexist with the opposing card and the placing
 * side's own stack members, so the play's cards need not coexist with each
 * other, while an uncontested stack keeps the every-pair rule and the
 * "figures who could all have been alive at the same time" invariant.
 * It also records the member-ordering rule (strength descending, later-dying
 * on top, then card id) and the representative-year consequence: because a
 * stack is never removed member by member, an early-dying card riding a
 * later-dying stack-mate survives past its own death year. The copy matches
 * {@link ./TheRisingRules.orderSpiritPlay} and the summed arithmetic the
 * resolver ships, so it never describes a rule the code does not enforce.
 *
 * The **Key Moments** section (RISE-0MWJ74O1E009NYXW, parent
 * RISE-0MWEZ0CMM0077MKM) documents the second card type the shipped rulebook
 * states: each side's **own moments deck** and a draw that may yield **either a
 * figure or a moment**, playing a moment as the turn's **single action** onto a
 * figure **already on the board** (either side's), the moment's strength being
 * **added to that figure's base strength** — so it raises the victory points a
 * losing card concedes and is consumed by loser attenuation and attrition like
 * authored base strength, and a figure reduced to zero leaves the board — the
 * **not-a-face-off-modifier** invariant (it never enters the support bonus or
 * its `+2` per side per slot cap, the only face-off modifier), the
 * **single-person positive-only** and **two-person either-participant**
 * polarity, and that the **adversary plays moments too** under its existing
 * win-first deterministic policy. The How to Play copy carries a short
 * cross-reference to it. Following producer decision Q3=a the section states
 * no moment strength value, no deck card count and no per-figure cap — those
 * stay open design decisions in `docs/key-moments-design.md` — and, because
 * moments are a confirmed core rule rather than a build-time flag, it needs no
 * interpolation value of its own.
 *
 * Dynamic values (the face-off victory-point constant, the board slot count,
 * the hand cap and the active progression mechanic) are interpolated from the
 * live rules constants so the help never drifts from the implementation — the
 * retired Memory/Insight values and the retired death-date clock copy are gone
 * with the confirmed core loop (RISE-0MV75X0CS0059QL1).
 *
 * The **retiring** copy (parent RISE-0MWJNKOGN006RSS0, docs slice
 * RISE-0MWKLL6L80019J1C) names the shipped timeline action with the producer's
 * term throughout: the How to Play turn sentence offers a **retire**, the
 * Controls **Timeline card** entry explains the card-face select then
 * click/drag-to-discard-pile gesture (and that an empty slot area still plays
 * the pending hand selection and a hand card dropped on the player's own slot
 * still stacks), the Discard pile entry notes that retired timeline cards land
 * there face-up, and the Features, Usage Example and Test Plan copy carry the
 * same wording. It states the cost the `retire-spirit` transition enforces —
 * the action spends the turn, the whole **uncontested** stack goes face-up to
 * the discard pile and never returns to the deck, and a contested slot's card
 * is refused with the reason — so the copy never describes a timeline card as
 * immovable except by losing a face-off.
 *
 * The **Progression Mechanics** section documents both build-time mechanics
 * (`progressiveFaceOff` and `instantFaceOff`) and names the mechanic the
 * current build resolves (RISE-0MVM8CU5F00909WK, RISE-0MVPXOG5S007Y1SS), so the
 * copy states only behaviour the build can actually play.
 *
 * The **Face-off Attrition** section (parent RISE-0MVWWBT8Y009FMZ6, docs slice
 * RISE-0MVXY8LN2001657F) documents the attrition aftermath, which is **on by
 * default**: the build-time `VITE_RISING_FACE_OFF_ATTRITION` flag, the winner
 * absorbing the losing stack's summed base strength, weakest-first absorption
 * with removal at zero, the seeded equal-strength tie-break, the mutual wipe,
 * the slot-0 winner that survives and holds the slot, and the two worked
 * examples. It names whether this build plays the ruleset
 * (`{{faceOffAttrition}}`, interpolated from {@link getFaceOffAttrition}) and
 * states that there is no in-game switch, so the copy never invents a Settings
 * toggle and never claims the victor is always untouched. Every rule it states
 * is the arithmetic {@link ./TheRisingRules.resolveBoardFaceOffs} applies.
 *
 * The **Timeline Victory** section (parent RISE-0MW12YSRB007979Y, docs slice
 * RISE-0MW2AYXJZ005NT97) documents the second win condition: the build-time
 * `VITE_RISING_TIMELINE_VICTORY` flag (on by default), a side holding at least
 * one of its **own** characters in every slot winning regardless of the
 * victory-point balance, and the interaction with the end triggers — the wall
 * itself ends the match when a single side completes it (Q2=A), and control is
 * still read at the immobility end. It names whether this build plays
 * the ruleset (`{{timelineVictory}}`, interpolated from
 * {@link getTimelineVictory}), states the both/neither fallback to the
 * canonical victory-point rule (a level standing is a player win, decision D2)
 * and the decisive timeline-control win, and says the end-of-match dialog names
 * the side holding every slot. Every rule it states is the outcome
 * {@link ./TheRisingRules.evaluateMatchOutcome} composes at the end trigger, so
 * the copy never invents a new end condition or a Settings toggle.
 *
 * The second shipped mechanic, `instantFaceOff` (RISE-0MVN2V6YO002AHL4), is
 * documented with its **disposal** and **zone** invariants: a contested slot resolves with
 * the same arithmetic as `progressiveFaceOff`, but every resolved card then
 * leaves the board — the loser to its owner's face-up discard pile, the winner
 * appended to the bottom of its owner's draw deck so it can be drawn and
 * replayed later, leaving a resolved slot outside slot 0 empty. The copy names
 * the shared immobility end condition (a side with no legal action) and the
 * adversary's strategic-sacrifice objective, so the player-facing rules never
 * claim more than {@link ./TheRisingRules} and {@link ./TheRisingAdversary}
 * enforce.
 *
 * Section order follows the Gym scene pattern: Features, Controls, Usage
 * Example and Test Plan, alongside the game-specific How to Play and
 * Win / Loss Conditions sections (AC6).
 *
 * @module src/TheRisingHelpContent
 */

import type { HelpSection } from '@ui/HelpPanel';
import helpContentJson from './help-content.json';
import { ADULT_AGE_MIN } from './TheRisingContent';
import { BOARD_SLOT_COUNT, HAND_CAP } from './TheRisingState';
import { FACE_OFF_VP_PER_STRENGTH } from './TheRisingRules';
import { getFaceOffAttrition } from './TheRisingAttrition';
import { getTimelineVictory } from './TheRisingTimelineVictory';
import { getFaceOffSupportSweep } from './TheRisingSupportSweep';
import { getFaceOffLoserAttenuation } from './TheRisingLoserAttenuation';
import {
  getProgressionMechanic,
  type ProgressionMechanic,
} from './TheRisingProgression';

/**
 * The dynamic values interpolated into the help copy.
 *
 * The Memory/Insight economy is retired by the confirmed core loop (AC2), so
 * the live values are the face-off VP constant, the youngest adult age of the
 * contemporary-only contest rule (RISE-0MVLFQGU7002K8KY; the rule now runs
 * from that age until death, RISE-0MVXW2HRT000GO5E), the board slot count and
 * hand cap the progression copy quotes, and the resolved progression mechanic
 * (RISE-0MVM8CU5F00909WK).
 */
export interface RisingHelpValues {
  /** Victory points the winner of a face-off scores per point of the loser's strength. */
  readonly faceOffVpPerStrength: number;
  /** Youngest age at which a figure can contest a slot ({@link ADULT_AGE_MIN}). */
  readonly adultAgeMin: number;
  /** Slots on the shared timeline board ({@link BOARD_SLOT_COUNT}). */
  readonly boardSlotCount: number;
  /** Cards a hand may hold ({@link HAND_CAP}). */
  readonly handCap: number;
  /** The progression mechanic this build plays (the resolved build-time flag). */
  readonly progressionMechanic: ProgressionMechanic;
  /**
   * Whether this build plays the attrition face-off ruleset.
   *
   * Resolved from {@link getFaceOffAttrition} so the copy names the ruleset the
   * build actually plays, exactly as the progression copy names its mechanic
   * (parent RISE-0MVWWBT8Y009FMZ6, docs slice RISE-0MVXY8LN2001657F).
   */
  readonly faceOffAttrition: 'enabled' | 'disabled';
  /**
   * Whether this build plays the timeline-victory win condition.
   *
   * Resolved from {@link getTimelineVictory} so the copy names the ruleset the
   * build actually plays, exactly as the attrition copy names its ruleset
   * (parent RISE-0MW12YSRB007979Y, docs slice RISE-0MW2AYXJZ005NT97).
   */
  readonly timelineVictory: 'enabled' | 'disabled';
  /**
   * Whether this build sweeps a defeated side's contributing supporters.
   *
   * Resolved from {@link getFaceOffSupportSweep} so the copy names the ruleset
   * the build actually plays, exactly as the attrition and timeline-victory copy
   * name theirs (parent RISE-0MW0VQ6NL0017E5T, docs slice
   * RISE-0MW3FPNK60006WMY). With it on (the default) a losing or tieing side's
   * contributing adjacent-slot supporters leave with the champion; with it off
   * the legacy ruleset keeps them.
   */
  readonly faceOffSupportSweep: 'enabled' | 'disabled';
  /**
   * Whether this build attenuates a defeated side's participating cards instead
   * of sweeping them.
   *
   * Resolved from {@link getFaceOffLoserAttenuation} so the copy names the
   * ruleset the build actually plays, exactly as the attrition, timeline-victory
   * and support-sweep copy name theirs (parent RISE-0MW7VGD1X0024R2X). With it
   * on (the default) a lost face-off reduces the losing side's participating
   * cards rather than removing them; with it off the legacy whole-stack removal
   * and support sweep apply.
   */
  readonly faceOffLoserAttenuation: 'enabled' | 'disabled';
}

/** A value that can be interpolated into the help copy. */
type HelpValue = number | string;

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
    faceOffVpPerStrength: FACE_OFF_VP_PER_STRENGTH,
    adultAgeMin: ADULT_AGE_MIN,
    boardSlotCount: BOARD_SLOT_COUNT,
    handCap: HAND_CAP,
    progressionMechanic: getProgressionMechanic(),
    faceOffAttrition: getFaceOffAttrition() ? 'enabled' : 'disabled',
    timelineVictory: getTimelineVictory() ? 'enabled' : 'disabled',
    faceOffSupportSweep: getFaceOffSupportSweep() ? 'enabled' : 'disabled',
    faceOffLoserAttenuation: getFaceOffLoserAttenuation() ? 'enabled' : 'disabled',
  };
}

/**
 * Replace `{{key}}` placeholders in `text` with the supplied values.
 *
 * Values may be numbers or strings (the active progression mechanic is a
 * string), so the copy can name the mechanic this build plays. Unknown
 * placeholders are left untouched, so adding a value later is safe.
 */
export function interpolateHelpText(
  text: string,
  values: Partial<Record<keyof RisingHelpValues, HelpValue>>,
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
