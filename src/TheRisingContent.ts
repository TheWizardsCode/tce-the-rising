/**
 * 1916: The Rising — content and data model.
 *
 * Defines the typed spirit roster (figures), the seven era chapters, the
 * first-person testimonies used by the conversation mechanic, and the
 * published source citations behind them. This module is deliberately
 * renderer-free so it can be consumed headlessly by the rules, economy,
 * transcript and scene layers.
 *
 * Everything here is data plus pure validation/selection helpers:
 * - {@link ROSTER} is the shipped roster.
 * - {@link ADVERSARIES} is the shipped adversary deck (mirrored from
 *   `src/data/adversaries.json`), paired 1:1 with the spirits.
 * - {@link SOURCES} is the structured citation table (mirrored from
 *   `src/data/sources.json`).
 * - {@link SPIRIT_STRENGTHS} is the authored spirit-strength table (mirrored
 *   from `src/data/spirit-strengths.json`) that {@link SPIRITS} merges into
 *   each spirit, so the balance tool can rewrite strengths as data.
 * - {@link MOMENT_CARDS} is the shipped key-moments deck (mirrored from
 *   `src/data/moments.json`), tagged per side so the deck plumbing can deal
 *   each side its own moments deck.
 * - {@link validateRoster} and {@link validateAdversaries} enforce the content
 *   contracts, and {@link validateMomentCards} enforces the moment-card
 *   contract. **The two decks form one id namespace:** every spirit id and
 *   every adversary id must identify exactly one figure, so
 *   {@link validateAdversaries} rejects (`id-collides-with-spirit`) an
 *   adversary whose id equals a supplied spirit id, and
 *   {@link validateMomentCards} resolves every moment figure against the
 *   shared namespace.
 * - {@link findFigure} (behind {@link adultWindow} and {@link lifetimesOverlap})
 *   resolves a spirit before an adversary, so an id is only unambiguous while
 *   the namespace stays free of cross-deck collisions.
 * - {@link selectSpirits} performs the seeded, reproducible subset draw used
 *   by demo and headless runs.
 *
 * **Birth-year semantics.** Every dated figure carries a {@link DateRange}
 * whose `from` is the birth year — the documented year of birth, or an
 * estimate flagged by `birthEstimated` and shown circa-marked in the label —
 * and whose `to` is the death year. {@link adultWindow} and
 * {@link lifetimesOverlap} derive the adult window `birth + 20` → `death`
 * (boundary years inclusive) that the symmetric coexistence gate in the rules
 * and state layers consumes (RISE-0MVLFQGU7002K8KY, RISE-0MVXW2HRT000GO5E).
 *
 * @module TheRisingContent
 */

import { createSeededRng } from '@core-engine/SeededRng';
import { shuffleArray } from '@card-system';
import sourcesJson from './data/sources.json';
import adversariesJson from './data/adversaries.json';
import spiritStrengthsJson from './data/spirit-strengths.json';
import momentsJson from './data/moments.json';

/** Minimum number of spirit cards every era chapter must define. */
export const REQUIRED_SPIRITS_PER_ERA = 3;

/** Minimum number of testimonies every spirit card must define. */
export const REQUIRED_TESTIMONIES_PER_SPIRIT = 3;

/** Minimum admissible spirit strength in a face-off (weak). */
export const MIN_SPIRIT_STRENGTH = 1;

/** Maximum admissible spirit strength in a face-off (strong). */
export const MAX_SPIRIT_STRENGTH = 3;

/** Earliest year of the game's historical timeline (the Norman landings). */
export const TIMELINE_START_YEAR = 1169;

/** Latest year of the game's historical timeline (the Easter Rising). */
export const TIMELINE_END_YEAR = 1916;

/** Weakest admissible adversary strength. */
export const MIN_ADVERSARY_STRENGTH = 1;

/** Strongest admissible adversary strength. */
export const MAX_ADVERSARY_STRENGTH = 3;

/** Youngest age at which a figure could contest a timeline slot (inclusive). */
export const ADULT_AGE_MIN = 20;

/** Spirit strength in a face-off: 1 (weak) to 3 (strong). */
export type SpiritStrength = 1 | 2 | 3;

/** The kinds of published source the game accepts for attribution. */
export type SourceKind = 'book' | 'paper' | 'archive';

/** A published, citable source (book, scholarly chapter/paper, or archive). */
export interface Source {
  /** Stable identifier referenced by {@link SourceRef}. */
  readonly id: string;
  /** Title of the work. */
  readonly title: string;
  /** Author or editor(s). */
  readonly author: string;
  /** Year of publication (or of the edition consulted). */
  readonly year: number;
  /** Source category. */
  readonly kind: SourceKind;
  /** Publisher, journal or archive. */
  readonly publisher?: string;
  /** Public URL, where the source is available online. */
  readonly url?: string;
  /** ISBN, where applicable. */
  readonly isbn?: string;
}

/** A reference from a spirit or testimony into the source table. */
export interface SourceRef {
  /** The {@link Source} `id` this reference resolves to. */
  readonly id: string;
  /** Optional pointer within the source (chapter, page, catalogue number). */
  readonly locator?: string;
}

/**
 * A documented date range for a figure: birth–death where known, otherwise the
 * figure's attested active period.
 */
export interface DateRange {
  /**
   * Lower bound: the figure's birth year (its documented year of birth, or an
   * estimate flagged by {@link DateRange.birthEstimated}).
   */
  readonly from: number;
  /** Upper bound: death year, or the end of the documented active period. */
  readonly to: number;
  /** Human-readable display label, e.g. `c. 1110–1171`. */
  readonly label: string;
  /**
   * Whether {@link DateRange.from} is an estimate rather than a documented
   * birth year. Optional and false by default for documented figures.
   *
   * The flag and the display label must agree in both directions: an estimated
   * birth year is always displayed circa-marked (a `c. ` prefix), and a
   * circa-marked birth year is always an estimate, so the card never presents
   * a guess as a record and never hedges a record as a guess. Validation
   * enforces that agreement.
   */
  readonly birthEstimated?: boolean;
}

/**
 * The death year of a dated figure — its `dateRange.to`.
 *
 * Both {@link Spirit} and {@link Adversary} carry a documented `dateRange`,
 * so this single helper is the source of the death-year value the confirmed
 * shared-board ordering rule operates on. The
 * canonical placement layout is retired (RISE-0MV75X0CS0059QL1), so `to` is
 * the death date used by the shared-board rules.
 *
 * @param figure A spirit or adversary with a documented date range.
 */
export function deathYear(figure: { readonly dateRange: DateRange }): number {
  return figure.dateRange.to;
}

/** A first-person period clue revealed by the conversation mechanic. */
export interface Testimony {
  /** The question the player puts to the spirit. */
  readonly question: string;
  /** The spirit's answer — the period clue. */
  readonly answer: string;
  /** Attribution for the answer's historical claim. */
  readonly source: SourceRef;
}

/** A single historical figure the player can meet. */
export interface Spirit {
  /** Stable identifier (unique across the roster). */
  readonly id: string;
  /** Full name as used on the card face. */
  readonly name: string;
  /** Common or anglicised name. */
  readonly commonName: string;
  /** The era chapter this spirit belongs to. */
  readonly eraId: string;
  /** Documented date range. */
  readonly dateRange: DateRange;
  /** One-line introduction shown before the conversation. */
  readonly summary: string;
  /** The spirit's primary historical reference. */
  readonly primaryReference: SourceRef;
  /** The spirit's strength in a face-off (1 = weak, 3 = strong).
   * Values are chosen to make face-offs non-trivial without guaranteeing
   * placement-bonus triviality.
   */
  readonly strength: SpiritStrength;
  /** The first-person testimonies (at least {@link REQUIRED_TESTIMONIES_PER_SPIRIT}). */
  readonly testimonies: readonly Testimony[];
}

/** An era chapter of the timeline, grouping its ordered spirits. */
export interface Era {
  /** Stable identifier (unique across the roster). */
  readonly id: string;
  /** Chapter title. */
  readonly title: string;
  /** Start year of the era's span. */
  readonly from: number;
  /** End year of the era's span. */
  readonly to: number;
  /** Short description of the era. */
  readonly description: string;
  /** Spirit ids in chronological order (oldest first). */
  readonly spiritIds: readonly string[];
}

/** The complete roster: era chapters plus the flat spirit list. */
export interface Roster {
  readonly eras: readonly Era[];
  readonly spirits: readonly Spirit[];
}

/** An adversary's strength on a three-point scale (weak → strong). */
export type AdversaryStrength = 1 | 2 | 3;

/**
 * An adversary card: a historical counterpart drawn from the same 1169–1916
 * timeline as the spirits and paired 1:1 with the spirit that canonically
 * counters it.
 */
export interface Adversary {
  /** Stable identifier (unique across the deck). */
  readonly id: string;
  /** Full name as used on the card face. */
  readonly name: string;
  /** Common or anglicised name. */
  readonly commonName: string;
  /** The era chapter this adversary belongs to. */
  readonly eraId: string;
  /** Documented date range, within the 1169–1916 timeline. */
  readonly dateRange: DateRange;
  /** Adversary strength (1 = weak, 3 = strong) driving the VP model. */
  readonly strength: AdversaryStrength;
  /** One-line description shown on the adversary card. */
  readonly summary: string;
  /** The spirit id that canonically counters this adversary (1:1 pairing). */
  readonly counterSpiritId: string;
  /** The adversary's primary historical reference. */
  readonly primaryReference: SourceRef;
}

/** The full adversary deck in authored (pre-shuffle) order. */
export type AdversaryDeck = readonly Adversary[];

/**
 * Whether a moment is single-person (positive-only), two-person (played on
 * either participant, with `+N` on the spirit and `−N` on the adversary), or
 * concession (a spirit-side moment naming one adversary actor: every allied
 * spirit on the slot gains `+value` and every adversary there loses `−value`).
 */
export type MomentPolarity = 'single' | 'two-person' | 'concession';

/** Which side's moments deck a moment card belongs to. */
export type MomentSide = 'spirit' | 'adversary';

/**
 * A moment's strength magnitude, in the confirmed 1–2 range on the existing
 * 1–3 figure scale (a `+3` moment would duplicate the top of the figure scale
 * and inflate face-off totals — see `docs/key-moments-design.md`).
 */
export type MomentValue = 1 | 2;

/** Weakest admissible moment value. */
export const MIN_MOMENT_VALUE = 1;

/** Strongest admissible moment value. */
export const MAX_MOMENT_VALUE = 2;

/**
 * Fewest moment cards a side's moments deck may ship. Moments stay scarcer
 * than the 68 figures per side (producer decision Q1 for the key-moments
 * content item, RISE-0MWJ74D7Z001TDJ3).
 */
export const MIN_MOMENT_CARDS_PER_SIDE = 10;

/**
 * Most moment cards a side's moments deck may ship. Moments stay scarcer
 * than the 68 figures per side (producer decision Q1 for the key-moments
 * content item, RISE-0MWJ74D7Z001TDJ3).
 */
export const MAX_MOMENT_CARDS_PER_SIDE = 15;

/**
 * A key-moments card: a sourced historical moment placed onto a timeline slot
 * (`docs/key-moments-design.md`). Bound to a slot, it lifts every allied
 * character there by its authored `value`, doubles the printed strength of its
 * own-side key figure in place of that bonus, and shaves the value from a
 * two-person moment's named enemy on the opposing side. A **concession** moment
 * is a spirit-side card naming one adversary actor: every allied spirit on the
 * slot gains `+value` (no key figure doubles) and every adversary on the slot
 * loses `value`. Played as the turn's single action under the single-year
 * placement window; a single-person moment is positive-only.
 */
export interface MomentCard {
  /** Stable identifier (unique across the deck). */
  readonly id: string;
  /** Short card title. */
  readonly title: string;
  /** The historical moment text. */
  readonly text: string;
  /**
   * The historical year of the moment: the single year the timeline gate
   * reads for a slot placement (`[year, year]`, with no adult offset). A
   * positive whole year (the start year of a range such as "1171–1172").
   */
  readonly year: number;
  /**
   * The figure(s) involved, resolved against the shared spirit/adversary id
   * namespace: exactly one for a {@link MomentPolarity.single} moment, two —
   * one spirit and one adversary — for a {@link MomentPolarity.two-person}
   * moment, and exactly one **adversary** actor for a
   * {@link MomentPolarity.concession} moment (a spirit-side card naming the
   * historical adversary whose change of heart the moment records). A figure
   * may appear on at most one moment card.
   */
  readonly figures: readonly string[];
  /**
   * The authored strength magnitude (1–2) of the slot aura: every allied
   * character on the moment's slot gains `+value`, the key figure doubles its
   * own printed strength in place of that bonus, and a two-person moment's
   * named enemy loses `value` when it stands on the slot's opposing side.
   */
  readonly value: MomentValue;
  /** Single-person (positive-only), two-person (`+N` spirit / `−N` adversary), or concession (allies `+N` / adversaries `−N` on the slot). */
  readonly polarity: MomentPolarity;
  /** Which side's moments deck this card belongs to (spirit or adversary). */
  readonly side: MomentSide;
  /** The moment's primary historical reference. */
  readonly primaryReference: SourceRef;
}

/** The full moment deck (both sides; a side's deck is the cards with its {@link MomentCard.side}). */
export type MomentDeck = readonly MomentCard[];

/**
 * The id prefix every moment id shares, so a moment id is always
 * distinguishable from a spirit or adversary id at a glance. The shipped
 * deck (`src/data/moments.json`) and the fixture moments in the moment
 * plumbing tests both use this prefix.
 */
export const MOMENT_ID_PREFIX = 'moment-';

/**
 * Whether an id belongs to the moment namespace (never a figure id).
 *
 * The moment deck and the figure decks form **separate** namespaces: a moment
 * id always opens with {@link MOMENT_ID_PREFIX}, while a spirit or adversary
 * id never does. `validateMomentCards` additionally rejects a moment id that
 * collides with a figure id (`moment-id-collides-with-figure`), so this
 * predicate and the collision guard together keep {@link findMomentById} and
 * {@link findFigureById} from ever resolving across the boundary.
 */
export function isMomentId(id: string): boolean {
  return id.startsWith(MOMENT_ID_PREFIX);
}

/**
 * An inclusive window of years in which a figure was old enough to contest a
 * timeline slot: `[birthYear + ADULT_AGE_MIN, deathYear]` — from the year the
 * figure turns {@link ADULT_AGE_MIN} until its death year, with no upper age
 * cap (RISE-0MVXW2HRT000GO5E).
 *
 * `from > to` denotes an empty window — a figure who died before reaching
 * {@link ADULT_AGE_MIN} could never contest a slot.
 */
export interface AdultWindow {
  /** First year the figure was old enough to contest a slot (inclusive). */
  readonly from: number;
  /** Last year the figure was alive (inclusive) — its death year. */
  readonly to: number;
}

/**
 * Compute a figure's adult window from its birth and death years.
 *
 * Pure and renderer-free. The window runs from the year the figure turns
 * {@link ADULT_AGE_MIN} until its death year — there is no upper age cap, so a
 * long-lived figure stays contestable to the end of its life
 * (RISE-0MVXW2HRT000GO5E). The window is inclusive at both ends, and an empty
 * window (a death before {@link ADULT_AGE_MIN}) is returned as `from > to`
 * rather than being hidden, so callers can reason about it explicitly.
 *
 * @param birthYear The figure's birth year.
 * @param deathYear The figure's death year.
 * @returns The inclusive adult window.
 */
export function adultWindowFromYears(birthYear: number, deathYear: number): AdultWindow {
  return {
    from: birthYear + ADULT_AGE_MIN,
    to: deathYear,
  };
}

/**
 * Whether two adult windows share at least one year — the **single**
 * definition of "contemporary" (RISE-0MVSRU9I8005A4PU).
 *
 * The windows are inclusive intervals, so a shared **boundary year** counts as
 * an overlap; an empty window (`from > to`, a figure who died before reaching
 * {@link ADULT_AGE_MIN}) never overlaps anything. Because the windows are
 * contiguous, requiring pairwise overlap across a set of figures is equivalent
 * to requiring **one year in which every one of them was an adult** — which is
 * exactly the stacking rule's "figures who could all have been alive at the
 * same time".
 *
 * Every consumer routes through this helper — {@link lifetimesOverlap},
 * `boardCardsCoexist` and `mayContestFigures` in `./TheRisingOrdering`, and
 * therefore the placement gate, the stacking eligibility rule and the
 * contested-slot rule — so there is exactly one place the overlap is decided.
 * Pure and renderer-free.
 *
 * @param a The first figure's inclusive adult window.
 * @param b The second figure's inclusive adult window.
 * @returns `true` when the two windows intersect (boundary years inclusive).
 */
export function adultWindowsOverlap(a: AdultWindow, b: AdultWindow): boolean {
  if (a.from > a.to || b.from > b.to) {
    return false;
  }
  return a.from <= b.to && b.from <= a.to;
}

/**
 * Resolve a figure id (spirit or adversary) to the figure itself.
 *
 * Search order is spirits first; that order is only unambiguous because the
 * two decks share one id namespace and `validateAdversaries` rejects an
 * adversary id that collides with a spirit id (`id-collides-with-spirit`).
 *
 * @returns The matching spirit or adversary, or `undefined` for an unknown id.
 */
function findFigure(
  figureId: string,
  roster: Roster,
  deck: AdversaryDeck,
): Spirit | Adversary | undefined {
  return (
    roster.spirits.find((spirit) => spirit.id === figureId) ??
    deck.find((adversary) => adversary.id === figureId)
  );
}

/**
 * Resolve a figure id (spirit or adversary) to the figure itself.
 *
 * The public form of the shared-namespace lookup: a moment names its
 * participants as figure ids only (`MomentCard.figures`), so the moment face and
 * tooltip resolve the figure's side and display name through this one helper
 * (`RISE-0MWJ74HD700475S1` AC3, AC5). Spirits are searched before adversaries;
 * that order is only unambiguous because `validateAdversaries` rejects a
 * cross-deck id collision.
 *
 * @param figureId The spirit or adversary id.
 * @param roster   The roster to search (defaults to {@link ROSTER}).
 * @param deck     The adversary deck to search (defaults to {@link ADVERSARIES}).
 * @returns The matching spirit or adversary, or `undefined` for an unknown id.
 */
export function findFigureById(
  figureId: string,
  roster: Roster = ROSTER,
  deck: AdversaryDeck = ADVERSARIES,
): Spirit | Adversary | undefined {
  return findFigure(figureId, roster, deck);
}

/**
 * Resolve a moment id to the moment card itself.
 *
 * The moment deck's own lookup — the mirror of {@link findFigureById} for the
 * moment namespace. A hand/deck/board consumer holding a composed draw stream
 * (figure ids and moment ids mixed) resolves a moment through this helper and
 * a figure through {@link findFigureById}; neither ever crosses the boundary,
 * because a moment id always opens with {@link MOMENT_ID_PREFIX} and
 * `validateMomentCards` rejects a moment id that collides with a figure id.
 *
 * @param momentId The moment id.
 * @param cards    The moment deck to search (defaults to {@link MOMENT_CARDS}).
 * @returns The matching moment card, or `undefined` for a figure id or an
 *          unknown id.
 */
export function findMomentById(
  momentId: string,
  cards: MomentDeck = MOMENT_CARDS,
): MomentCard | undefined {
  return cards.find((card) => card.id === momentId);
}

/**
 * Which deck a figure id belongs to, for moment polarity and portrait lookup.
 *
 * A two-person moment names a **spirit** participant and an **adversary**
 * participant, so the face must know each participant's side from the id alone
 * to label the own-side key figure and the opposing named enemy correctly. An
 * unknown id returns `null` (never throws), letting the face fall back to a
 * placeholder rather than crash.
 *
 * @param figureId The spirit or adversary id.
 * @param roster   The roster to search (defaults to {@link ROSTER}).
 * @param deck     The adversary deck to search (defaults to {@link ADVERSARIES}).
 */
export function figureSideById(
  figureId: string,
  roster: Roster = ROSTER,
  deck: AdversaryDeck = ADVERSARIES,
): 'spirit' | 'adversary' | null {
  if (roster.spirits.some((spirit) => spirit.id === figureId)) return 'spirit';
  if (deck.some((adversary) => adversary.id === figureId)) return 'adversary';
  return null;
}

/**
 * The two participant roles a moment card names, resolved from its
 * {@link MomentCard.figures} and {@link MomentCard.side}.
 *
 * A moment's **key figure** is the participant on the card's own (placing)
 * side: the single figure of a single-person moment, or the spirit participant
 * of a `side: 'spirit'` two-person moment and the adversary participant of a
 * `side: 'adversary'` one. Its own printed base strength is **doubled** in
 * place of the `+value` slot aura. A two-person moment's **named enemy** is its
 * other participant (the opposing side), which loses the authored `value` when
 * it stands on the slot's opposing side; a single-person moment names no enemy.
 * A **concession** moment is spirit-side and names one opposing-side (adversary)
 * **actor** — the historical figure whose change of heart the card records;
 * because that figure sits off-side, the card has no key figure, and the whole
 * opposing side (the actor and every other adversary there) is debuffed by the
 * slot aura.
 *
 * This is the one helper the rules layer, the tooltip and the adversary policy
 * share to turn a card's declared figures into those roles, so no consumer
 * re-derives a role from the figure list order or a hard-coded side.
 *
 * @param moment The moment card whose participants are resolved.
 * @param roster The roster to search (defaults to {@link ROSTER}).
 * @param deck   The adversary deck to search (defaults to {@link ADVERSARIES}).
 * @returns The key-figure, named-enemy and named-actor ids, or `null` when a role is absent.
 */
export interface MomentParticipants {
  /** The participant on the card's own side whose printed strength doubles. */
  readonly keyFigure: string | null;
  /** The opposing participant of a two-person moment that loses `value`. */
  readonly namedEnemy: string | null;
  /** The opposing-side adversary actor a concession moment names as its subject. */
  readonly namedActor: string | null;
}

export function momentParticipants(
  moment: MomentCard,
  roster: Roster = ROSTER,
  deck: AdversaryDeck = ADVERSARIES,
): MomentParticipants {
  let keyFigure: string | null = null;
  let namedEnemy: string | null = null;
  let namedActor: string | null = null;
  for (const figureId of moment.figures) {
    const side = figureSideById(figureId, roster, deck);
    if (side === null) continue;
    if (side === moment.side) {
      if (keyFigure === null) keyFigure = figureId;
    } else if (moment.polarity === 'two-person' && namedEnemy === null) {
      namedEnemy = figureId;
    } else if (moment.polarity === 'concession' && namedActor === null) {
      namedActor = figureId;
    }
  }
  return { keyFigure, namedEnemy, namedActor };
}

/**
 * The base-strength adjustment a slot-bound moment applies to one figure.
 *
 * This is the single-sourced strength read the rules layer, the state
 * layer's stack total and the resolve-slot ceiling all consume:
 *
 * - an **allied** figure on the moment's side gains the authored `value`,
 *   except the moment's **key figure**, which doubles its own printed
 *   `authoredStrength` in place of that bonus;
 * - an **opposing** figure receives `-value` only when it is the two-person
 *   moment's **named enemy**, and `0` otherwise;
 * - a **concession** moment (spirit-side, naming one adversary actor) has no
 *   key figure, so every allied spirit on the slot gains `+value`, and **every**
 *   adversary on the opposing side (the named actor and every other adversary
 *   there) receives `-value`;
 * - a single-person moment names no enemy, so no opposing figure is adjusted.
 *
 * The result is the delta applied **before** any persisted reduction, so the
 * effective strength stays `max(0, authoredStrength + adjustment - reduction)`.
 *
 * @param moment          The slot-bound moment card.
 * @param figureId        The figure's id.
 * @param figureSide      Which side the figure sits on.
 * @param authoredStrength The figure's printed base strength.
 * @param roster          The roster to search (defaults to {@link ROSTER}).
 * @param deck            The adversary deck to search (defaults to {@link ADVERSARIES}).
 */
export function momentSlotAdjustment(
  moment: MomentCard,
  figureId: string,
  figureSide: MomentSide,
  authoredStrength: number,
  roster: Roster = ROSTER,
  deck: AdversaryDeck = ADVERSARIES,
): number {
  const { keyFigure, namedEnemy } = momentParticipants(moment, roster, deck);
  if (figureSide === moment.side) {
    return figureId === keyFigure ? authoredStrength : moment.value;
  }
  if (moment.polarity === 'concession') {
    return -moment.value;
  }
  return figureId === namedEnemy ? -moment.value : 0;
}

/**
 * The signed base-strength change a moment reads against a participant on the
 * given side (see `docs/key-moments-design.md`).
 *
 * A **single-person** moment is positive-only: it always reads `+value`, never
 * reduces. A **two-person** moment and a **concession** moment read the
 * polarity as written on the card — `+value` on the spirit side, `−value` on
 * the adversary side — so the sign is fixed by the participant's side, not the
 * player's choice. A slot-bound moment is applied to each figure through
 * {@link momentSlotAdjustment}.
 *
 * @param moment     The moment card.
 * @param targetSide The side of the participant the reading is taken against
 *   (`spirit` for the player's side, `adversary` for the adversary's).
 * @returns `+moment.value` for a single-person moment or the spirit side,
 *   `−moment.value` for the adversary side of a two-person or concession
 *   moment.
 */
export function momentSignedValue(moment: MomentCard, targetSide: MomentSide): number {
  if (moment.polarity === 'single') {
    return moment.value;
  }
  return targetSide === 'adversary' ? -moment.value : moment.value;
}

/**
 * The signed value a moment reads for a participant, read **from the card's
 * own side** (its {@link MomentCard.side} tag).
 *
 * A moment's polarity is written as the **spirit-facing** reading
 * ({@link momentSignedValue}): `+value` on the spirit participant, `−value` on
 * the adversary participant of a two-person moment. The adversary's moments
 * deck carries the **mirror** (producer Q1 = A): an `side: 'adversary'`
 * two-person moment reads `+value` on the **adversary** participant and
 * `−value` on the spirit participant, while a single-person moment stays
 * positive-only on either side. A spirit-side **concession** moment reads its
 * own (spirit) side as `+value` and the opposing (adversary) side as `−value`.
 * This helper collapses all readings into one by honouring the card's own side,
 * so the card face and the moment bubble fold one consistent polarity copy; the
 * slot-bound strength effect is applied by {@link momentSlotAdjustment}.
 *
 * @param moment     The moment card.
 * @param targetSide Which side the participant sits on (`spirit` for the
 *   player's side, `adversary` for the adversary's).
 * @returns `+moment.value` for a single-person moment or when the participant
 *   sits on the card's own side; `−moment.value` for a two-person moment read
 *   against the card's opposing side.
 */
export function momentSignedValueForCard(moment: MomentCard, targetSide: MomentSide): number {
  if (moment.polarity === 'single') {
    return moment.value;
  }
  return moment.side === targetSide ? moment.value : -moment.value;
}

/**
 * Present a moment card to the single placement gate as a dated gate figure.
 *
 * A moment occupies a **single-year window** `[year, year]`: its year counts as
 * both birth and death year, with no 20-year adult offset. The gate computes an
 * adult window as `[dateRange.from + ADULT_AGE_MIN, dateRange.to]`, so passing
 * `from = year - ADULT_AGE_MIN` and `to = year` makes the moment's adult window
 * exactly `{ from: year, to: year }` while the timeline death year remains the
 * moment's year. This keeps `evaluatePlacementGate` the only year comparison —
 * the moment gate never carries a second inline year rule.
 *
 * @param moment The moment card to present.
 * @returns A gate figure carrying the moment's title and single-year window.
 */
export function momentGateFigure(moment: MomentCard): {
  readonly name: string;
  readonly dateRange: DateRange;
  readonly isMoment: true;
} {
  return {
    name: moment.title,
    dateRange: { from: moment.year - ADULT_AGE_MIN, to: moment.year, label: `${moment.year}` },
    isMoment: true,
  };
}

/**
 * The display name of a figure id, falling back to the raw id.
 *
 * Used by the moment tooltip's "figures involved" line. An unknown id renders
 * as the id itself rather than `undefined`, so a malformed moment is readable
 * rather than blank.
 *
 * @param figureId The spirit or adversary id.
 * @param roster   The roster to search (defaults to {@link ROSTER}).
 * @param deck     The adversary deck to search (defaults to {@link ADVERSARIES}).
 */
export function figureNameById(
  figureId: string,
  roster: Roster = ROSTER,
  deck: AdversaryDeck = ADVERSARIES,
): string {
  return findFigure(figureId, roster, deck)?.name ?? figureId;
}

/**
 * The adult window of a spirit or adversary, looked up by id.
 *
 * Deterministic and renderer-free: the same id always yields the same window.
 * An unknown id returns `null` (never throws), so the rules and AI layers can
 * treat an unresolvable figure as never coexisting rather than crashing.
 *
 * @param figureId The spirit or adversary id.
 * @param roster   The roster to search (defaults to {@link ROSTER}).
 * @param deck     The adversary deck to search (defaults to {@link ADVERSARIES}).
 * @returns The figure's adult window, or `null` for an unknown id.
 */
export function adultWindow(
  figureId: string,
  roster: Roster = ROSTER,
  deck: AdversaryDeck = ADVERSARIES,
): AdultWindow | null {
  const figure = findFigure(figureId, roster, deck);
  if (!figure) {
    return null;
  }
  return adultWindowFromYears(figure.dateRange.from, figure.dateRange.to);
}

/**
 * Whether two figures could have contested the same timeline slot.
 *
 * Two figures coexist iff their adult windows intersect, with a shared
 * boundary year counting as an overlap. Empty windows never coexist. Pure,
 * deterministic and renderer-free; an unknown figure id yields `false` (never
 * throws).
 *
 * @param figureId   The first spirit or adversary id.
 * @param otherId    The second spirit or adversary id.
 * @param roster     The roster to search (defaults to {@link ROSTER}).
 * @param deck       The adversary deck to search (defaults to {@link ADVERSARIES}).
 * @returns `true` when the figures' adult windows intersect.
 */
export function lifetimesOverlap(
  figureId: string,
  otherId: string,
  roster: Roster = ROSTER,
  deck: AdversaryDeck = ADVERSARIES,
): boolean {
  const window = adultWindow(figureId, roster, deck);
  const other = adultWindow(otherId, roster, deck);
  if (!window || !other) {
    return false;
  }
  return adultWindowsOverlap(window, other);
}

/** A deterministic seed: an integer or a string hashed to one. */
export type Seed = number | string;

/** Machine-readable validation failure codes. */
export type RosterErrorCode =
  | 'empty-roster'
  | 'duplicate-id'
  | 'duplicate-era-id'
  | 'empty-name'
  | 'invalid-date-range'
  | 'missing-birth-year'
  | 'empty-adult-window'
  | 'label-birth-year-mismatch'
  | 'unknown-era'
  | 'unknown-era-spirit'
  | 'spirit-era-mismatch'
  | 'era-too-few-spirits'
  | 'era-dates-not-chronological'
  | 'missing-primary-reference'
  | 'unknown-source'
  | 'too-few-testimonies'
  | 'invalid-testimony'
  | 'missing-testimony-source'
  | 'invalid-spirit-strength'
  | 'missing-spirit-strength'
  | 'unknown-spirit-strength';

/** A single validation failure. */
export interface RosterValidationError {
  readonly code: RosterErrorCode;
  readonly message: string;
  readonly spiritId?: string;
  readonly eraId?: string;
}

/** The result of {@link validateRoster}. */
export interface RosterValidationResult {
  readonly ok: boolean;
  readonly errors: readonly RosterValidationError[];
}

/** Machine-readable adversary validation failure codes. */
export type AdversaryErrorCode =
  | 'empty-deck'
  | 'duplicate-id'
  | 'id-collides-with-spirit'
  | 'empty-name'
  | 'empty-summary'
  | 'invalid-date-range'
  | 'missing-birth-year'
  | 'empty-adult-window'
  | 'label-birth-year-mismatch'
  | 'date-out-of-range'
  | 'unknown-era'
  | 'missing-primary-reference'
  | 'unknown-source'
  | 'invalid-strength'
  | 'missing-counter-spirit'
  | 'unknown-counter-spirit'
  | 'duplicate-counter-spirit'
  | 'unpaired-spirit';

/** A single adversary validation failure. */
export interface AdversaryValidationError {
  readonly code: AdversaryErrorCode;
  readonly message: string;
  readonly adversaryId?: string;
  readonly spiritId?: string;
  readonly eraId?: string;
}

/** The result of {@link validateAdversaries}. */
export interface AdversaryValidationResult {
  readonly ok: boolean;
  readonly errors: readonly AdversaryValidationError[];
}

/** The structured source table, keyed by source id. */
export const SOURCES: Readonly<Record<string, Source>> =
  sourcesJson as unknown as Readonly<Record<string, Source>>;

/**
 * The authored spirit-strength table, keyed by spirit id, mirrored verbatim
 * from `src/data/spirit-strengths.json`. One entry per roster spirit, each in
 * the validated range {@link MIN_SPIRIT_STRENGTH}–{@link MAX_SPIRIT_STRENGTH};
 * {@link SPIRITS} merges these into the roster and {@link validateRoster}
 * rejects any roster id missing an entry and any entry without a roster id.
 */
export const SPIRIT_STRENGTHS: Readonly<Record<string, SpiritStrength>> =
  spiritStrengthsJson as unknown as Readonly<Record<string, SpiritStrength>>;

/**
 * The seven era chapters, oldest first. Each chapter lists its spirits in
 * chronological order.
 */
export const ERAS: readonly Era[] = [
  {
    id: 'norman-lordship',
    title: 'The Norman Landing & the Lordship',
    from: 1169,
    to: 1300,
    description:
      'From the first Norman landings in Wexford to the consolidation of the English lordship of Ireland.',
    spiritIds: [
      'diarmait-mac-murchada',
      'ruaidri-ua-conchobair',
      'richard-de-clare-strongbow',
      'aoife-mac-murrough',
      'john-de-courcy',
      'cathal-crobhdearg',
      'hugh-de-lacy',
      'finghin-mac-carthaigh',
      'richard-de-burgh',
    ],
  },
  {
    id: 'gaelic-resurgence',
    title: 'Gaelic Resurgence & the Tudor Conquest',
    from: 1357,
    to: 1603,
    description:
      'The late-medieval Gaelic recovery and the long Tudor attempt to complete the conquest.',
    spiritIds: [
      'edward-bruce',
      'art-macmurrough-kavanagh',
      'james-butler-ormond',
      'gearaid-mor-fitzgerald',
      'sorley-boy-macdonnell',
      'silken-thomas',
      'grace-omalley',
      'shane-oneill',
      'fiach-mchugh-obyrne',
      'hugh-roe-odonnell',
    ],
  },
  {
    id: 'plantation-cromwell',
    title: 'Plantation, Rebellion & Cromwell',
    from: 1603,
    to: 1691,
    description:
      'The Flight of the Earls, the Plantation of Ulster, the 1641 rebellion and the wars of the 1640s, ending at Limerick.',
    spiritIds: [
      'hugh-oneill',
      'geoffrey-keating',
      'rory-odonnell',
      'owen-roe-oneill',
      'felim-oneill-kinard',
      'maire-rua-obrien',
      'dubhaltach-mac-fhirbhisigh',
      'daibhidh-o-bruadair',
      'richard-talbot-tyrconnell',
      'patrick-sarsfield',
    ],
  },
  {
    id: 'penal-united-irishmen',
    title: 'Penal Laws & the United Irishmen',
    from: 1691,
    to: 1798,
    description:
      'The penal era and the rise of the United Irishmen, culminating in the rebellion of 1798.',
    spiritIds: [
      'jonathan-swift',
      'aogan-o-rahaille',
      'turlough-ocarolan',
      'eibhlin-dubh-ni-chonaill',
      'art-o-laoghaire',
      'brian-merriman',
      'father-john-murphy',
      'lord-edward-fitzgerald',
      'wolfe-tone',
    ],
  },
  {
    id: 'union-emancipation-famine',
    title: 'Union, Emancipation & the Famine',
    from: 1801,
    to: 1870,
    description:
      'The Act of Union, Catholic Emancipation, the Great Famine and the Young Ireland movement.',
    spiritIds: [
      'michael-dwyer',
      'daniel-oconnell',
      'anne-devlin',
      'robert-emmet',
      'asenath-nicholson',
      'william-smith-obrien',
      'james-fintan-lalor',
      'margaret-aylward',
      'thomas-davis',
      'john-mitchel',
    ],
  },
  {
    id: 'fenians-land-war-home-rule',
    title: 'Fenians, the Land War & Home Rule',
    from: 1825,
    to: 1913,
    description:
      'The Fenian brotherhood, the Land War and the constitutional struggle for Home Rule.',
    spiritIds: [
      'john-omahony',
      'thomas-francis-meagher',
      'james-stephens',
      'jeremiah-odonovan-rossa',
      'john-devoy',
      'charles-stewart-parnell',
      'michael-davitt',
      'fanny-parnell',
      'anna-parnell',
      'pat-nally',
      'maud-gonne',
    ],
  },
  {
    id: 'road-to-the-rising',
    title: 'The Road to the Rising',
    from: 1868,
    to: 1916,
    description:
      'From the Dublin Lockout and the Irish Volunteers to the Easter Rising of 1916.',
    spiritIds: [
      'lady-augusta-gregory',
      'tom-clarke',
      'roger-casement',
      'wb-yeats',
      'constance-markievicz',
      'james-connolly',
      'eva-gore-booth',
      'james-larkin',
      'patrick-pearse',
    ],
  },
];

/**
 * The authored spirit profiles — everything except `strength` — grouped by era
 * and listed here in roughly chronological order; each carries at least three
 * sourced testimonies. Strengths are authored separately in
 * `src/data/spirit-strengths.json` and merged into {@link SPIRITS}.
 */
const SPIRIT_PROFILES: readonly Omit<Spirit, 'strength'>[] = [
  // ── Era 1: The Norman Landing & the Lordship ──────────────────────────
  {
    id: 'diarmait-mac-murchada',
    name: 'Diarmait Mac Murchada',
    commonName: 'Dermot MacMurrough',
    eraId: 'norman-lordship',
    dateRange: { from: 1110, to: 1171, label: 'c. 1110–1171', birthEstimated: true },
    summary: 'King of Leinster whose appeal for foreign help began the Norman invasion.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you look beyond Ireland for help?',
        answer:
          "I was driven from my kingdom of Leinster in 1166 and sought allies overseas. In 1167 I returned with Norman and Flemish mercenaries, and in 1169 the first Norman landing came ashore in Wexford. I promised lands and my daughter's hand to win that help.",
        source: { id: 'roche-norman-invasion' },
      },
      {
        question: 'What did you offer Strongbow?',
        answer:
          'I offered Richard de Clare, called Strongbow, the lordship of Leinster and the hand of my daughter Aoife, so that he would bring an army across the sea to restore me.',
        source: { id: 'flanagan-anglo-norman' },
      },
      {
        question: 'How did you see your own kingship?',
        answer:
          'I ruled as King of Leinster, not King of all Ireland; the high-kingship belonged to others. I died in 1171, before the newcomers had made themselves masters of the land.',
        source: { id: 'new-history-ireland-2' },
      },
    ],
  },
  {
    id: 'ruaidri-ua-conchobair',
    name: 'Ruaidrí Ua Conchobair',
    commonName: 'Rory O’Connor',
    eraId: 'norman-lordship',
    dateRange: { from: 1116, to: 1198, label: 'c. 1116–1198', birthEstimated: true },
    summary: 'Last effective High King of Ireland, who contested the Norman advance.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'What did it mean to be High King?',
        answer:
          'I was King of Connacht and, from 1166, was acknowledged as High King by most of the Irish kings. But the high-kingship was a lordship won by the sword, not a crown passed in peace; my hold rested on the submission of other kings.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'How did you answer the Normans?',
        answer:
          'I besieged Dublin in 1171 and tried to halt the incomers, but Henry II crossed to Ireland that same year to claim the land for his sons. By the Treaty of Windsor in 1175 my authority was recognised only outside the Norman lordships.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'Were you the last of the high kings?',
        answer:
          'After me no Irish ruler again held an undisputed high-kingship. I abdicated in 1186 and my line continued as kings of Connacht, but the age of the high-kingship closed with me.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'richard-de-clare-strongbow',
    name: 'Richard de Clare, Strongbow',
    commonName: 'Strongbow',
    eraId: 'norman-lordship',
    dateRange: { from: 1130, to: 1176, label: 'c. 1130–1176', birthEstimated: true },
    summary:
      'Earl of Pembroke whose 1170 landing won Leinster and opened the Norman lordship of Ireland.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you cross to Ireland?',
        answer:
          'Diarmait Mac Murchada offered me the hand of his daughter Aoife and the succession to his kingdom of Leinster. In 1170 I landed near Waterford with a small army of knights and archers, took the town, and married Aoife to seal the bargain.',
        source: { id: 'flanagan-anglo-norman' },
      },
      {
        question: 'What did Henry II make of your lordship?',
        answer:
          'The king feared that I would build a rival power across the sea. In 1171 he crossed to Ireland with a great host, received the submissions of the Irish kings and of the Norman lords, and kept Dublin and the ports for himself while leaving Leinster to me.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'How did your line end?',
        answer:
          'I died in 1176 and was buried in Christ Church in Dublin. My daughter Isabella carried my claim to William Marshal, and through her the lordship of Leinster passed out of my own family.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'aoife-mac-murrough',
    name: 'Aoife Mac Murrough',
    commonName: 'Eva of Leinster',
    eraId: 'norman-lordship',
    dateRange: { from: 1145, to: 1188, label: 'c. 1145–1188', birthEstimated: true },
    summary: 'Daughter of Diarmait and wife of Strongbow, a bridge between Gaelic and Norman worlds.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'What was the price of your marriage?',
        answer:
          "My father offered me to Strongbow as the seal of an alliance. Our marriage at Waterford in 1170 bound the Norman lord to my family's claim on Leinster. Whether I chose it or not, the chronicles remember me as the link that made his title.",
        source: { id: 'flanagan-anglo-norman' },
      },
      {
        question: 'What became of your children?',
        answer:
          'My daughter Isabella became heir of Leinster and married William Marshal. Through her the de Clare claim passed into the Marshal line and, later, into the hands of the English crown.',
        source: { id: 'dib' },
      },
      {
        question: 'Do the annals name you?',
        answer:
          'The annals often leave women unnamed, and the Norman writers call me only the daughter of Diarmait. My name survives chiefly in the Irish genealogies that call me Aoife.',
        source: { id: 'new-history-ireland-2' },
      },
    ],
  },

  {
    id: 'john-de-courcy',
    name: 'John de Courcy',
    commonName: 'John de Courcy',
    eraId: 'norman-lordship',
    dateRange: { from: 1150, to: 1219, label: 'c. 1150–1219', birthEstimated: true },
    summary: 'Anglo-Norman knight who conquered Ulster in a surprise Christmas campaign.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did a Norman take Ulster?',
        answer: 'In 1177 I rode north with a few hundred knights and seized Downpatrick on Christmas Day while the Irish kings feasted. Within a decade I had made all Ulster, from the Mourne to the Bann, my lordship of Courceyland.',
        source: { id: 'roche-norman-invasion' },
      },
      {
        question: 'What did you build?',
        answer: 'I raised strongholds at Dundrum and Carrickfergus, and gave lands and churches to the church, so that my conquest would be remembered. My monks and my castles together were the pillars of my power.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'How did the crown treat you?',
        answer: 'King John feared a prince beyond his reach. In 1203 Hugh de Lacy took my lordship, and I spent years in England and France seeking restitution. I died in 1219, my conquest of Ulster passing to my rivals.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'cathal-crobhdearg',
    name: 'Cathal Crobhdearg Ua Conchobair',
    commonName: 'Cathal O\'Connor',
    eraId: 'norman-lordship',
    dateRange: { from: 1153, to: 1224, label: '1153–1224' },
    summary: 'King of Connacht of the red hand, consecrated at Clonmacnoise, who held his kingdom against Norman and Gael alike.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why are you called Crobhdearg?',
        answer: 'I was called \'of the red hand\' for the mark I was said to bear, and the poets sang of a king chosen by God. I was consecrated at Clonmacnoise in 1189, anointing a king of Connacht among the holy sites of the Shannon.',
        source: { id: 'nicholls-gaelic-recovery' },
      },
      {
        question: 'How did you hold Connacht?',
        answer: 'I won the kingship against cousins and rivals, and twice lost and regained it. I allied or broke with the Norman lords as I must, and in 1221 I built the castle of Rindown as a watch on the river.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'What do you leave behind?',
        answer: 'I founded the Cistercian abbey at Knockmoy and died there in 1224, leaving my son Aedh on the throne. The annals remember me as a just lord of Connacht in an age of war.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'hugh-de-lacy',
    name: 'Hugh de Lacy, Earl of Ulster',
    commonName: 'Hugh de Lacy',
    eraId: 'norman-lordship',
    dateRange: { from: 1176, to: 1243, label: 'c. 1176–1243', birthEstimated: true },
    summary: 'Earl of Ulster who took the north from John de Courcy and built Carrickfergus to hold it.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you win Ulster?',
        answer: 'King John gave me Ulster when my rival John de Courcy lost the crown\'s favour. I took the lordship by sword and charter, built Carrickfergus to command the sea, and ruled the north until I died in 1243.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'Why did the king distrust you?',
        answer: 'I married the daughter of Ireland\'s last high king and wrote treaties in Gaelic. Writers said I affected an Irish kingship, and the crown watched me closely, yet I held Ulster for half a century.',
        source: { id: 'dib' },
      },
      {
        question: 'What did you build in the north?',
        answer: 'I made Carrickfergus my seat and raised castles and towns to hold the coast, and I endowed the church so that the new lordship would take root in the north.',
        source: { id: 'roche-norman-invasion' },
      },
    ],
  },
  {
    id: 'finghin-mac-carthaigh',
    name: 'Finghin Mac Carthaigh',
    commonName: 'Finghin MacCarthy',
    eraId: 'norman-lordship',
    dateRange: { from: 1211, to: 1261, label: 'c. 1211–1261', birthEstimated: true },
    summary: 'King of Desmond whose day at Callann broke the FitzGeralds and saved the kingship of the southwest.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'What did the battle of Callann settle?',
        answer: 'At Callann in 1261 my kinsmen broke the FitzGerald host and killed John FitzThomas of Desmond. The victory secured the MacCarthy kingship of Desmond and pushed the Norman frontier back toward the coast.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'Who were the MacCarthys of Desmond?',
        answer: 'We were kings of the southwest, heirs of the Eóganacht, and we fought the Anglo-Norman lords for the lands of Munster. My line kept the title King of Desmond through the wars.',
        source: { id: 'nicholls-gaelic-recovery' },
      },
      {
        question: 'How did you die?',
        answer: 'I died in 1261, the annals say, in the very year of our great victory, and my son went on ruling in Desmond. The MacCarthys remained the paramount lords of the southwest for centuries.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'richard-de-burgh',
    name: 'Richard de Burgh, 2nd Earl of Ulster',
    commonName: 'The Red Earl',
    eraId: 'norman-lordship',
    dateRange: { from: 1259, to: 1326, label: '1259–1326' },
    summary: 'The Red Earl, greatest lord in Ireland of his age, who met the coming of Edward Bruce.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why are you called the Red Earl?',
        answer: 'The chronicles call me the Red Earl for my hair and my spirit. From my seat at Athassel I ruled the earldom of Ulster and much of Connacht, the greatest lord in Ireland of my time.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'What was your quarrel with Edward Bruce?',
        answer: 'When Edward Bruce landed to be king of Ireland, I was the chief lord who stood against him for the crown. I fought his Scottish-Irish host and suffered his raids until his death at Faughart in 1318.',
        source: { id: 'dib' },
      },
      {
        question: 'Did your greatness last?',
        answer: 'I died at Athassel in 1326. My grandson inherited, but the wars with the Bruces and the Scottish raids had broken the resources of my lordship, and the Red Earl\'s age closed with me.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },

  // ── Era 2: Gaelic Resurgence & the Tudor Conquest ─────────────────────
  {
    id: 'art-macmurrough-kavanagh',
    name: 'Art Mac Murrough Kavanagh',
    commonName: 'Art Mór Mac Murchadha',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1357, to: 1417, label: 'c. 1357–1417', birthEstimated: true },
    summary: 'King of Leinster who led a powerful Gaelic recovery in the late fourteenth century.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'You were called Mór — the great. What did you rule?',
        answer:
          'I was King of Leinster, of the Uí Muireadhaigh and the Mac Murchadha, and I fought to recover lands the settlers had taken. From the mountains of Wicklow I harried the Pale for years.',
        source: { id: 'nicholls-gaelic-recovery' },
      },
      {
        question: 'What did the Dublin government think of you?',
        answer:
          'To the government I was a rebel and a standing threat, and they wrote of me with fear. I took the sons of settler families as hostages and was paid tribute for peace, but I never submitted for long.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'Did your recovery last?',
        answer:
          'I died in 1417. My son Diarmait continued the kingship and my descendants took the name Kavanagh. The recovery I led did not last, but it showed that the lordship was far from conquered.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'grace-omalley',
    name: 'Gráinne Ní Mháille',
    commonName: 'Grace O’Malley / Granuaile',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1530, to: 1603, label: 'c. 1530–c. 1603', birthEstimated: true },
    summary: 'Sea-captain and chieftain of Connacht who met Elizabeth I.',
    primaryReference: { id: 'chambers-grace-omalley' },
    testimonies: [
      {
        question: 'How did a woman come to command a fleet?',
        answer:
          "I was born to the O'Malley lordship of Umhaill in Mayo, a seafaring family. I commanded the galleys, levied tolls on shipping in Clew Bay, and traded and fought along the western coast. My strength came from the sea, not from a husband's name.",
        source: { id: 'chambers-grace-omalley' },
      },
      {
        question: 'Is it true you sailed to London?',
        answer:
          'In 1593 I went to Greenwich to petition Elizabeth I for the return of lands and to plead for my sons. We spoke in Latin, the only tongue we shared. I came home with promises, though the English captains in Connacht still pressed on me.',
        source: { id: 'chambers-grace-omalley' },
      },
      {
        question: 'Why were the Tudor authorities wary of you?',
        answer:
          'I sheltered men they called rebels, controlled the trade of a whole coast, and answered to no governor. The sea was my country, and the sea was not easily mapped or taxed.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'edward-bruce',
    name: 'Edward Bruce',
    commonName: 'Edward Bruce',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1280, to: 1318, label: 'c. 1280–1318', birthEstimated: true },
    summary: 'Scottish prince crowned King of Ireland, who died at Faughart and took the kingship with him.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you come to Ireland?',
        answer: 'My brother Robert sent me across the sea in 1315 to open a second front against the English, and the Irish kings of Ulster welcomed me. The next year I was crowned King of Ireland, a title none of my line could keep.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'How did the war go?',
        answer: 'I took Carrickfergus, routed the Earl of Ulster\'s host and spread famine and want across the island. But in 1318 at Faughart, John de Bermingham\'s army cut me down, and my head was sent to the king of England.',
        source: { id: 'dib' },
      },
      {
        question: 'Why did the Irish follow you?',
        answer: 'Some gave me the kingship hoping for deliverance from the lordship; others feared Robert and me. The Gaelic annals record a harsh, hungry war, and in the end Ireland paid more than she gained.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'james-butler-ormond',
    name: 'James Butler, 3rd Earl of Ormond',
    commonName: 'James Butler',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1359, to: 1405, label: 'c. 1359–1405', birthEstimated: true },
    summary: 'Justiciar and earl of Ormond who held the south of the lordship against the Gaelic recovery.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'What made an earl of Ormond?',
        answer: 'My grandfather James inherited the earldom through his mother, and the Butlers rose to rule Tipperary and Kilkenny. I served as justiciar in Ireland and kept the earldom strong against both the Gaels and my rivals.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'How did you serve the crown?',
        answer: 'I was twice justiciar under Richard II, keeping the peace of the Pale when the Gaelic recovery pressed on it. But my rival Gerald, Earl of Desmond, carried the other half of the war, and our feuds bled the south.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'What did you leave your son?',
        answer: 'I died in 1405 and my son James became the White Earl, the greatest of my line. I had kept the Butler lands together through forty years of war and change.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'gearaid-mor-fitzgerald',
    name: 'Gearóid Mór FitzGerald',
    commonName: 'Gerald the Great',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1456, to: 1513, label: 'c. 1456–1513', birthEstimated: true },
    summary: 'Eighth Earl of Kildare, uncrowned king of Ireland in all but name, and lord deputy time after time.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why were you called the great earl?',
        answer: 'I was lord deputy of Ireland time after time, and my house of Kildare grew so great that the crown could neither rule without me nor dare to replace me. The world called me Gearóid Mór, Gerald the Great, uncrowned king of Ireland.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'How did you manage the crown?',
        answer: 'I made myself useful and feared. Henry VII pardoned me twice, and when a Dublin parliament once rebelled against him, I restored his authority while ruling Ireland very much my own way.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'How did you die?',
        answer: 'I died in 1513 in a skirmish against the O\'More of Leix. They buried me beside my fathers in the abbey at Athy, and my son Garret Óg took the earldom and the war.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'silken-thomas',
    name: 'Silken Thomas, Lord Offaly',
    commonName: 'Silken Thomas',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1513, to: 1537, label: '1513–1537' },
    summary: 'Heir of Kildare who raised the FitzGerald standard against Henry VIII and went to Tyburn for it.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you take up arms against the king?',
        answer: 'In 1534, hearing my father had been summoned and might be condemned, I resigned my office in Dublin and declared for the Catholic faith and my house against Henry VIII. They called me Silken Thomas for the fine standards my men carried.',
        source: { id: 'new-history-ireland-2' },
      },
      {
        question: 'What went wrong?',
        answer: 'I laid siege to Dublin Castle and burned the towns about the Pale, but guns and cannon soon ended my chivalrous war. After months in the south I surrendered on the crown\'s promise, and was shipped to England in chains.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'What was your end?',
        answer: 'In 1537 I was hanged, drawn and quartered at Tyburn with five of my uncles. My rebellion destroyed the house of Kildare, which the king had long feared, and ended the FitzGerald ascendancy of the Pale.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'sorley-boy-macdonnell',
    name: 'Sorley Boy MacDonnell',
    commonName: 'Sorley Boy MacDonnell',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1505, to: 1590, label: 'c. 1505–1590', birthEstimated: true },
    summary: 'Gallowglass lord of the North Antrim route who held the crown at bay for forty years.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did a Scot come to rule the route?',
        answer: 'I was of the MacDonnells of Islay, gallowglass warriors from the Isles. I took Dunluce Castle and carved out a lordship on the North Antrim coast that the crown could neither buy nor break.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'How did you survive so long?',
        answer: 'The lord deputies sent armies against me, and I was twice driven out. But I crossed the sea for new swords, returned, and harried my enemies; after the treaty of 1586 the crown at last accepted my title.',
        source: { id: 'morgan-tyrones-rebellion' },
      },
      {
        question: 'What drove you in the end?',
        answer: 'Sir John Perrot promised me protection, yet his men slew my sons and kinsmen at a parley on the island of Rathlin. I swore revenge, and in the end I kept the route for my family, dying at peace in 1590.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'shane-oneill',
    name: 'Shane O\'Neill',
    commonName: 'Shane O\'Neill the Proud',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1530, to: 1567, label: 'c. 1530–1567', birthEstimated: true },
    summary: 'The Proud O\'Neill, who claimed the crown of Ulster and fought queen, earls and Scots alike.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you quarrel with the earl of Sussex?',
        answer: 'I claimed the suzerainty of Ulster, which my father had let slip, and would not kneel to the new earl. I told the queen\'s lords that I was no subject of the crown, and I made good my boasts with armies.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'Why was Tyrone burned?',
        answer: 'I burned all Tyrone rather than leave it to my rivals, and fought the O\'Donnells, the O\'Reillys and the Scots as well as the English. The crown sent armies against me which I beat or bought off for years.',
        source: { id: 'morgan-tyrones-rebellion' },
      },
      {
        question: 'How did you end?',
        answer: 'After a defeat in 1566 I looked for help among the Scots MacDonnells, who killed me at Cushendun in 1567 while I sought their friendship. They sent my head to the crown.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'fiach-mchugh-obyrne',
    name: 'Fiach McHugh O\'Byrne',
    commonName: 'Fiach O\'Byrne',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1534, to: 1597, label: 'c. 1534–1597', birthEstimated: true },
    summary: 'Chief of the Wicklow O\'Byrnes, who routed the queen\'s army at Glenmalure.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you trap the queen\'s army at Glenmalure?',
        answer: 'In 1580 the lord deputy marched into my fastness in Wicklow, and at Glenmalure I drew his soldiers into the glen and cut them down from the woods. It was the worst defeat the crown suffered in Ireland in that war.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'Why could they never take you?',
        answer: 'My lands were the mountains and the glens, and my people fed and hid me. Sheriffs and soldiers hunted me for years, and I played lord of Leinster my own way, friend to the Kavanaghs and FitzGeralds alike.',
        source: { id: 'morgan-tyrones-rebellion' },
      },
      {
        question: 'How were you finally caught?',
        answer: 'In 1597 a bounty was set on my head, and the English took me alive near my own house. They hanged me and my sons in Dublin, ending the free lordship of the O\'Byrnes of Wicklow.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'hugh-roe-odonnell',
    name: 'Hugh Roe O\'Donnell',
    commonName: 'Red Hugh O\'Donnell',
    eraId: 'gaelic-resurgence',
    dateRange: { from: 1572, to: 1602, label: '1572–1602' },
    summary: 'Lord of Tyrconnell who escaped the Dublin prisons to lead the Nine Years War, and died in exile at Simancas.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you escape the castle?',
        answer: 'They held me in Dublin Castle for years to ransom my father\'s lordship. I escaped with Art O\'Neill in 1592, lost our guides in the winter bogs where Art died, and reached the north to claim Tyrconnell.',
        source: { id: 'morgan-tyrones-rebellion' },
      },
      {
        question: 'How did you wage the Nine Years War?',
        answer: 'With Hugh O\'Neill I made alliance, brought in the pope\'s help and caught the English at Yellow Ford, where Bagenal\'s army was routed. For years we held Ulster against the strongest armies the crown could send.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'What happened at Kinsale and after?',
        answer: 'At Kinsale in 1601 we gambled everything and lost, and my brother Rory surrendered Tyrconnell. I sailed for Spain to seek a new army, and died far from home at Simancas in 1602.',
        source: { id: 'dib' },
      },
    ],
  },

  // ── Era 3: Plantation, Rebellion & Cromwell ───────────────────────────
  {
    id: 'hugh-oneill',
    name: 'Aodh Mór Ó Néill',
    commonName: 'Hugh O’Neill, 2nd Earl of Tyrone',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1550, to: 1616, label: 'c. 1550–1616', birthEstimated: true },
    summary: "The last great Gaelic lord to challenge Elizabeth's conquest of Ireland.",
    primaryReference: { id: 'morgan-tyrones-rebellion' },
    testimonies: [
      {
        question: 'You were raised among the English, were you not?',
        answer:
          'I was fostered in the Pale and took the title Earl of Tyrone, yet I ruled as Ó Néill. I fought Elizabeth in the Nine Years’ War for the survival of the Gaelic order, not merely for my own lands.',
        source: { id: 'morgan-tyrones-rebellion' },
      },
      {
        question: 'How did the war end?',
        answer:
          'We met the English at Kinsale in 1601 and were defeated. I submitted in 1603 to James I, hoping to keep my lands and my people, but the terms grew harsher and the government pressed me to conform.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'What became of you in the end?',
        answer:
          'In 1607 I left Ireland with the earls in the Flight of the Earls and died in Rome in 1616. The conquest was completed after me, but the memory of the great O’Neill endured.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'rory-odonnell',
    name: 'Rudhraighe Ó Domhnaill',
    commonName: "Rory O'Donnell, 1st Earl of Tyrconnell",
    eraId: 'plantation-cromwell',
    dateRange: { from: 1575, to: 1608, label: '1575–1608' },
    summary: "Flight of the Earls figure and claimant to the O'Donnell lordship.",
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you leave Ireland in 1607?',
        answer:
          'I feared my lands and title were being stripped from me by a government that distrusted the Gael. With Hugh O’Neill and others I sailed from Rathmullan in September 1607, intending to reach Spain. It was called the Flight of the Earls.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'Did Spain help you?',
        answer:
          'Spain gave us welcome but no army to win back what we had lost. Our departure was used to declare the northern lands forfeit and to open the way for the Plantation of Ulster.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'How did your life end?',
        answer:
          'I fell ill in Rome and died in 1608, an exile still in my early thirties. My family remained on the continent, and the lordship of Tyrconnell passed from our hands for ever.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'owen-roe-oneill',
    name: 'Eoghan Rua Ó Néill',
    commonName: 'Owen Roe O’Neill',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1585, to: 1649, label: 'c. 1585–1649', birthEstimated: true },
    summary: 'Commander of the Confederate Ulster army during the wars of the 1640s.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'You spent years in Spanish service?',
        answer:
          'I served Spain in the Low Countries for many years and learned to command an army there. In 1642 I returned to Ulster to lead the Irish Confederates’ northern army.',
        source: { id: 'ohart-confederate-ireland' },
      },
      {
        question: 'What did the Confederation want?',
        answer:
          'The Confederation of Kilkenny — Old English and Gaelic Irish together — sought a self-governing Catholic Ireland under the crown, with its own parliament and church. We fought for terms, not for mere conquest.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'How are you remembered?',
        answer:
          'I won the field at Benburb in 1646, and when I died in 1649 I had not been defeated in battle. But the wars had drained us, and Cromwell was not long in coming.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'patrick-sarsfield',
    name: 'Pádraig Sáirséal',
    commonName: 'Patrick Sarsfield, 1st Earl of Lucan',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1655, to: 1693, label: 'c. 1655–1693', birthEstimated: true },
    summary: 'Jacobite commander at Limerick during the Williamite war.',
    primaryReference: { id: 'simms-jacobite-ireland' },
    testimonies: [
      {
        question: 'What did you defend at Limerick?',
        answer:
          'I commanded the Jacobite forces in the Williamite war. In 1690 I led a night raid that destroyed the Williamite siege train on the road to Limerick — the guns were lost at Ballyneety.',
        source: { id: 'simms-jacobite-ireland' },
      },
      {
        question: 'What was the Treaty of Limerick?',
        answer:
          "In 1691 the city surrendered on articles that promised the Catholic townspeople their liberties and gave the army leave to sail for France. I chose to go with the 'Wild Geese' rather than trust the terms.",
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'How did your life end?',
        answer:
          'I took service in the French army and fell at the battle of Landen in 1693, not yet forty. The cause I had fought for at home was lost, but Ireland remembered the ride to Ballyneety.',
        source: { id: 'dib' },
      },
    ],
  },

  {
    id: 'geoffrey-keating',
    name: 'Geoffrey Keating',
    commonName: 'Seathrún Céitinn',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1569, to: 1644, label: 'c. 1569–c. 1644', birthEstimated: true },
    summary: 'Priest and historian whose Foras Feasa ar Éirinn gave the Irish their history in their own tongue.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you write the history of Ireland?',
        answer: 'I wrote Foras Feasa ar Éirinn to give the Irish their own history in their own language, gathering the annals and poems of the Gael and answering those who denied our lineage. My book carried the memory when wars threatened to erase it.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'Where did you study?',
        answer: 'I studied for the priesthood in France, at Bordeaux and later at Rheims, after the schools of Ireland were closed to Catholics, and returned to minister in Munster under the persecution of the time.',
        source: { id: 'dib' },
      },
      {
        question: 'Did your book survive you?',
        answer: 'I died about 1644, but my manuscript travelled Ireland in hundreds of copies and was printed abroad in the next century. English writers mocked it, and still it became the foundation of Irish history and of the nation\'s self-image.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'felim-oneill-kinard',
    name: 'Felim O\'Neill of Kinard',
    commonName: 'Sir Phelim O\'Neill',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1604, to: 1653, label: '1604–1653' },
    summary: 'Ulster chief who raised the standard of 1641 and carried the war to the plantation and the scaffold.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you rise in 1641?',
        answer: 'I was O\'Neill of Kinard, and I had lost my Ulster estate to the Plantation and the courts. In October 1641 I seized Charlemont and called the northern chiefs to arms, claiming a commission from the king to defend our rights.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'What did the rising become?',
        answer: 'What began as a rising for land and religion became a sectarian slaughter across Ulster, and thousands died. I took the title of Lord of Tyrone, and I spent the war fighting now with, now against, the confederates.',
        source: { id: 'ohart-confederate-ireland' },
      },
      {
        question: 'How did you end?',
        answer: 'Cromwell\'s conquerors hanged me in Dublin in 1653, crying that they executed the author of the great massacre. I was the figurehead of a war that neither my king nor his enemies ever let me win.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'maire-rua-obrien',
    name: 'Máire Rua O\'Brien, Lady Inchiquin',
    commonName: 'Máire Rua, Red Mary',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1615, to: 1686, label: 'c. 1615–1686', birthEstimated: true },
    summary: 'Red-haired lady of Leamaneh, remembered for keeping her O\'Brien lands through the wars of Cromwell.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Were you really the red-haired lady of Leamaneh?',
        answer: 'I was Máire Rua Ní Bhriain of the O\'Briens of Thomond, married young to Conor O\'Brien of Leamaneh. The stories make me a hard, red-haired mistress who built castles and kept her husband\'s men in iron order.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'What happened to your first husband?',
        answer: 'Conor O\'Brien served the Confederates and was killed in 1651, and the wars of Cromwell took my castle. I remarried into the Cromwellian garrison to save my lands, which tongues have never ceased to read as treachery.',
        source: { id: 'dib' },
      },
      {
        question: 'What do the tales say of you at the castle gates?',
        answer: 'They tell how I surrendered Leamaneh to the Parliament\'s soldiery and married one of their officers. Whatever the truth, I held land and title through a revolution that destroyed most of my class.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'dubhaltach-mac-fhirbhisigh',
    name: 'Dubhaltach Mac Fhirbhisigh',
    commonName: 'Duald MacFirbis',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1621, to: 1671, label: 'c. 1621–1671', birthEstimated: true },
    summary: 'Last of the hereditary historians of the west, who saved the genealogies of Ireland from the ruin of his age.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why do you call yourself the last of the historians?',
        answer: 'My family were the Mic Fhirbhisigh, historians to the kings of the west for generations. I gathered the genealogies of all Ireland and the annals from the oldest books so that the learning of the poets would not die with me.',
        source: { id: 'dib' },
      },
      {
        question: 'How did you live in Cromwell\'s Ireland?',
        answer: 'I lost my lands in the transplantations and lived poor, writing for patrons like Sir James Ware. Yet I kept copying the genealogies and the laws, preserving whatever the wars had spared.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'How did you die?',
        answer: 'In 1671 a wandering rogue murdered me on the road near Dunmore, and his crime finished the long line of the hereditary historians. My manuscripts survived to be the foundation of later Irish studies.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'richard-talbot-tyrconnell',
    name: 'Richard Talbot, 1st Earl of Tyrconnell',
    commonName: 'Tyrconnell',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1630, to: 1691, label: '1630–1691' },
    summary: 'Jacobite lord deputy who fought and lost for James II and died in Limerick before the treaty.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you rise to rule Ireland?',
        answer: 'I was the soldier of my king, James II, and in 1687 he made me lord deputy of Ireland to govern as his Catholic viceroy. I filled the army and the offices with Catholics and prepared the kingdom for the Jacobite cause.',
        source: { id: 'simms-jacobite-ireland' },
      },
      {
        question: 'What did the war of the two kings cost you?',
        answer: 'When William of Orange took England\'s throne, I stood for James and fought for the Jacobite cause through the war. After the Boyne I held Limerick until the treaty of 1691 gave the Jacobite army its honours and their leaders passports to France.',
        source: { id: 'dib' },
      },
      {
        question: 'What became of you?',
        answer: 'I died in Limerick in August 1691, weeks before the treaty, broken by the war I had carried on my shoulders. My enemies blamed me for all that followed; my cause kept my memory green among the Irish and Jacobite exiles.',
        source: { id: 'simms-jacobite-ireland' },
      },
    ],
  },
  {
    id: 'daibhidh-o-bruadair',
    name: 'Daibhidh Ó Bruadair',
    commonName: 'David O\'Bruadair',
    eraId: 'plantation-cromwell',
    dateRange: { from: 1625, to: 1698, label: 'c. 1625–1698', birthEstimated: true },
    summary: 'Jacobite poet who sang the ruin of the Gaelic order through the wars of the century.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did a poet survive the conquest?',
        answer: 'I was a scribe and poet in the old style, serving the Gaelic lords of Munster. After the Cromwellian war the patronage of the poets withered, and I wrote for bread and for memory of the fallen.',
        source: { id: 'new-history-ireland-3' },
      },
      {
        question: 'What did you write about the new Ireland?',
        answer: 'I lampooned the new merchants and lawyers, grieved the flight of the Catholic gentry, and begged in verse for charity I was ashamed to need. My poems are a full register of the age\'s losses and humours.',
        source: { id: 'dib' },
      },
      {
        question: 'How does your work end?',
        answer: 'I outlived my patrons and my trade, and died at about 1698 in needy obscurity. The manuscripts they preserved carry my sixteen hundred lines of verse across the decline I sang.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },

  // ── Era 4: Penal Laws & the United Irishmen ───────────────────────────
  {
    id: 'jonathan-swift',
    name: 'Jonathan Swift',
    commonName: 'Dean Swift',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1667, to: 1745, label: '1667–1745' },
    summary: "Satirist and Dean of St Patrick's, who chafed against English misrule.",
    primaryReference: { id: 'damrosch-swift' },
    testimonies: [
      {
        question: 'You were born in Dublin, not England?',
        answer:
          'I was born in Dublin in 1667 and educated at Trinity College. Though I spent years in England, I returned as Dean of St Patrick’s. I am often claimed by England, but my grave is in my own city.',
        source: { id: 'damrosch-swift' },
      },
      {
        question: 'What did your satire attack?',
        answer:
          'I wrote A Modest Proposal in 1729, a bitter jest proposing that the poor sell their children for food, to shame England for Ireland’s poverty. In the Drapier’s Letters I defended Irish coin against a patent that would have harmed us.',
        source: { id: 'damrosch-swift' },
      },
      {
        question: 'Did you believe Ireland could prosper?',
        answer:
          'I despaired of it in my own time, but I wrote that whoever could make two ears of corn grow where only one grew before deserved better of mankind than all the race of politicians. The lesson I left was to value Ireland’s own.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'lord-edward-fitzgerald',
    name: 'Lord Edward FitzGerald',
    commonName: 'Lord Edward',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1763, to: 1798, label: '1763–1798' },
    summary: 'United Irishmen leader who died for the rebellion of 1798.',
    primaryReference: { id: 'curtin-united-irishmen' },
    testimonies: [
      {
        question: 'You were an aristocrat — why join the United Irishmen?',
        answer:
          'I sat in the Irish parliament and saw that reform would never come from it. With Wolfe Tone and the United Irishmen I came to seek a republic and an end to the connection with England.',
        source: { id: 'curtin-united-irishmen' },
      },
      {
        question: 'What was the rising of 1798?',
        answer:
          'It was a general outbreak in Leinster and Ulster, and I was to lead the Dublin part. But troops were sent to arrest us, and the rising went forward without a coherent plan. Many thousands died on both sides.',
        source: { id: 'new-history-ireland-4' },
      },
      {
        question: 'How did your life end?',
        answer:
          'I was arrested in Dublin on 19 May 1798 after a struggle, wounded in the arm. I died of that wound in Newgate prison on 4 June, before the fighting had ended.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'wolfe-tone',
    name: 'Theobald Wolfe Tone',
    commonName: 'Wolfe Tone',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1763, to: 1798, label: '1763–1798' },
    summary: 'Founder of the United Irishmen and a father of Irish republicanism.',
    primaryReference: { id: 'elliott-wolfe-tone' },
    testimonies: [
      {
        question: 'What did the United Irishmen stand for?',
        answer:
          'We were founded in Belfast in 1791 to unite Protestant, Catholic and Dissenter in one movement, first for reform and then for a republic. I wrote that the weight of English influence was the radical vice of our government.',
        source: { id: 'curtin-united-irishmen' },
      },
      {
        question: 'You sought French help?',
        answer:
          'I went to France and persuaded the Directory to send expeditions to Ireland: to Bantry Bay in 1796, and a smaller landing in 1798. The fleet was scattered by weather, and the rising was broken before real help arrived.',
        source: { id: 'elliott-wolfe-tone' },
      },
      {
        question: 'And your own end?',
        answer:
          'I was taken aboard a French ship at Lough Swilly in October 1798. Condemned to be hanged as a traitor, I took my own life in prison rather than give them the satisfaction. I asked to be buried at Bodenstown.',
        source: { id: 'elliott-wolfe-tone' },
      },
    ],
  },

  {
    id: 'turlough-ocarolan',
    name: 'Turlough O\'Carolan',
    commonName: 'Carolan',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1670, to: 1738, label: '1670–1738' },
    summary: 'Blind harper of the last great age of the Irish harp, whose airs are still played everywhere.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did a blind boy become the harper of Ireland?',
        answer: 'Smallpox took my sight when I was young, and the MacDermott Roe put a harp in my hands. I travelled Ireland to the great houses, composing airs and quatrains, and every door stood open to Carolan.',
        source: { id: 'new-history-ireland-4' },
      },
      {
        question: 'What did your music owe the Italian style?',
        answer: 'Geminiani\'s pupils taught me the ways of the violin, and I mixed the Gaelic airs with the Italian fashion. My concertos and planxties became the showpieces of every harper who followed me.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'How are you remembered?',
        answer: 'I died in 1738 and the poets wrote that the gentry of Ireland buried me with honour. Three hundred years later my tunes are still played, and I am the last great name of the old harping order.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'aogan-o-rahaille',
    name: 'Aogán Ó Rathaille',
    commonName: 'Aodhagán Ó Rathaille',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1670, to: 1728, label: 'c. 1670–1728', birthEstimated: true },
    summary: 'Master of the aisling, whose visions of a waiting Ireland gave the penal age its saddest poetry.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did the conquest shape your poetry?',
        answer: 'I was Ó Rathaille of Sliabh Luachra, born to the old Catholic lords of Munster. I wrote the aisling, the vision-poem where a woman tells of Ireland\'s sorrow, because in dreams the poets could still see the kings of the Gael rise again.',
        source: { id: 'new-history-ireland-4' },
      },
      {
        question: 'What is Gile na Gile?',
        answer: 'My \'Brightness of Brightness\' dreamed of a radiant maiden who promised the return of the Stuarts and the old order. The poem carried all the hope and grief of a dispossessed class in the penal years.',
        source: { id: 'dib' },
      },
      {
        question: 'How did you live and die?',
        answer: 'I was driven from my lands and lived poor, and the poets say I died of a broken heart in 1728 after my patron died. My verse survived, and later generations crowned me master of the aisling.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'art-o-laoghaire',
    name: 'Art Ó Laoghaire',
    commonName: 'Art O\'Leary',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1747, to: 1773, label: '1747–1773' },
    summary: 'Catholic officer of the Catholic gentry shot dead for his horse, whose widow\'s lament never died.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you come to be a soldier?',
        answer: 'I was of the Catholic gentry of Cork, and I took service in the Austrian army, riding with the hussars in Hungary. The law\'s penalties barred my kind at home, but abroad a man of my blood could carry a sword.',
        source: { id: 'dib' },
      },
      {
        question: 'Why did the law hunt you?',
        answer: 'In 1773 the sheriff of Cork demanded my famous horse under the penal edict, because as a Catholic I could not own one of that price. I refused, killed a man in the pursuit, and was shot dead on the road at Carrignanimma.',
        source: { id: 'new-history-ireland-4' },
      },
      {
        question: 'What did your widow do?',
        answer: 'My wife Eibhlín Dubh raised the great lament, the Caoineadh, that has made the story immortal, the cry of a woman of the gentry for the husband torn from her side. Few events of the penal age are more remembered.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'eibhlin-dubh-ni-chonaill',
    name: 'Eibhlín Dubh Ní Chonaill',
    commonName: 'Eileen O\'Connell',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1743, to: 1800, label: 'c. 1743–1800', birthEstimated: true },
    summary: 'Widow of Art Ó Laoghaire and poet of the great Caoineadh, greatest cry in the Irish tongue.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you comfort your dead husband?',
        answer: 'When I found Art dead I tore my hair and sang the Caoineadh, calling him my friend, my chosen one, and the man of the fine white horse. The lament I made that morning has ever since spoken for widows of the penal age.',
        source: { id: 'dib' },
      },
      {
        question: 'What kind of woman were you?',
        answer: 'I was of the O\'Connells of Derrynane, a family that kept its ways in the west, and I married Art Ó Laoghaire against the custom of the time. I could read and argue and ride, and after his death I fought the courts for his memory.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'Why is your lament so famous?',
        answer: 'It was kept in the memory of Munster until it was written down and printed, and scholars count it among the greatest elegies in European literature. Through it the penal world speaks to us directly.',
        source: { id: 'new-history-ireland-4' },
      },
    ],
  },
  {
    id: 'brian-merriman',
    name: 'Brian Merriman',
    commonName: 'Brian Merriman',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1747, to: 1805, label: 'c. 1747–1805', birthEstimated: true },
    summary: 'Clare poet whose Midnight Court judged the men of Ireland in the boldest verse of the age.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'What is the Midnight Court?',
        answer: 'My long poem Cúirt an Mheán Oíche, written about 1780 in Clare Irish, imagines a court of women who judge the men of the country for their failure to marry. It is the boldest comic poem of the age, and it made my name.',
        source: { id: 'new-history-ireland-4' },
      },
      {
        question: 'Why did such a poem come from the hedge schools?',
        answer: 'I was born poor and educated in the hedge schools of Clare, and I worked lands of my own by the time I wrote. The world I knew, fairs, weddings, land and lawsuits, walks straight into my verses.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'How did the poem travel?',
        answer: 'It passed from manuscript to copy and was first printed after my death in 1806. English Ireland mocked it, but Irish Ireland guarded it, and it has been translated again and again as the great comic classic of the language.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'father-john-murphy',
    name: 'Father John Murphy',
    commonName: 'Father John Murphy',
    eraId: 'penal-united-irishmen',
    dateRange: { from: 1753, to: 1798, label: '1753–1798' },
    summary: 'Wexford priest who led the rebellion of 1798 from Boolavogue to the fires of Tullow.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did a priest come to lead a rebellion?',
        answer: 'In May 1798 the people of north Wexford rose, and I went before them at Boolavogue with the banner of the faith. I led the battles of Oulart Hill and Tubberneering and the taking of Enniscorthy and Wexford town.',
        source: { id: 'curtin-united-irishmen' },
      },
      {
        question: 'What happened after the victories?',
        answer: 'The crown\'s armies under Lake and Moore broke the rebels at New Ross and Arklow, and my men were cut down by the thousands. I tried to reach the midlands and was taken at Tullow, where the soldiers tried and shot me.',
        source: { id: 'elliott-wolfe-tone' },
      },
      {
        question: 'How do you live in memory?',
        answer: 'The ballad of Boolavogue sings that the lakes of the north of Wexford ran red with blood and that I never bowed to the tyrants\' yoke. I died in 1798, and the rising, whatever men may say of it, never quite died with me.',
        source: { id: 'dib' },
      },
    ],
  },

  // ── Era 5: Union, Emancipation & the Famine ───────────────────────────
  {
    id: 'daniel-oconnell',
    name: 'Dónall Ó Conaill',
    commonName: "Daniel O'Connell, the Liberator",
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1775, to: 1847, label: '1775–1847' },
    summary: 'The Liberator, who won Catholic Emancipation through mass politics.',
    primaryReference: { id: 'macdonagh-oconnell' },
    testimonies: [
      {
        question: 'The Emancipation of 1829 — how was it won?',
        answer:
          'By the Catholic Association and the forty-shilling freeholders. In the Clare by-election of 1828 I stood for parliament and won, though as a Catholic I could not take the oath. The government yielded and passed the Catholic Relief Act in 1829.',
        source: { id: 'macdonagh-oconnell' },
      },
      {
        question: 'What did you do after that?',
        answer:
          'I campaigned to repeal the Act of Union and restore an Irish parliament, and held monster meetings of hundreds of thousands. In 1843 the government banned the meeting at Clontarf, and I called it off rather than risk slaughter.',
        source: { id: 'new-history-ireland-5' },
      },
      {
        question: 'How does your story end?',
        answer:
          'My health and my party broke in the famine years, and I died in Genoa in 1847 on pilgrimage to Rome. I never saw repeal, but I had shown that the Irish people could be organised into a force Westminster could not ignore.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'asenath-nicholson',
    name: 'Asenath Nicholson',
    commonName: 'Asenath Hatch Nicholson',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1792, to: 1855, label: '1792–1855' },
    summary: 'American reformer who walked Ireland during the Great Famine and wrote what she saw.',
    primaryReference: { id: 'nicholson-annals' },
    testimonies: [
      {
        question: 'Why did an American come to Ireland?',
        answer:
          'I came first in 1844 to distribute scripture among the poor, and I returned in 1847 at the height of the famine. I walked from town to town, from Dublin into the west, and would not take shelter when those around me had none.',
        source: { id: 'nicholson-annals' },
      },
      {
        question: 'What did you find?',
        answer:
          'I found people eating grass and starving in their cabins while the ships carried away the harvest. I recorded names, faces and their own words, because I believed the plain truth would move those who could help.',
        source: { id: 'nicholson-annals' },
      },
      {
        question: 'Did your writing matter?',
        answer:
          'My Annals of the Famine in Ireland were published in 1851 to little praise and much dispute. Only later were they read as one of the most direct witnesses we have of the hunger years.',
        source: { id: 'kinealy-great-calamity' },
      },
    ],
  },
  {
    id: 'thomas-davis',
    name: 'Thomas Davis',
    commonName: 'Thomas Osborne Davis',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1814, to: 1845, label: '1814–1845' },
    summary: 'Young Ireland poet and writer who shaped a cultural nationalism.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'You founded a newspaper?',
        answer:
          'With Charles Gavan Duffy and John Blake Dillon I founded The Nation in 1842, to teach the Irish to think of themselves as a nation through song, history and essay. We were called Young Ireland.',
        source: { id: 'new-history-ireland-5' },
      },
      {
        question: 'What did you want for Ireland?',
        answer:
          'A self-governing Ireland in which all creeds shared the nation, and a culture that looked to its own past. I wrote A Nation Once Again, which schoolchildren still sing.',
        source: { id: 'dib' },
      },
      {
        question: 'Your life was short, was it not?',
        answer:
          'I died of scarlet fever in 1845, aged thirty, before the worst of the famine. My friends carried on, and the writers of 1916 took up ideas I had put into verse.',
        source: { id: 'new-history-ireland-5' },
      },
    ],
  },

  {
    id: 'michael-dwyer',
    name: 'Michael Dwyer',
    commonName: 'Michael Dwyer',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1772, to: 1825, label: '1772–1825' },
    summary: 'Last of the Wicklow insurgents, who held Glenmalure for years after the rising of 1798 fell.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you fight in Glenmalure?',
        answer: 'After 1798 I held the mountains of Wicklow for years with a few hundred men, moving by night and striking where the law did not look. The crown sent soldiers and priests against me, and could not take me.',
        source: { id: 'curtin-united-irishmen' },
      },
      {
        question: 'Why did you lay down your arms?',
        answer: 'The rebellion was lost, and my men were dying on the gallows or in the bogs. In 1803 Emmet\'s rising failed and I surrendered on terms, and the government packed me off to Australia rather than hang me.',
        source: { id: 'dib' },
      },
      {
        question: 'What became of you in the new world?',
        answer: 'I was given land in New South Wales and lived there as a farmer until my death in 1825. The songs of Wicklow kept my name, the last rebel of the hills.',
        source: { id: 'oxford-companion-irish-history' },
      },
    ],
  },
  {
    id: 'robert-emmet',
    name: 'Robert Emmet',
    commonName: 'Robert Emmet',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1778, to: 1803, label: '1778–1803' },
    summary: 'Young idealist of 1803 whose rising failed in an hour and whose speech lasted two centuries.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you rise in 1803?',
        answer: 'I had been part of the United Irishmen and would not let the cause end with 1798. In July 1803 I raised the flag of the Irish Republic in Dublin, urged on by my love for Sarah Curran and my hatred of the union that bound us to England.',
        source: { id: 'curtin-united-irishmen' },
      },
      {
        question: 'What went wrong that night?',
        answer: 'The rising failed within hours; my men scattered, the city did not rise with me, and my friend Lord Kilwarden was killed in the streets. I fled to the hills and was caught at Harold\'s Cross a month later.',
        source: { id: 'dib' },
      },
      {
        question: 'What did you say at the dock?',
        answer: 'I asked that my epitaph be written only when my country had taken her place among the nations. Then I was hanged and beheaded in Thomas Street, and the speech flew around the world in print.',
        source: { id: 'new-history-ireland-5' },
      },
    ],
  },
  {
    id: 'anne-devlin',
    name: 'Anne Devlin',
    commonName: 'Anne Devlin',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1778, to: 1851, label: '1778–1851' },
    summary: 'Robert Emmet\'s faithful housekeeper, tortured for her secrets and silent to the last.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you serve Robert Emmet?',
        answer: 'I kept his rooms and his secrets in Dublin before the rising of 1803, carrying messages between the conspirators while the police watched the streets. When Emmet was taken, I was arrested too.',
        source: { id: 'curtin-united-irishmen' },
      },
      {
        question: 'What did Major Sirr do to you?',
        answer: 'He held me in a cell and offered me my freedom for information, then tried other measures, and when I would not speak I was kept in prison and the vengeance fell hard upon my family. I never betrayed the names I knew.',
        source: { id: 'dib' },
      },
      {
        question: 'How did you live afterwards?',
        answer: 'I was set free in 1806, poor and marked, and I kept my silence all my days. In old age my story was written down, and Ireland learned at last the part a poor woman played in Emmet\'s rebellion.',
        source: { id: 'new-history-ireland-5' },
      },
    ],
  },
  {
    id: 'william-smith-obrien',
    name: 'William Smith O\'Brien',
    commonName: 'Smith O\'Brien',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1803, to: 1864, label: '1803–1864' },
    summary: 'Protestant landlord who raised the tricolour at Ballingarry and ended his days in exile.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did a Protestant landlord become an Irish rebel?',
        answer: 'I sat at Westminster for the O\'Briens of Thomond, and the famine taught me that repeal could never be won at the table of the union. In 1848 I went to the south to raise the tricolour and the nation itself.',
        source: { id: 'new-history-ireland-5' },
      },
      {
        question: 'What happened at Ballingarry?',
        answer: 'At the widow McCormack\'s house in Ballingarry my starving, unarmed force faced the police and the cannon. I rose in rebellion on a Thursday and by Tuesday I was in hiding, later tried and sentenced to die before they transported me.',
        source: { id: 'dib' },
      },
      {
        question: 'How did you treat your exile?',
        answer: 'I was sent to Van Diemen\'s Land as a ticket-of-leave man, and I would neither give parole nor escape until the wrongs of my people were served. I was freed in 1856 and never returned to Irish politics, dying in Wales in 1864.',
        source: { id: 'kinealy-great-calamity' },
      },
    ],
  },
  {
    id: 'james-fintan-lalor',
    name: 'James Fintan Lalor',
    commonName: 'Fintan Lalor',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1807, to: 1849, label: '1807–1849' },
    summary: 'Sickly pamphleteer whose doctrine of the land became the creed of every later movement.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'What did you believe about the land?',
        answer: 'I held that the land is the enduring question of Ireland, and that no parliament would serve a people who did not own the ground they worked. I wrote that the land of Ireland for the people of Ireland must be the first and last demand.',
        source: { id: 'new-history-ireland-5' },
      },
      {
        question: 'How did the famine change your mind?',
        answer: 'The famine proved my case: a people who did not hold their land could be starved by a bad season and a hard policy. I carried the Young Irelanders toward open revolt, though my side was small and poor.',
        source: { id: 'kinealy-great-calamity' },
      },
      {
        question: 'How did you die?',
        answer: 'My health was broken by 1849, and I died before the great Land League that would vindicate my doctrine. But every later movement from the Fenians to the Land War drew its first breath from my pamphlets.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'john-mitchel',
    name: 'John Mitchel',
    commonName: 'John Mitchel',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1815, to: 1875, label: '1815–1875' },
    summary: 'Editor of the United Irishman and convict of the empire, whose Jail Journal became the Bible of separation.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you call yourself a rebel?',
        answer: 'I edited the Nation and wrote that Ireland should arm, and I founded the United Irishman to say it plainer. For that paper, and for my words on the famine and the law of the land, the state tried me and sent me to Bermuda and Van Diemen\'s Land.',
        source: { id: 'new-history-ireland-5' },
      },
      {
        question: 'What is the Jail Journal?',
        answer: 'On the convict ships and in the penal colonies I kept a journal of the voyage and the world\'s hypocrisy, seeing the empire\'s filling of ships with my countrymen and the East with opium. It became the testament of the separatist tradition.',
        source: { id: 'kinealy-great-calamity' },
      },
      {
        question: 'What did you do in America?',
        answer: 'I escaped to America and preached the undying cause, and during the American war I championed the slave states, a stand Ireland could never forgive or forget. I died in 1875 and was buried in the land I never saw freed.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'margaret-aylward',
    name: 'Margaret Aylward',
    commonName: 'Margaret Aylward',
    eraId: 'union-emancipation-famine',
    dateRange: { from: 1810, to: 1889, label: '1810–1889' },
    summary: 'Foundress of the Sisters of the Holy Faith, who fed and sheltered the children the famine made orphans.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you found the Holy Faith sisters?',
        answer: 'I was a Cork woman of the Catholic poor, and I saw alone on the streets children whom the famine had orphaned. I founded the Ladies of Charity and the Sisters of the Holy Faith to feed, clothe and shelter them, and I would not stint the work.',
        source: { id: 'kinealy-great-calamity' },
      },
      {
        question: 'What was the Thorpes case?',
        answer: 'When a Protestant pastor took a foster-child case called Thorpe into the courts, I kept the child out of his hands and was imprisoned for it. The government jailed me for my defiance, and the crowds of Dublin made me a heroine.',
        source: { id: 'dib' },
      },
      {
        question: 'How does your work survive?',
        answer: 'I died in 1889, but my orphanages and the Holy Faith sisters outlived me, and the poor of the cities long remembered the lady who would not look away. The congregation still bears her name and her work.',
        source: { id: 'new-history-ireland-5' },
      },
    ],
  },

  // ── Era 6: Fenians, the Land War & Home Rule ──────────────────────────
  {
    id: 'james-stephens',
    name: 'James Stephens',
    commonName: 'Seamus Mac Stiofáin',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1825, to: 1901, label: '1825–1901' },
    summary: 'Founder of the Irish Republican Brotherhood.',
    primaryReference: { id: 'comerford-fenians' },
    testimonies: [
      {
        question: 'What was the IRB?',
        answer:
          'It was a secret, oath-bound brotherhood founded in Dublin in 1858 — the Fenians — sworn to establish an independent Irish republic by force of arms. I had learned the trade in Paris in 1848 and brought it home.',
        source: { id: 'comerford-fenians' },
      },
      {
        question: 'Why did the rising of 1867 fail?',
        answer:
          'The plans were betrayed and the government moved first, so the rising collapsed and its leaders were transported. Ireland and America had fallen out, and no two leaders trusted each other.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'Did you remain at the head?',
        answer:
          'No. I was deposed as head centre in 1866 and lived long in exile afterwards. The Fenian ideal outlived me, and the men of 1916 traced themselves to it.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'michael-davitt',
    name: 'Michael Davitt',
    commonName: 'Mícheál Mac Dáibhí',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1846, to: 1906, label: '1846–1906' },
    summary: 'Land League founder and champion of the small tenant farmer.',
    primaryReference: { id: 'jordan-land-popular-politics' },
    testimonies: [
      {
        question: 'What happened to your family?',
        answer:
          'We were evicted from our holding in Mayo in 1850 and went to England. I lost my right arm as a boy in a factory accident. I became a Fenian, was imprisoned for it, and turned my mind to the land question in prison.',
        source: { id: 'jordan-land-popular-politics' },
      },
      {
        question: 'What was the Land League?',
        answer:
          'Founded in 1879 with Charles Stewart Parnell as its president, it fought for fair rent, fixity of tenure and free sale, and against unjust eviction. The boycott took its name from Captain Boycott of Mayo.',
        source: { id: 'new-history-ireland-6' },
      },
      {
        question: 'What did you achieve?',
        answer:
          'The Land Acts from 1881 onwards began the transfer of the land to the tenants, and by the early twentieth century the tenants were buying out the landlords. I died in 1906, having helped break the landlord’s power.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'charles-stewart-parnell',
    name: 'Charles Stewart Parnell',
    commonName: 'C. S. Parnell',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1846, to: 1891, label: '1846–1891' },
    summary: 'Home Rule leader who brought constitutional nationalism to its height.',
    primaryReference: { id: 'lyons-parnell' },
    testimonies: [
      {
        question: 'You were an unlikely leader, were you not?',
        answer:
          'I was a Protestant landlord from Wicklow, yet I led the Home Rule party and the Land League. I came to politics in the 1870s and used obstruction in the Commons to force Home Rule onto the agenda.',
        source: { id: 'lyons-parnell' },
      },
      {
        question: 'What was your greatest moment?',
        answer:
          'The alliance with the Liberals after 1885, when Gladstone introduced the first Home Rule Bill in 1886. It was defeated, but the cause had become a question of government, not a fringe hope.',
        source: { id: 'new-history-ireland-6' },
      },
      {
        question: 'And the divorce case?',
        answer:
          'My fall in 1890 came when I was named in a divorce case. The party split, the church turned against me, and I died at Brighton in 1891. Yet Home Rule was not abandoned.',
        source: { id: 'lyons-parnell' },
      },
    ],
  },
  {
    id: 'maud-gonne',
    name: 'Maud Gonne',
    commonName: 'Maud Gonne MacBride',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1866, to: 1953, label: '1866–1953' },
    summary: 'Nationalist activist and founder of Inghinidhe na hÉireann.',
    primaryReference: { id: 'ward-maud-gonne' },
    testimonies: [
      {
        question: 'You were born in England — why take up Ireland’s cause?',
        answer:
          'My mother was Irish and I chose Ireland. I campaigned against evictions in the west, and in 1900 I founded Inghinidhe na hÉireann, the Daughters of Ireland, to teach nationalism to the young and to feed the poor of Dublin.',
        source: { id: 'ward-maud-gonne' },
      },
      {
        question: 'What did you do for the cause?',
        answer:
          'I acted on the stage, wrote in the nationalist press, and spoke at meetings from Dublin to America, and I argued against the Boer War and against the recruitment of Irishmen into the British army.',
        source: { id: 'new-history-ireland-6' },
      },
      {
        question: 'What did you think of the Rising?',
        answer:
          'I was in France when it came in 1916, and I returned to find my friends dead. My marriage to John MacBride, executed for the Rising, had ended badly, but I carried on the work into my last years.',
        source: { id: 'dib' },
      },
    ],
  },

  {
    id: 'john-omahony',
    name: 'John O\'Mahony',
    commonName: 'John O\'Mahony',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1816, to: 1877, label: '1816–1877' },
    summary: 'Founder of the American Fenians, who gave the old Fianna\'s name to the new brotherhood.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you found the Fenians?',
        answer: 'I left Ireland for New York after 1848, and in 1858 I founded the Fenian Brotherhood in America while James Stephens built the IRB at home. We took our name from the Fianna of the old sagas, an army that never died.',
        source: { id: 'comerford-fenians' },
      },
      {
        question: 'What did you want for Ireland?',
        answer: 'I planned an armed rising timed with the American war for the union, so that Ireland might strike while England\'s hands were full. The money and the arms moved, but the rising that came in 1867 found us divided and unprepared.',
        source: { id: 'new-history-ireland-6' },
      },
      {
        question: 'How did you end?',
        answer: 'I died poor in New York in 1877, and after years of neglect Ireland sent a banner to my grave. The name Fenian I made still speaks for the cause: no rising succeeded, but none was ever quite forgotten.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'thomas-francis-meagher',
    name: 'Thomas Francis Meagher',
    commonName: 'Meagher of the Sword',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1823, to: 1867, label: '1823–1867' },
    summary: 'Young Ireland orator and American brigadier, of the sword and the tricolour, drowned young in the west.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why were you called Meagher of the Sword?',
        answer: 'At the bar I argued that the sword was the great engine of liberty, and the name stuck to me. I was a leader of Young Ireland, and in 1848 I raised the tricolour in Waterford before my trial and my sentence to the hulks.',
        source: { id: 'new-history-ireland-5' },
      },
      {
        question: 'How did you escape your exile?',
        answer: 'From Van Diemen\'s Land I fled to America, where I raised the Irish Brigade of the North in the great civil war and led it at Fredericksburg until the brigade lay torn. The war made my name American as well as Irish.',
        source: { id: 'comerford-fenians' },
      },
      {
        question: 'How did you die?',
        answer: 'In 1865 the President sent me to govern Montana, and in 1867 I fell from a steamer on the Missouri and drowned, whether by chance or by enemies none could prove. The Irish in America still drank to the Sword and the fame.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'jeremiah-odonovan-rossa',
    name: 'Jeremiah O\'Donovan Rossa',
    commonName: 'O\'Donovan Rossa',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1831, to: 1915, label: '1831–1915' },
    summary: 'Fenian convict who waged war by dynamite from New York and was buried to Pearse\'s oration.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you become a Fenian convict?',
        answer: 'I was a shopkeeper of Skibbereen who ran the Irish People and the IRB against the crown. In 1865 I was convicted of treason-felony and sentenced to hard labour, and I served years in the English prisons before the amnesty of 1870.',
        source: { id: 'comerford-fenians' },
      },
      {
        question: 'What did you do from America?',
        answer: 'In New York I waged a war of journalism and dynamite against the empire that had prisoned me. Gladstone said he hoped the Irish people would not continue to be driven mad by such cranks as Parnell and myself.',
        source: { id: 'new-history-ireland-6' },
      },
      {
        question: 'How did your funeral become a national day?',
        answer: 'I died in New York in 1915 and my body was brought home, and at my grave in Glasnevin a young Pearse made the oration that the fools will not forget. Weeks later the Rising came, and men said the old Fenian had called it.',
        source: { id: 'mcgarry-the-rising' },
      },
    ],
  },
  {
    id: 'john-devoy',
    name: 'John Devoy',
    commonName: 'John Devoy',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1842, to: 1928, label: '1842–1928' },
    summary: 'Fenian who escaped prison, rescued the Catalpa prisoners and kept the gun in Irish politics.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you begin?',
        answer: 'I joined the Fenians in the sixties, was caught and sentenced to penal servitude, and after my release I went to America and bound the Clan na Gael to the home movement. The rescue of the Fenian prisoners from Australia in the Catalpa was my work.',
        source: { id: 'comerford-fenians' },
      },
      {
        question: 'Why did you back the Easter Rising?',
        answer: 'I had spent my life turning little committees into an instrument of war, and by 1914 I stood with those who would strike in Dublin itself. I helped send Casement to Germany and arms to the Volunteers, and when the Rising came I defended it from America.',
        source: { id: 'mcgarry-the-rising' },
      },
      {
        question: 'What did you believe to the last?',
        answer: 'I believed that only force would free Ireland, and that England\'s war was Ireland\'s opportunity. I died in 1928, after the treaty divided the country and old friends fought, but the Fenian cause had at last been tried in arms.',
        source: { id: 'new-history-ireland-6' },
      },
    ],
  },
  {
    id: 'fanny-parnell',
    name: 'Fanny Parnell',
    commonName: 'Fanny Parnell',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1848, to: 1882, label: '1848–1882' },
    summary: 'Poet of the Land War whose verses held the harvest for Ireland from beyond the sea.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you serve the Land League?',
        answer: 'I was Charles Stewart Parnell\'s sister, but I was my own voice. My poem Hold the Harvest called on the Irish in America to turn the Land League\'s wrath on the landlords of the famine estates.',
        source: { id: 'lyons-parnell' },
      },
      {
        question: 'Why did your poetry matter?',
        answer: 'Writers said my stanza spread through the country like fire, and the Land League printed my verses by the hundred thousand. In a movement of many speakers I wrote the words the crowds remembered.',
        source: { id: 'jordan-land-popular-politics' },
      },
      {
        question: 'How did you die?',
        answer: 'I died in New York in 1882, just as my brother\'s star was at its height, and the cause lost a voice it could not replace. My poems stayed in print for the rest of the Land War and after.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'anna-parnell',
    name: 'Anna Parnell',
    commonName: 'Anna Parnell',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1852, to: 1911, label: '1852–1911' },
    summary: 'Founder of the Ladies\' Land League, who wrote the Tale of a Great Sham and walked away.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you found the Ladies\' Land League?',
        answer: 'When the Land League\'s leaders were jailed in 1881, my brother\'s men asked us to hold the movement together. I took over the war against the landlords with the women, and the government found in us enemies it had not counted.',
        source: { id: 'jordan-land-popular-politics' },
      },
      {
        question: 'What was the great sham?',
        answer: 'My book The Tale of a Great Sham told how the men\'s leaders used the women and then suppressed the work they had done. I would not be the ornament of a movement that kept me at the margin.',
        source: { id: 'lyons-parnell' },
      },
      {
        question: 'Why did you turn your back on politics?',
        answer: 'I lived abroad and away from the cause I had served, and I drowned at sea off Cornwall in 1911. The historians took long to write the Ladies\' Land League back into the story I had told.',
        source: { id: 'dib' },
      },
    ],
  },

  {
    id: 'pat-nally',
    name: 'Patrick William Nally',
    commonName: 'Pat Nally',
    eraId: 'fenians-land-war-home-rule',
    dateRange: { from: 1857, to: 1891, label: 'c. 1857–1891', birthEstimated: true },
    summary:
      'Balla athlete and IRB organiser whose open sports meetings helped inspire the GAA; died in Mountjoy rather than inform on Parnell.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did your sports meetings matter?',
        answer:
          'On 11 September 1879 I held a mass athletics meeting on my father\'s farm at Balla that was open to all comers, not only to the gentry, and Charles Stewart Parnell sponsored it. The meeting became an annual fixture, and Michael Cusack took from it the case for athletics organised for the whole people, which led to the Gaelic Athletic Association in 1884.',
        source: { id: 'dib' },
      },
      {
        question: 'What was your part in the Land War?',
        answer:
          'I marched the men of Claremorris into the Irishtown meeting of 1879 and became a joint secretary of the Land League of Mayo. By 1880 I sat on the Supreme Council of the Irish Republican Brotherhood and led it in Connacht, arguing that no tenant should pay above Griffith\'s Valuation. In 1884 a Cork court sentenced me to ten years over the supposed Crossmolina conspiracy.',
        source: { id: 'dib' },
      },
      {
        question: 'What did you tell them when they offered you your freedom?',
        answer:
          'At the Special Commission in Dublin Castle they offered me my release if I would give evidence against Parnell. I answered: "Go back and tell those whom you represent that Pat Nally would not be a traitor to his country for all the gold that ever passed through the Mint of England, or for the highest honours which England can bestow." I was to be freed in November 1891, but I died in Mountjoy before that day; the inquest found that the excessive labour and punishment inflicted on me for refusing had made me susceptible to disease.',
        source: { id: 'dib' },
      },
    ],
  },

  // ── Era 7: The Road to the Rising ─────────────────────────────────────
  {
    id: 'tom-clarke',
    name: 'Thomas James Clarke',
    commonName: 'Tom Clarke',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1857, to: 1916, label: '1857–1916' },
    summary: 'Fenian revolutionary, IRB treasurer and first signatory of the 1916 Proclamation.',
    primaryReference: { id: 'mcgarry-the-rising' },
    testimonies: [
      {
        question: 'You were a Fenian of the old school, were you not?',
        answer:
          'I joined the Irish Republican Brotherhood as a young man and was jailed in 1883 for my part in the dynamite campaign, spending fifteen years in English prisons. In 1907 I came home to Dublin and rebuilt the IRB as its treasurer, working quietly behind my tobacconist’s shop in Parnell Street.',
        source: { id: 'dib' },
      },
      {
        question: 'What was your part in the planning of 1916?',
        answer:
          'I sat on the Military Council of the IRB, and we resolved to strike at Easter while England was at war. I signed the Proclamation of the Republic first, as the senior among the seven, and I stood in the General Post Office until the surrender.',
        source: { id: 'mcgarry-the-rising' },
      },
      {
        question: 'How did it end for you?',
        answer:
          'I was taken to Kilmainham and shot on 3 May 1916, the first of the executed signatories to die. My wife Kathleen carried the cause on, and the republic I had signed for was proclaimed again in 1919.',
        source: { id: 'townshend-easter-1916' },
      },
    ],
  },
  {
    id: 'james-connolly',
    name: 'James Connolly',
    commonName: 'Seamas Ó Conghaile',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1868, to: 1916, label: '1868–1916' },
    summary: 'Socialist and labour leader who commanded the Dublin rising.',
    primaryReference: { id: 'nevin-connolly' },
    testimonies: [
      {
        question: 'You were born in Edinburgh, not Ireland?',
        answer:
          'I was born in Edinburgh to Irish parents and came to Dublin in 1896. I founded the Irish Socialist Republican Party and later the Irish Citizen Army, because I believed the worker’s cause and Ireland’s cause were one.',
        source: { id: 'nevin-connolly' },
      },
      {
        question: 'What happened in the Lockout?',
        answer:
          'In 1913 the Dublin employers locked out their workers for months, and I stood with Jim Larkin and the Irish Transport and General Workers’ Union. The men starved rather than give up the union, and from that struggle came the Citizen Army.',
        source: { id: 'townshend-easter-1916' },
      },
      {
        question: 'Why did you join the Rising?',
        answer:
          'I judged that England’s difficulty was Ireland’s opportunity, and I took the Citizen Army into the fight beside the Irish Volunteers. Wounded in the General Post Office, I was carried to Kilmainham and shot on 12 May 1916.',
        source: { id: 'nevin-connolly' },
      },
    ],
  },
  {
    id: 'constance-markievicz',
    name: 'Constance Markievicz',
    commonName: 'Countess Markievicz',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1868, to: 1927, label: '1868–1927' },
    summary: 'Revolutionary, labour advocate and the first woman elected to Westminster.',
    primaryReference: { id: 'haverty-markievicz' },
    testimonies: [
      {
        question: 'You were born to wealth — why give it up?',
        answer:
          'I was born Constance Gore-Booth at Lissadell in Sligo, and I might have lived at ease. Instead I gave myself to Ireland’s poor and to its freedom, and I served in the Citizen Army in the Rising.',
        source: { id: 'haverty-markievicz' },
      },
      {
        question: 'What was your part in 1916?',
        answer:
          'I was second-in-command at St Stephen’s Green and helped hold the Royal College of Surgeons. I was condemned to death, and the sentence was commuted to penal servitude because I was a woman.',
        source: { id: 'mcgarry-the-rising' },
      },
      {
        question: 'What came after?',
        answer:
          'In 1918 I was elected to Westminster for Dublin St Patrick’s — the first woman returned — but I would not take the seat. I served in the first Dáil and carried on in politics until my death in 1927.',
        source: { id: 'haverty-markievicz' },
      },
    ],
  },
  {
    id: 'patrick-pearse',
    name: 'Pádraig Mac Piarais',
    commonName: 'Patrick Pearse',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1879, to: 1916, label: '1879–1916' },
    summary: 'Teacher, writer and leader of the Easter Rising.',
    primaryReference: { id: 'augusteijn-pearse' },
    testimonies: [
      {
        question: 'You were a teacher, not a soldier?',
        answer:
          'I founded St Enda’s School at Rathfarnham to teach Irish language and pride, and I wrote plays, poems and essays. But I came to believe that only sacrifice could wake the nation, and I joined the Irish Volunteers and the IRB.',
        source: { id: 'augusteijn-pearse' },
      },
      {
        question: 'What did you declare on Easter Monday?',
        answer:
          'I read the Proclamation of the Irish Republic from the steps of the General Post Office, on behalf of the Provisional Government. It promised equal rights and equal opportunities to all, and it named the republic in the name of the dead generations.',
        source: { id: 'nli-1916', locator: 'Proclamation of the Irish Republic, Easter 1916' },
      },
      {
        question: 'How did it end?',
        answer:
          'I surrendered to avoid more civilian deaths, though I knew what the price would be. I was shot in the yard of Kilmainham Gaol on 3 May 1916, at thirty-six, and not a man of my family lived to see Ireland free.',
        source: { id: 'augusteijn-pearse' },
      },
    ],
  },
  {
    id: 'lady-augusta-gregory',
    name: 'Lady Augusta Gregory',
    commonName: 'Augusta Gregory',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1852, to: 1932, label: '1852–1932' },
    summary: 'Lady of Coole, founder of the Abbey and keeper of the folk memory of Galway.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did you begin the Abbey?',
        answer: 'With W. B. Yeats and Edward Martyn I founded the Irish Literary Theatre and then the Abbey in 1904, and I wrote the one-act plays that filled its early bills. My house at Coole, its woods and its library, was the hearth of the movement.',
        source: { id: 'dib' },
      },
      {
        question: 'Why did folklore matter to you?',
        answer: 'I walked the roads of Galway gathering the tales and the speech of the people, and set them down in my books. I believed the country was losing its own stories and its own tongue, and I meant to keep what could be kept.',
        source: { id: 'oxford-companion-irish-history' },
      },
      {
        question: 'How did it all end for you?',
        answer: 'I lived to see the new Irish state, and died at Coole in 1932, my house later sold and its woods felled. The Abbey still calls her name as one of its founders.',
        source: { id: 'new-history-ireland-6' },
      },
    ],
  },
  {
    id: 'wb-yeats',
    name: 'W. B. Yeats',
    commonName: 'William Butler Yeats',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1865, to: 1939, label: '1865–1939' },
    summary: 'Poet who made the Rising rhyme and carried Irish literature to the Nobel Prize.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you write about the Rising?',
        answer: 'In September 1913 I had written that romantic Ireland was dead and gone, and the men of Easter proved me wrong. My poems Easter 1916 and the play Cathleen ni Houlihan were my confession of that error.',
        source: { id: 'mcgarry-the-rising' },
      },
      {
        question: 'What was your part in the national movement?',
        answer: 'I made the Irish Literary Theatre with Lady Gregory and helped build an Irish culture to match the nation, and I served as a senator of the new state. My art grew from the same root as the political revival even when the two quarrelled.',
        source: { id: 'townshend-easter-1916' },
      },
      {
        question: 'How did your later life end?',
        answer: 'I was awarded the Nobel Prize in 1923, and in 1932 I gave up the senatorship I had taken up for the new state. I died at Roquebrune in France in 1939 and was buried at Drumcliff, as I asked, under bare Ben Bulben\'s head.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'eva-gore-booth',
    name: 'Eva Gore-Booth',
    commonName: 'Eva Gore-Booth',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1870, to: 1926, label: '1870–1926' },
    summary: 'Poet of Lissadell who gave up the big house for the factory women and the ballot box.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you leave Lissadell for the factory slums?',
        answer: 'My sister Constance took to revolution, and I took a different road: I left the big house to work for the women of the English mills and factories. I fought for their votes and their wages, and for the dignity of the poor of both countries.',
        source: { id: 'ward-maud-gonne' },
      },
      {
        question: 'What did you write?',
        answer: 'I wrote poems of the road, of the sea and of the life of the poor, and edited papers that spoke for labour and peace. My work was quieter than my sister\'s, but it was not small.',
        source: { id: 'new-history-ireland-6' },
      },
      {
        question: 'How are you remembered?',
        answer: 'I died in 1926, and the poets remembered the girl at Lissadell woven into one of Yeats\'s best-loved poems. Modern readers have restored me as a figure of the women\'s and workers\' movements.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'roger-casement',
    name: 'Roger Casement',
    commonName: 'Roger Casement',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1864, to: 1916, label: '1864–1916' },
    summary: 'Consul who exposed the Congo and the Putumayo and died on the scaffold for Ireland.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'How did a British consul become an Irish rebel?',
        answer: 'I had served the empire as a consul, and my reports on the Congo and the Putumayo exposed the atrocities of those places. The war changed me: Ireland\'s cause came before the crown, and I went to Germany to seek arms for a rising.',
        source: { id: 'mcgarry-the-rising' },
      },
      {
        question: 'What happened with the arms?',
        answer: 'The Germans gave me rifles that never reached the coast, and I was captured after the Aud was scuttled in 1916. I was tried for treason for a landing I had, in the end, fought to call off.',
        source: { id: 'townshend-easter-1916' },
      },
      {
        question: 'How did you defend yourself?',
        answer: 'At my trial I denied the court\'s right to try me, since the crown had never so much as taxed or governed my countrymen. I was hanged at Pentonville with the best of the Rising, and the black diaries were used to blacken my name, which men still argue over.',
        source: { id: 'dib' },
      },
    ],
  },
  {
    id: 'james-larkin',
    name: 'James Larkin',
    commonName: 'Big Jim Larkin',
    eraId: 'road-to-the-rising',
    dateRange: { from: 1876, to: 1947, label: '1876–1947' },
    summary: 'Founder of the ITGWU and leader of the Dublin lockout, whose funeral a city stopped to watch.',
    primaryReference: { id: 'dib' },
    testimonies: [
      {
        question: 'Why did you come to Ireland?',
        answer: 'I came to organise the unskilled for the new unionism, and in 1908 I founded what became the ITGWU, taking in the labourers and carters the craft unions had forgotten. Employers called me a disturber; the workers called me Big Jim.',
        source: { id: 'nevin-connolly' },
      },
      {
        question: 'What was the Dublin lockout?',
        answer: 'In 1913, when we fought for the right to organise, the employers of Dublin locked out their workers and starved them for months. I was jailed and denied bail and hunger-struck, and the city broke only one side of the struggle, but the cause of labour stood.',
        source: { id: 'mcgarry-the-rising' },
      },
      {
        question: 'How did you end?',
        answer: 'I spent years in America and came home again in 1923 to lead the workers into harder decades. I died in 1947, and the funeral of tens of thousands showed how deep the movement had grown from the seed we sowed in 1913.',
        source: { id: 'dib' },
      },
    ],
  },

];

/**
 * The shipped roster spirits: the authored profiles merged with the
 * spirit-strength data file ({@link SPIRIT_STRENGTHS}, sourced from
 * `src/data/spirit-strengths.json`). The authored strength values live only
 * in that file so the balance tool can rewrite them as data; merging keeps
 * {@link Spirit.strength} a required field on the public roster shape.
 */
export const SPIRITS: readonly Spirit[] = SPIRIT_PROFILES.map((profile) => ({
  ...profile,
  strength: SPIRIT_STRENGTHS[profile.id],
}));

/**
 * The shipped adversary deck (mirrored from `src/data/adversaries.json`).
 *
 * One card per spirit (a strict 1:1 pairing), grouped across the same seven
 * era chapters. The authored order here is stable; gameplay order is produced
 * later by the seeded shuffle.
 */
export const ADVERSARIES: AdversaryDeck = adversariesJson as unknown as AdversaryDeck;

/**
 * The shipped moment cards (mirrored from `src/data/moments.json`).
 *
 * A curated 10–15 cards per side across all seven era chapters — deliberately
 * scarcer than the 68 figures per side. Each card is tagged by
 * {@link MomentCard.side}; the deck plumbing deals each side the cards with
 * its side tag (a draw from a deck may yield either a figure or a moment).
 */
export const MOMENT_CARDS: MomentDeck = momentsJson as unknown as MomentDeck;

/**
 * The moment ids a side is dealt, in deck order.
 *
 * The **single** per-side moment-id selection the game, the deck constructors
 * and the evidence tooling all read (RISE-0MWR1A414003RSF3): the composed draw
 * stream for each side is built from that side's moments (`side: 'spirit'` for
 * the player, `side: 'adversary'` for the adversary), so this helper is the one
 * definition of "which moments belong to a side". Modeled on the evidence
 * script's historical `adversaryMomentIds`, promoted into content so no caller
 * re-filters inline.
 *
 * @param side  Which side's moments to select.
 * @param cards The moment deck to filter (defaults to {@link MOMENT_CARDS}).
 * @returns That side's moment ids, in the deck's authored order.
 */
export function momentIdsForSide(
  side: MomentSide,
  cards: MomentDeck = MOMENT_CARDS,
): readonly string[] {
  return cards.filter((moment) => moment.side === side).map((moment) => moment.id);
}

/** The shipped roster: {@link ERAS} plus {@link SPIRITS}. */
export const ROSTER: Roster = { eras: ERAS, spirits: SPIRITS };

function pushError(
  errors: RosterValidationError[],
  code: RosterErrorCode,
  message: string,
  extra?: { spiritId?: string; eraId?: string },
): void {
  errors.push({ code, message, ...extra });
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** The circa marker a card's label carries in front of an estimated year. */
const CIRCA_PREFIX = 'c. ';

/**
 * Whether `label` opens with `year` at `offset` as a whole number: the year's
 * digits followed by a non-digit (or the end of the label), so a label such as
 * `12000–13000` is not mistaken for one displaying the birth year 1200.
 */
function labelOpensWithYear(label: string, year: number, offset: number): boolean {
  const digits = `${year}`;
  return (
    label.startsWith(digits, offset) && !/[0-9]/.test(label.charAt(offset + digits.length))
  );
}

/**
 * Whether a card's display label agrees with the figure's birth year: the
 * label opens with the birth year, optionally behind a `c. ` circa marker, and
 * that marker agrees with {@link DateRange.birthEstimated} in both directions —
 * an estimated birth year is always displayed circa-marked, and a circa-marked
 * birth year is always an estimate.
 */
function labelShowsBirthYear(label: string, birthYear: number, estimated: boolean): boolean {
  if (!isNonEmpty(label)) {
    return false;
  }
  const circaMarked = labelOpensWithYear(label, birthYear, CIRCA_PREFIX.length);
  if (circaMarked !== estimated) {
    return false;
  }
  return circaMarked || labelOpensWithYear(label, birthYear, 0);
}

/**
 * Validate a roster against the content contract.
 *
 * Enforces: unique spirit and era ids; non-empty names; a birth year strictly
 * before the death year with a non-empty adult window; a display label that
 * opens with the birth year (an optional `c. ` prefix that must agree with
 * {@link DateRange.birthEstimated} in both directions — mandatory for an
 * estimated birth year, forbidden for a documented one); spirits bound to a
 * known era; at least
 * {@link REQUIRED_SPIRITS_PER_ERA} spirits per era listed in non-decreasing
 * chronological order; at least {@link REQUIRED_TESTIMONIES_PER_SPIRIT}
 * testimonies per spirit, each with a question, an answer and a resolvable
 * source citation; a resolvable primary historical reference per spirit; a
 * strength in the validated range that exists for the roster id in the
 * strength data file (an entry without a roster id also fails).
 *
 * @param roster    The roster to validate (defaults to {@link ROSTER}).
 * @param sources   The source table to resolve references against (defaults to
 *                  {@link SOURCES}).
 * @param strengths The authored spirit-strength table to check the roster's
 *                  ids against (defaults to {@link SPIRIT_STRENGTHS}). A
 *                  roster id with no entry yields `missing-spirit-strength`;
 *                  an entry with no roster id yields `unknown-spirit-strength`.
 * @returns `{ ok, errors }` — `ok` is true only when `errors` is empty.
 */
export function validateRoster(
  roster: Roster = ROSTER,
  sources: Readonly<Record<string, Source>> = SOURCES,
  strengths: Readonly<Record<string, SpiritStrength>> = SPIRIT_STRENGTHS,
): RosterValidationResult {
  const errors: RosterValidationError[] = [];

  if (roster.eras.length === 0 || roster.spirits.length === 0) {
    pushError(errors, 'empty-roster', 'Roster must define at least one era and one spirit.');
    return { ok: false, errors };
  }

  // ── Duplicate ids ─────────────────────────────────────────────────────
  const spiritIds = new Set<string>();
  for (const spirit of roster.spirits) {
    if (spiritIds.has(spirit.id)) {
      pushError(errors, 'duplicate-id', `Duplicate spirit id "${spirit.id}".`, {
        spiritId: spirit.id,
      });
    }
    spiritIds.add(spirit.id);
  }

  const eraIds = new Set<string>();
  for (const era of roster.eras) {
    if (eraIds.has(era.id)) {
      pushError(errors, 'duplicate-era-id', `Duplicate era id "${era.id}".`, { eraId: era.id });
    }
    eraIds.add(era.id);
  }

  // ── Per-spirit checks ─────────────────────────────────────────────────
  const spiritById = new Map<string, Spirit>();
  // The strength entries must match the roster exactly: an entry for an id
  // that is not a roster spirit fails loudly rather than being ignored.
  for (const strengthId of Object.keys(strengths)) {
    if (!spiritIds.has(strengthId)) {
      pushError(
        errors,
        'unknown-spirit-strength',
        `Spirit-strength data file has an entry for "${strengthId}", which is not a roster spirit.`,
      );
    }
  }
  for (const spirit of roster.spirits) {
    spiritById.set(spirit.id, spirit);

    if (!isNonEmpty(spirit.name)) {
      pushError(errors, 'empty-name', `Spirit "${spirit.id}" has an empty name.`, {
        spiritId: spirit.id,
      });
    }
    if (!isNonEmpty(spirit.commonName)) {
      pushError(errors, 'empty-name', `Spirit "${spirit.id}" has an empty common name.`, {
        spiritId: spirit.id,
      });
    }

    const { from, to } = spirit.dateRange;
    const hasBirthYear = Number.isFinite(from);
    if (!hasBirthYear) {
      pushError(errors, 'missing-birth-year', `Spirit "${spirit.id}" is missing a birth year.`, {
        spiritId: spirit.id,
      });
    }
    if (!hasBirthYear || !Number.isFinite(to) || from >= to || !isNonEmpty(spirit.dateRange.label)) {
      pushError(
        errors,
        'invalid-date-range',
        `Spirit "${spirit.id}" has an invalid date range (${from}–${to}); a birth year must precede the death year.`,
        { spiritId: spirit.id },
      );
    } else {
      if (!labelShowsBirthYear(spirit.dateRange.label, from, spirit.dateRange.birthEstimated === true)) {
        pushError(
          errors,
          'label-birth-year-mismatch',
          `Spirit "${spirit.id}" label "${spirit.dateRange.label}" does not open with its birth year ${from}, or its \`c. \` prefix disagrees with birthEstimated (the prefix is required for an estimated birth year and forbidden for a documented one).`,
          { spiritId: spirit.id },
        );
      }
      const window = adultWindowFromYears(from, to);
      if (window.from > window.to) {
        pushError(
          errors,
          'empty-adult-window',
          `Spirit "${spirit.id}" died in ${to}, before the adult age of ${ADULT_AGE_MIN}; its adult window is empty.`,
          { spiritId: spirit.id },
        );
      }
    }

    if (!eraIds.has(spirit.eraId)) {
      pushError(errors, 'unknown-era', `Spirit "${spirit.id}" references unknown era "${spirit.eraId}".`, {
        spiritId: spirit.id,
      });
    }

    if (!isNonEmpty(spirit.primaryReference?.id)) {
      pushError(
        errors,
        'missing-primary-reference',
        `Spirit "${spirit.id}" is missing a primary reference.`,
        { spiritId: spirit.id },
      );
    } else if (sources[spirit.primaryReference.id] === undefined) {
      pushError(
        errors,
        'unknown-source',
        `Spirit "${spirit.id}" cites unknown primary source "${spirit.primaryReference.id}".`,
        { spiritId: spirit.id },
      );
    }

    const authoredStrength = strengths[spirit.id];
    if (authoredStrength === undefined) {
      pushError(
        errors,
        'missing-spirit-strength',
        `Spirit "${spirit.id}" has no entry in the spirit-strength data file; expected a strength in ${MIN_SPIRIT_STRENGTH}–${MAX_SPIRIT_STRENGTH}.`,
        { spiritId: spirit.id },
      );
    } else if (
      !Number.isInteger(spirit.strength) ||
      spirit.strength < MIN_SPIRIT_STRENGTH ||
      spirit.strength > MAX_SPIRIT_STRENGTH
    ) {
      pushError(
        errors,
        'invalid-spirit-strength',
        `Spirit "${spirit.id}" has strength ${spirit.strength}; expected ${MIN_SPIRIT_STRENGTH}–${MAX_SPIRIT_STRENGTH}.`,
        { spiritId: spirit.id },
      );
    }

    if (spirit.testimonies.length < REQUIRED_TESTIMONIES_PER_SPIRIT) {
      pushError(
        errors,
        'too-few-testimonies',
        `Spirit "${spirit.id}" has only ${spirit.testimonies.length} testimonies; at least ${REQUIRED_TESTIMONIES_PER_SPIRIT} are required.`,
        { spiritId: spirit.id },
      );
    }

    for (const [index, testimony] of spirit.testimonies.entries()) {
      if (!isNonEmpty(testimony.question) || !isNonEmpty(testimony.answer)) {
        pushError(
          errors,
          'invalid-testimony',
          `Spirit "${spirit.id}" testimony ${index} is missing a question or an answer.`,
          { spiritId: spirit.id },
        );
      }
      if (!isNonEmpty(testimony.source?.id)) {
        pushError(
          errors,
          'missing-testimony-source',
          `Spirit "${spirit.id}" testimony ${index} is missing a source citation.`,
          { spiritId: spirit.id },
        );
      } else if (sources[testimony.source.id] === undefined) {
        pushError(
          errors,
          'unknown-source',
          `Spirit "${spirit.id}" testimony ${index} cites unknown source "${testimony.source.id}".`,
          { spiritId: spirit.id },
        );
      }
    }
  }

  // ── Per-era checks ────────────────────────────────────────────────────
  for (const era of roster.eras) {
    if (era.spiritIds.length < REQUIRED_SPIRITS_PER_ERA) {
      pushError(
        errors,
        'era-too-few-spirits',
        `Era "${era.id}" has only ${era.spiritIds.length} spirits; at least ${REQUIRED_SPIRITS_PER_ERA} are required.`,
        { eraId: era.id },
      );
    }

    let previousFrom = Number.NEGATIVE_INFINITY;
    for (const spiritId of era.spiritIds) {
      const spirit = spiritById.get(spiritId);
      if (!spirit) {
        pushError(errors, 'unknown-era-spirit', `Era "${era.id}" references unknown spirit "${spiritId}".`, {
          eraId: era.id,
        });
        continue;
      }
      if (spirit.eraId !== era.id) {
        pushError(
          errors,
          'spirit-era-mismatch',
          `Spirit "${spiritId}" is listed under era "${era.id}" but declares era "${spirit.eraId}".`,
          { spiritId, eraId: era.id },
        );
      }
      if (spirit.dateRange.from < previousFrom) {
        pushError(
          errors,
          'era-dates-not-chronological',
          `Era "${era.id}" lists "${spiritId}" out of chronological order.`,
          { spiritId, eraId: era.id },
        );
      }
      previousFrom = spirit.dateRange.from;
    }
  }

  return { ok: errors.length === 0, errors };
}

function pushAdversaryError(
  errors: AdversaryValidationError[],
  code: AdversaryErrorCode,
  message: string,
  extra?: { adversaryId?: string; spiritId?: string; eraId?: string },
): void {
  errors.push({ code, message, ...extra });
}

/**
 * Validate an adversary deck against the content contract.
 *
 * Enforces: a non-empty deck of unique ids; **no id shared with the spirit
 * roster** (`id-collides-with-spirit` — every figure id must name exactly one
 * figure, so an id-keyed lookup such as `adultWindow` can never resolve a
 * namesake's dates); non-empty names and summaries; a
 * birth year strictly before the death year with a non-empty adult window; a
 * display label that opens with the birth year (an optional `c. ` prefix that
 * must agree with {@link DateRange.birthEstimated} in both directions —
 * mandatory for an estimated birth year, forbidden for a documented one); a
 * death year within
 * {@link TIMELINE_END_YEAR} (a birth year legitimately precedes the 1169
 * timeline start); adversaries bound to a known era; a resolvable primary
 * reference; a strength in
 * {@link MIN_ADVERSARY_STRENGTH}–{@link MAX_ADVERSARY_STRENGTH}; and a
 * `counterSpiritId` mapping that is a strict bijection onto the supplied
 * spirits (every adversary pairs a distinct spirit, and every spirit is the
 * canonical counter for exactly one adversary).
 *
 * @param deck    The deck to validate (defaults to {@link ADVERSARIES}).
 * @param spirits The spirit roster that defines the valid ids and eras
 *                (defaults to {@link SPIRITS}).
 * @param sources The source table to resolve references against (defaults to
 *                {@link SOURCES}).
 * @returns `{ ok, errors }` — `ok` is true only when `errors` is empty.
 */
export function validateAdversaries(
  deck: AdversaryDeck = ADVERSARIES,
  spirits: readonly Spirit[] = SPIRITS,
  sources: Readonly<Record<string, Source>> = SOURCES,
): AdversaryValidationResult {
  const errors: AdversaryValidationError[] = [];

  if (deck.length === 0) {
    pushAdversaryError(errors, 'empty-deck', 'Adversary deck must define at least one card.');
    return { ok: false, errors };
  }

  const spiritIds = new Set(spirits.map((spirit) => spirit.id));
  const eraIds = new Set(spirits.map((spirit) => spirit.eraId));
  const adversaryIds = new Set<string>();
  const pairedSpirits = new Set<string>();

  for (const adversary of deck) {
    if (adversaryIds.has(adversary.id)) {
      pushAdversaryError(errors, 'duplicate-id', `Duplicate adversary id "${adversary.id}".`, {
        adversaryId: adversary.id,
      });
    }
    adversaryIds.add(adversary.id);

    // Cross-deck uniqueness: the spirit roster and the adversary deck form one
    // id namespace. An id that names both a spirit and an adversary would make
    // every id-keyed lookup (`adultWindow`, `lifetimesOverlap`, portrait and
    // asset resolution) ambiguous, so a collision is a content error rather
    // than something a later lookup order has to paper over.
    if (spiritIds.has(adversary.id)) {
      pushAdversaryError(
        errors,
        'id-collides-with-spirit',
        `Adversary "${adversary.id}" re-uses the spirit id "${adversary.id}"; every figure id must identify exactly one figure.`,
        { adversaryId: adversary.id, spiritId: adversary.id },
      );
    }

    if (!isNonEmpty(adversary.name)) {
      pushAdversaryError(errors, 'empty-name', `Adversary "${adversary.id}" has an empty name.`, {
        adversaryId: adversary.id,
      });
    }
    if (!isNonEmpty(adversary.commonName)) {
      pushAdversaryError(
        errors,
        'empty-name',
        `Adversary "${adversary.id}" has an empty common name.`,
        { adversaryId: adversary.id },
      );
    }
    if (!isNonEmpty(adversary.summary)) {
      pushAdversaryError(errors, 'empty-summary', `Adversary "${adversary.id}" has an empty summary.`, {
        adversaryId: adversary.id,
      });
    }

    const { from, to } = adversary.dateRange;
    const hasBirthYear = Number.isFinite(from);
    if (!hasBirthYear) {
      pushAdversaryError(errors, 'missing-birth-year', `Adversary "${adversary.id}" is missing a birth year.`, {
        adversaryId: adversary.id,
      });
    }
    if (!hasBirthYear || !Number.isFinite(to) || from >= to || !isNonEmpty(adversary.dateRange.label)) {
      pushAdversaryError(
        errors,
        'invalid-date-range',
        `Adversary "${adversary.id}" has an invalid date range (${from}–${to}); a birth year must precede the death year.`,
        { adversaryId: adversary.id },
      );
    } else {
      if (!labelShowsBirthYear(adversary.dateRange.label, from, adversary.dateRange.birthEstimated === true)) {
        pushAdversaryError(
          errors,
          'label-birth-year-mismatch',
          `Adversary "${adversary.id}" label "${adversary.dateRange.label}" does not open with its birth year ${from}, or its \`c. \` prefix disagrees with birthEstimated (the prefix is required for an estimated birth year and forbidden for a documented one).`,
          { adversaryId: adversary.id },
        );
      }
      const window = adultWindowFromYears(from, to);
      if (window.from > window.to) {
        pushAdversaryError(
          errors,
          'empty-adult-window',
          `Adversary "${adversary.id}" died in ${to}, before the adult age of ${ADULT_AGE_MIN}; its adult window is empty.`,
          { adversaryId: adversary.id },
        );
      }
      if (to > TIMELINE_END_YEAR) {
        pushAdversaryError(
          errors,
          'date-out-of-range',
          `Adversary "${adversary.id}" death year ${to} falls outside the timeline (ends ${TIMELINE_END_YEAR}).`,
          { adversaryId: adversary.id },
        );
      }
    }

    if (!eraIds.has(adversary.eraId)) {
      pushAdversaryError(
        errors,
        'unknown-era',
        `Adversary "${adversary.id}" references unknown era "${adversary.eraId}".`,
        { adversaryId: adversary.id, eraId: adversary.eraId },
      );
    }

    if (!isNonEmpty(adversary.primaryReference?.id)) {
      pushAdversaryError(
        errors,
        'missing-primary-reference',
        `Adversary "${adversary.id}" is missing a primary reference.`,
        { adversaryId: adversary.id },
      );
    } else if (sources[adversary.primaryReference.id] === undefined) {
      pushAdversaryError(
        errors,
        'unknown-source',
        `Adversary "${adversary.id}" cites unknown source "${adversary.primaryReference.id}".`,
        { adversaryId: adversary.id },
      );
    }

    if (
      !Number.isInteger(adversary.strength) ||
      adversary.strength < MIN_ADVERSARY_STRENGTH ||
      adversary.strength > MAX_ADVERSARY_STRENGTH
    ) {
      pushAdversaryError(
        errors,
        'invalid-strength',
        `Adversary "${adversary.id}" has strength ${adversary.strength}; expected ${MIN_ADVERSARY_STRENGTH}–${MAX_ADVERSARY_STRENGTH}.`,
        { adversaryId: adversary.id },
      );
    }

    if (!isNonEmpty(adversary.counterSpiritId)) {
      pushAdversaryError(
        errors,
        'missing-counter-spirit',
        `Adversary "${adversary.id}" is missing a counter spirit.`,
        { adversaryId: adversary.id },
      );
    } else if (!spiritIds.has(adversary.counterSpiritId)) {
      pushAdversaryError(
        errors,
        'unknown-counter-spirit',
        `Adversary "${adversary.id}" pairs with unknown spirit "${adversary.counterSpiritId}".`,
        { adversaryId: adversary.id, spiritId: adversary.counterSpiritId },
      );
    } else if (pairedSpirits.has(adversary.counterSpiritId)) {
      pushAdversaryError(
        errors,
        'duplicate-counter-spirit',
        `Spirit "${adversary.counterSpiritId}" is the canonical counter for more than one adversary.`,
        { adversaryId: adversary.id, spiritId: adversary.counterSpiritId },
      );
    } else {
      pairedSpirits.add(adversary.counterSpiritId);
    }
  }

  for (const spirit of spirits) {
    if (!pairedSpirits.has(spirit.id)) {
      pushAdversaryError(errors, 'unpaired-spirit', `Spirit "${spirit.id}" has no paired adversary.`, {
        spiritId: spirit.id,
      });
    }
  }

  return { ok: errors.length === 0, errors };
}

/** Machine-readable moment validation failure codes. */
export type MomentErrorCode =
  | 'empty-deck'
  | 'missing-id'
  | 'duplicate-id'
  | 'moment-id-collides-with-figure'
  | 'empty-title'
  | 'empty-text'
  | 'empty-figures'
  | 'invalid-figure-count'
  | 'two-person-sides-mismatch'
  | 'concession-sides-mismatch'
  | 'unknown-figure'
  | 'duplicate-figure'
  | 'invalid-value'
  | 'missing-year'
  | 'invalid-year'
  | 'invalid-polarity'
  | 'unknown-side'
  | 'side-count-out-of-range'
  | 'missing-primary-reference'
  | 'unknown-source';

/** A single moment validation failure. */
export interface MomentValidationError {
  readonly code: MomentErrorCode;
  readonly message: string;
  readonly momentId?: string;
  readonly figureId?: string;
  readonly side?: string;
}

/** The result of {@link validateMomentCards}. */
export interface MomentValidationResult {
  readonly ok: boolean;
  readonly errors: readonly MomentValidationError[];
}

function pushMomentError(
  errors: MomentValidationError[],
  code: MomentErrorCode,
  message: string,
  extra?: { momentId?: string; figureId?: string; side?: string },
): void {
  errors.push({ code, message, ...extra });
}

/**
 * Validate the moment deck against the content contract.
 *
 * Enforces: a non-empty deck of unique, non-empty ids that never collide
 * with a figure id (the moment namespace is separate from the spirit/adversary
 * namespace); non-empty titles and
 * texts; figure lists sized to the polarity (one figure for a single-person
 * moment, two for a two-person moment, one adversary actor for a concession
 * moment); a two-person moment that pairs exactly one spirit with one
 * adversary (so the card's `+N` spirit / `−N` adversary polarity is always
 * meaningful); a concession moment that is `side: 'spirit'` and names an
 * adversary figure (the historical actor); every figure resolved against the
 * shared spirit/adversary id namespace; no figure appearing on more than one
 * card (the one-moment-per-figure cap); values within
 * {@link MIN_MOMENT_VALUE}–{@link MAX_MOMENT_VALUE}; a known polarity and
 * side; a resolvable primary reference into `sources`; and
 * {@link MIN_MOMENT_CARDS_PER_SIDE}–{@link MAX_MOMENT_CARDS_PER_SIDE} cards
 * in each side's deck (moments stay scarcer than the 68 figures per side).
 *
 * @param cards       The moment deck to validate (defaults to
 *                    {@link MOMENT_CARDS}).
 * @param spirits     The spirit roster that defines half the figure id
 *                    namespace (defaults to {@link SPIRITS}).
 * @param adversaries The adversary deck that defines the other half of the
 *                    figure id namespace (defaults to {@link ADVERSARIES}).
 * @param sources     The source table to resolve references against (defaults
 *                    to {@link SOURCES}).
 * @returns `{ ok, errors }` — `ok` is true only when `errors` is empty.
 */
export function validateMomentCards(
  cards: MomentDeck = MOMENT_CARDS,
  spirits: readonly Spirit[] = SPIRITS,
  adversaries: AdversaryDeck = ADVERSARIES,
  sources: Readonly<Record<string, Source>> = SOURCES,
): MomentValidationResult {
  const errors: MomentValidationError[] = [];

  if (cards.length === 0) {
    pushMomentError(errors, 'empty-deck', 'Moment deck must define at least one card.');
    return { ok: false, errors };
  }

  const spiritIds = new Set(spirits.map((spirit) => spirit.id));
  const adversaryIds = new Set(adversaries.map((adversary) => adversary.id));
  const cardIds = new Set<string>();
  // figure id → the first moment card that references it (one-moment-per-figure).
  const figureOwners = new Map<string, string>();

  for (const card of cards) {
    if (cardIds.has(card.id)) {
      pushMomentError(errors, 'duplicate-id', `Duplicate moment id "${card.id}".`, {
        momentId: card.id,
      });
    }
    cardIds.add(card.id);

    // Cross-deck uniqueness: a moment id must never name a figure. A moment
    // id that collides with a spirit or adversary id would corrupt
    // `findFigureById` resolution (and every figure-keyed board lookup), so a
    // collision is a content error rather than something a lookup order has
    // to paper over — the mirror of `validateAdversaries`' spirit guard.
    if (spiritIds.has(card.id) || adversaryIds.has(card.id)) {
      pushMomentError(
        errors,
        'moment-id-collides-with-figure',
        `Moment "${card.id}" re-uses a figure id; every id must name exactly one card (a moment or a figure).`,
        { momentId: card.id, figureId: card.id },
      );
    }

    if (!isNonEmpty(card.id)) {
      pushMomentError(errors, 'missing-id', 'A moment card is missing its id.', {
        momentId: card.id,
      });
    }
    if (!isNonEmpty(card.title)) {
      pushMomentError(errors, 'empty-title', `Moment "${card.id}" has an empty title.`, {
        momentId: card.id,
      });
    }
    if (!isNonEmpty(card.text)) {
      pushMomentError(errors, 'empty-text', `Moment "${card.id}" has empty moment text.`, {
        momentId: card.id,
      });
    }

    const rawYear = (card as unknown as { readonly year?: unknown }).year;
    if (rawYear === undefined) {
      pushMomentError(errors, 'missing-year', `Moment "${card.id}" is missing its year.`, {
        momentId: card.id,
      });
    } else if (
      typeof rawYear !== 'number' ||
      !Number.isInteger(rawYear) ||
      rawYear <= 0
    ) {
      pushMomentError(
        errors,
        'invalid-year',
        `Moment "${card.id}" has invalid year ${String(rawYear)}; expected a positive integer.`,
        { momentId: card.id },
      );
    }

    const validPolarity =
      card.polarity === 'single' ||
      card.polarity === 'two-person' ||
      card.polarity === 'concession';
    if (!validPolarity) {
      pushMomentError(
        errors,
        'invalid-polarity',
        `Moment "${card.id}" has unknown polarity "${card.polarity}"; expected "single", "two-person" or "concession".`,
        { momentId: card.id },
      );
    }

    if (card.figures.length === 0) {
      pushMomentError(errors, 'empty-figures', `Moment "${card.id}" names no figures.`, {
        momentId: card.id,
      });
    }

    if (validPolarity) {
      const expected = card.polarity === 'two-person' ? 2 : 1;
      if (card.figures.length !== expected) {
        pushMomentError(
          errors,
          'invalid-figure-count',
          `A ${card.polarity} moment must name ${expected} figure(s); "${card.id}" names ${card.figures.length}.`,
          { momentId: card.id },
        );
      }
    }

    if (card.polarity === 'two-person') {
      const spiritCount = card.figures.filter((figureId) => spiritIds.has(figureId)).length;
      const adversaryCount = card.figures.filter((figureId) => adversaryIds.has(figureId)).length;
      if (spiritCount !== 1 || adversaryCount !== 1) {
        pushMomentError(
          errors,
          'two-person-sides-mismatch',
          `Two-person moment "${card.id}" must name exactly one spirit and one adversary; it names ${spiritCount} spirit(s) and ${adversaryCount} adversary(ies).`,
          { momentId: card.id },
        );
      }
    }

    if (card.polarity === 'concession') {
      // A concession moment is a spirit-side card naming an opposing-side
      // (adversary) actor: the conversion is a spirit victory, and the named
      // figure is the historical actor the card's slot-wide debuff targets.
      const actorCount = card.figures.filter((figureId) => adversaryIds.has(figureId)).length;
      const spiritFigureCount = card.figures.filter((figureId) => spiritIds.has(figureId)).length;
      if (
        card.side !== 'spirit' ||
        card.figures.length !== 1 ||
        actorCount !== 1 ||
        spiritFigureCount !== 0
      ) {
        pushMomentError(
          errors,
          'concession-sides-mismatch',
          `Concession moment "${card.id}" must be spirit-side and name exactly one adversary actor; it is side "${card.side}" and names ${actorCount} adversary(ies) and ${spiritFigureCount} spirit(s).`,
          { momentId: card.id },
        );
      }
    }

    for (const figureId of card.figures) {
      if (!spiritIds.has(figureId) && !adversaryIds.has(figureId)) {
        pushMomentError(
          errors,
          'unknown-figure',
          `Moment "${card.id}" references unknown figure "${figureId}".`,
          { momentId: card.id, figureId },
        );
      }
      const owner = figureOwners.get(figureId);
      if (owner !== undefined) {
        pushMomentError(
          errors,
          'duplicate-figure',
          `Figure "${figureId}" appears on more than one moment card ("${owner}" and "${card.id}"); the one-moment-per-figure cap allows one card per figure.`,
          { momentId: card.id, figureId },
        );
      }
      figureOwners.set(figureId, card.id);
    }

    if (
      !Number.isInteger(card.value) ||
      card.value < MIN_MOMENT_VALUE ||
      card.value > MAX_MOMENT_VALUE
    ) {
      pushMomentError(
        errors,
        'invalid-value',
        `Moment "${card.id}" has value ${card.value}; expected ${MIN_MOMENT_VALUE}–${MAX_MOMENT_VALUE}.`,
        { momentId: card.id },
      );
    }

    if (card.side !== 'spirit' && card.side !== 'adversary') {
      pushMomentError(
        errors,
        'unknown-side',
        `Moment "${card.id}" has unknown side "${card.side}"; expected "spirit" or "adversary".`,
        { momentId: card.id, side: card.side },
      );
    }

    if (!isNonEmpty(card.primaryReference?.id)) {
      pushMomentError(
        errors,
        'missing-primary-reference',
        `Moment "${card.id}" is missing a primary reference.`,
        { momentId: card.id },
      );
    } else if (sources[card.primaryReference.id] === undefined) {
      pushMomentError(
        errors,
        'unknown-source',
        `Moment "${card.id}" cites unknown source "${card.primaryReference.id}".`,
        { momentId: card.id },
      );
    }
  }

  for (const side of ['spirit', 'adversary'] as const) {
    const count = cards.filter((card) => card.side === side).length;
    if (count < MIN_MOMENT_CARDS_PER_SIDE || count > MAX_MOMENT_CARDS_PER_SIDE) {
      pushMomentError(
        errors,
        'side-count-out-of-range',
        `Side "${side}" ships ${count} moment cards; expected ${MIN_MOMENT_CARDS_PER_SIDE}–${MAX_MOMENT_CARDS_PER_SIDE}.`,
        { side },
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Return the spirits belonging to an era chapter, in the era's declared order.
 *
 * @param eraId  The era id to look up.
 * @param roster The roster to search (defaults to {@link ROSTER}).
 * @returns The matching spirits, or `[]` for an unknown era.
 */
export function getSpiritsByEra(eraId: string, roster: Roster = ROSTER): Spirit[] {
  const era = roster.eras.find((candidate) => candidate.id === eraId);
  if (!era) {
    return [];
  }
  const byId = new Map(roster.spirits.map((spirit) => [spirit.id, spirit]));
  return era.spiritIds
    .map((id) => byId.get(id))
    .filter((spirit): spirit is Spirit => spirit !== undefined);
}

/**
 * Deterministically select a subset of the roster.
 *
 * The roster is copied, shuffled with a seeded RNG and truncated to `count`.
 * The same seed always yields the same subset in the same order; the source
 * roster is never mutated.
 *
 * @param seed   A deterministic seed (integer or string).
 * @param count  Number of spirits to draw. Clamped to `[0, roster length]`.
 * @param roster The roster to draw from (defaults to {@link ROSTER}).
 * @returns The selected spirits, in shuffled order.
 */
export function selectSpirits(seed: Seed, count: number, roster: Roster = ROSTER): Spirit[] {
  const pool = roster.spirits.slice();
  shuffleArray(pool, createSeededRng(seedToNumber(seed)));
  const clamped = Math.max(0, Math.min(Math.trunc(count), pool.length));
  return pool.slice(0, clamped);
}

/**
 * Reduce a {@link Seed} to a 32-bit integer for {@link createSeededRng}.
 *
 * Numbers are truncated; strings are hashed with FNV-1a so that string seeds
 * are reproducible across runs.
 */
export function seedToNumber(seed: Seed): number {
  if (typeof seed === 'number') {
    return Math.trunc(seed) | 0;
  }
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
