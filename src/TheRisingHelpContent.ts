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
 * It also states the **supporting-actors** contribution
 * (RISE-0MVLHZW7B003XEHV, RISE-0MVPWP3VZ008FZ2E): a face-off's champion calls
 * on its immediately adjacent same-side neighbours whose adult windows overlap
 * its own, and each contributes its **full summed base strength** — there is no
 * cap and no halving (parent RISE-0MWJO7YPR008DITC AC1, matching
 * {@link ./TheRisingRules.evaluateSupportBonus}). The contribution is part of
 * the side's total **and** of the damage it deals, so supporting cards are
 * active participants rather than passive modifiers. It is the only face-off
 * modifier (the +1 chronological bonus is retired) and never scores VP by
 * itself — with the worked example the producer confirmed for player-facing
 * copy. Removal of the helpers is the separate **support sweep** ruleset
 * (`VITE_RISING_FACE_OFF_SUPPORT_SWEEP`): the copy names whether this build
 * sweeps a losing or tieing side's contributing supporters through
 * `{{faceOffSupportSweep}}` (interpolated from
 * {@link ./TheRisingSupportSweep.getFaceOffSupportSweep}), exactly as the
 * timeline-victory copy names its ruleset, so it never claims the
 * unconditional "helpers are never removed" legacy rule a sweeping build does
 * not play
 * (RISE-0MW0VQ6NL0017E5T, docs slice RISE-0MW3FPNK60006WMY).
 *
 * The same section documents the **per-member support read-out**
 * (RISE-0MWJPCUQY001WV1G, documented by RISE-0MWJP9I3F002SR5B): a stacked
 * helper is named card by card (`+5 (3+1+1)` for a 3/1/1 neighbour) in the
 * panel line and the events log, matching the arena, which stages every
 * member of that stack, while the contribution still reads the stack's
 * summed base strength once and a one-member helper still reads its own figure.
 * It also states that support is part of the **damage exchange**, not a rescue:
 * the contributed strength is dealt to the opponent and the helper can be
 * removed by the damage it absorbs (or by the support sweep), so the copy never
 * implies the support contribution rescues the champion.
 *
 * The **Confirming a Face-Off** section (RISE-0MXUB0WG8005GSU5, the docs slice
 * of RISE-0MXU9ZQ8Q004QFNP) documents the presentation-only staging and
 * confirmation stage a player-initiated contest goes through: both sides'
 * contributing supporting cards are staged at the contested slot from the rules
 * records, fanned out side by side around the slot so every participating card
 * stays visible (its sliver, strength badge and tilt), and only once they have
 * settled is `Initiate Face-Off?` asked in a
 * compact, scrim-free dialog placed below the staged cards so they stay visible
 * (RISE-0MY64FNEJ002XHLK). `No` returns every staged card and spends nothing
 * (no turn, no state, no transcript, no autosave write) while `Yes` continues
 * through the existing sequence. The copy states no rule and no balance value —
 * the gate decides only *whether* a contest the player starts happens.
 *
 * The **Stacking** section (RISE-0MVSRUGLB001KNO4, the documentation slice of
 * the card-stacking epic RISE-0MVOHRK1Z008MEN2) documents the shipped stacking
 * rule: same-side cards share a slot when every pair's adult lifetime overlaps
 * (the same window the contemporary rule uses), **one action lays several
 * cards** into a **single** slot atomically, a stack fights as one body with
 * its members' strengths summed plus the support read per
 * stack, the winner scores the summed base strength of the opposing cards the
 * resolution removed, the **losing contested stack** leaves the board whole and
 * a stack is one slot occupant.
 * It also states the **contested-slot exception**
 * (RISE-0MVXY28NQ007JTYV, parent RISE-0MVWXDQ16003427T): in a face-off each
 * card of the play need only coexist with the opposing card and the placing
 * side's own stack members, so the play's cards need not coexist with each
 * other, while an uncontested stack keeps the every-pair rule and the
 * "figures who could all have been alive at the same time" invariant.
 * It also records the member-ordering rule (strength descending, later-dying
 * on top, then card id) and the representative-year consequence: because a
 * defeated stack leaves whole, an early-dying card riding a later-dying
 * stack-mate survives past its own death year. The copy matches
 * {@link ./TheRisingRules.orderSpiritPlay} and the summed arithmetic the
 * resolver ships, so it never describes a rule the code does not enforce.
 *
 * The **Key Moments** section (RISE-0MWJ74O1E009NYXW, parent
 * RISE-0MWEZ0CMM0077MKM) documents the second card type the shipped rulebook
 * states: each side's **own moments deck** and a draw that may yield **either a
 * figure or a moment**, playing a moment as the turn's **single action** onto a
 * **timeline slot** under the character placement gate (its authored year is a
 * single-year window, so it may open an empty slot or join the owner's slot but
 * never an enemy-held slot), the moment's authored value being **added to every
 * allied character on that slot**, the card's own-side **key figure** doubling
 * its printed base strength in place of that bonus, and a two-person moment's
 * opposing **named enemy** losing the authored value (a single-person moment
 * names no enemy), a **concession** moment being a spirit-side card naming one
 * adversary actor whose slot aura lifts every allied spirit and shaves the
 * value from **every adversary on the slot** — so it raises the victory points a losing card concedes and
 * is consumed by the face-off damage exchange like authored base strength,
 * and a figure reduced to zero leaves the board — a moment's
 * **not-a-character** status (it never counts towards the whole-timeline wall
 * victory and never enters the support bonus), the **single-person
 * positive-only**, **two-person** and **concession** polarity, the one-moment-per-slot cap, the
 * **no-battle sweep** (an enemy placement onto a slot holding a moment and no
 * allied characters moves it face-up to its owner's discard pile with no
 * face-off; a moment on a defended slot is not swept, and a moment whose last
 * ally leaves stays inert until the next placement), and that the **adversary
 * plays moments too** under its existing win-first deterministic policy. The How to Play copy carries a short cross-reference to
 * it. Because moments are a confirmed core rule rather than a build-time flag,
 * the section needs no interpolation value of its own.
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
 * The **Progression Mechanics** section documents the single selectable
 * build-time mechanic, `progressiveFaceOff`, and names the mechanic the current
 * build resolves (RISE-0MVM8CU5F00909WK, RISE-0MVPXOG5S007Y1SS), so the copy
 * states only behaviour the build can actually play.
 *
 * The **Face-off Damage Exchange** section (parent RISE-0MWKP0SOS003607R)
 * documents the symmetric aftermath, which is the same in every build: both
 * sides deal their participating strength, incoming damage is absorbed by the
 * contested champion stack first and then spills to contributing supporters,
 * a member reduced to zero leaves play (a supporter individually) and a
 * survivor keeps its reduced strength, with a seeded equal-strength tie-break.
 * It states that there is no in-game switch, so the copy never invents a
 * Settings toggle and never claims the winner is always untouched. Every rule
 * it states is the arithmetic
 * {@link ./TheRisingRules.resolveBoardFaceOffs} applies.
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
 * `instantFaceOff` is **retired, not retuned** (parent RISE-0MWZ7P7WC006JTFE),
 * so the player-facing copy no longer documents it: a build that still sets the
 * value plays `progressiveFaceOff` with a retirement diagnostic, and the
 * retained internal disposal and zone paths are measurement-only and never
 * reachable from a shipped build. The ruling, the lever frontier, the retained
 * evidence and the reversal path are recorded in
 * `docs/balance/instantFaceOff-retirement-decision.md`, so the help copy can
 * never present the retired mechanic as a current one.
 *
 * The **turn-draw** copy (parent RISE-0MXN027SG002QVJ9, docs slice
 * RISE-0MXN5PEA7004T4E8) documents the shipped default from the parent epic's
 * End turn button and automatic turn-start draw: each player turn opens with
 * the front card already drawn when the hand is below the cap and the deck is
 * not empty, the parked turn keeps the whole action window (play, discard,
 * retire, move a timeline stack, play a moment) and is settled by one of those
 * actions or the HUD **End turn** pass (the "nothing worth placing" escape
 * hatch, which never draws and never moves a card), and the legacy manual-draw
 * ruleset keeps the deck click with no End turn button. The copy names the ruleset this build
 * plays through `{{turnDraw}}` (interpolated from {@link getTurnDraw}),
 * exactly as the timeline-victory and support-sweep copy names theirs, so it
 * never describes a ruleset the build does not play.
 *
 * The **Right-click Menu** section (RISE-0MWO84H4V000ESXO, parent
 * RISE-0MWNEC7QC003KN5W) documents the pointer menu the sibling items build:
 * right-clicking a hand card or a player timeline stack shows the same details
 * the tooltip composes plus only the actions the rules allow — *Play to Slot N*
 * (1-based labels, so Slot 1 is timeline index 0) and *Discard* for a hand
 * card, *Move up* / *Move down* and *Discard* (retire) for a whole stack —
 * which slot each move direction targets (*Move up* moves the stack one slot
 * to the **right** — the next higher-numbered slot, a later time period;
 * *Move down* one slot to the **left** — the next lower-numbered one, an
 * earlier time period) — and
 * applying one performs the same transition, undo step and settle as the
 * equivalent click or drag. It also names every dismissal path (Escape, an
 * outside click, another card, a repaint or the card leaving play, blur or a
 * hidden tab), the viewport clamp, and that right-click never drags, selects,
 * arms a stack or spends a turn. It is the player-facing counterpart of
 * {@link ./TheRisingContextMenu} and the engine's shared menu component
 * (`ui/ContextMenu`: `ContextMenuView` / `ContextMenuSceneController`), and the
 * copy names only actions those modules derive from the shared legality seams.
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
import { getTimelineVictory } from './TheRisingTimelineVictory';
import { getFaceOffSupportSweep } from './TheRisingSupportSweep';
import { getTurnDraw } from './TheRisingTurnDraw';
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
  /** Victory points the winner scores per point of removed opposing base strength. */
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
   * Whether this build plays the timeline-victory win condition.
   *
   * Resolved from {@link getTimelineVictory} so the copy names the ruleset the
   * build actually plays (parent RISE-0MW12YSRB007979Y, docs slice
   * RISE-0MW2AYXJZ005NT97).
   */
  readonly timelineVictory: 'enabled' | 'disabled';
  /**
   * Whether this build sweeps a defeated side's contributing supporters.
   *
   * Resolved from {@link getFaceOffSupportSweep} so the copy names the ruleset
   * the build actually plays, exactly as the timeline-victory copy names its
   * ruleset (parent RISE-0MW0VQ6NL0017E5T, docs slice
   * RISE-0MW3FPNK60006WMY). With it on (the default) a losing or tieing side's
   * contributing adjacent-slot supporters leave with the champion; with it off
   * the legacy ruleset keeps them.
   */
  readonly faceOffSupportSweep: 'enabled' | 'disabled';
  /**
   * Whether this build plays the turn-draw ruleset.
   *
   * Resolved from {@link getTurnDraw} so the copy names the draw ruleset the
   * build actually plays (parent RISE-0MXN027SG002QVJ9, docs slice
   * RISE-0MXN5PEA7004T4E8). With it on (the default) each player turn opens
   * with the draw already done and the **End turn** pass (between the timeline and your hand) is available;
   * with it off the legacy manual-draw ruleset keeps the deck click and has no
   * End turn button.
   */
  readonly turnDraw: 'enabled' | 'disabled';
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
    timelineVictory: getTimelineVictory() ? 'enabled' : 'disabled',
    faceOffSupportSweep: getFaceOffSupportSweep() ? 'enabled' : 'disabled',
    turnDraw: getTurnDraw() ? 'enabled' : 'disabled',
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
