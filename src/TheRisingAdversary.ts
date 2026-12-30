/**
 * 1916: The Rising — the active adversary turn.
 *
 * Composes the pure pieces of the adversary loop into one deterministic turn
 * under the confirmed core loop (RISE-0MV75X0CS0059QL1). The adversary holds a
 * hand (start three, cap five), draws for free from its own seeded deck, and
 * each turn normally takes **one** action chosen by a fully deterministic
 * policy ({@link adversaryDecision}) — or, under the shipped **draw-and-play**
 * flag (`VITE_RISING_DRAW_AND_PLAY`, on, RISE-0MX1TETZA009I0AG), a **draw first
 * when the draw is legal and then that action**, a two-step turn; the
 * one-action ladder is kept when the flag is off.
 *
 * **The decision is a bounded, reply-aware search, not a one-ply ladder**
 * (RISE-0MWO54MAC008SIJ7, parent RISE-0MWNER7RZ0052BCO; the analysis, algorithm,
 * cost and fairness contract live in `docs/ai-adversary-design.md`). The
 * place-selection path consults
 * {@link ./TheRisingAdversarySearch.searchAdversaryAction}, which
 * walks two adversary plies — adversary play → the player's best reply →
 * adversary follow-up — under a hard per-decision visit budget
 * ({@link ./TheRisingAdversarySearch.SEARCH_VISIT_BUDGET}) and prices the
 * player's reply before the adversary's play is committed. The win-first,
 * final-chance wall-breaking, moment, denial and `instantFaceOff` sacrifice
 * rungs still short-circuit first, so their existing semantics survive; the
 * fallback placement is then chosen by the search rather than the retired
 * static {@link scoreTimelinePlay} ranking. The **draw-while-legal precedence
 * is restored** (RISE-0MWO54MO6002FTJP, the retune child's re-measurement of
 * the integration child's retirement): the search does not model the draw as a
 * candidate action, so retiring the precedence collapsed `progressiveFaceOff`
 * to a ~0.98 player win rate; a legal draw therefore outranks a fallback
 * placement again, with `drawWhileLegal: false` keeping the retired place-first
 * switch as the documented opt-out. The policy stays pure and deterministic
 * — the same state yields the same decision, with no `Math.random()` and no
 * read of the player's hand or either deck order (the information-parity
 * contract in {@link ./TheRisingAdversarySearch}).
 * **Discarding a dead card is the escape hatch, in two shapes**
 * (RISE-0MVWIE5FA000Q3VX AC3, Q1 = b): when no hand card has a **legal ordered
 * placement** *and* no draw is legal, the policy **discards** the deterministic
 * unplayable-or-lowest-strength hand card ({@link adversaryChooseDiscard} /
 * {@link adversaryDiscardCard}, RISE-0MVLJDY46000S9I7 AC5, unplayable
 * preference RISE-0MVWIE46B005C8ME AC2) so the game never stalls; and while a
 * draw is illegal it also discards when the hand holds an **unplayable** card
 * and the best legal play would **lose its face-off**, conceding the lost
 * stack's base strength as VP. The comparison is the chooser's own ranking —
 * place when the best play is winning or uncontested (or a neutral tie),
 * discard only when it loses — so no new face-off arithmetic is introduced and
 * the win-first and `instantFaceOff` sacrifice rungs are unchanged. The superseded **lowest-strength-only** rule survives as the
 * deterministic **tie-break** among equally unplayable (or equally playable)
 * cards, with hand order as the final tie-break
 * (RISE-0MVWIE46B005C8ME AC2).
 * The confirmed model has no per-side adversary timeline and no canonical
 * slot.
 *
 * **Stacking and multi-card plays (RISE-0MVOHRK1Z008MEN2, this slice
 * RISE-0MVSRUEGT0041JKW).** A play may lay **several** hand cards together into
 * **one** slot — extending the adversary's own stack or opening a new one — and
 * costs the turn's single action. The policy enumerates that space from the
 * single source of truth {@link ./TheRisingPlays.enumerateHandPlays} (≤ 31
 * subsets per slot, ≤ 155 per action at the five-card hand cap) and scores each
 * play with the resolver's own arithmetic (summed base strength, one support
 * read-out per stack), so its
 * judgement of a stacked slot can never disagree with the face-off that
 * resolves it. **No-op stacks are suppressed:** a play is ranked only when it
 * changes the slot's outcome or advances the blocking objective, so the AI
 * stacks to turn a losing/tie slot into a win (or to earn a block) and never
 * extends an already-winning, already-uncontested, already-tied or
 * already-losing stack for nothing. **Contest stacking is restrained, not
 * blanket-banned.** A multi-card play is eligible in a slot the player does
 * **not** occupy, and — as the narrow **deep-stack contest trigger**
 * ({@link mayPlayBatchInto}, RISE-0MW18TL9N000NHS2, spec slice
 * RISE-0MW2ROAGW008F37L) — in a slot the player holds with a **deep** stack
 * (≥ {@link DEEP_STACK_THRESHOLD} cards) **only** when the combined play wins
 * that face-off on the resolver's own arithmetic. A one-card occupant — and a
 * deep stack no combined play beats — keeps the retune of RISE-0MVUWCAMF006KGWH,
 * so the adversary still brings one champion per duel wherever one champion is
 * enough; see that helper for the measured reason (letting the AI stack into
 * *any* contest took the committed sweep to a 0.308 win rate, and every other
 * knob was measured and does not restore the envelope). The rules themselves
 * are unchanged: the human player can still stack into a contest from the UI.
 * Member order is deterministic — strength descending, ties broken by
 * death year (later-dying on top), then card id ({@link orderAdversaryPlay},
 * Appendix Q7 = C) — so the stack shape, not only its total, is reproducible.
 *
 * **Denial pricing and the follow-up gate (RISE-0MW18TL9N000NHS2, producer Q1).**
 * Winning the slot is not the only reason to commit a contest stack. Removing
 * the player's force denies its **VP source**, the **support** it lends its
 * neighbouring stacks and the **damage it sponges**; the producer's rule is
 * that the AI may launch such an attack but only when it has a **plan to follow
 * up**. {@link scoreDenialAttack} prices a hypothetical attack **net** — denial
 * value ({@link DENIAL_ENEMY_STACK_WEIGHT} × the enemy cards the symmetric
 * exchange **actually removes**, plus {@link DENIAL_SUPPORT_WEIGHT} × the
 * support the stack was lending when it leaves) minus the VP a lost play
 * concedes ({@link SlotFaceOff.playerVp}, the shared damage-based award),
 * {@link DENIAL_COMMIT_COST_WEIGHT} × every own card committed and the
 * symmetric own-side damage a surviving winner absorbs — and admits it
 * only when the net **exceeds** {@link DENIAL_NET_THRESHOLD} **and** a plan
 * exists. The plan is {@link evaluateFollowUpPlan} / {@link hasFollowUpPlan}: a
 * **held** card that could claim or win the affected slot (or the
 * support-weakened neighbour) is a certainty worth
 * {@link FOLLOW_UP_HELD_CERTAINTY}, otherwise a live deck card in the slot's
 * timeline band is worth its **deterministic** expectation
 * ({@link evaluateDeckExpectation}: band-matched live cards ÷ remaining deck
 * size), so a luck-dependent plan never reads better than a held one and no
 * `Math.random()` enters the policy. Every price lever (`denial*`,
 * `followUp*`) is exported as a constant and overridable through
 * {@link AdversaryTurnOptions}. **The placement ladder admits the denial branch
 * (RISE-0MW3GUQKX004W74K).** A **denial rung** sits between the winning rung and
 * the deliberate-sacrifice rung: the chooser takes the best play whose
 * {@link scoreDenialAttack} is admissible — `net > DENIAL_NET_THRESHOLD` **and**
 * a follow-up plan — at **any** player stack depth (producer Q1 = B), ranked by
 * the stated net then the shared tie-breaks. The same predicate extends
 * {@link mayPlayBatchInto}, so a **multi-card non-winning** contest play becomes
 * a candidate when its denial price is admissible (a winning deep-stack contest
 * is unchanged). The decision ladder mirrors the rung — `adversaryDecision`
 * places and `bestLegalPlay` ranks through the same view — so no denial position
 * is drawn past or discarded against. The price and the plan decide, never the
 * stack depth.
 *
 * **Contemporary-only contests (RISE-0MVLFQGU7002K8KY,
 * RISE-0MVLKAMKJ0014Y8R).** A slot may only be contested by two figures who
 * could have been alive at the same time — their adult lifetimes
 * `[birth + 20, death]` overlapping, boundary years
 * inclusive. The policy never ranks a non-coexisting contest: it never plays
 * into a slot whose occupant it could never have met, even when its strength
 * would win the face-off, and the fallback ladder prefers a slot it would win
 * against a contemporary, then an empty slot, then a **tied** contemporary slot
 * and only when nothing better is legal a slot it would lose against a
 * contemporary. The placement gate in
 * {@link ./TheRisingState}'s `adversary-play` transition enforces the same
 * rule, so the policy cannot return a slot the transition would reject. The
 * player faces no win-first restraint, only the same coexistence gate.
 *
 * Placement is scored by the shared face-off arithmetic in
 * {@link ./TheRisingRules.resolveBoardFaceOffs}, which the immediate path
 * applies to the slot a placement contests and can award the adversary the
 * match. The adversary never earns own-play VP — the retired
 * `ADVERSARY_TURN_VP_PER_STRENGTH` rule is gone; it scores only via won slots
 * (F8 AC4). **Neither a draw nor a place turn advances a clock** — there is no
 * death-date clock any more; the surviving mechanics resolve each contested
 * slot immediately.
 *
 * **Support-arithmetic parity (RISE-0MVPWP18U007YOSU).** Face-off totals are
 * computed with the **same** shared helpers the resolver uses
 * ({@link ./TheRisingRules.evaluateSupportBonus}), so the policy's judgement of
 * a winning/losing slot can never drift from the resolution's. Supporting
 * actors therefore influence the adversary's placement choice exactly as they
 * influence the face-off itself.
 *
 * **Timeline-aware placement (RISE-0MVEWCLVV006WN8L).** Slot index is a
 * timeline axis: the ordering rule rewards an adversary row whose death years
 * do not decrease from slot 0 to slot 4 (the retired +1 chronological bonus is
 * gone). The policy therefore
 * maps the **timeline** ({@link RISING_START_YEAR} → {@link RISING_FINAL_YEAR})
 * onto the five slots as five equal, half-open bands
 * ({@link timelineBandIndex} / {@link slotTimelineBand}) and combines three
 * objectives into one exported score ({@link scoreTimelinePlacement}):
 *
 * 1. **Date fit** — the signed distance between a card's death-year band and
 *    the candidate slot's band ({@link dateFitDistance}), 0 for an exact band
 *    match. Each band of misfit costs {@link DATE_FIT_WEIGHT}, and a band of
 *    **early** misfit (slot earlier than the card's epoch band) costs an extra
 *    {@link EARLY_DATE_FIT_PENALTY} because parking a recent card early raises
 *    the chronological floor for the slots to its right and blocks the early
 *    cards (the producer audit ruling of 2026-12-19,
 *    `docs/balance/ai-strength-2026-12-19.md`).
 * 2. **Order fit** — each adjacent pair of the adversary's own cards that would
 *    decrease in death year after the insertion costs
 *    {@link ORDER_VIOLATION_PENALTY}, so a date-consistent alternative is
 *    preferred.
 * 3. **Block value** — a winning placement that beats an earlier-dated player
 *    card in the contested slot earns {@link BLOCK_FACEOFF_WEIGHT}. The block
 *    objective is the per-slot face-off denial on every mechanic: the retired
 *    board-wide death sweep no longer exists, so nothing scores a removal
 *    outside the contested slot.
 *
 * The score only **ranks inside** the win-first decision: the adversary still
 * plays a winning placement immediately and draws only when no placement can
 * win and a draw is legal. Ties resolve deterministically by
 * score, then face-off margin (winning set) or strength (fallback), then the
 * lowest slot, then the earliest death year, then hand order. All four weights
 * are exported and overridable through {@link AdversaryTurnOptions} so balance
 * tooling and tests can retune the trade-off without touching policy code.
 *
 * **Epoch alignment (2026-12-19 audit ruling).** The producer's manual review
 * of the shipped reply-aware policy found the AI still put relatively recent
 * cards in earlier slots, blocking the placement of the early cards, and spread
 * cards thinly instead of building strength on single slots. Two policy changes
 * answer it (`docs/balance/ai-strength-2026-12-19.md`): the asymmetric
 * {@link EARLY_DATE_FIT_PENALTY} above, and the convex force-concentration term
 * in the search leaf's standing position
 * (`./TheRisingAdversarySearch.CONCENTRATION_WEIGHT`), which rewards stacking
 * strength into one slot over spreading it across several. The search also
 * keeps the acting play's own placement score in its non-leaf value
 * (`REPLY_PLACEMENT_WEIGHT`), so the epoch and stack terms reach the decision
 * rather than being dropped when the reply model answers.
 *
 * **Timeline coverage (RISE-0MW2AYWRP009NR9X, parent AC5).** While the
 * timeline-victory ruleset is on ({@link getTimelineVictory}), the policy also
 * values progress towards whole-timeline control: a play that covers an
 * **own-empty** slot earns {@link TIMELINE_COVERAGE_WEIGHT}, and the play whose
 * prospective board completes own coverage earns a whole-timeline bonus on top
 * (decided by the shared {@link evaluateTimelineControl} predicate). Stacking
 * onto an own-occupied slot covers no new ground, so it earns neither term.
 * Flag off: the term is exactly zero and every score is byte-identical.
 *
 * **Progression-mechanic parity (RISE-0MVM8CT8O005U24O,
 * RISE-0MVYA85LY0090EBA).** The build-time flag
 * ({@link getProgressionMechanic}) selects the **objective set**, not a separate
 * policy: the policy surface above stays shared and deterministic. The block
 * objective is the per-slot face-off denial on both surviving mechanics, and
 * both **immediate** mechanics ({@link isImmediateFaceOffMechanic}) share the
 * **slot-0 contention** objective ({@link SLOT_ZERO_CONTEST_WEIGHT} — winning or
 * claiming the front earns it, losing the front that hands the player the
 * both-card bonus costs it) **only while the build-time slot-0 shift flag is
 * on** ({@link getSlot0Shift}, RISE-0MWJ8K6TZ006UY94): with the flag off, slot 0
 * plays as an ordinary slot and earns no special contention value. The retired push for the rightmost slot is gone
 * (RISE-0MW7V58ZP0058NMI): occupying the rightmost slot no longer ends a match,
 * so the policy pursues whole-timeline coverage instead
 * ({@link TIMELINE_COVERAGE_WEIGHT}). Both weights are exported, documented and
 * overridable through {@link AdversaryTurnOptions}.
 *
 * **The `instantFaceOff` cost split (RISE-0MW18TL9N000NHS2, spec slice
 * RISE-0MW2RRIWN003F4C6).** One surface, one ladder — but the two immediate
 * mechanics disagree about who keeps a resolved contested slot, and the policy
 * prices that difference as a term rather than forking. `progressiveFaceOff`
 * leaves the exchange's survivors on the board, so a contest costs only the
 * opponent's card plus the own-side damage the symmetric exchange leaves on its
 * champion stack and supporters ({@link ATTRITION_LOSS_WEIGHT}). `instantFaceOff` disposes of
 * **every** resolved card — the loser to its discard pile, the winner to the
 * bottom of its own draw deck — so a contest play spends its **whole**
 * resulting own stack
 * (`INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT` × Σ own stack strength,
 * {@link INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT}, overridable through
 * {@link AdversaryTurnOptions.instantFaceOffContestLossWeight}). An uncontested
 * placement resolves nothing, so it carries no contest loss on either mechanic;
 * a progressive mechanic's term is exactly `0`, keeping its scores and choices
 * byte-identical.
 *
 * **Neutral ties (RISE-0MVRMIF0T008A72W, decision D4).** A duel that ends in an
 * exact-strength draw is a mutual destruction in the shared resolver — both
 * cards leave and neither side scores — so the policy's per-slot verdict is
 * **three-way** ({@link AdversaryPlacementEvaluation.outcome}): a win
 * (`adversary`), a loss (`player`) or a neutral `tie`. A tie is neither a win
 * (the adversary never plays a card believing a draw wins the slot) nor a denial
 * (a drawn front scores `0`, not `−W`). The fallback ladder is therefore
 * re-derived to four rungs — a gate-legal winning play, an uncontested slot, a
 * neutral **tied** contest and, last, a coexisting **losing** contest: a tie
 * trades cards one-for-one for no VP, which is worse than keeping the card in an
 * empty slot but better than losing the slot and handing the player its
 * strength. A no-op stack is still suppressed against the play's own outcome
 * tier, so a stack is kept only when it changes win/tie/loss (or earns a block).
 *
 * **Strategic sacrifice (RISE-0MVPXOELJ0039KAL, parent AC7).** Under
 * `instantFaceOff` every resolved contested slot sends **both** cards off the
 * board, so a deliberately losing placement is the adversary's only way to
 * remove a well-placed player card. A new rung between the winning set and the
 * draw/fallback ladder values that removal:
 * `net = SACRIFICE_ENEMY_STRENGTH_WEIGHT × enemy strength` plus the positional
 * value of freeing the front slot ({@link SACRIFICE_FRONT_SLOT_WEIGHT} at
 * slot 0) minus {@link SACRIFICE_COST_WEIGHT} × the sacrificed card's
 * strength, and takes the sacrifice only when the net **exceeds**
 * {@link SACRIFICE_THRESHOLD}. The rung is gated to `instantFaceOff`: the two
 * shipped mechanics keep their documented ladder byte-identical
 * ({@link scoreSacrificePlacement} / {@link adversaryChooseSacrifice}).
 *
 * **The moment rung (RISE-0MWJHR4IQ000MHPU; slot-targeted since
 * RISE-0MX0J5VB7006NJHW).** Directly below the winning-placement rung and
 * above the denial / sacrifice / draw / retire / discard rungs, the adversary
 * may **play a moment** when one improves a slot's outcome:
 * {@link adversaryChooseMoment} enumerates each held moment crossed with each
 * board slot, prices it with {@link scoreMomentPlay} — a weighted score over
 * the **verdict flip**, the **strength delta**, the **denial-like value** and
 * the no-battle **sweep penalty**, built from the summed allied slot buff and
 * the named-enemy debuff ({@link momentSlotAuraTerms}) — and the best
 * admissible play (`net > {@link MOMENT_NET_THRESHOLD}`) becomes the turn's
 * single action.
 * A moment in hand is never a placement candidate, and a winning placement
 * is never passed over for a moment.
 *
 * **Unplayable classification (RISE-0MVWIDZ70009USUN).**
 * {@link isAdversaryCardUnplayable} / {@link classifyUnplayableAdversaryCards}
 * answer the per-card question the discard policy consumes: a hand card is
 * **unplayable** when it has no gate-legal play in the supplied state and no
 * single gate-legal own placement would make it playable on the next adversary
 * turn. Both halves read the same placement gate and hand enumeration as the
 * rules and the policy, so the classification can never disagree with the
 * placement rules; the bounded one-step lookahead resolves the placement's
 * immediate contest through the rules' own `resolveImmediateFaceOffs` and
 * rebuilds the board with `loopBoardToStateBoard`.
 *
 * The finished policy reads that classification twice: the discard **chooser**
 * gives up an unplayable card first
 * ({@link adversaryChooseDiscard}), and the decision's **advantage comparison**
 * discards it in the wider branch when the best legal play would lose its
 * face-off ({@link discardBeatsBestPlay}, reached from {@link adversaryDecision}).
 *
 * **Limits of the classification** (documented, not silent): deadness is
 * **state-dependent**, so a card unplayable now may become playable later —
 * only **one** own placement (plus its immediate resolution) is modelled, never
 * a chain, so a card needing two placements is classified unplayable; a hand
 * card outside the supplied deck keeps the legacy "treated as placeable"
 * treatment and is never unplayable; and the classifier runs only on the
 * discard path, so a placement the comparison keeps never pays for it.
 *
 * **Measured cadence and the recorded re-baseline (RISE-0MVWIE76A007SC4K).**
 * The committed 250-seed `progressiveFaceOff` sweep moves on the finished
 * policy: ends on the then-current rightmost-slot rule 98.8% → 87.2%, deck-exhaustion ends 1.2% → 12.8%,
 * discards 1.58 / 2.67 → 9.36 / 8.56 per side per match, average player turns
 * 38.69 → 68.35, and the lookahead costs ~1.5× per action. Those figures are
 * the historical record: the re-baselined cadence bands were retired with the
 * RISE-0MWKP0SOS003607R test purge and **restored by RISE-0MWX1XQJH001NUUY**,
 * which re-measured the batch and pins it in
 * `tests/the-rising/TheRisingCadenceBands.test.ts`; the figures, the movement
 * and the **win-rate envelope breach** (0.380 against an accepted 0.40 floor,
 * carried to the producer as RISE-0MVZEOVQG0075XSU) are
 * recorded in `docs/balance/unplayable-discard-cadence-decision.md`.
 *
 * The module is deliberately renderer-free and pure. It sits on top of:
 * - {@link ./TheRisingState} — the shared-board `adversary-play`/draw helpers;
 * - {@link ./TheRisingRules.resolveBoardFaceOffs} — the shared face-off
 *   arithmetic (the only place conflicts are scored).
 *
 * Every function is deterministic: the same state and seed yield the same
 * turns.
 *
 * @module TheRisingAdversary
 */

import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import {
  ADVERSARIES,
  MOMENT_CARDS,
  ROSTER,
  deathYear,
  findMomentById,
  isMomentId,
  momentGateFigure,
  momentParticipants,
  momentSlotAdjustment,
  type Adversary,
  type AdversaryDeck,
  type MomentCard,
  type MomentDeck,
  type MomentPolarity,
  type MomentSide,
  type Roster,
  type Spirit,
} from './TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
  RISING_START_YEAR,
  canDraw,
  drawCard,
  effectiveStrength,
  isValidSlotIndex,
  retireRejection,
  stackDepth,
  stackMembers,
  transition,
  type BoardSlot,
  type RisingState,
} from './TheRisingState';
import type { BoardSide } from './TheRisingOrdering';
import {
  boardCardAt,
  boardCardsAt,
  boardCardsCoexist,
  canPlaceInOrder,
  evaluatePlacementGate,
  evaluateSupportBonus,
  evaluateTimelineControl,
  figureToBoardCard,
  loopBoardToStateBoard,
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type FaceOffResolution,
  type BoardCard,
  type LoopBoard,
} from './TheRisingRules';
import { enumerateHandPlays } from './TheRisingPlays';
import { getTimelineVictory } from './TheRisingTimelineVictory';
import { getSlot0Shift } from './TheRisingSlot0Shift';
import {
  getProgressionMechanic,
  isImmediateFaceOffMechanic,
  type ProgressionMechanic,
} from './TheRisingProgression';
import { getDrawAndPlay } from './TheRisingDrawAndPlay';
import {
  searchAdversaryAction,
  type AdversarySearchAction,
} from './TheRisingAdversarySearch';
/** Options accepted by the adversary-turn helpers. */
export interface AdversaryTurnOptions {
  /** Deck to resolve adversary strengths from (defaults to {@link ADVERSARIES}). */
  readonly deck?: AdversaryDeck;
  /** Roster to resolve the paired-spirit strength from (defaults to {@link ROSTER}). */
  readonly roster?: Roster;
  /** Cost of one band of date misfit (defaults to {@link DATE_FIT_WEIGHT}). */
  readonly dateFitWeight?: number;
  /**
   * Extra cost per band when the candidate slot is **earlier** than the card's
   * epoch band (defaults to {@link EARLY_DATE_FIT_PENALTY}).
   */
  readonly earlyDateFitPenalty?: number;
  /**
   * Value per point of force-concentration advantage in the search leaf's
   * standing position (defaults to the search module's `CONCENTRATION_WEIGHT`).
   */
  readonly concentrationWeight?: number;
  /** Cost of one adjacent own-order violation (defaults to {@link ORDER_VIOLATION_PENALTY}). */
  readonly orderViolationPenalty?: number;
  /** Value of a per-slot face-off denial (defaults to {@link BLOCK_FACEOFF_WEIGHT}). */
  readonly blockFaceoffWeight?: number;
  /**
   * Value of a **slot-0** contest or claim under both immediate mechanics
   * (`progressiveFaceOff` and `instantFaceOff`; defaults to
   * {@link SLOT_ZERO_CONTEST_WEIGHT}): `+W` for an attack win or an
   * uncontested claim, `−W` for a loss and `0` for a neutral tie. Ignored on
   * the other objective sets.
   */
  readonly slotZeroContestWeight?: number;
  /** Value per point of enemy strength a strategic sacrifice removes under
   * `instantFaceOff` (defaults to {@link SACRIFICE_ENEMY_STRENGTH_WEIGHT}).
   * Ignored under the shipped mechanics. */
  readonly sacrificeEnemyStrengthWeight?: number;
  /** Positional value of freeing the **front** slot (slot 0) via a strategic
   * sacrifice under `instantFaceOff` (defaults to
   * {@link SACRIFICE_FRONT_SLOT_WEIGHT}). Ignored under the shipped mechanics. */
  readonly sacrificeFrontSlotWeight?: number;
  /** Cost per point of the sacrificed card's strength under `instantFaceOff`
   * (defaults to {@link SACRIFICE_COST_WEIGHT}). Ignored under the shipped
   * mechanics. */
  readonly sacrificeCostWeight?: number;
  /** The net a losing placement must **exceed** before a strategic sacrifice is
   * taken under `instantFaceOff` (defaults to {@link SACRIFICE_THRESHOLD}).
   * Ignored under the shipped mechanics. */
  readonly sacrificeThreshold?: number;
  /** Value per point of effective strength the adversary's own champion stack
   * **and supporters** would lose to a won contest's symmetric damage exchange
   * (defaults to {@link ATTRITION_LOSS_WEIGHT}). */
  readonly attritionLossWeight?: number;
  /**
   * Value per point of own stack strength an **`instantFaceOff` contest** sends
   * off the board (defaults to {@link INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT}).
   * Every member of the resulting own stack — the cards already there plus the
   * play — leaves a resolved contest under `instantFaceOff`, so the whole stack
   * is the price. Ignored under the progressive mechanics (their survivors keep
   * the stack and only the exchange's own-side damage is priced) and for an
   * uncontested placement (nothing leaves).
   */
  readonly instantFaceOffContestLossWeight?: number;
  /**
   * Value per **own-empty slot** a play covers, plus the whole-timeline bonus
   * for completing control (defaults to {@link TIMELINE_COVERAGE_WEIGHT}).
   * Ignored while {@link getTimelineVictory} is off.
   */
  readonly timelineCoverageWeight?: number;
  /**
   * How deep the **player's** stack in a slot must be before a multi-card
   * contest play is even considered (defaults to {@link DEEP_STACK_THRESHOLD}).
   * The balance lever of the deep-stack contest trigger
   * (RISE-0MW18TL9N000NHS2): a higher value narrows the AI's appetite, a value
   * of `1` restores the blanket contest stacking RISE-0MVUWCAMF006KGWH measured
   * and retuned away. Because it is an option, tests can pin the trigger's
   * behaviour without depending on the shipped default.
   */
  readonly deepStackThreshold?: number;
  /**
   * The refill probability a freed slot must reach before the retire rung gives
   * it up (defaults to {@link RETAKE_ADVANTAGE_THRESHOLD}). A documented,
   * overridable balance lever: raising it makes the AI keep its wall more
   * conservatively, lowering it restores the older eagerness. Because it is an
   * option, tests can pin the gate’s behaviour without depending on the shipped
   * default (RISE-0MX0IGODG009WP74).
   */
  readonly retireAdvantageThreshold?: number;
  /**
   * Value per point of the **enemy** stack's base strength that a denial attack
   * removes (defaults to {@link DENIAL_ENEMY_STACK_WEIGHT}). One of the
   * denial-price levers of RISE-0MW18TL9N000NHS2.
   */
  readonly denialEnemyStackWeight?: number;
  /**
   * Value per point of support bonus the removed enemy stack was lending its
   * neighbouring stacks (defaults to {@link DENIAL_SUPPORT_WEIGHT}). One of the
   * denial-price levers of RISE-0MW18TL9N000NHS2.
   */
  readonly denialSupportWeight?: number;
  /**
   * Cost of one own card the denial play commits (defaults to
   * {@link DENIAL_COMMIT_COST_WEIGHT}). One of the denial-price levers of
   * RISE-0MW18TL9N000NHS2.
   */
  readonly denialCommitCostWeight?: number;
  /**
   * The net a denial attack must **exceed** before it is admissible (defaults
   * to {@link DENIAL_NET_THRESHOLD}). One of the denial-price levers of
   * RISE-0MW18TL9N000NHS2.
   */
  readonly denialThreshold?: number;
  /**
   * The price a **held-card follow-up plan** is worth (defaults to
   * {@link FOLLOW_UP_HELD_CERTAINTY}). The sweep driver's 
   * `--follow-up-certainty` lever (RISE-0MWCQ6JZ60079KN7 AC4): a candidate
   * certainty is measured end-to-end without touching the shipped constant,
   * and an unset option prices the plan exactly as before.
   */
  readonly followUpHeldCertainty?: number;
  /**
   * Whether the **retire** rung is available (defaults to `true`).
   *
   * The interactive game never sets it, so the adversary retires whenever the
   * rule applies. The headless match harness pins it **off** until its parity
   * slice mirrors the retire for both sides (PD7, RISE-0MWKLL5IN007W3M1), so
   * the committed cadence evidence and the historical batches stay
   * reproducible until that slice re-pins them. It is the same kind of
   * documented, overridable gate as the other rung options: it isolates the
   * pre-retire policy surface without forking the ladder.
   */
  readonly retire?: boolean;
  /**
   * Whether the reply-aware search chooses the fallback placement (defaults to
   * `true`). The committed before-baseline sweeps were measured with the
   * one-ply fallback, so their reproduction tests pass `searched: false` to
   * replay those figures; the interactive game and the retune child leave it
   * on. It is the same kind of documented, overridable gate as {@link retire}.
   */
  readonly searched?: boolean;
  /**
   * Whether the **draw-while-legal** precedence is in force (defaults to
   * `true`). The retune child's re-measurement
   * (RISE-0MWO54MO6002FTJP) found the precedence load-bearing: the search
   * does not model the draw as a candidate action, so retiring it (the
   * integration child's place-first switch) collapsed `progressiveFaceOff` to
   * a ~0.98 player win rate on the committed batch. The draw rung therefore
   * outranks a fallback placement again by default. Pass `drawWhileLegal:
   * false` to opt into the retired place-first precedence, which the
   * before-baseline reproduction tests do not need (they pass
   * `drawWhileLegal: true` / `searched: false` to replay those figures
   * exactly).
   */
  readonly drawWhileLegal?: boolean;
  /**
   * The moment cards the judgement reads (defaults to {@link MOMENT_CARDS}).
   * The adversary's moment deck is the shipped content mirror; a test passes
   * a small fixture deck so its arithmetic does not depend on any particular
   * content value.
   */
  readonly momentDeck?: MomentDeck;
  /**
   * Value per verdict step a moment gains the adversary (defaults to
   * {@link MOMENT_VERDICT_FLIP_WEIGHT}). One of the moment-price levers of
   * RISE-0MWJHR10Q009U5MR.
   */
  readonly momentVerdictFlipWeight?: number;
  /**
   * Value per point of adversary-favouring margin a moment adds to the
   * resolved slot total (defaults to {@link MOMENT_STRENGTH_DELTA_WEIGHT}).
   * One of the moment-price levers of RISE-0MWJHR10Q009U5MR.
   */
  readonly momentStrengthDeltaWeight?: number;
  /**
   * Value per point of enemy base strength a moment shaves (defaults to
   * {@link MOMENT_DENIAL_VALUE_WEIGHT}). One of the moment-price levers of
   * RISE-0MWJHR10Q009U5MR.
   */
  readonly momentDenialValueWeight?: number;
  /**
   * The net a moment must **exceed** before it is worth the turn (defaults to
   * {@link MOMENT_NET_THRESHOLD}). One of the moment-price levers of
   * RISE-0MWJHR10Q009U5MR.
   */
  readonly momentThreshold?: number;
  /**
   * The fixed penalty charged when a moment is played onto a slot holding **no
   * allied characters** (defaults to {@link MOMENT_SWEEP_PENALTY}). A moment on
   * such a slot buffs nobody and is swept when the enemy takes the slot with no
   * battle, so the price must pay for the likely discard.
   */
  readonly momentSweepPenalty?: number;
}

/** The number of timeline bands (one per board slot). */
export const TIMELINE_BAND_COUNT = BOARD_SLOT_COUNT;

/**
 * Default cost of **one band of date misfit** in the timeline score.
 *
 * Documented defaults for {@link scoreTimelinePlacement}:
 * - {@link DATE_FIT_WEIGHT} = 1
 * - {@link ORDER_VIOLATION_PENALTY} = 2 (an own-order violation costs more than
 *   one band)
 * - {@link BLOCK_FACEOFF_WEIGHT} = 2 (a denial outweighs one band)
 */
export const DATE_FIT_WEIGHT = 1;

/** Default cost of one adjacent own-order violation (see {@link DATE_FIT_WEIGHT}). */
export const ORDER_VIOLATION_PENALTY = 2;

/**
 * Default **extra** cost per band when a play places a card in a slot **earlier**
 * than the card's own epoch band (`dateFit < 0`) — the producer's audit ruling
 * of 2026-12-19 (`docs/balance/ai-strength-2026-12-19.md`).
 *
 * The symmetric {@link DATE_FIT_WEIGHT} prices a band of misfit in either
 * direction alike. Placing a *relatively recent* card in an *earlier* slot is
 * not symmetric with the reverse: because an empty slot may only be opened in
 * chronological order across the shared timeline, a late-dated card parked
 * early sets a high floor for every slot to its right and **blocks the early
 * cards** from being placed there. The producer's feedback asks the AI to lean
 * towards the card's own epoch band, and — when it deviates for a clear
 * strategic advantage — to keep the deviation near the correct epoch. This
 * extra per-band cost, applied only to the early direction, encodes that
 * asymmetry: a card placed early pays `DATE_FIT_WEIGHT + EARLY_DATE_FIT_PENALTY`
 * per band, a card placed late pays only `DATE_FIT_WEIGHT` per band, and an
 * exact-epoch placement pays nothing.
 *
 * It is one named, overridable lever
 * ({@link AdversaryTurnOptions.earlyDateFitPenalty}) so the balance sweep can
 * re-measure it without touching the arithmetic. It is part of the reply-aware
 * policy and is gated off when {@link AdversaryTurnOptions.searched} is
 * explicitly `false` (the frozen one-ply baseline the committed historical
 * payloads were measured with), so those payloads stay reproducible.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const EARLY_DATE_FIT_PENALTY = 4;

/**
 * Build-time slot-0 shift gate (RISE-0MWJ8K6TZ006UY94). The slot-0
 * contention weight below is applied **only when the slot-0 shift flag is
 * on** (`getSlot0Shift`): with the flag **off** — the shipped default — slot 0
 * plays as an ordinary slot, so slot-0 placements are scored exactly like any
 * other slot (the per-slot face-off denial still applies) and this
 * `SLOT_ZERO_CONTEST_WEIGHT` term is skipped entirely. With the flag **on**
 * the legacy pricing applies byte-for-byte.
 *
 * Default value of contesting or claiming **slot 0** under both immediate
 * mechanics (`progressiveFaceOff` and `instantFaceOff`, RISE-0MVM8CT8O005U24O,
 * RISE-0MVYA85LY0090EBA) — the slot-0 shift flag is on.
 *
 * Slot 0 is the front of the conveyor: a won contest there scores the winner
 * **both** cards (the both-card rule both immediate mechanics share), clears
 * both cards and shifts the timeline one step, and a shift can cascade further
 * contests.
 * The adversary therefore weighs the front in both directions:
 *
 * - **Attacking** — a placement into a player-held slot 0 that the adversary
 *   would win scores +{@link SLOT_ZERO_CONTEST_WEIGHT} (it takes the both-card
 *   bonus and unblocks the timeline for a possible cascade).
 * - **Losing** — a placement into slot 0 the adversary would **lose** scores
 *   −{@link SLOT_ZERO_CONTEST_WEIGHT}: it hands the player the both-card bonus
 *   and a cascade.
 * - **Tied** — a placement into slot 0 that ends in an exact-strength **draw**
 *   scores `0`: both cards trade, neither side takes the both-card bonus and the
 *   shift (with any cascade) is symmetric, so the front is neither won nor
 *   denied (decision D4, RISE-0MVRMIF0T008A72W). The retired reading priced a
 *   drawn front as a denial because the resolver used to call a tie a player
 *   win; it no longer does.
 * - **Claiming** — a placement into an uncontested slot 0 scores
 *   +{@link SLOT_ZERO_CONTEST_WEIGHT}: holding the front denies the player the
 *   same bonus and keeps the pressure on the end condition.
 *
 * The numeric value is **re-derived** from a seeded sweep under the neutral-tie
 * rule rather than inherited from the old semantics: the candidate table, the
 * sample size and the chosen `W` are recorded in
 * `docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.md`
 * (RISE-0MVRMIF0T008A72W, decision D4). On that 1,000-seed batch the weight is
 * statistically indistinguishable across `W = 2…6`, so the incumbent `3` is
 * **retained** rather than moved to chase noise; the report records the whole
 * candidate table and the selection rule.
 *
 * The block objective does not change with the mechanic: a winning placement's
 * only block component is the per-slot face-off denial, which these weights
 * combine with the slot-0 value.
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SLOT_ZERO_CONTEST_WEIGHT = 3;

/**
 * Default value per point of **enemy** strength a strategic sacrifice removes
 * under `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent AC7).
 *
 * Under `instantFaceOff` **both** cards leave the board when a contested slot
 * resolves, so a deliberately **losing** placement is the adversary's only way
 * to get a well-placed player card removed. The sacrifice objective scores
 * that removal: the enemy card's base strength (weighted by this constant)
 * plus the positional value of freeing the front slot
 * ({@link SACRIFICE_FRONT_SLOT_WEIGHT} at slot 0) minus the sacrificed card's
 * strength weighted by {@link SACRIFICE_COST_WEIGHT}. The policy takes the sacrifice only when the
 * net **exceeds** {@link SACRIFICE_THRESHOLD}, so with the default weights it
 * never throws a card away for no net gain.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SACRIFICE_ENEMY_STRENGTH_WEIGHT = 1;

/**
 * Default positional value of freeing the **front** slot (slot 0) via a
 * strategic sacrifice under `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent
 * AC7).
 *
 * Removing the player's front card keeps the player from pressing a slot-0
 * contest — under `instantFaceOff` winning slot 0 awards the both-card bonus
 * and shifts the conveyor forward — and frees the front for the adversary.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SACRIFICE_FRONT_SLOT_WEIGHT = 2;

/**
 * Default cost per point of the **sacrificed** card's strength under
 * `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent AC7). The sacrificed card
 * leaves to the adversary's discard pile and never returns, so its base
 * strength is the price of the removal.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const SACRIFICE_COST_WEIGHT = 1;

/**
 * Default net a losing placement must **exceed** before the adversary makes a
 * strategic sacrifice under `instantFaceOff` (RISE-0MVPXOELJ0039KAL, parent
 * AC7). Zero means "only sacrifice for a strictly positive net gain": with the
 * default weights the adversary never throws a card away for no net gain, and
 * the exported constant is the documented balance lever every overridable
 * weight and this threshold tune together.
 */
export const SACRIFICE_THRESHOLD = 0;

/** Default value of a winning placement that denies an earlier-dated player card (see {@link DATE_FIT_WEIGHT}). */
export const BLOCK_FACEOFF_WEIGHT = 2;

/**
 * Default cost per point of effective strength the adversary's own champion
 * stack **and supporters** would lose to a won contest's symmetric damage
 * exchange (parent AC2, RISE-0MWKP0VFI00569W9).
 *
 * Under the symmetric model a contested slot costs **both** sides cards: each
 * side deals its full participating strength — champion stack plus uncapped
 * support — and absorbs the opponent's, champion-first then into its
 * supporters. A contest the adversary *wins* can therefore still cripple — or
 * wipe — the very force it won with, and may damage its supporting neighbours
 * too. The policy prices that cost by subtracting `ATTRITION_LOSS_WEIGHT ×
 * lostStrength` from the play's timeline score, where `lostStrength` is read
 * from the shared resolver's own absorption record
 * (`resolveBoardFaceOffs(...).faceOffs[].exchange`), never from
 * re-implemented arithmetic. A wipe — every contested own member removed —
 * loses the **whole** stack, so its penalty is the full own strength: the floor
 * below any survivable outcome. The policy additionally treats a would-be wipe
 * as tie-equivalent (both stacks leave, nobody scores), so it can never outrank
 * a safe non-contest placement.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const ATTRITION_LOSS_WEIGHT = 1;

/**
 * Default cost per point of own stack strength a resolved **`instantFaceOff`
 * contest** sends off the board (defaults to `1`).
 *
 * The two shipped immediate mechanics disagree about who keeps the contested
 * slot: `progressiveFaceOff` leaves the exchange's survivors on the board (the
 * symmetric damage exchange is its only own-card cost,
 * {@link ATTRITION_LOSS_WEIGHT}), while `instantFaceOff` disposes of **every**
 * resolved card — the loser to its discard pile and the winner to the bottom of
 * its own draw deck. A contest play therefore spends its **whole** resulting own
 * stack under `instantFaceOff`, not just the damage a surviving stack absorbs.
 *
 * The policy prices that difference as one weighted term in
 * {@link scoreTimelinePlay}: `INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT ×` the
 * resulting own stack’s summed base strength, subtracted from the play’s
 * timeline score. The term is exactly `0` for an uncontested placement (nothing
 * is resolved) and for every progressive mechanic, so their scores and choices
 * are byte-identical to before.
 *
 * The default `1` prices one point of lost strength like one band of date fit
 * ({@link DATE_FIT_WEIGHT}) and one point of enemy strength a sacrifice removes
 * ({@link SACRIFICE_ENEMY_STRENGTH_WEIGHT}): a contest that throws its own
 * stack away is worth it only where the move itself — a block, the front slot,
 * the end condition — pays for the cards it spends. It is one named, overridable
 * lever ({@link AdversaryTurnOptions.instantFaceOffContestLossWeight}), so a
 * balance review can retune the `instantFaceOff` appetite without touching the
 * arithmetic or forking the ladder.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT = 1;

/**
 * Default value of **timeline coverage** — one own-empty slot a play fills —
 * while the timeline-victory ruleset is on (parent AC5,
 * RISE-0MW2AYWRP009NR9X).
 *
 * The timeline-victory ruleset wins a match for the side that holds at least
 * one of its own characters in **every** slot ({@link evaluateTimelineControl}),
 * so breadth of own coverage is progress towards a decisive win — and, since
 * 2026-11-12 (Q2=A, RISE-0MW7V58ZP0058NMI), completing that coverage **ends**
 * the match as well as deciding it. The policy therefore adds `TIMELINE_COVERAGE_WEIGHT × 1` for a play into a slot the
 * adversary does not yet cover, and a whole-timeline bonus of
 * `TIMELINE_COVERAGE_WEIGHT × BOARD_SLOT_COUNT` when the resulting board gives
 * the adversary full coverage. Stacking onto an own-occupied slot covers no new
 * ground, so it earns neither term.
 *
 * The default `1` prices one coverage step like one band of date fit
 * ({@link DATE_FIT_WEIGHT}): covering ground is worth pursuing, but a single
 * step does not outbid a won front ({@link SLOT_ZERO_CONTEST_WEIGHT}).
 * Completing control is worth a whole timeline of steps (5), which reflects
 * that it wins the match outright.
 * The value is one named, overridable lever, so a balance review can retune it
 * without touching the arithmetic.
 *
 * Ignored entirely while {@link getTimelineVictory} is off: the term is then
 * exactly `0`, so every flag-off score is byte-identical to today's.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const TIMELINE_COVERAGE_WEIGHT = 1;

/**
 * How deep the **player's** stack in a slot must be before the adversary may
 * lay a **multi-card** play into that contest — the **deep-stack contest
 * trigger** (RISE-0MW18TL9N000NHS2, spec slice RISE-0MW2ROAGW008F37L).
 *
 * The rules let either side stack any number of hand cards into one slot for a
 * single action, and `mayPlayBatchInto` ({@link mayPlayBatchInto}) is the single
 * policy choke point that decides whether the **AI** offers such a play. The
 * ban RISE-0MVUWCAMF006KGWH introduced measured 0.308 / 6.95 (committed 250-seed
 * batch, `cf9043b`) when the AI stacked into *every* contest, so the policy
 * reopens exactly the narrow case a human player already uses: a **deep** player
 * stack, answered by a combined play that **wins** that face-off on the
 * resolver's own arithmetic. A one-card occupant and a deep stack no combined
 * play beats keep the old refusal, so the measured appetite is not silently
 * widened.
 *
 * The shipped starting value is **2**: a player stack of two or more cards is
 * "deep" (one occupant is the case the retune was measured on). The value is a
 * documented, overridable balance lever — {@link AdversaryTurnOptions.deepStackThreshold}
 * retunes it without touching policy code, exactly as the weight constants are
 * retuned.
 *
 * Units: player cards in one slot (an integer depth, never a score point).
 */
export const DEEP_STACK_THRESHOLD = 2;

/**
 * How many future draws the retire rung’s refill estimate looks ahead
 * (RISE-0MX0IGODG009WP74, parent AC2).
 *
 * The adversary retires an own timeline stack only for the **chance** of
 * refilling the freed slot later, so the retire is only worth taking when a
 * fitting card is likely to arrive within a short horizon. This constant is
 * that horizon: the at least-one-fits probability ({@link
 * evaluateSlotRetakeExpectation}) resolves over the next `h = min(horizon, N)`
 * draws from the remaining deck, `1 − C(N−K, h) / C(N, h)`.
 *
 * Bounded and documented by design: a small constant keeps the estimate a
 * composition count over the deck instead of an unbounded search, so the same
 * state always reports the same number and the balance sweep can replay it
 * (no `Math.random()`). The shipped value is tuned through the AC4 250-seed
 * sweep and recorded in `docs/balance/retire-advantage-decision.md`.
 *
 * Units: draws (an integer count of future turns’ worth of deck cards).
 */
export const RETAKE_HORIZON_DRAWS = 3;

/**
 * The refill probability a freed slot must reach before the retire rung gives
 * the slot up (RISE-0MX0IGODG009WP74, parent AC3).
 *
 * Retiring a wall card is only worth it when the slot is likely to be retaken:
 * holding a card in **every** slot is itself a win condition, and a placed card
 * carries its strength and chronological bonus, so an unreplaced retire is a
 * straight loss of tempo, board position and the wall race — strictly worse
 * than discarding a dead hand card, which could not be played anyway.
 *
 * The bar is expressed on {@link evaluateSlotRetakeExpectation}’s estimate
 * (`[0, 1]`, the chance a fitting card arrives within
 * {@link RETAKE_HORIZON_DRAWS} draws). A candidate slot is retired only when
 * the estimate reaches this value; otherwise {@link adversaryChooseRetire}
 * returns `null` and {@link adversaryDecision} falls through to the existing
 * discard rung. This is the operationalisation of “the retire must beat the
 * ladder’s next option (the discard escape)”: a refill above the bar is worth
 * more than the discard, one below it is not.
 *
 * A documented, overridable balance lever via
 * {@link AdversaryTurnOptions.retireAdvantageThreshold}, tuned through the AC4
 * 250-seed sweep and recorded in `docs/balance/retire-advantage-decision.md`.
 *
 * Units: a probability in `[0, 1]`.
 */
export const RETAKE_ADVANTAGE_THRESHOLD = 0.5;

/**
 * Value of one point of an enemy stack's **base strength** in the denial price
 * (defaults to `1`).
 *
 * What a denial attack removes is the force the symmetric exchange destroys,
 * and under the shipped rules one quantity carries both of the things that
 * force is worth: the summed base strength of the removed cards is the **VP it
 * can score or deny** (the removed cards' strength is the winner's victory
 * points, at one VP per point) **and** the **damage it sponges** (each card
 * absorbs damage up to its own strength). Pricing the removed base strength
 * once therefore reads both without inventing a second unit; the support the
 * stack lends its neighbours is a separate term ({@link DENIAL_SUPPORT_WEIGHT})
 * because it is a separate quantity on the board.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const DENIAL_ENEMY_STACK_WEIGHT = 1;

/**
 * Value of one point of **support bonus** the removed enemy stack was lending
 * its neighbouring stacks (defaults to `1`).
 *
 * A neighbour is supported by an adjacent stack of its own side
 * ({@link evaluateSupportBonus}) and the removed stack is that helper, so
 * denying it weakens the neighbours too. The price reads the support delta
 * through the shared helper (the bonus with the stack minus the bonus without
 * it), never a re-implemented support sum, so the policy cannot disagree
 * with the face-off arithmetic.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const DENIAL_SUPPORT_WEIGHT = 1;

/**
 * Cost of one **own card** a denial play commits (defaults to `1`).
 *
 * An attack spends hand cards: under the progressive mechanic a lost play
 * leaves them on the board's discard pile, under `instantFaceOff` every member
 * of a resolved contest leaves the board. Each committed card is therefore a
 * real cost of the attack, counted per card rather than per strength point so
 * the term prices the hand it spends rather than re-pricing the strength the
 * enemy-stack term already covers.
 *
 * Units: additive score points per committed card.
 */
export const DENIAL_COMMIT_COST_WEIGHT = 1;

/**
 * The net a denial attack must **exceed** before it is admissible (defaults to
 * `4`).
 *
 * A net at or below the threshold means the attack spends more (in VP, cards
 * and absorbed damage) than the enemy stack it removes is worth, so it is refused.
 * The shipped value was `0` when the denial rung was first wired, and the
 * committed 250-seed batch measured that as far too aggressive: the rung fired
 * 877 times on 207 of 250 seeds and collapsed `progressiveFaceOff` to a 0.220
 * player win rate (VP spread 6.47), worse than the blanket-stacking regression
 * the epic lifts (RISE-0MW4H8A9Q009BR5S). The retune
 * (RISE-0MW5L984S006HFXD, producer Q6 = B / Q7 = i) measured the candidates
 * `0`–`5` and ships `4`: it is the smallest integer threshold that restores
 * like-for-like parity on the committed batch (`progressiveFaceOff` 0.348 win
 * rate / 0.33 VP spread against the `287dd16` baseline 0.340 / 0.38;
 * `instantFaceOff` 0.556 win rate, no worse than its pre-retune tree) while the
 * rung still fires (16 fires on 14 of 250 seeds, down from 877). `3` fell just
 * short of the 0.340 floor (0.332); `5` is inert and pushes the spread past
 * 0.38 again, so the search stopped at `4`.
 *
 * Those win rates were measured on the pre-exchange arithmetic, which the
 * symmetric damage-exchange ruleset (`RISE-0MWKP0SOS003607R`) retired: the
 * shipped `progressiveFaceOff` figure is now 0.524 / spread 1.40
 * (`docs/balance/`, RISE-0MWT9SM3M0003GC3), so they justify the shipped `4`
 * against their own baseline and are not a statement about the current tree.
 *
 * A balance review can move it through
 * {@link AdversaryTurnOptions.denialThreshold} without touching the arithmetic,
 * and must never consult it as a rule: it is a default apptable, not a gate.
 *
 * Units: additive score points, directly comparable with the denial `net`.
 */
export const DENIAL_NET_THRESHOLD = 4;

/**
 * The value of a **held-card** follow-up plan — a certainty (defaults to `1`).
 *
 * A follow-up plan is what makes a denial attack worth launching
 * (RISE-0MW18TL9N000NHS2, producer Q1): the AI may weaken the opposition only
 * when it can carry on afterwards. A held card that can claim or win the
 * affected slot — or win a neighbouring slot the removal just weakened — is a
 * **certain** plan, so it is worth this full value. A luck-dependent plan (a
 * live deck card in the slot's timeline band) is worth its expectation instead
 * ({@link evaluateDeckExpectation}), which is the band-matched live cards over
 * the remaining deck size and is therefore at most `1` — held-card certainty
 * outranks it as long as the deck holds more than one card.
 *
 * Units: plan value, `0`–`1` (certainty), never a score point.
 */
export const FOLLOW_UP_HELD_CERTAINTY = 1;

/**
 * Value of **one verdict step** a moment gains the adversary
 * ({@link scoreMomentPlay}, shipped `2`).
 *
 * A moment's verdict flip prices the swing in the slot's three-state outcome:
 * `loss → tie` and `tie → win` are each one step, `loss → win` is two. The
 * weight scales each step, so a full loss→win flip is worth twice a single
 * band at the shipped `2`. The ladder is `loss` (`0`), `tie` (`1`), `win`
 * (`2`); an uncontested slot (`null`) scores `0` steps — there is no contest
 * to flip.
 *
 * **250-seed re-tune (RISE-0MX0J5VB7006NJHW).** Re-measured on the committed
 * `rising-moment-adversary` batch under slot-targeted pricing: lowering this
 * to `1` left the chosen threshold-1 reading byte-identical (the admissible
 * plays are strength-delta driven), so the shipped `2` is retained for the
 * verdict flips the slot aura can still buy.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const MOMENT_VERDICT_FLIP_WEIGHT = 2;

/**
 * Value of one point of **adversary-favouring margin** a moment adds to the
 * resolved slot total ({@link scoreMomentPlay}, shipped `1`).
 *
 * A slot-bound moment changes the slot's margin — `own total − enemy total`,
 * each the summed base strengths plus the support bonus — through the rules
 * layer's slot aura: every allied character gains the authored value, the key
 * figure doubles its printed strength in place of that bonus, and a two-person
 * moment's named enemy loses the authored value. The term prices that summed
 * movement even when it does not cross a verdict boundary. A moment never
 * enters the support bonus, so the delta is the aura movement and never a
 * support swing.
 *
 * **250-seed re-tune (RISE-0MX0J5VB7006NJHW).** Retained at `1`: the shipped
 * threshold `1` with this weight admits the two-person subtype (3 fires on the
 * batch, matching the pre-slot baseline) while cutting the moment-happy
 * threshold-0 reading (`263` fires on `154` seeds) to `139` fires on `106`
 * seeds; raising the threshold to `2` silenced the two-person subtype
 * entirely.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const MOMENT_STRENGTH_DELTA_WEIGHT = 1;

/**
 * Value of one point of **enemy base strength** a moment shaves
 * ({@link scoreMomentPlay}, shipped `1`).
 *
 * A two-person moment's **named enemy** on the slot's opposing side loses the
 * authored value — the denial-like half of the mirrored polarity, read from
 * the same {@link momentSlotAdjustment} the resolver uses. The term prices
 * that magnitude (`1` or `2` when the named enemy is present, `0` otherwise);
 * it is the same kind of term as the denial price's enemy-stack weight, but
 * for a moment the shave is a single named figure rather than a whole removed
 * stack.
 *
 * **250-seed re-tune (RISE-0MX0J5VB7006NJHW).** Retained at `1`: a candidate
 * grid at `2` and `3` left the chosen threshold-1 batch unchanged (the named
 * enemy is rarely on the moment's slot in the seed batch), so no evidence
 * justified adding weight to the debuff.
 *
 * Units: additive score points, same scale as {@link DATE_FIT_WEIGHT}.
 */
export const MOMENT_DENIAL_VALUE_WEIGHT = 1;

/**
 * The net a moment must **exceed** before it is worth the turn
 * ({@link scoreMomentPlay}, shipped `1`).
 *
 * A net at or below the threshold means the moment does not improve the
 * slot's outcome enough to spend the turn's single action, so it is refused.
 * The shipped `1` (raised from the figure-priced `0`) makes a moment clear a
 * real bar rather than merely being strictly favourable; a balance review can
 * move it through {@link AdversaryTurnOptions.momentThreshold} without
 * touching the arithmetic.
 *
 * **250-seed re-tune (RISE-0MX0J5VB7006NJHW).** On the committed
 * `rising-moment-adversary` batch with slot-targeted pricing: threshold `0`
 * fired `263` moments across `154` seeds (the slot aura made the rung
 * moment-happy against the `74`-fire figure-priced baseline); threshold `1`
 * fires `139` across `106` seeds (136 single, 3 two-person) and holds the
 * adversary at 29 wins (11.6%), matching the figure-priced baseline's
 * fairness; threshold `2` fires `64` moments but no two-person moment at all.
 * `1` is the highest reading that keeps both polarity subtypes playable.
 *
 * Units: additive score points, directly comparable with the moment `net`.
 */
export const MOMENT_NET_THRESHOLD = 1;

/**
 * Fixed penalty charged when a moment is played onto a slot holding **no
 * allied characters** ({@link scoreMomentPlay}, shipped `1`).
 *
 * A moment on an undefended slot buffs nobody and is swept from play with no
 * battle the moment the enemy places a character there, so the turn is likely
 * wasted. The term is subtracted from the moment `net`; a play is still
 * admissible only when the reduced net exceeds {@link MOMENT_NET_THRESHOLD}.
 * The 250-seed re-tune (RISE-0MX0J5VB7006NJHW) confirmed `1` is sufficient to
 * keep undefended slots inadmissible at the shipped threshold.
 *
 * Units: additive score points, directly comparable with the moment `net`.
 */
export const MOMENT_SWEEP_PENALTY = 1;

/** One of the five half-open timeline bands a slot stands for. */
export interface TimelineBand {
  /** The band (and slot) index, 0 = earliest. */
  readonly index: number;
  /** The band's inclusive start year. */
  readonly startYear: number;
  /** The band's exclusive end year (the last band ends at {@link RISING_FINAL_YEAR}). */
  readonly endYear: number;
}

/** Clamp a year to the Rising timeline's span. */
function clampTimelineYear(year: number): number {
  if (!Number.isFinite(year)) {
    return RISING_START_YEAR;
  }
  return Math.max(RISING_START_YEAR, Math.min(RISING_FINAL_YEAR, Math.trunc(year)));
}

/**
 * The boundary year that starts band `bandIndex` (`0`…{@link TIMELINE_BAND_COUNT}).
 *
 * Integer-safe: the remaining span is divided with integer flooring, so
 * consecutive bands meet exactly (`endYear` of one band equals the `startYear`
 * of the next) with no floating-point drift when the span does not divide
 * evenly by five.
 */
export function timelineBandBoundary(startYear: number, bandIndex: number): number {
  const start = clampTimelineYear(startYear);
  const span = RISING_FINAL_YEAR - start;
  const index = Math.max(0, Math.min(TIMELINE_BAND_COUNT, Math.trunc(bandIndex)));
  return start + Math.floor((span * index) / TIMELINE_BAND_COUNT);
}

/**
 * The band a board slot stands for: five equal, half-open bands over the
 * timeline `[startYear, RISING_FINAL_YEAR]`, monotonic in slot index
 * (slot 0 earliest).
 */
export function slotTimelineBand(startYear: number, slotIndex: number): TimelineBand {
  const index = Math.max(0, Math.min(TIMELINE_BAND_COUNT - 1, Math.trunc(slotIndex)));
  return {
    index,
    startYear: timelineBandBoundary(startYear, index),
    endYear: timelineBandBoundary(startYear, index + 1),
  };
}

/**
 * The band a death year falls into: `0` (earliest slot) to
 * `{@link TIMELINE_BAND_COUNT}`−1 (latest slot).
 *
 * Death years older than the start clamp to the first band and years past 1916
 * clamp to the last; an empty timeline reports band 0 (no placement can
 * improve its date fit).
 */
export function timelineBandIndex(startYear: number, deathYear: number): number {
  const start = clampTimelineYear(startYear);
  if (RISING_FINAL_YEAR - start <= 0) {
    return 0;
  }
  const year = clampTimelineYear(deathYear);
  for (let band = TIMELINE_BAND_COUNT - 1; band >= 1; band -= 1) {
    if (year >= timelineBandBoundary(startYear, band)) {
      return band;
    }
  }
  return 0;
}

/**
 * The **signed** distance between a card's death-year band and a slot's band:
 * 0 for an exact band match, positive when the slot is later than the card's
 * band (an early card in a late slot) and negative when the slot is earlier
 * (a late card parked early — the denial lever).
 */
export function dateFitDistance(
  startYear: number,
  deathYear: number,
  slotIndex: number,
): number {
  return slotTimelineBand(startYear, slotIndex).index - timelineBandIndex(startYear, deathYear);
}

/** The components of the timeline score for one hypothetical placement. */
export interface TimelinePlacementScore {
  /** Signed band distance (0 for an exact band match). */
  readonly dateFit: number;
  /** How many adjacent own pairs would decrease in death year after insertion. */
  readonly orderViolations: number;
  /** The block the placement earns (an earlier-dated opponent in the contested slot, or none). */
  readonly block: 'faceoff' | 'none';
  /** The weighted block value added to the score. */
  readonly blockValue: number;
  /** The mechanic the score was computed under (from the build-time flag). */
  readonly mechanic: ProgressionMechanic;
  /** The weighted slot-0 contest/claim value — zero outside both immediate mechanics. */
  readonly slotZeroValue: number;
  /** The effective strength the adversary's resulting stack **and supporters**
   * would lose to the contest's symmetric damage exchange — `0` when the
   * placement does not win (a loss or tie already spends the whole stack) or the
   * stack absorbs nothing. A wipe reports the whole own contested stack. */
  readonly attritionLoss: number;
  /** Whether the winning placement would wipe the adversary's own contested
   * stack (every member removed — a tie-equivalent mutual destruction, never a
   * real win). */
  readonly attritionWipe: boolean;
  /**
   * The own stack strength an **`instantFaceOff` contest** sends off the board —
   * **every** member of the resulting own stack (the cards already in the slot
   * plus the play), because a resolved contest disposes of both stacks there.
   * `0` for a progressive mechanic (the winner keeps its stack) and for an
   * uncontested placement (nothing is resolved).
   */
  readonly contestLoss: number;
  /**
   * The weighted contest loss subtracted from the score
   * (`INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT × contestLoss`), or `0` when
   * {@link contestLoss} is `0`.
   */
  readonly contestLossPenalty: number;
  /** How many own-empty slots this play covers (`1` when the target slot held
   * no adversary card, `0` when it extends an existing own stack). Always `0`
   * while the timeline-victory flag is off. */
  readonly timelineCoverage: number;
  /** Whether this play **completes** whole-timeline control — the board does
   * not already cover every slot and the resulting board does (a play into an
   * already-full board never completes it a second time). Always `false` while
   * the timeline-victory flag is off. */
  readonly timelineCompletesControl: boolean;
  /** The weighted timeline-coverage value added to the score: the coverage
   * steps plus a whole-timeline bonus when the play completes control. Zero
   * while the timeline-victory flag is off. */
  readonly timelineCoverageValue: number;
  /** The weighted **early-slot epoch penalty** subtracted from the score:
   * `earlyDateFitPenalty × max(0, -dateFit)` — placing a card earlier than its
   * epoch band costs this much on top of the symmetric date-fit term. */
  readonly earlyDateFitPenalty: number;
  /** The combined weighted score; higher is better. */
  readonly score: number;
}

/** An option value when it is a finite number, else the documented default. */
function weightOption(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Count the adversary's adjacent slot pairs whose death years decrease. */
function ownOrderViolations(board: LoopBoard): number {
  let violations = 0;
  for (let slot = 0; slot + 1 < BOARD_SLOT_COUNT; slot += 1) {
    const left = boardCardAt(board, 'adversary', slot);
    const right = boardCardAt(board, 'adversary', slot + 1);
    if (left && right && left.deathYear > right.deathYear) {
      violations += 1;
    }
  }
  return violations;
}

/** The adversary's expected own-side loss in one contested slot. */
interface AttritionOutcome {
  /** Effective strength the adversary's champion stack and supporters would
   * lose to the contest's symmetric damage exchange. */
  readonly loss: number;
  /** Whether the damage would destroy the whole contested champion stack (a wipe). */
  readonly wiped: boolean;
}

/**
 * The adversary's expected **own-side** loss in the contest at `slotIndex` on
 * `board`, read from the shared symmetric damage exchange.
 *
 * The new model is symmetric: a contested slot costs **both** sides cards, so
 * the policy must price the damage its own champion stack **and** its
 * contributing supporters would absorb — not the retired winner-only attrition
 * penalty (RISE-0MWKP0VFI00569W9 AC2). The exchange is the shared resolver's
 * own arithmetic (`resolveBoardFaceOffs`), so the policy's expected loss can
 * never drift from the resolution's: the player's full participating strength
 * (champion stack plus uncapped support, AC1) is the damage dealt, absorbed
 * champion-first then into the supporters.
 *
 * A wipe — every contested own member removed — reports the whole own stack's
 * loss, the floor below any survivable outcome. Pure and deterministic: the
 * resolver's default seeded stream is reused, so the price is replay-stable.
 * An uncontested or non-coexisting slot resolves nothing and reports no loss.
 */
function attritionOutcomeFor(board: LoopBoard, slotIndex: number): AttritionOutcome {
  const faceOff = resolveBoardFaceOffs(board).faceOffs.find(
    (candidate) => candidate.slotIndex === slotIndex,
  );
  if (!faceOff) {
    return { loss: 0, wiped: false };
  }
  const absorbed = faceOff.exchange.adversary.absorbed;
  const loss = absorbed.reduce(
    (total, entry) => total + (entry.strengthBefore - entry.strengthAfter),
    0,
  );
  // A wipe removes the whole contested own stack. The exchange reports every
  // member the opposing damage reached, so "all contested members removed" is
  // exactly a wipe (a survivor keeps at least one point of strength).
  const removedOwn = new Set(
    absorbed
      .filter((entry) => entry.removed && entry.slotIndex === slotIndex)
      .map((entry) => `${entry.cardId}:${entry.stackIndex}`),
  );
  const wiped =
    faceOff.adversaryMembers.length > 0 &&
    faceOff.adversaryMembers.every((member) =>
      removedOwn.has(`${member.cardId}:${member.stackIndex}`),
    );
  return { loss, wiped };
}

/**
 * Score one hypothetical **single-card** placement on the adversary's timeline
 * objectives — the shipped one-card form of {@link scoreTimelinePlay}.
 *
 * Kept as the public single-card entry point (and for the existing timeline
 * and blocking suites); a stack play is scored by {@link scoreTimelinePlay}
 * with every card of the play, using the resulting stack's representative
 * (latest-dying) year exactly as the resolver does.
 */
export function scoreTimelinePlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  options: AdversaryTurnOptions = {},
): TimelinePlacementScore | null {
  return scoreTimelinePlay(state, slotIndex, [adversaryId], options);
}

/**
 * Score one hypothetical **play** — one card or several laid into one slot —
 * on the adversary's timeline objectives.
 *
 * `score = block value + slot-0 value + timeline-coverage value
 * − DATE_FIT_WEIGHT × |date fit| − ORDER_VIOLATION_PENALTY × order
 * violations`, with every weight overridable through
 * {@link AdversaryTurnOptions}. The timeline-coverage value is zero while the
 * timeline-victory ruleset is off, so a flag-off score is byte-identical. The
 * objective set is selected by the build-time progression mechanic
 * ({@link getProgressionMechanic}): both **immediate** mechanics
 * ({@link isImmediateFaceOffMechanic}) share the slot-0 term.
 *
 * - **`progressiveFaceOff`** and **`instantFaceOff`** — the immediate
 *   objectives: a slot-0 placement scores {@link SLOT_ZERO_CONTEST_WEIGHT} by
 *   the winning/losing/tying/claiming rule (`+W` for a win or an uncontested
 *   claim, `−W` for a loss and `0` for a neutral tie — decision D4). The last
 *   slot carries no special value now (RISE-0MW7V58ZP0058NMI): the policy
 *   pursues whole-timeline coverage through the timeline-coverage term.
 *
 * The block component is the same on every mechanic: a winning placement that
 * denies an **earlier-dated** player card in the contested slot earns
 * {@link BLOCK_FACEOFF_WEIGHT}. There is no board-wide sweep block — that
 * objective belonged to the retired clock mechanic.
 *
 * The date fit and the block decision read the **resulting stack's
 * representative year** (`max(deathYear)` over the existing members and the
 * play — parent AC2, RISE-0MVSRUDWZ001OST1), so the policy's arithmetic matches
 * the resolver's for a stacked board as well as a single card.
 *
 * **The `instantFaceOff` mechanic split (parent AC5, spec slice
 * RISE-0MW2RRIWN003F4C6).** The two shipped immediate mechanics disagree about
 * who keeps a resolved contested slot, so the same board is priced differently:
 *
 * - **`instantFaceOff`** disposes of **every** resolved card (the loser to its
 *   discard pile, the winner to the bottom of its own draw deck), so a contest
 *   play loses its **whole** resulting own stack — the cards already in the
 *   slot plus the play. The score subtracts
 *   `INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT × Σ own stack strength`
 *   ({@link INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT}, overridable through
 *   {@link AdversaryTurnOptions.instantFaceOffContestLossWeight}), and the
 *   exchange's damage is not charged again on top: the stack is gone whole.
 * - **`progressiveFaceOff`** leaves the winner's stack on the board and prices
 *   only the opponent's card — through the block objective a win earns and the
 *   damage a surviving stack absorbs ({@link ATTRITION_LOSS_WEIGHT}).
 *   Its contest term is exactly `0`, so every progressive score and choice is
 *   unchanged.
 *
 * An **uncontested** placement resolves no contest on either mechanic, so it
 * carries no contest loss — the split changes what a *contest* costs, never
 * what an empty slot is worth. The ladder itself is untouched: one policy
 * surface, one rung order, with the mechanic difference expressed as this
 * priced term.
 *
 * **Symmetric own-side loss (parent AC2, RISE-0MWKP0VFI00569W9).** A contest
 * costs **both** sides cards, so a **winning** placement also pays the effective
 * strength its own champion stack **and its contributing supporters** would
 * lose to the exchange: `ATTRITION_LOSS_WEIGHT × lostStrength`, read from the
 * shared resolver's own absorption record (`resolveBoardFaceOffs`) over the
 * same board the resolver reads — never a re-implemented total or absorption
 * (AC4). The player's full participating strength (champion stack plus uncapped
 * support, AC1) is the damage absorbed. A wipe loses the whole contested stack,
 * so its penalty is the full own strength — the floor below any survivable
 * outcome. A loss or a tie already spends the whole stack, so the term is
 * priced only on a win.
 *
 * **Timeline coverage (parent AC5, RISE-0MW2AYWRP009NR9X).** While
 * {@link getTimelineVictory} is on, a play that covers an **own-empty** slot
 * adds `TIMELINE_COVERAGE_WEIGHT`, and a play whose resulting board gives the
 * adversary full own coverage adds a whole-timeline bonus of
 * `TIMELINE_COVERAGE_WEIGHT × BOARD_SLOT_COUNT` — progress towards, and
 * completion of, the timeline-control win condition. Completion is decided by
 * the shared {@link evaluateTimelineControl} predicate on the prospective
 * board, so the policy cannot disagree with the rule that settles the match —
 * and since 2026-11-12 (Q2=A, RISE-0MW7V58ZP0058NMI) a single side completing
 * full coverage **ends the match immediately**, so the whole-timeline bonus is
 * also a match-winning prize, not merely a decider at the immobility end.
 * Flag off: the term is exactly `0` and every score is byte-identical.
 *
 * Returns `null` for an illegal placement (unknown card, or a contested slot
 * whose two stacks could never have been alive at the same time): a
 * non-coexisting contest is not a candidate the policy may rank, so the
 * date-band score can never resurrect one (RISE-0MVLFQGU7002K8KY).
 */
export function scoreTimelinePlay(
  state: RisingState,
  slotIndex: number,
  cardIds: readonly string[],
  options: AdversaryTurnOptions = {},
): TimelinePlacementScore | null {
  const evaluation = evaluateAdversaryPlay(state, slotIndex, cardIds, options);
  if (!evaluation || !evaluation.coexisting) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const board = loopBoardWithPlay(
    state,
    slotIndex,
    evaluation.adversaryIds,
    deck,
    roster,
  );
  const candidateDeathYear = evaluation.representativeDeathYear;

  const mechanic: ProgressionMechanic = getProgressionMechanic();
  const immediate = isImmediateFaceOffMechanic(mechanic);
  // The mechanics no longer carry a moving clock, so the timeline bands are
  // anchored at the fixed start year (behaviourally identical to the live loop,
  // which never advanced the clock).
  const dateFit = dateFitDistance(RISING_START_YEAR, candidateDeathYear, slotIndex);
  const orderViolations = ownOrderViolations(board);
  const contested = boardCardAt(board, 'player', slotIndex);
  // The block objective is the per-slot face-off denial, on every mechanic: the
  // retired board-wide death sweep no longer exists, so a removal outside the
  // contested slot earns nothing.
  const denial =
    evaluation.winning && contested !== undefined && contested.deathYear < candidateDeathYear;
  const block: TimelinePlacementScore['block'] = denial ? 'faceoff' : 'none';
  const blockValue = denial
    ? weightOption(options.blockFaceoffWeight, BLOCK_FACEOFF_WEIGHT)
    : 0;

  // Slot-0 contention (both immediate mechanics: `progressiveFaceOff` and
  // `instantFaceOff`). The whole block is gated on the build-time slot-0 shift
  // flag (`getSlot0Shift`, RISE-0MWJ8K6TZ006UY94): with the flag **off** (the
  // shipped default) slot 0 plays as an ordinary slot, so `slotZeroValue` stays
  // `0` and the placement is scored exactly like any other slot (the per-slot
  // face-off denial above still applies). With the flag **on** the legacy
  // pricing applies: a slot-0 placement wins the front (both-card bonus +
  // cascade), loses it (the player takes the both-card bonus), **ties** it
  // (both cards trade and nobody scores — neutral, decision D4) or claims it
  // uncontested. The retired push for the rightmost slot is gone
  // (RISE-0MW7V58ZP0058NMI):
  // the rightmost slot no longer ends a match, so it carries no special value.
  let slotZeroValue = 0;
  if (immediate && getSlot0Shift()) {
    if (slotIndex === 0) {
      const slotZeroWeight = weightOption(
        options.slotZeroContestWeight,
        SLOT_ZERO_CONTEST_WEIGHT,
      );
      if (!contested || evaluation.outcome === 'adversary') {
        // Claiming an uncontested front, or attacking and winning it: the
        // both-card bonus plus an unblocked timeline (with any cascade).
        slotZeroValue = slotZeroWeight;
      } else if (evaluation.outcome === 'player') {
        // Losing the front hands the player the both-card bonus.
        slotZeroValue = -slotZeroWeight;
      }
      // A tie is neutral (`0`): both cards trade, nobody scores, and the shift
      // is symmetric — decision D4, RISE-0MVRMIF0T008A72W. A non-contestable
      // slot (no coexisting opponent) is not a contest, so it earns nothing.
    }
  }

  // `instantFaceOff` whole-play pricing (parent AC5, spec slice
  // RISE-0MW2RRIWN003F4C6): every resolved contest disposes of **both** stacks
  // there — the loser to its discard pile and the winner to its own deck bottom
  // — so a contest play loses its whole resulting own stack (the cards already
  // in the slot plus the play), not merely the damage a surviving stack absorbs.
  // The term is zero on a progressive mechanic (the survivors keep their stack)
  // and for an uncontested placement (no contest is resolved), so those
  // scores are unchanged.
  const contestLoss =
    mechanic === 'instantFaceOff' && contested
      ? boardCardsAt(board, 'adversary', slotIndex).reduce(
          (total, member) => total + member.strength,
          0,
        )
      : 0;
  const contestLossPenalty =
    contestLoss > 0
      ? weightOption(
          options.instantFaceOffContestLossWeight,
          INSTANT_FACEOFF_CONTEST_LOSS_WEIGHT,
        ) * contestLoss
      : 0;

  // Symmetric own-side loss (parent AC2): a *won* contest still costs the
  // victor's champion stack and supporters the damage the opponent dealt. Price
  // that loss only when the placement actually wins and the stack is still on
  // the board to absorb it — losses and ties already lose the whole stack
  // through their ladder rungs, an `instantFaceOff` contest loses it whole
  // (priced above), and an uncontested slot pays nothing.
  let attritionLoss = 0;
  let attritionWipe = false;
  if (evaluation.winning && contestLoss === 0) {
    const attrition = attritionOutcomeFor(board, slotIndex);
    attritionLoss = attrition.loss;
    attritionWipe = attrition.wiped;
  }
  const attritionPenalty =
    attritionLoss > 0
      ? weightOption(options.attritionLossWeight, ATTRITION_LOSS_WEIGHT) * attritionLoss
      : 0;

  // Timeline coverage (parent AC5, RISE-0MW2AYWRP009NR9X): while the
  // timeline-victory ruleset is on, covering an own-empty slot is progress
  // towards whole-timeline control, and the play that completes the coverage
  // earns a whole-timeline bonus. The completion test runs the shared
  // `evaluateTimelineControl` predicate on the prospective board (the play
  // appended to the target slot), so the policy and the match rule cannot
  // disagree. Flag off: every term stays at its zero default and the score is
  // byte-identical to today's.
  let timelineCoverage = 0;
  let timelineCompletesControl = false;
  let timelineCoverageValue = 0;
  if (getTimelineVictory()) {
    const coverageWeight = weightOption(
      options.timelineCoverageWeight,
      TIMELINE_COVERAGE_WEIGHT,
    );
    timelineCoverage = stackDepth(state.board, slotIndex, 'adversary') === 0 ? 1 : 0;
    const playMembers = evaluation.adversaryIds.map((id) => ({
      adversaryId: id,
      eraId: deck.find((candidate) => candidate.id === id)?.eraId ?? '',
    }));
    const prospectiveBoard = state.board.map((slot, index) =>
      index === slotIndex
        ? { ...slot, adversary: [...slot.adversary, ...playMembers] }
        : slot,
    );
    // The bonus is for *completing* control: a board that already covers every
    // slot is not completed again by a further play (a stack or a contest in an
    // already-covered slot), so only the transition from partial to full pays.
    const controlBefore = evaluateTimelineControl(state).adversaryCoverage;
    const controlAfter = evaluateTimelineControl(state, { board: prospectiveBoard })
      .adversaryCoverage;
    timelineCompletesControl =
      controlBefore < BOARD_SLOT_COUNT && controlAfter >= BOARD_SLOT_COUNT;
    timelineCoverageValue =
      coverageWeight *
      (timelineCoverage + (timelineCompletesControl ? BOARD_SLOT_COUNT : 0));
  }

  // Epoch alignment (producer audit ruling, 2026-12-19): an **early** misfit —
  // a card placed in a slot earlier than its own epoch band — costs an extra
  // `EARLY_DATE_FIT_PENALTY` per band on top of the symmetric date-fit penalty,
  // because parking a recent card early raises the chronological floor for the
  // whole timeline to its right and blocks the early cards (see
  // {@link EARLY_DATE_FIT_PENALTY}). The late direction keeps only the symmetric
  // `DATE_FIT_WEIGHT`.
  //
  // The penalty is part of the reply-aware policy and is gated off on the
  // frozen one-ply baseline (`searched: false`), so the committed before-
  // baseline sweeps replay byte-for-byte from the historical one-ply ladder
  // (`AdversaryTurnOptions.searched`).
  const earlyMisfitBands = options.searched === false || dateFit >= 0 ? 0 : -dateFit;
  const earlyDateFitPenalty =
    earlyMisfitBands > 0
      ? weightOption(options.earlyDateFitPenalty, EARLY_DATE_FIT_PENALTY) * earlyMisfitBands
      : 0;

  const score =
    blockValue +
    slotZeroValue +
    timelineCoverageValue -
    weightOption(options.dateFitWeight, DATE_FIT_WEIGHT) * Math.abs(dateFit) -
    earlyDateFitPenalty -
    weightOption(options.orderViolationPenalty, ORDER_VIOLATION_PENALTY) * orderViolations -
    attritionPenalty -
    contestLossPenalty;

  return {
    dateFit,
    orderViolations,
    block,
    blockValue,
    mechanic,
    slotZeroValue,
    attritionLoss,
    attritionWipe,
    contestLoss,
    contestLossPenalty,
    timelineCoverage,
    timelineCompletesControl,
    timelineCoverageValue,
    earlyDateFitPenalty,
    score,
  };
}

/**
 * Order a play's cards into the deterministic stack shape (Appendix Q7 = C):
 * **strength descending**, ties broken by **death year** with the later-dying
 * card on top, then by card id.
 *
 * The array is the order the cards are laid (bottom → top): the transition
 * appends a play in this order, so the resulting stack is exactly this list.
 * Equal-strength cards are laid earlier-dying first, which leaves the
 * later-dying card on top; card id breaks any remaining tie. Unknown ids (a
 * legacy/synthetic card outside the supplied deck) sort after known cards, by
 * id, so the order stays total and deterministic.
 */
export function orderAdversaryPlay(
  cardIds: readonly string[],
  deck: AdversaryDeck = ADVERSARIES,
): readonly string[] {
  const byId = new Map(deck.map((card) => [card.id, card] as const));
  return [...cardIds].sort((leftId, rightId) => {
    const left = byId.get(leftId);
    const right = byId.get(rightId);
    if (left && !right) {
      return -1;
    }
    if (!left && right) {
      return 1;
    }
    if (left && right) {
      if (left.strength !== right.strength) {
        return right.strength - left.strength;
      }
      const leftDeath = deathYear(left);
      const rightDeath = deathYear(right);
      if (leftDeath !== rightDeath) {
        // Earlier-dying first, so the later-dying card ends **on top**.
        return leftDeath - rightDeath;
      }
    }
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
  });
}

// ── Denial pricing and the follow-up gate (RISE-0MW18TL9N000NHS2) ──

/**
 * The deterministic expectation of drawing a **live card in a slot’s timeline
 * band** from the adversary’s own seeded deck — the luck-dependent half of the
 * follow-up predicate (RISE-0MW18TL9N000NHS2, producer Q1).
 *
 * The contribution is `bandMatches / remainingDeck`: how many cards still in
 * `state.adversaryDeck` have a death year in the slot’s band
 * ({@link timelineBandIndex} of {@link slotTimelineBand}), divided by how many
 * cards the deck still holds. No `Math.random()` is involved — the deck is a
 * deterministic seeded list, so the same state always reports the same
 * expectation, and the balance sweep can replay it.
 */
export interface DeckBandExpectation {
  /** The board slot whose timeline band was read. */
  readonly slotIndex: number;
  /** The band’s inclusive start year ({@link slotTimelineBand}). */
  readonly bandStartYear: number;
  /** The band’s exclusive end year ({@link slotTimelineBand}). */
  readonly bandEndYear: number;
  /** Live cards left in the adversary deck whose death year falls in the band. */
  readonly bandMatches: number;
  /** Cards left in the adversary deck (the expectation’s denominator). */
  readonly remainingDeck: number;
  /** `bandMatches / remainingDeck`, or `0` for an empty deck. */
  readonly expectation: number;
}

/**
 * The deterministic deck expectation of the follow-up the adversary could draw
 * for `slotIndex` (RISE-0MW18TL9N000NHS2).
 *
 * Reads the slot’s timeline band from the shared band model
 * ({@link slotTimelineBand} / {@link timelineBandIndex}) and counts the cards
 * still in `state.adversaryDeck` whose death year lands in it, so the policy
 * cannot drift from the bands the date-fit term uses. Pure and deterministic:
 * the same state always reports the same numbers, and neither `state` nor
 * `options` is mutated.
 *
 * @param state     The state to read (never mutated).
 * @param slotIndex The slot whose band is read.
 * @param options   Turn options (the deck the death years are resolved from).
 */
export function evaluateDeckExpectation(
  state: RisingState,
  slotIndex: number,
  options: AdversaryTurnOptions = {},
): DeckBandExpectation {
  const deck = options.deck ?? ADVERSARIES;
  const band = slotTimelineBand(RISING_START_YEAR, slotIndex);
  const bandMatches = state.adversaryDeck.filter((adversaryId) => {
    const card = deck.find((candidate) => candidate.id === adversaryId);
    if (!card) {
      return false; // unknown to the deck: no resolvable date, so unbandable
    }
    return timelineBandIndex(RISING_START_YEAR, deathYear(card)) === band.index;
  }).length;
  const remainingDeck = state.adversaryDeck.length;
  return {
    slotIndex,
    bandStartYear: band.startYear,
    bandEndYear: band.endYear,
    bandMatches,
    remainingDeck,
    expectation: remainingDeck === 0 ? 0 : bandMatches / remainingDeck,
  };
}

/**
 * The follow-up plan a denial attack leaves behind (RISE-0MW18TL9N000NHS2,
 * producer Q1: *“there has to be a plan for a follow up (which may involve the
 * need for luck in the form of a new character being drawn in that date
 * range)”*).
 */
export interface FollowUpPlan {
  /**
   * `'held'` — a card in hand can claim or win the affected slot (or win a
   * neighbouring slot the removal weakened): a **certain** plan. `'deck'` — no
   * such card is held, but the seeded deck still holds a live card in the
   * affected slot’s timeline band: a **luck-dependent** plan.
   */
  readonly kind: 'held' | 'deck';
  /** The board slot the attack targeted. */
  readonly slotIndex: number;
  /**
   * The held cards that carry out the plan, in hand order — empty for a
   * `'deck'` plan.
   */
  readonly heldCardIds: readonly string[];
  /** The deck expectation of the affected slot ({@link evaluateDeckExpectation}). */
  readonly deckExpectation: number;
  /**
   * The plan’s value: {@link FOLLOW_UP_HELD_CERTAINTY} for a held card (or the
   * overridden {@link AdversaryTurnOptions.followUpHeldCertainty} candidate
   * value), the deck expectation for a luck-dependent plan (`0`–`1`, certainty
   * highest).
   */
  readonly value: number;
}

/**
 * The state after a denial attack resolves: the enemy stack removed, the play
 * laid, and the played cards out of hand — the board the follow-up is read on.
 *
 * Which side keeps its cards is the rules’ own outcome model, not a policy
 * choice: a win removes the enemy stack, an exact tie is a mutual destruction
 * (both stacks leave, decision D4), a loss removes only the play, and under
 * `instantFaceOff` every resolved contest sends **both** stacks to the discard
 * pile.
 */
function stateAfterDenialAttack(
  state: RisingState,
  slotIndex: number,
  evaluation: AdversaryPlayEvaluation,
  options: AdversaryTurnOptions,
): RisingState {
  const deck = options.deck ?? ADVERSARIES;
  const playMembers = evaluation.adversaryIds.map((adversaryId) => ({
    adversaryId,
    eraId: deck.find((card) => card.id === adversaryId)?.eraId ?? '',
  }));
  const instantFaceOff = getProgressionMechanic() === 'instantFaceOff';
  const board = state.board.map((slot, index) => {
    if (index !== slotIndex) {
      return slot;
    }
    if (instantFaceOff || evaluation.tie) {
      // Both stacks leave: `instantFaceOff` resolves every contest that way, and
      // an exact tie is a mutual destruction on every mechanic (decision D4).
      return { player: [], adversary: [] };
    }
    if (evaluation.winning) {
      return { player: [], adversary: [...slot.adversary, ...playMembers] };
    }
    // A loss removes only the play; the enemy stack keeps the slot.
    return slot;
  });
  const committed = new Set(evaluation.adversaryIds);
  return {
    ...state,
    board,
    adversaryHand: state.adversaryHand.filter((adversaryId) => !committed.has(adversaryId)),
  };
}

/**
 * The follow-up plan a **denial attack** on `slotIndex` leaves, or `null` when
 * there is none (RISE-0MW18TL9N000NHS2).
 *
 * The plan is read on the board **after the attack resolves**
 * ({@link stateAfterDenialAttack}), with the played cards out of hand:
 *
 * - **Held-card certainty.** A remaining hand card that is gate-legal at the
 *   affected slot — the slot the attack just took (or emptied, under
 *   `instantFaceOff`, where a claim is exactly the continuation) — continues the
 *   attack with a card the adversary already holds. A remaining hand card that
 *   **wins** an adjacent slot also counts: the removed stack was that
 *   neighbour’s support helper, so the removal is what makes the neighbour
 *   winnable ({@link evaluateSupportBonus} prices that swing).
 * - **Deck expectation.** With no such card held, a live card in the adversary
 *   deck whose death year falls in the affected slot’s timeline band is a
 *   luck-dependent plan ({@link evaluateDeckExpectation}).
 *
 * The two are ranked by value, never merged: a held card is a certainty
 * ({@link FOLLOW_UP_HELD_CERTAINTY} by default, overridable via
 * {@link AdversaryTurnOptions.followUpHeldCertainty}) and the deck plan is its
 * expectation, so held-card certainty > deck expectation > no plan.
 *
 * Pure and deterministic: the same state, play and options always report the
 * same plan, no `Math.random()` is involved, and nothing is mutated. Returns
 * `null` for an invalid slot, a play the deck cannot resolve, or a play that
 * could not contest the slot at all (a non-coexisting pair is not an attack).
 *
 * @param state            The state to read (never mutated).
 * @param slotIndex        The attacked slot.
 * @param options          Turn options (deck, roster and the gate’s weights).
 * @param committedCardIds The cards the attack lays, excluded from the hand the
 *                         plan is drawn from. Omit to read the board as it
 *                         stands (no attack projected).
 */
export function evaluateFollowUpPlan(
  state: RisingState,
  slotIndex: number,
  options: AdversaryTurnOptions = {},
  committedCardIds: readonly string[] = [],
): FollowUpPlan | null {
  if (!isValidSlotIndex(slotIndex)) {
    return null;
  }
  let postAttack = state;
  if (committedCardIds.length > 0) {
    const evaluation = evaluateAdversaryPlay(state, slotIndex, committedCardIds, options);
    if (evaluation === null || !evaluation.coexisting) {
      return null; // nothing the deck can resolve, so no attack and no plan
    }
    postAttack = stateAfterDenialAttack(state, slotIndex, evaluation, options);
  }
  const deck = options.deck ?? ADVERSARIES;
  const heldCardIds: string[] = [];
  const candidateSlots = [slotIndex, slotIndex - 1, slotIndex + 1].filter((candidate) =>
    isValidSlotIndex(candidate),
  );
  // The affected slot is still the player’s when the attack did not remove the
  // stack (a loss on a progressive mechanic): there a follow-up has to **win**
  // it, exactly as a neighbour has to.
  const affectedStillPlayerHeld = stackDepth(postAttack.board, slotIndex, 'player') > 0;
  for (const adversaryId of postAttack.adversaryHand) {
    if (!deck.some((card) => card.id === adversaryId)) {
      continue; // an unknown card has no resolvable dates and cannot be priced
    }
    if (isAdversaryCardOnBoard(postAttack, adversaryId)) {
      continue;
    }
    for (const candidateSlot of candidateSlots) {
      if (!isPlayGateLegal(postAttack, candidateSlot, [adversaryId], options)) {
        continue;
      }
      const candidate = evaluateAdversaryPlay(postAttack, candidateSlot, [adversaryId], options);
      if (candidate === null || !candidate.coexisting) {
        continue;
      }
      // The affected slot is ours after the attack (or empty under
      // `instantFaceOff`): any legal play there claims or extends it. A
      // neighbouring slot — or an affected slot the loss left to the player —
      // counts only when the card actually wins the contest.
      if (candidate.winning || (candidateSlot === slotIndex && !affectedStillPlayerHeld)) {
        heldCardIds.push(adversaryId);
        break;
      }
    }
  }
  const deckExpectation = evaluateDeckExpectation(postAttack, slotIndex, options).expectation;
  if (heldCardIds.length > 0) {
    return {
      kind: 'held',
      slotIndex,
      heldCardIds,
      deckExpectation,
      value: weightOption(options.followUpHeldCertainty, FOLLOW_UP_HELD_CERTAINTY),
    };
  }
  if (deckExpectation > 0) {
    return {
      kind: 'deck',
      slotIndex,
      heldCardIds: [],
      deckExpectation,
      value: deckExpectation,
    };
  }
  return null;
}

/**
 * Whether a denial attack on `slotIndex` leaves a **follow-up plan** — the
 * admission predicate of the denial branch (RISE-0MW18TL9N000NHS2): the AI may
 * weaken the opposition only when it can carry on afterwards.
 *
 * The readable boolean form of {@link evaluateFollowUpPlan} (call that for the
 * plan’s kind and value), with the same purity and determinism.
 */
export function hasFollowUpPlan(
  state: RisingState,
  slotIndex: number,
  options: AdversaryTurnOptions = {},
): boolean {
  return evaluateFollowUpPlan(state, slotIndex, options) !== null;
}

/**
 * The net price of a **denial attack** — a play into a player-held slot whose
 * value is the enemy stack it removes rather than the slot it wins
 * (RISE-0MW18TL9N000NHS2, producer Q1).
 */
export interface DenialAttackScore {
  /** The board slot attacked. */
  readonly slotIndex: number;
  /** The play, in stack order (bottom → top, {@link orderAdversaryPlay}). */
  readonly adversaryIds: readonly string[];
  /** The resolved three-state outcome the attack would produce. */
  readonly outcome: AdversarySlotOutcome;
  /** Whether the attack would win the face-off. */
  readonly winning: boolean;
  /** Whether the attack would trade exactly (a neutral tie, decision D4). */
  readonly tie: boolean;
  /** Whether the attack would lose the face-off. */
  readonly losing: boolean;
  /** The enemy stack’s members, bottom to top. */
  readonly enemyCardIds: readonly string[];
  /** The enemy stack’s summed base strength. */
  readonly enemyBaseStrength: number;
  /** The support bonus the enemy stack was lending its neighbouring stacks. */
  readonly supportLent: number;
  /**
   * What the attack removes, priced:
   * `DENIAL_ENEMY_STACK_WEIGHT ×` the enemy cards the symmetric exchange
   * **actually removes** (champion, damaged supporters and swept supporters)
   * plus `DENIAL_SUPPORT_WEIGHT × supportLent` when the enemy stack itself
   * leaves (RISE-0MWKP0VFI00569W9 AC3). Zero when the exchange removes nothing
   * on the enemy side.
   */
  readonly denialValue: number;
  /**
   * The VP the **player** takes from this slot, verbatim from the shared
   * damage-based resolver. A lost play concedes the summed strength of the
   * adversary cards the exchange removed; a win and an exact tie concede
   * nothing, and a **mutual wipe** awards nothing to either side (Q8).
   */
  readonly concededVp: number;
  /** How many own cards the play commits. */
  readonly committedCards: number;
  /** `DENIAL_COMMIT_COST_WEIGHT × committedCards`. */
  readonly committedCost: number;
  /**
   * The own-side damage a **winning** play absorbs in the symmetric exchange
   * (champion stack plus supporters), priced at
   * `ATTRITION_LOSS_WEIGHT × lost strength` from the shared resolver, or `0`
   * when the play does not win (a loss or tie already spends the whole stack).
   */
  readonly attritionDamage: number;
  /** `denialValue − concededVp − committedCost − attritionDamage`. */
  readonly net: number;
  /** The activation threshold the net must **exceed**. */
  readonly threshold: number;
  /** The follow-up plan the attack leaves, or `null` when there is none. */
  readonly followUp: FollowUpPlan | null;
  /**
   * Whether the attack is admissible: `net > threshold` **and** a follow-up
   * plan exists. A winning attack is not admissible on its outcome alone — the
   * price and the plan decide.
   */
  readonly admissible: boolean;
}

/**
 * Price one hypothetical **denial attack** — a play on `slotIndex` where a
 * player stack sits — net of everything it concedes
 * (RISE-0MW18TL9N000NHS2, producer Q1 and this item’s spec slice
 * RISE-0MW2RRI6X001NW1Q).
 *
 * `net = denialValue − concededVp − committedCost − attritionDamage`, with
 * every term read from the shared rules helpers rather than re-implemented:
 *
 * - **denial value** — the enemy cards the symmetric exchange **actually
 *   removes**, summed by base strength ({@link DENIAL_ENEMY_STACK_WEIGHT}),
 *   plus — only when the enemy stack itself leaves — the **support bonus** it
 *   lent its neighbouring stacks ({@link evaluateSupportBonus} with and without
 *   it, {@link DENIAL_SUPPORT_WEIGHT}). On a progressive mechanic only a win or
 *   a mutual-destruction tie removes the stack; under `instantFaceOff` every
 *   resolved contest empties both stacks, and in every case a supporter the
 *   damage or the sweep took is priced too;
 * - **conceded VP** — the shared damage-based award the player takes from the
 *   slot, read verbatim from the resolver. A lost play concedes the summed
 *   strength of the removed adversary cards; a win and an exact tie concede
 *   nothing, and a mutual wipe awards nothing to either side (Q8);
 * - **committed cards** — one cost step per own card the play spends
 *   ({@link DENIAL_COMMIT_COST_WEIGHT});
 * - **own damage** — a **winning** play still absorbs the opposing side's full
 *   participating strength (champion plus support) in the symmetric exchange;
 *   its champion stack and supporters absorb it champion-first. The loss is read
 *   from the shared resolver at {@link ATTRITION_LOSS_WEIGHT} exactly as the
 *   timeline score reads it.
 *
 * The attack is **admissible** only when the net exceeds the documented
 * threshold **and** a follow-up plan exists ({@link evaluateFollowUpPlan}):
 * weakening the opposition is worth the cards only when something follows it.
 * Winning the face-off does not by itself make an attack admissible — that is
 * the gate, not the outcome.
 *
 * Returns `null` for a slot the play cannot contest: an invalid slot, an empty
 * play, an unknown card, a non-coexisting pair, or an uncontested slot (there
 * is no enemy stack to deny). Pure and deterministic, with no `Math.random()`;
 * neither `state` nor `options` is mutated.
 */
export function scoreDenialAttack(
  state: RisingState,
  slotIndex: number,
  cardIds: readonly string[],
  options: AdversaryTurnOptions = {},
): DenialAttackScore | null {
  if (!isValidSlotIndex(slotIndex) || cardIds.length === 0) {
    return null;
  }
  const evaluation = evaluateAdversaryPlay(state, slotIndex, cardIds, options);
  if (
    evaluation === null ||
    !evaluation.coexisting ||
    evaluation.uncontested ||
    evaluation.outcome === null
  ) {
    return null; // no enemy stack to deny
  }
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const board = stateBoardToLoopBoard(state, roster, deck);
  const enemyMembers = boardCardsAt(board, 'player', slotIndex);
  const enemyCardIds = enemyMembers.map((card) => card.cardId);
  const enemyBaseStrength = enemyMembers.reduce((total, card) => total + card.strength, 0);

  // The support the enemy stack lends its neighbours: the shared helper’s bonus
  // with the stack minus its bonus without it, so no `ceil(sum / 2)` is
  // re-implemented here.
  const boardWithoutEnemy = stateBoardToLoopBoard(
    {
      ...state,
      board: state.board.map((slot, index) =>
        index === slotIndex ? { ...slot, player: [] } : slot,
      ),
    },
    roster,
    deck,
  );
  const supportLent = [slotIndex - 1, slotIndex + 1]
    .filter((neighbour) => isValidSlotIndex(neighbour))
    .reduce((total, neighbour) => {
      const withStack = evaluateSupportBonus(board, 'player', neighbour).bonus;
      const withoutStack = evaluateSupportBonus(boardWithoutEnemy, 'player', neighbour).bonus;
      return total + Math.max(0, withStack - withoutStack);
    }, 0);

  const instantFaceOff = getProgressionMechanic() === 'instantFaceOff';
  // Which plays actually remove the enemy stack: a win or a mutual-destruction
  // tie on a progressive mechanic, any resolved contest under `instantFaceOff`
  // (both stacks leave there, so even a loss denies the stack).
  const enemyStackLeaves = evaluation.winning || evaluation.tie || instantFaceOff;
  const enemyStackWeight = weightOption(
    options.denialEnemyStackWeight,
    DENIAL_ENEMY_STACK_WEIGHT,
  );
  const supportWeight = weightOption(options.denialSupportWeight, DENIAL_SUPPORT_WEIGHT);

  // Price the contest on the **prospective** board with the play laid: the
  // shared symmetric exchange decides what the play actually removes on each
  // side and what VP it awards (RISE-0MWKP0VFI00569W9 AC3). Reading the
  // resolver's own figures means the policy never re-derives removal totals or
  // the damage-based VP basis.
  const boardWithPlay = loopBoardWithPlay(
    state,
    slotIndex,
    evaluation.adversaryIds,
    deck,
    roster,
  );
  const faceOff = resolveBoardFaceOffs(boardWithPlay).faceOffs.find(
    (candidate) => candidate.slotIndex === slotIndex,
  );
  // Denial value: the enemy cards the exchange actually removes, at the enemy
  // base-strength weight, plus (only when the stack itself leaves) the support
  // it was lending its neighbours.
  const enemyRemovedStrength = faceOff?.playerRemovedStrength ?? 0;
  const denialValue =
    enemyStackWeight * enemyRemovedStrength +
    (enemyStackLeaves ? supportWeight * supportLent : 0);

  // Conceded VP: the shared damage-based award the **player** takes from this
  // slot, verbatim. A lost play hands over the removed adversary cards' summed
  // strength; a win and an exact tie concede nothing, and a **mutual wipe**
  // awards nothing to either side (Q8) even though the exchange destroyed the
  // adversary's own stack.
  const concededVp = faceOff?.playerVp ?? 0;

  const committedCards = evaluation.adversaryIds.length;
  const committedCost =
    weightOption(options.denialCommitCostWeight, DENIAL_COMMIT_COST_WEIGHT) * committedCards;

  let attritionDamage = 0;
  if (evaluation.winning) {
    const absorbed = attritionOutcomeFor(boardWithPlay, slotIndex).loss;
    attritionDamage = weightOption(options.attritionLossWeight, ATTRITION_LOSS_WEIGHT) * absorbed;
  }

  const net = denialValue - concededVp - committedCost - attritionDamage;
  const threshold = weightOption(options.denialThreshold, DENIAL_NET_THRESHOLD);
  const followUp = evaluateFollowUpPlan(state, slotIndex, options, evaluation.adversaryIds);
  return {
    slotIndex,
    adversaryIds: evaluation.adversaryIds,
    outcome: evaluation.outcome,
    winning: evaluation.winning,
    tie: evaluation.tie,
    losing: evaluation.losing,
    enemyCardIds,
    enemyBaseStrength,
    supportLent,
    denialValue,
    concededVp,
    committedCards,
    committedCost,
    attritionDamage,
    net,
    threshold,
    followUp,
    admissible: net > threshold && followUp !== null,
  };
}

/** The components of the strategic-sacrifice score for one losing placement. */
export interface SacrificePlacementScore {
  /** The board slot evaluated. */
  readonly slotIndex: number;
  /** The adversary card hypothetically sacrificed. */
  readonly adversaryId: string;
  /** The player card the placement would remove, or `null` when the slot is
   * not contested (nothing is removed, so no sacrifice exists). */
  readonly enemyCardId: string | null;
  /** The base strength of the enemy card removed. */
  readonly enemyStrength: number;
  /** The base strength of the sacrificed adversary card. */
  readonly sacrificedStrength: number;
  /** The weighted value of the removed enemy card
   * ({@link SACRIFICE_ENEMY_STRENGTH_WEIGHT} × enemy strength). */
  readonly enemyStrengthValue: number;
  /** The positional value of freeing the **front** slot (slot 0), or `0` for
   * any other slot ({@link SACRIFICE_FRONT_SLOT_WEIGHT}). */
  readonly frontSlotValue: number;
  /** The weighted cost of the sacrificed card
   * ({@link SACRIFICE_COST_WEIGHT} × sacrificed strength). */
  readonly costValue: number;
  /** `enemyStrengthValue + frontSlotValue − costValue`. */
  readonly net: number;
  /** The activation threshold the net must **exceed** (defaults to
   * {@link SACRIFICE_THRESHOLD}). */
  readonly threshold: number;
  /** Whether the sacrifice is worth taking: `net > threshold`. */
  readonly worthIt: boolean;
  /** The mechanic the score was computed under (always `instantFaceOff` when
   * non-null — the shipped mechanics have no sacrifice objective). */
  readonly mechanic: ProgressionMechanic;
}

/**
 * Score one hypothetical **losing** placement on the strategic-sacrifice
 * objective (`instantFaceOff`, RISE-0MVPXOELJ0039KAL, parent AC7).
 *
 * Under `instantFaceOff` every resolved contested slot sees **both** cards
 * leave the board, so a losing placement removes the enemy card it contests.
 * The score values that removal:
 *
 * `net = SACRIFICE_ENEMY_STRENGTH_WEIGHT × enemy strength
 *        + SACRIFICE_FRONT_SLOT_WEIGHT (slot 0)
 *        − SACRIFICE_COST_WEIGHT × sacrificed strength`,
 *
 * with every weight and the threshold overridable through
 * {@link AdversaryTurnOptions}. The enemy card's base strength is read from the
 * same pure rules projection ({@link ./TheRisingRules.stateBoardToLoopBoard})
 * the face-off resolution uses, so the policy never duplicates the rules
 * arithmetic (there is no neighbour-support magnitude here — only the base
 * card the resolution would remove).
 *
 * Returns `null` when the mechanic is not `instantFaceOff`, the slot is not a
 * free adversary slot, the card is unknown, the placement is not gate-legal
 * (a contest by coexistence, an empty slot by the shared timeline order —
 * RISE-0MVPAAGM3008OJAB), or the placement is not a **coexisting non-winning**
 * contest — a winning placement or an uncontested slot has nothing to gain by
 * being read as a sacrifice. A neutral **tie** stays eligible: under
 * `instantFaceOff` a draw also sends the enemy card to the discard pile, so the
 * removal is priced exactly as a loss is (decision D4 changes the VP and the
 * ladder rung, not the disposal).
 */
export function scoreSacrificePlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  options: AdversaryTurnOptions = {},
): SacrificePlacementScore | null {
  const mechanic = getProgressionMechanic();
  if (mechanic !== 'instantFaceOff') {
    return null;
  }
  const evaluation = evaluateAdversaryPlacement(state, slotIndex, adversaryId, options);
  if (!evaluation || !evaluation.coexisting || (!evaluation.losing && !evaluation.tie)) {
    return null;
  }
  const board = stateBoardToLoopBoard(state, options.roster ?? ROSTER, options.deck ?? ADVERSARIES);
  if (!isPlayGateLegal(state, slotIndex, [adversaryId], options)) {
    return null;
  }
  const enemy = boardCardAt(board, 'player', slotIndex);
  const deck = options.deck ?? ADVERSARIES;
  const sacrificed = deck.find((candidate) => candidate.id === adversaryId);
  if (!sacrificed) {
    return null;
  }
  const enemyStrength = enemy?.strength ?? 0;
  const sacrificedStrength = sacrificed.strength;
  const enemyStrengthWeight = weightOption(
    options.sacrificeEnemyStrengthWeight,
    SACRIFICE_ENEMY_STRENGTH_WEIGHT,
  );
  const frontSlotWeight = weightOption(
    options.sacrificeFrontSlotWeight,
    SACRIFICE_FRONT_SLOT_WEIGHT,
  );
  const costWeight = weightOption(options.sacrificeCostWeight, SACRIFICE_COST_WEIGHT);
  const threshold = weightOption(options.sacrificeThreshold, SACRIFICE_THRESHOLD);
  const enemyStrengthValue = enemyStrengthWeight * enemyStrength;
  const frontSlotValue = slotIndex === 0 ? frontSlotWeight : 0;
  const costValue = costWeight * sacrificedStrength;
  const net = enemyStrengthValue + frontSlotValue - costValue;
  return {
    slotIndex,
    adversaryId,
    enemyCardId: enemy?.cardId ?? null,
    enemyStrength,
    sacrificedStrength,
    enemyStrengthValue,
    frontSlotValue,
    costValue,
    net,
    threshold,
    worthIt: net > threshold,
    mechanic,
  };
}

/**
 * One candidate moment play, priced — the pure score of playing `momentId`
 * into `slotIndex` as the adversary reads it (RISE-0MX0J5VB7006NJHW).
 *
 * The play targets a **slot**, not a figure: the moment's aura is read from
 * the rules layer's own `momentSlotAdjustment`, so every allied character on
 * the slot gains the authored value, the key figure doubles its printed
 * strength in place of that bonus, and a two-person moment's named enemy loses
 * the authored value. The three priced terms keep their established weights:
 * a **verdict flip** (the swing in the slot's three-state outcome), a
 * **strength delta** (the movement in the adversary's margin across the
 * resolved slot, carrying the doubled key figure and the debuff), and a
 * **denial-like value** (the named-enemy debuff), less the sweep penalty for a
 * slot with no allied characters.
 */
export interface MomentPlayScore {
  /** The moment card being played. */
  readonly momentId: string;
  /** The board slot the moment is bound to. */
  readonly slotIndex: number;
  /** The card's polarity subtype. */
  readonly polarity: MomentPolarity;
  /** The side the moment card belongs to. */
  readonly momentSide: MomentSide;
  /**
   * The summed allied adjustment the moment would apply on its own side:
   * `+value` per allied figure, with the key figure's printed strength doubled
   * in place of that bonus.
   */
  readonly alliedBuff: number;
  /** The key figure's doubling adjustment (included in {@link alliedBuff}), or `0`. */
  readonly keyFigureBonus: number;
  /** The enemy base strength the named-enemy debuff shaves (`value` or `0`). */
  readonly namedEnemyDebuff: number;
  /** The slot's verdict before the moment, or `null` when it is uncontested. */
  readonly outcomeBefore: AdversarySlotOutcome | null;
  /** The slot's verdict after the moment, or `null` when it is uncontested. */
  readonly outcomeAfter: AdversarySlotOutcome | null;
  /** Verdict steps gained (`win` 2 / `tie` 1 / `loss`, `null` 0), floored at 0. */
  readonly verdictSteps: number;
  /**
   * The change in the adversary's margin across the resolved slot
   * (`own total − enemy total` after, minus before), read from the same
   * slot-aura arithmetic the resolver uses.
   */
  readonly strengthDelta: number;
  /** `MOMENT_VERDICT_FLIP_WEIGHT × verdictSteps`. */
  readonly verdictValue: number;
  /** `MOMENT_STRENGTH_DELTA_WEIGHT × strengthDelta`. */
  readonly strengthDeltaValue: number;
  /** `MOMENT_DENIAL_VALUE_WEIGHT × namedEnemyDebuff`. */
  readonly denialValue: number;
  /**
   * The fixed penalty charged when the slot holds no allied characters (the
   * moment is likely swept with no battle), or `0` on a defended slot.
   */
  readonly sweepPenalty: number;
  /**
   * `verdictValue + strengthDeltaValue + denialValue − sweepPenalty`.
   */
  readonly net: number;
  /** The activation threshold the net must **exceed**. */
  readonly threshold: number;
  /** Whether the moment is worth the turn: `net > threshold`. */
  readonly admissible: boolean;
}

/** The verdict ladder a moment's flip is measured against. */
function verdictRank(outcome: AdversarySlotOutcome | null): number {
  if (outcome === 'adversary') {
    return 2;
  }
  if (outcome === 'tie') {
    return 1;
  }
  return 0; // 'player' (a loss) or `null` (an uncontested slot)
}

/** The resolved slot totals and verdict a moment is priced against. */
interface MomentSlotTotals {
  /** `Σ player base strengths + support bonus` (`0` when the side is empty). */
  readonly playerTotal: number;
  /** `Σ adversary base strengths + support bonus` (`0` when the side is empty). */
  readonly adversaryTotal: number;
  /** The three-state verdict, or `null` when no player card sits at the slot. */
  readonly outcome: AdversarySlotOutcome | null;
}

/**
 * Read a slot's resolved totals and verdict from a loop board, using the same
 * shared helpers the resolver reads (`Σ card.strength` +
 * {@link evaluateSupportBonus}), so the score can never disagree with the
 * face-off arithmetic. A moment never enters the support bonus, so the only
 * thing a slot-bound moment changes is the slot card's own strength.
 */
function momentSlotTotals(board: LoopBoard, slotIndex: number): MomentSlotTotals {
  const playerCards = boardCardsAt(board, 'player', slotIndex);
  const adversaryCards = boardCardsAt(board, 'adversary', slotIndex);
  const playerTotal =
    playerCards.reduce((total, card) => total + card.strength, 0) +
    evaluateSupportBonus(board, 'player', slotIndex).bonus;
  const adversaryTotal =
    adversaryCards.reduce((total, card) => total + card.strength, 0) +
    evaluateSupportBonus(board, 'adversary', slotIndex).bonus;
  const outcome: AdversarySlotOutcome | null =
    playerCards.length === 0
      ? null
      : adversaryTotal > playerTotal
        ? 'adversary'
        : adversaryTotal < playerTotal
          ? 'player'
          : 'tie';
  return { playerTotal, adversaryTotal, outcome };
}

/**
 * The slot-aura pricing terms for one hypothetical moment bound to
 * `slotIndex`, read through the rules layer's own {@link momentSlotAdjustment}
 * so the AI and the resolver can never disagree about the arithmetic:
 *
 * - `alliedBuff` — the summed adjustment on the adversary's characters on the
 *   slot (`+value` per ally, the key figure's printed strength doubled in
 *   place of that bonus);
 * - `keyFigureBonus` — the key figure's doubling share of `alliedBuff`, or
 *   `0` when the key figure is not on the slot;
 * - `namedEnemyDebuff` — the enemy base strength the two-person moment's named
 *   enemy loses when it stands on the slot's player side, or `0`.
 */
function momentSlotAuraTerms(
  state: RisingState,
  moment: MomentCard,
  slotIndex: number,
  options: AdversaryTurnOptions,
): { alliedBuff: number; keyFigureBonus: number; namedEnemyDebuff: number } {
  const roster = options.roster ?? ROSTER;
  const deck = options.deck ?? ADVERSARIES;
  const roles = momentParticipants(moment, roster, deck);
  let alliedBuff = 0;
  let keyFigureBonus = 0;
  let namedEnemyDebuff = 0;
  for (const member of stackMembers(state.board, slotIndex, 'adversary')) {
    const authored = deck.find((candidate) => candidate.id === member.adversaryId)?.strength;
    if (authored === undefined) continue;
    const adjustment = momentSlotAdjustment(
      moment,
      member.adversaryId,
      'adversary',
      authored,
      roster,
      deck,
    );
    if (adjustment > 0) {
      alliedBuff += adjustment;
      if (member.adversaryId === roles.keyFigure) {
        keyFigureBonus += adjustment;
      }
    }
  }
  for (const member of stackMembers(state.board, slotIndex, 'player')) {
    const authored = roster.spirits.find((candidate) => candidate.id === member.spiritId)?.strength;
    if (authored === undefined) continue;
    const adjustment = momentSlotAdjustment(
      moment,
      member.spiritId,
      'spirit',
      authored,
      roster,
      deck,
    );
    if (adjustment < 0) {
      namedEnemyDebuff += -adjustment;
    }
  }
  return { alliedBuff, keyFigureBonus, namedEnemyDebuff };
}

/**
 * Price one hypothetical **moment play** — `momentId` bound to `slotIndex` —
 * as the summed weighted terms (RISE-0MX0J5VB7006NJHW, replacing the
 * figure-targeted pricing of RISE-0MWJHR10Q009U5MR):
 *
 * `net = MOMENT_VERDICT_FLIP_WEIGHT × verdictSteps
 *        + MOMENT_STRENGTH_DELTA_WEIGHT × strengthDelta
 *        + MOMENT_DENIAL_VALUE_WEIGHT × namedEnemyDebuff
 *        − sweepPenalty`,
 *
 * with every weight and the threshold overridable through
 * {@link AdversaryTurnOptions}. The strength delta and the verdicts are read
 * from the rules layer's own `stateBoardToLoopBoard` slot-aura projection (the
 * resolver's arithmetic), so a doubled key figure and a debuffed named enemy
 * both enter through the existing terms rather than through new ad-hoc
 * weights. The named-enemy debuff is also the denial-like term. A slot holding
 * **no allied characters** carries the sweep penalty: the moment buffs nobody
 * and is swept without a battle when the enemy takes the slot, so it is played
 * only when the play still clears the threshold.
 *
 * The moment must be a card the adversary holds, resolve through the supplied
 * `momentDeck`, pass the same placement gate the
 * `adversary-play-moment` transition applies (`evaluatePlacementGate`: the
 * moment's single-year window, own-side legality and the no-contest rule), and
 * land on a slot that carries no moment yet (the one-per-slot cap). Any
 * violation returns `null` — an illegal candidate is not a play the policy may
 * rank.
 *
 * Pure and deterministic, with no `Math.random()`; neither `state` nor
 * `options` is mutated.
 */
export function scoreMomentPlay(
  state: RisingState,
  momentId: string,
  slotIndex: number,
  options: AdversaryTurnOptions = {},
): MomentPlayScore | null {
  // The moment must be a card the adversary currently holds.
  if (!state.adversaryHand.includes(momentId)) {
    return null;
  }
  const momentDeck = options.momentDeck ?? MOMENT_CARDS;
  const moment = findMomentById(momentId, momentDeck);
  if (moment === undefined) {
    return null;
  }
  if (!isValidSlotIndex(slotIndex)) {
    return null;
  }
  const targetSlot = state.board[slotIndex];
  if (
    targetSlot === undefined ||
    targetSlot.playerMomentId !== undefined ||
    targetSlot.adversaryMomentId !== undefined
  ) {
    return null;
  }
  // The same placement gate the transition applies — legality stays out of the
  // AI's own arithmetic and is never re-derived here.
  if (!adversaryMomentSlotLegal(state, moment, slotIndex, options)) {
    return null;
  }
  // The assumed play: the moment is bound to the slot's adversary side (the
  // side the adversary plays it for), so the rules layer's own slot-aura read
  // yields exactly the totals the resolver would face.
  const assumedState: RisingState = {
    ...state,
    board: state.board.map((slot, index) =>
      index === slotIndex ? { ...slot, adversaryMomentId: momentId } : slot,
    ),
  };

  const roster = options.roster ?? ROSTER;
  const deck = options.deck ?? ADVERSARIES;
  const beforeBoard = stateBoardToLoopBoard(state, roster, deck, momentDeck);
  const afterBoard = stateBoardToLoopBoard(assumedState, roster, deck, momentDeck);
  const before = momentSlotTotals(beforeBoard, slotIndex);
  const after = momentSlotTotals(afterBoard, slotIndex);
  const aura = momentSlotAuraTerms(state, moment, slotIndex, options);

  const verdictSteps = Math.max(0, verdictRank(after.outcome) - verdictRank(before.outcome));
  const strengthDelta =
    after.adversaryTotal - after.playerTotal - (before.adversaryTotal - before.playerTotal);
  const verdictWeight = weightOption(
    options.momentVerdictFlipWeight,
    MOMENT_VERDICT_FLIP_WEIGHT,
  );
  const strengthDeltaWeight = weightOption(
    options.momentStrengthDeltaWeight,
    MOMENT_STRENGTH_DELTA_WEIGHT,
  );
  const denialWeight = weightOption(
    options.momentDenialValueWeight,
    MOMENT_DENIAL_VALUE_WEIGHT,
  );
  const sweepPenaltyWeight = weightOption(
    options.momentSweepPenalty,
    MOMENT_SWEEP_PENALTY,
  );
  const verdictValue = verdictWeight * verdictSteps;
  const strengthDeltaValue = strengthDeltaWeight * strengthDelta;
  const denialValue = denialWeight * aura.namedEnemyDebuff;
  const sweepPenalty = stackDepth(state.board, slotIndex, 'adversary') === 0 ? sweepPenaltyWeight : 0;
  const threshold = weightOption(options.momentThreshold, MOMENT_NET_THRESHOLD);
  const net = verdictValue + strengthDeltaValue + denialValue - sweepPenalty;

  return {
    momentId,
    slotIndex,
    polarity: moment.polarity,
    momentSide: moment.side,
    alliedBuff: aura.alliedBuff,
    keyFigureBonus: aura.keyFigureBonus,
    namedEnemyDebuff: aura.namedEnemyDebuff,
    outcomeBefore: before.outcome,
    outcomeAfter: after.outcome,
    verdictSteps,
    strengthDelta,
    verdictValue,
    strengthDeltaValue,
    denialValue,
    sweepPenalty,
    net,
    threshold,
    admissible: net > threshold,
  };
}

/**
 * Whether the adversary's moment `momentId` may legally be placed into
 * `slotIndex` under the same single placement gate the `adversary-play-moment`
 * transition applies: the moment's single-year window, coexistence with the
 * adversary's own stack (and every member of the opposing stack on a contested
 * slot), and the no-contest rule (a slot held by the player that the adversary
 * does not also hold is not a legal moment target).
 *
 * Kept beside the chooser rather than inside {@link scoreMomentPlay} so the
 * price function stays the pure pricing seam the slot-targeted pricing slice
 * replaces, while the chooser never ranks a play the transition would reject.
 */
function adversaryMomentSlotLegal(
  state: RisingState,
  moment: MomentCard,
  slotIndex: number,
  options: AdversaryTurnOptions,
): boolean {
  if (!isValidSlotIndex(slotIndex)) {
    return false;
  }
  const momentDeck = options.momentDeck ?? MOMENT_CARDS;
  const roster = options.roster ?? ROSTER;
  const deck = options.deck ?? ADVERSARIES;
  const ownMembers = stackMembers(state.board, slotIndex, 'adversary')
    .map((member) => deck.find((candidate) => candidate.id === member.adversaryId))
    .filter((member): member is Adversary => member !== undefined);
  // Every resolvable member of the opposing (player) stack, bottom → top: a
  // moment may only face figures it coexists with **all** of
  // (RISE-0MY67343I006PUSX).
  const opposingMembers = stackMembers(state.board, slotIndex, 'player')
    .map((member) => roster.spirits.find((candidate) => candidate.id === member.spiritId))
    .filter((member): member is Spirit => member !== undefined);
  return evaluatePlacementGate({
    board: stateBoardToLoopBoard(state, roster, deck, momentDeck),
    slotIndex,
    candidate: momentGateFigure(moment),
    contested: stackDepth(state.board, slotIndex, 'player') > 0,
    ownOccupied: stackDepth(state.board, slotIndex, 'adversary') > 0,
    opposingMembers,
    ownMembers,
  }).legal;
}

/**
 * The deterministic moment chooser — the rung's one-action selection
 * (RISE-0MX0J5VB7006NJHW, replacing the figure-crossing enumeration of
 * RISE-0MWJHR4IQ000MHPU).
 *
 * When no winning placement exists, the chooser enumerates every candidate
 * moment play the adversary holds — each moment in hand crossed with each board
 * slot — prices it with {@link scoreMomentPlay} (which also applies the shared
 * placement gate), and returns the best admissible play (`net > threshold`). A
 * winning placement always returns `null` (the rung never passes over a win);
 * so does a hand holding no moment, or a candidate set whose every play is
 * refused.
 *
 * Candidates are ranked deterministically by net (highest first), then the
 * moment's hand position (earliest first), then the slot index (lowest first) —
 * the same no-randomness tie-break discipline as the rest of the policy.
 *
 * Pure and deterministic: neither `state` nor `options` is mutated, and no
 * `Math.random()` is consulted.
 */
export function adversaryChooseMoment(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): MomentPlayScore | null {
  // The rung never displaces a winning placement.
  if (hasWinningPlay(state, options)) {
    return null;
  }
  const momentDeck = options.momentDeck ?? MOMENT_CARDS;
  let best: MomentPlayScore | null = null;
  let bestHandIndex = Number.POSITIVE_INFINITY;
  for (let handIndex = 0; handIndex < state.adversaryHand.length; handIndex += 1) {
    const momentId = state.adversaryHand[handIndex];
    const moment = findMomentById(momentId, momentDeck);
    if (moment === undefined) {
      continue; // a figure id or an unknown card — not a playable moment
    }
    for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
      if (!adversaryMomentSlotLegal(state, moment, slotIndex, options)) {
        continue;
      }
      const score = scoreMomentPlay(state, momentId, slotIndex, options);
      if (score === null || !score.admissible) {
        continue;
      }
      if (
        best === null ||
        score.net > best.net ||
        (score.net === best.net &&
          (handIndex < bestHandIndex ||
            (handIndex === bestHandIndex && score.slotIndex < best.slotIndex)))
      ) {
        best = score;
        bestHandIndex = handIndex;
      }
    }
  }
  return best;
}

/**
 * The deterministic strategic-sacrifice choice (`instantFaceOff` only,
 * RISE-0MVPXOELJ0039KAL, parent AC7): the best **losing** placement whose net
 * exceeds the documented threshold, or `null` when no sacrifice is worth
 * taking (or the mechanic is one of the two shipped ones).
 *
 * Candidates are restricted to ordered-legal, coexisting losing placements
 * ({@link scoreSacrificePlacement}), and ranked deterministically by net
 * (highest first), then the enemy strength removed (highest first), then the
 * lowest slot index, then the earliest death year of the sacrificed card, then
 * hand order — the same deterministic tie-break chain the rest of the policy
 * uses.
 */
export function adversaryChooseSacrifice(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): SacrificePlacementScore | null {
  if (getProgressionMechanic() !== 'instantFaceOff') {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  // A sacrifice is a card the adversary **holds**: never fall back to the deck
  // (a card that is not in hand cannot be played, and the transition rejects
  // it).
  const hand = state.adversaryHand;
  const handOrder = new Map(hand.map((adversaryId, index) => [adversaryId, index]));
  let best: SacrificePlacementScore | null = null;
  for (const slotIndex of freeAdversarySlots(state)) {
    for (const adversaryId of hand) {
      const score = scoreSacrificePlacement(state, slotIndex, adversaryId, options);
      if (!score || !score.worthIt) {
        continue;
      }
      if (best === null || isBetterSacrifice(score, best, deck, handOrder)) {
        best = score;
      }
    }
  }
  return best;
}

/** Whether `candidate` outranks `current` within the sacrifice candidate set. */
function isBetterSacrifice(
  candidate: SacrificePlacementScore,
  current: SacrificePlacementScore,
  deck: AdversaryDeck,
  handOrder: ReadonlyMap<string, number>,
): boolean {
  if (candidate.net !== current.net) {
    return candidate.net > current.net;
  }
  if (candidate.enemyStrength !== current.enemyStrength) {
    return candidate.enemyStrength > current.enemyStrength;
  }
  if (candidate.slotIndex !== current.slotIndex) {
    return candidate.slotIndex < current.slotIndex;
  }
  const candidateDeath = deck.find((card) => card.id === candidate.adversaryId)?.dateRange.to ?? 0;
  const currentDeath = deck.find((card) => card.id === current.adversaryId)?.dateRange.to ?? 0;
  if (candidateDeath !== currentDeath) {
    return candidateDeath < currentDeath;
  }
  return (handOrder.get(candidate.adversaryId) ?? 0) < (handOrder.get(current.adversaryId) ?? 0);
}

/**
 * The deterministic slot the adversary plays to this round.
 *
 * The confirmed loop has no canonical layout; the adversary plays to the
 * lowest-index free slot for fallback placements (face-off-aware choices by
 * {@link adversaryChoosePlacement} may target higher slots that win).
 */
export function adversarySlot(
  state: RisingState,
): number | null {
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (stackDepth(state.board, slot, 'adversary') === 0) {
      return slot;
    }
  }
  return null;
}

/**
 * The deterministic action the adversary takes on its turn (F8, RISE-0MVBEJ3S8006YFHK).
 *
 * The policy is win-aware: whenever a placement in a free slot would win its
 * face-off (the adversary's resolved total, with the shared face-off
 * arithmetic applied on both sides, is strictly greater than the
 * player's), the adversary **places** — it never draws past a winning play.
 * Under `instantFaceOff` only, a **deliberate sacrifice** rung follows the
 * winning set: when a losing placement's sacrifice net (the enemy card's
 * strength plus the freed slot's positional value minus the sacrificed card's
 * cost, {@link scoreSacrificePlacement}) exceeds the documented threshold, the
 * adversary places the sacrifice even though a draw is legal — a decided loss
 * rather than an accident (RISE-0MVPXOELJ0039KAL, parent AC7). The
 * draw-while-legal precedence is retired (RISE-0MWO54MAC008SIJ7 AC2): a legal
 * placement outranks a legal draw, so the adversary places what it can and
 * draws only as the fallback when no gate-legal ordered placement exists. A
 * losing placement is the last resort when every free slot loses (and, under
 * `instantFaceOff`, a valued sacrifice before it); a **tied** slot is neutral
 * and sits above a loss (decision D4). This keeps the cadence deterministic
 * without any randomness: the same state always yields the same decision, and
 * the seeded deck (F4) drives the hand the draw produces.
 *
 * **The retire rung (RISE-0MWKLL48T000UUOO, plan decision PD4).** Before the
 * fallback draw and the “no legal ordered placement → discard” escape, the
 * adversary may **retire** one of its own **uncontested** stacks to its discard
 * pile when that retirement unblocks a hand card:
 * `{@link adversaryChooseRetire}` returns the lowest slot whose removal gives
 * some hand card a legal ordered placement ({@link hasLegalOrderedAdversaryPlacement}
 * on the simulated board), and `{@link adversaryRetireCard}` commits it.
 * Because the chooser itself requires **no** legal ordered placement on the
 * current board, the rung never displaces a winning, denial, sacrifice or
 * fallback place either; and because the draw-while-legal precedence is retired
 * (RISE-0MWO54MAC008SIJ7 AC2), the retire rung now fires **before** the fallback
 * draw rather than after a legal draw. When it fires it is the turn's single
 * action and reuses the discard phase and settle ({@link ./TheRisingState}'s
 * `adversary-retire`).
 *
 * **The retire advantage gate (RISE-0MX0IGODG009WP74, AC3).** Unblocking a hand
 * card is necessary but no longer sufficient: the freed slot must also be
 * likely to be retaken within the bounded horizon
 * ({@link evaluateSlotRetakeExpectation}), clearing
 * {@link RETAKE_ADVANTAGE_THRESHOLD}. A slot the deck is unlikely to refill is
 * kept rather than dismantled, and the turn falls through to the discard rung —
 * spending the turn on a dead hand card instead of giving up the wall.
 *
 * **The moment rung (RISE-0MWJHR4IQ000MHPU; slot-targeted since
 * RISE-0MX0J5VB7006NJHW).** Directly below the winning placement rung and
 * above the denial / sacrifice / draw / retire / discard rungs, the adversary
 * may **play a moment** when one improves a slot's outcome:
 * {@link adversaryChooseMoment} enumerates each held moment crossed with each
 * board slot, prices it with {@link scoreMomentPlay}, and the best admissible
 * play (`net > threshold`) becomes the turn's single action — replacing draw /
 * play / discard. The decision surfaces the play (which moment, which slot)
 * so the caller applies the model's `play-moment` transition. A moment in hand
 * is never a placement candidate, and a winning placement is never passed over
 * for a moment.
 */
export type AdversaryDecision = 'draw' | 'place' | 'discard' | 'retire' | 'moment';

/** What would happen if the adversary placed `adversaryId` at `slotIndex` now. */
export interface AdversaryPlacementEvaluation {
  /** The board slot evaluated. */
  readonly slotIndex: number;
  /** The adversary card hypothetically placed. */
  readonly adversaryId: string;
  /** The player's resolved total (`summed base strength + support
   * bonus`, exactly as {@link ./TheRisingRules.resolveBoardFaceOffs} computes
   * it; `null` when no player card sits there yet — no face-off exists to win
   * or lose). */
  readonly playerTotal: number | null;
  /** The adversary's resolved total (`summed base strength + support
   * bonus`, the same arithmetic as {@link ./TheRisingRules.resolveBoardFaceOffs}). */
  readonly adversaryTotal: number;
  /**
   * Whether the candidate and the player card already at the slot could have
   * been alive at the same time (their adult windows intersect). Always `true`
   * for an uncontested slot — there is no opponent to meet.
   *
   * A non-coexisting slot is not contestable: it is neither `winning`, `losing`
   * nor `tie` (`outcome: null`), RISE-0MVLFQGU7002K8KY.
   */
  readonly coexisting: boolean;
  /** Whether the adversary would **win** the slot's face-off (strictly
   * greater). False when no player card sits at the slot, the pair could never
   * have coexisted, or the totals are equal — a tie is neutral (decision D4). */
  readonly winning: boolean;
  /** Whether the adversary would **lose** the slot's face-off (strictly lower).
   * False when no player card sits at the slot, the pair could never have
   * coexisted, or the totals are equal — a tie is neutral (decision D4). */
  readonly losing: boolean;
  /**
   * Whether the totals are exactly equal — a **neutral** tie. The resolver
   * destroys both cards and awards no victory points, so the policy may neither
   * claim a win nor price a denial (decision D4, RISE-0MVRMIF0T008A72W).
   */
  readonly tie: boolean;
  /**
   * The three-state verdict — `'adversary'` (a win), `'player'` (a loss) or
   * `'tie'` (neutral) — or `null` when there is no contest at all: an
   * uncontested slot, or a pair that could never have coexisted.
   */
  readonly outcome: AdversarySlotOutcome | null;
}

/**
 * The three-state result of one hypothetical slot: the winning side, or
 * `'tie'` when the totals are equal (a mutual destruction, never a player win).
 *
 * Deliberately the same vocabulary the resolver's `SlotFaceOff.outcome` uses,
 * so the policy and the face-off that resolves it cannot disagree
 * (RISE-0MVRMIF0T008A72W, decision D4).
 */
export type AdversarySlotOutcome = 'player' | 'adversary' | 'tie';

/**
 * What would happen if the adversary laid the whole play `cardIds` at
 * `slotIndex` now — the stack-aware form of
 * {@link AdversaryPlacementEvaluation}.
 *
 * The play is one action (RISE-0MVSRUDCV0061WH0, card-stacking epic
 * RISE-0MVOHRK1Z008MEN2): one card, or several laid **together into one slot**
 * (stacking on the adversary's own stack, or opening a new one). `cardIds` is
 * reported in the deterministic stack order (bottom → top) and the totals are
 * the **whole resulting stack's** resolver arithmetic, not the last card's.
 */
export interface AdversaryPlayEvaluation extends AdversaryPlacementEvaluation {
  /** Every card of the play, in stack order (bottom → top, {@link orderAdversaryPlay}). */
  readonly adversaryIds: readonly string[];
  /** The play's representative card — its latest-dying member (the card whose
   * death year drives the stack's timeline year when it is the latest). */
  readonly adversaryId: string;
  /** Whether the slot holds no player card — an unopposed placement. */
  readonly uncontested: boolean;
  /** The resulting stack depth (existing own members plus the play). */
  readonly stackDepth: number;
  /** The resulting stack's representative death year (`max` member death year). */
  readonly representativeDeathYear: number;
}

/**
 * Evaluate a hypothetical **play** — one card or several laid into one slot —
 * exactly as the resolution would: each side's total is
 * `Σ member base strengths + support bonus`, using the **same** shared helper
 * the resolver uses
 * ({@link ./TheRisingRules.evaluateSupportBonus}), and an exact-strength draw is
 * a **neutral** three-way outcome — neither a win nor a loss (decision D4).
 *
 * The play is validated as a stack: the whole resulting stack (the adversary's
 * existing members plus the play) is evaluated, and two stacks must coexist
 * **pairwise** to contest — one impossible pair voids the contest exactly as
 * the resolver's widened guard does (RISE-0MVSRUDWZ001OST1). A play extending
 * an existing own stack is legal (stacking is not limited to empty slots); the
 * ordering gate is not consulted here — this evaluates a candidate that the
 * caller has already gated.
 *
 * Policy/resolver parity (parent AC4): because both totals are built from the
 * shared helpers on the same full board, this evaluation cannot disagree with
 * the totals the face-off will actually use for a stacked board.
 *
 * Pure and deterministic. Returns `null` when the slot is invalid, the play is
 * empty, or any card is unknown to the supplied deck (an unknown card has no
 * resolvable dates, so it cannot be scored — the legacy escape handles it).
 */
export function evaluateAdversaryPlay(
  state: RisingState,
  slotIndex: number,
  cardIds: readonly string[],
  options: AdversaryTurnOptions = {},
): AdversaryPlayEvaluation | null {
  if (!isValidSlotIndex(slotIndex) || cardIds.length === 0) {
    return null;
  }
  const deck = options.deck ?? ADVERSARIES;
  const ordered = orderAdversaryPlay(cardIds, deck);
  if (ordered.some((id) => !deck.some((candidate) => candidate.id === id))) {
    return null;
  }
  return evaluateSlotWithPlay(state, slotIndex, ordered, options);
}

/**
 * Evaluate the slot with the adversary's **existing** stack and no new cards —
 * the baseline a stack extension is measured against for no-op suppression.
 *
 * Returns `null` when the adversary's side of the slot is empty (there is no
 * existing stack to extend). The totals and tier are the same arithmetic as
 * {@link evaluateAdversaryPlay}; the play is simply empty.
 */
function evaluateExistingSlot(
  state: RisingState,
  slotIndex: number,
  options: AdversaryTurnOptions,
): AdversaryPlayEvaluation | null {
  if (!isValidSlotIndex(slotIndex) || stackDepth(state.board, slotIndex, 'adversary') === 0) {
    return null;
  }
  return evaluateSlotWithPlay(state, slotIndex, [], options);
}

/**
 * The shared slot evaluation used by {@link evaluateAdversaryPlay} and
 * {@link evaluateExistingSlot}: the board with `orderedIds` (already in stack
 * order, possibly empty) appended to the adversary's existing stack.
 */
function evaluateSlotWithPlay(
  state: RisingState,
  slotIndex: number,
  orderedIds: readonly string[],
  options: AdversaryTurnOptions,
): AdversaryPlayEvaluation {
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const board = loopBoardWithPlay(state, slotIndex, orderedIds, deck, roster);
  const playerCards = boardCardsAt(board, 'player', slotIndex);
  const adversaryCards = boardCardsAt(board, 'adversary', slotIndex);
  const playerTotal =
    playerCards.length === 0
      ? null
      : playerCards.reduce((total, card) => total + card.strength, 0) +
        evaluateSupportBonus(board, 'player', slotIndex).bonus;
  const adversaryTotal =
    adversaryCards.reduce((total, card) => total + card.strength, 0) +
    evaluateSupportBonus(board, 'adversary', slotIndex).bonus;
  // Two stacks fight as one body: one impossible pair makes the whole contest
  // impossible (the resolver's widened void guard, RISE-0MVSRUDWZ001OST1).
  const coexisting =
    playerCards.length === 0 ||
    playerCards.every((playerCard) =>
      adversaryCards.every((adversaryCard) => boardCardsCoexist(adversaryCard, playerCard)),
    );
  const representative = boardCardAt(board, 'adversary', slotIndex);
  // Three-way verdict (RISE-0MVRMIF0T008A72W, decision D4): the higher total
  // wins, and an exact tie is **neutral** — the resolver destroys both cards and
  // awards no VP, so a tie is neither a win nor a loss for the policy.
  const outcome: AdversarySlotOutcome | null =
    coexisting && playerTotal !== null
      ? adversaryTotal > playerTotal
        ? 'adversary'
        : adversaryTotal < playerTotal
          ? 'player'
          : 'tie'
      : null;
  const winning = outcome === 'adversary';
  const losing = outcome === 'player';
  const tie = outcome === 'tie';
  const playRepresentative = orderedIds.reduce((latest, id) => {
    const card = deck.find((candidate) => candidate.id === id);
    const latestCard = deck.find((candidate) => candidate.id === latest);
    if (!card) {
      return latest;
    }
    if (!latestCard) {
      return id;
    }
    return deathYear(card) > deathYear(latestCard) ? id : latest;
  }, orderedIds[orderedIds.length - 1] ?? '');
  return {
    slotIndex,
    adversaryId: playRepresentative,
    adversaryIds: orderedIds,
    playerTotal,
    adversaryTotal,
    coexisting,
    winning,
    losing,
    tie,
    outcome,
    uncontested: playerCards.length === 0,
    stackDepth: adversaryCards.length,
    representativeDeathYear: representative?.deathYear ?? 0,
  };
}

/**
 * Evaluate a hypothetical **single-card** placement at a slot — the shipped
 * one-card form of {@link evaluateAdversaryPlay}.
 *
 * Kept as the public single-card entry point (the policy suite's parity oracle
 * and the harness read it): it evaluates the card against the board **as it
 * stands**, including the adversary's own stack in that slot when one exists
 * (a single-card play may extend a stack). A slot with no player card has no
 * face-off (`playerTotal: null`, `outcome: null`, neither `winning`, `losing`
 * nor `tie`).
 */
export function evaluateAdversaryPlacement(
  state: RisingState,
  slotIndex: number,
  adversaryId: string,
  options: AdversaryTurnOptions = {},
): AdversaryPlayEvaluation | null {
  return evaluateAdversaryPlay(state, slotIndex, [adversaryId], options);
}

/**
 * The board as it would be with the play `cardIds` laid at `slotIndex`: every
 * other slot unchanged, the target slot holding the adversary's existing stack
 * followed by the play in stack order.
 *
 * `cardIds` must already be in {@link orderAdversaryPlay} order — the caller
 * (`evaluateAdversaryPlay`) orders before calling, so the `stackIndex` sequence
 * is the deterministic stack shape the transition will create.
 *
 * An existing board member carries its **persisted attrition reduction** into
 * the projected card (`effectiveStrength`, the same read the rules layer's
 * `stateBoardToLoopBoard` applies), so the policy's totals, support bonus and
 * attrition damage match the resolver's for a damaged board. A freshly played
 * card is authored strength — it has no reduction yet.
 */
function loopBoardWithPlay(
  state: RisingState,
  slotIndex: number,
  cardIds: readonly string[],
  deck: AdversaryDeck,
  roster: Roster,
): LoopBoard {
  const cards: BoardCard[] = [];
  const withReduction = (card: BoardCard, strengthReduction: number | undefined): BoardCard =>
    strengthReduction === undefined || strengthReduction <= 0
      ? card
      : { ...card, strength: effectiveStrength(card.strength, strengthReduction) };
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    if (slot === slotIndex) {
      continue; // the target slot is rebuilt below, existing stack plus play
    }
    stackMembers(state.board, slot, 'player').forEach((member, stackIndex) => {
      const spirit = roster.spirits.find((candidate) => candidate.id === member.spiritId);
      if (spirit) {
        cards.push(
          withReduction(
            figureToBoardCard(spirit, 'player', slot, stackIndex),
            member.strengthReduction,
          ),
        );
      }
    });
    stackMembers(state.board, slot, 'adversary').forEach((member, stackIndex) => {
      const adversary = deck.find((candidate) => candidate.id === member.adversaryId);
      if (adversary) {
        cards.push(
          withReduction(
            figureToBoardCard(adversary, 'adversary', slot, stackIndex),
            member.strengthReduction,
          ),
        );
      }
    });
  }
  stackMembers(state.board, slotIndex, 'player').forEach((member, stackIndex) => {
    const spirit = roster.spirits.find((candidate) => candidate.id === member.spiritId);
    if (spirit) {
      cards.push(
        withReduction(
          figureToBoardCard(spirit, 'player', slotIndex, stackIndex),
          member.strengthReduction,
        ),
      );
    }
  });
  const existing = stackMembers(state.board, slotIndex, 'adversary');
  existing.forEach((member, stackIndex) => {
    const adversary = deck.find((candidate) => candidate.id === member.adversaryId);
    if (adversary) {
      cards.push(
        withReduction(
          figureToBoardCard(adversary, 'adversary', slotIndex, stackIndex),
          member.strengthReduction,
        ),
      );
    }
  });
  cardIds.forEach((id, index) => {
    const adversary = deck.find((candidate) => candidate.id === id);
    if (adversary) {
      cards.push(
        figureToBoardCard(adversary, 'adversary', slotIndex, existing.length + index),
      );
    }
  });
  return { cards };
}

/**
 * The deterministic draw-or-play decision for the adversary's next turn.
 *
 * Pure: decides from the state alone (the seeded deck order is what makes
 * the resulting hand deterministic).
 *
 * - **Place** when a **play** — one card, or several laid into one slot
 *   (stacking, RISE-0MVOHRK1Z008MEN2) — in a free or own slot would win its
 *   face-off (AC2): a winning play is never passed over for a draw. Under the
 *   attrition flag a win that would **wipe** the adversary's own stack is
 *   tie-equivalent (both stacks leave for no VP — parent AC7, delivered by
 *   RISE-0MVXY8KRE0021XKE), so it does not count as a win here; it is placed
 *   only on the fallback ladder, below every safe non-contest placement.
 * - **Place** a deliberate sacrifice (RISE-0MVPXOELJ0039KAL, parent AC7) when
 *   the mechanic is `instantFaceOff` and a losing placement's net exceeds the
 *   documented sacrifice threshold — decided, not accidental. The rung is
 *   gated to the retained measurement-only `instantFaceOff` path, so the
 *   shipped mechanic's ladder is unchanged.
 * - **Draw** when no play can win and a draw is legal (AC3) — a draw
 *   only ever happens while there is no winning play and no likely winning
 *   play, hunting for a card that can.
 * - **Place** when it cannot draw (deck empty or hand at the cap) *unless*
 *   discarding a dead card is more advantageous
 *   (RISE-0MVWIE5FA000Q3VX AC3): the fallback below still avoids losing slots
 *   whenever a non-losing one exists (AC4).
 * - **Discard** the dead card in two shapes (RISE-0MVWIE5FA000Q3VX AC3,
 *   Q1 = b): when no hand card has a **gate-legal play** at any slot
 *   (RISE-0MVLJDY46000S9I7 AC5) — the adversary's original escape hatch — and,
 *   while a **draw is illegal**, when the hand holds an **unplayable** card and
 *   the chooser's best legal play is a **losing contest**, which is the one
 *   play that concedes VP. The advantage comparison reuses the chooser's own
 *   ranking, so it never introduces new face-off arithmetic
 *   ({@link discardBeatsBestPlay}). The discarded card is an unplayable one
 *   (lowest strength, then hand order, as the tie-break;
 *   RISE-0MVWIE46B005C8ME AC2) so a draw is possible again. Stacking widens
 *   the legal set (a stacked slot is one legal target), so a discard is only
 *   ever considered when a play is genuinely impossible everywhere, or when
 *   every play that does exist would lose.
 *
 * **Cost and limit.** The classifier — the only expensive part — runs only
 * after the best legal play is known to lose, so a winning, uncontested or tied
 * best play never pays for its lookahead. That lookahead models **one** own
 * placement and its immediate resolution, so a card that would need two
 * placements is classified unplayable and can be discarded. The cadence this
 * branch produces (and the re-baselined targets it moves) is recorded in
 * `docs/balance/unplayable-discard-cadence-decision.md`.
 */
export function adversaryDecision(
  state: RisingState,
  options: AdversaryTurnOptions = {},
  allowDraw = true,
): AdversaryDecision {
  if (hasWinningPlay(state, options)) {
    return 'place';
  }
  // Final-chance wall-breaking tie rung (RISE-0MX1TBYQ4005NWI3 AC7): on its
  // single final turn the adversary must take a wall-breaking placement. A win
  // is already preferred above; an exact tie is a mutual destruction that
  // empties the wall slot and therefore breaks the wall just as a win does
  // (Q2=B), so it must outrank a draw, discard, retire, move or losing play —
  // and the moment rung below. Only fires while the adversary is owed the
  // final chance; the rest of the ladder is byte-identical.
  if (finalChanceWallBreakingTiePlay(state, options) !== null) {
    return 'place';
  }
  // The moment rung (RISE-0MWJHR4IQ000MHPU) — strictly below the
  // winning-placement rung and above every other rung (denial, sacrifice,
  // draw, retire, discard/least-bad place). `adversaryChooseMoment` returns
  // `null` when a winning placement exists or no admissible moment play is
  // available, so this rung fires only when a moment genuinely improves a
  // slot's outcome and the turn is not already decided by a win.
  if (adversaryChooseMoment(state, options) !== null) {
    return 'moment';
  }
  // The denial rung (RISE-0MW3GUQKX004W74K, producer Q2 = A) — the same rung
  // the chooser reads, so the decision ladder can never draw past (or discard
  // against) a planned attack. It sits above the sacrifice rung, which means a
  // play that is both an admissible denial and a valued sacrifice is taken once,
  // on the price **and** the plan; the sacrifice score is never consulted for
  // it.
  if (bestDenialPlay(state, options) !== null) {
    return 'place';
  }
  // The strategic-sacrifice rung (RISE-0MVPXOELJ0039KAL, parent AC7) — the
  // minimum ladder change that permits a deliberate loss. It is gated to
  // `instantFaceOff` (both cards leave a resolved slot there, so a losing
  // placement removes the enemy card); under the shipped mechanics
  // `adversaryChooseSacrifice` is always `null` and the ladder is unchanged.
  if (adversaryChooseSacrifice(state, options) !== null) {
    return 'place';
  }
  // The draw-while-legal precedence is **restored** (RISE-0MWO54MO6002FTJP, the
  // retune child's re-measurement): the search does not model the draw as a
  // candidate action, so the precedence is load-bearing — retiring it collapsed
  // `progressiveFaceOff` to a ~0.98 player win rate on the committed batch. A
  // legal draw therefore outranks a fallback placement again, byte-for-byte as
  // the committed before-baseline sweeps played it. The winning, final-chance,
  // moment, denial and sacrifice rungs above are unchanged; the discard escape
  // below is unchanged too.
  if (options.drawWhileLegal !== false) {
    if (
      allowDraw
      && state.adversaryDeck.length > 0
      && state.adversaryHand.length < HAND_CAP
    ) {
      return 'draw';
    }
    if (adversaryChooseRetire(state, options) !== null) {
      return 'retire';
    }
    if (!hasLegalOrderedAdversaryPlacement(state, options)) {
      return 'discard';
    }
    return discardBeatsBestPlay(state, options) ? 'discard' : 'place';
  }
  // `drawWhileLegal: false` keeps the retired place-first precedence
  // (RISE-0MWO54MAC008SIJ7 AC2) as the documented opt-out: a legal draw no
  // longer displaces a legal placement. The draw rung survives only as the
  // fallback when no gate-legal ordered placement exists (and no retire is
  // available), so the adversary places what it can and draws only when it
  // cannot.
  const hasLegalPlacement =
    state.adversaryHand.length > 0 && hasLegalOrderedAdversaryPlacement(state, options);
  if (hasLegalPlacement) {
    return discardBeatsBestPlay(state, options) ? 'discard' : 'place';
  }
  // No gate-legal ordered placement (or an empty hand): retire, then draw,
  // then discard. The retire rung (RISE-0MWKLL48T000UUOO, PD4) still fires
  // only when the board has no legal ordered placement, so it is never
  // displaced by the fallback draw; a refused retire falls through to the draw
  // fallback below.
  if (adversaryChooseRetire(state, options) !== null) {
    return 'retire';
  }
  if (
    allowDraw
    && state.adversaryDeck.length > 0
    && state.adversaryHand.length < HAND_CAP
  ) {
    return 'draw';
  }
  return 'discard';
}

/**
 * Whether discarding the hand's dead card is **more advantageous** than the
 * best legal play — the Q1 = b comparison (RISE-0MVWIE5FA000Q3VX AC3).
 *
 * The operationalisation, reused rather than re-derived: the best legal play is
 * the play {@link adversaryChoosePlacement} would make (shared through
 * {@link keptCandidates} and {@link bestFallbackPlay}, so the decision and the
 * chooser can never disagree), and the discard wins only when that play is a
 * **losing contest** — the single play that concedes VP, the lost stack's base
 * strength. An **uncontested** slot concedes nothing and a **tied** contest
 * trades for no VP, so both keep the placement; a **winning** play never
 * reaches this comparison because the win-first rung takes it first. Reached
 * only when a draw is illegal (deck empty or hand at the cap).
 *
 * Bounded cost: the candidate ranking is the chooser's own, and the classifier —
 * the only expensive part, with its one-step lookahead — runs only after the
 * best legal play has been found to lose, so a state whose best play is
 * winning, uncontested or tied never pays for it. A hand holding no unplayable
 * card never discards.
 */
function discardBeatsBestPlay(
  state: RisingState,
  options: AdversaryTurnOptions,
): boolean {
  const best = bestLegalPlay(state, options);
  if (best === null) {
    return false;
  }
  // A planned denial attack is a progressive play even when it loses the
  // face-off: the chooser would place it (the denial rung), so the discard must
  // not beat it. Without this guard the loss branch below would discard against
  // a denial position the chooser would place, breaking decision/chooser parity
  // (RISE-0MW3GUQKX004W74K AC5).
  if (
    scoreDenialAttack(
      state,
      best.evaluation.slotIndex,
      best.evaluation.adversaryIds,
      options,
    )?.admissible === true
  ) {
    return false;
  }
  if (!best.evaluation.losing) {
    return false;
  }
  return classifyUnplayableAdversaryCards(state, options).length > 0;
}

/** The slots the adversary could still play into (no adversary card yet). */
function freeAdversarySlots(state: RisingState): readonly number[] {
  return Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).filter(
    (slot) => stackDepth(state.board, slot, 'adversary') === 0,
  );
}

/**
 * Whether a card is already on the board — in any stack — on the adversary side.
 *
 * Exported for the search module's root/reply action filter
 * ({@link ./TheRisingAdversarySearch}), which must drop a play carrying a card
 * that is already committed to a slot exactly as the shipped candidate ranking
 * does.
 */
export function isAdversaryCardOnBoard(state: RisingState, adversaryId: string): boolean {
  return state.board.some((_slot, index) =>
    stackMembers(state.board, index, 'adversary').some(
      (member) => member.adversaryId === adversaryId,
    ),
  );
}

/**
 * Whether a **play** may be placed at `slotIndex` under the **single placement
 * gate** (RISE-0MVPAAGM3008OJAB; play signature RISE-0MVSRUDCV0061WH0).
 *
 * Delegates to the shared gate ({@link evaluatePlacementGate}) on the pre-play
 * board, so the policy's candidate filter, the `adversary-play` transition and
 * the player's `canPlaceFromHand` agree by construction:
 *
 * - a slot the player already holds is a **face-off**, gated by coexistence
 *   alone — every card of the play must overlap every member of the opposing
 *   stack and every existing member of the adversary's own stack, while the
 *   play's cards need
 *   not overlap each other (RISE-0MVXY2465002GQP8). A legal contest may leave
 *   the combined shared timeline non-monotonic (the accepted trade-off).
 *   The contested-slot exception is **symmetric**: the same relaxed pair rule
 *   applies when the player faces off, because the player's `canPlaceFromHand`
 *   and this gate are one helper. Parity is pinned by RISE-0MVXY24AU000C2IT
 *   (parent RISE-0MVWXDQ16003427T), which also pins that it is a **gate**
 *   property — the AI's own batch-eligibility policy
 *   ({@link mayPlayBatchInto}, RISE-0MVUWCAMF006KGWH) still declines to stack
 *   into a contest, and that policy is deliberately unaffected;
 * - an **empty** slot keeps the combined projection
 *   ({@link stateBoardToLoopBoard}) in non-decreasing death-year order, checked
 *   **once** on the final stack shape
 *   (RISE-0MVSRU9I8005A4PU), exactly as the player's opening placements do
 *   (RISE-0MVNZXRMZ001EZTC);
 * - a slot the **adversary already occupies** is a **stack target** gated by
 *   the coexistence rule alone, exactly like the player's own-stack additions
 *   (RISE-0MW6M3LBD001PDSW): a neighbour's death year never vetoes it.
 *
 * The adversary's own stack in the slot is passed as `ownMembers` so stacking
 * is gated by the same coexistence rule as the player's; a card outside the
 * supplied deck has no known death year and is therefore unconstrained
 * (matching the legacy strongest-into-lowest-free-slot escape — the state
 * machine rejects it later only if the shipped deck knows it). The raw
 * own-side occupancy flag is passed explicitly so an unresolvable own member
 * still counts as occupying the slot.
 */
export function isPlayGateLegal(
  state: RisingState,
  slotIndex: number,
  orderedIds: readonly string[],
  options: AdversaryTurnOptions,
): boolean {
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const play: Adversary[] = [];
  for (const id of orderedIds) {
    const adversary = deck.find((candidate) => candidate.id === id);
    if (!adversary) {
      // Unknown ids are unconstrained: the legacy escape treats them as
      // placeable, exactly as the state machine's rejection helper does.
      return true;
    }
    play.push(adversary);
  }
  if (play.length === 0) {
    return true;
  }
  const ownMembers = stackMembers(state.board, slotIndex, 'adversary')
    .map((member) => deck.find((candidate) => candidate.id === member.adversaryId))
    .filter((member): member is Adversary => member !== undefined);
  // Every resolvable member of the opposing (player) stack, bottom → top
  // (RISE-0MY67343I006PUSX).
  const opposingMembers = stackMembers(state.board, slotIndex, 'player')
    .map((member) => roster.spirits.find((candidate) => candidate.id === member.spiritId))
    .filter((member): member is Spirit => member !== undefined);
  return evaluatePlacementGate({
    board: stateBoardToLoopBoard(state, roster, deck),
    slotIndex,
    candidate: play[0],
    contested: stackDepth(state.board, slotIndex, 'player') > 0,
    // Raw own-side occupancy: a slot the adversary already holds is a stack
    // target gated by coexistence alone (RISE-0MW6M3LBD001PDSW).
    ownOccupied: stackDepth(state.board, slotIndex, 'adversary') > 0,
    opposingMembers,
    playmates: play.slice(1),
    ownMembers,
  }).legal;
}

/**
 * Whether the policy may lay `cardCount` cards into `slotIndex` — the
 * **batch-play eligibility** rule (RISE-0MVUWCAMF006KGWH).
 *
 * The rules let either side stack any number of hand cards into one slot for a
 * single action (RISE-0MVSRUDCV0061WH0), and the human player keeps that
 * capability in full. The adversary's **policy** deliberately does not use it
 * to win a face-off: a multi-card play is only eligible in a slot the player
 * does **not** occupy, so the AI brings one champion per duel and stacks only
 * to build its own position.
 *
 * That restriction is the retune of RISE-0MVSRUEGT0041JKW's stacking policy
 * this item delivers. Measured on the committed 250-seed batch, letting the AI
 * stack **into a contest** moved the sweep from win rate 0.516 / VP spread 0.68
 * to 0.308 / 6.95 (`cf9043b`) — the AI answered the reference player's every
 * placement with a pair it could not beat, so one build shipped with the
 * adversary winning roughly seven matches in ten. Every other eligibility and
 * magnitude knob was measured and does not remedy it: capping a play at two
 * cards still measures 0.312 / 6.78, and stacking only onto the adversary's own
 * stack measures the same as no stacking at all (the no-op suppression already
 * refuses pointless extensions). Contest stacking is therefore the whole
 * effect, and restricting exactly it restores the envelope (0.516 / 0.68,
 * confirmed by the committed `-batch-fix` twin) without touching the rules, the
 * support bonus, the placement gate or the cadence (42.09 → 42.09 average
 * player turns).
 *
 * Single-card contests are unaffected: the AI still fights, and still wins,
 * whenever one card wins.
 *
 * This is a **policy** setting, not a rule. The relaxed contested-stack rule
 * (RISE-0MVXY2465002GQP8) is a property of the shared placement gate and is
 * symmetric for both sides (RISE-0MVXY24AU000C2IT, parent
 * RISE-0MVWXDQ16003427T): the `adversary-play` transition accepts a
 * non-contemporary pair into a player-held slot even though this filter never
 * offers one, so the two must not be conflated — removing the restriction below
 * would change the AI's balance, not the rules.
 *
 * **The deep-stack contest trigger (RISE-0MW18TL9N000NHS2, spec slice
 * RISE-0MW2ROAGW008F37L) narrows that ban rather than lifting it.** A
 * multi-card play into a player-held slot is eligible only when **both** hold:
 *
 * - the player's stack there is **deep** — at least
 *   {@link DEEP_STACK_THRESHOLD} cards (a constant, overridable through
 *   {@link AdversaryTurnOptions.deepStackThreshold}), so the measured
 *   one-occupant case keeps the old refusal; and
 * - the **combined play wins** that face-off on the resolver's own arithmetic
 *   ({@link evaluateAdversaryPlay}, which reads the summed base strength plus
 *   the shared support bonus of the whole resulting stack), so the AI only
 *   commits several cards where the combination, not any single card, wins the
 *   slot.
 *
 * Either condition failing keeps the pre-change refusal, and the batch branch
 * adds no new arithmetic: it consults the same evaluation the ranking and the
 * win-first rung already use. Single-card contests remain untouched.
 *
 * **The denial branch (RISE-0MW3GUQKX004W74K, producer Q1 = B) widens the
 * multi-card rule by price, not by stack depth.** Where the winning-play rule
 * above would refuse — a shallow occupant, or a deep one the combination does
 * not beat — the play is still eligible when {@link scoreDenialAttack} prices
 * it as **admissible** (`net > threshold` **and** a follow-up plan). That is the
 * single admission predicate the denial rung also reads; `DEEP_STACK_THRESHOLD`
 * keeps its winning-play meaning and is never consulted here. The winning check
 * is short-circuited first, so the extra denial scan is paid only where the
 * pre-change rule already refuses.
 */
function mayPlayBatchInto(
  state: RisingState,
  slotIndex: number,
  cardIds: readonly string[],
  options: AdversaryTurnOptions,
): boolean {
  if (cardIds.length === 1) {
    return true;
  }
  const playerDepth = stackDepth(state.board, slotIndex, 'player');
  if (playerDepth === 0) {
    return true;
  }
  const threshold = weightOption(options.deepStackThreshold, DEEP_STACK_THRESHOLD);
  const winning =
    evaluateAdversaryPlay(state, slotIndex, cardIds, options)?.winning === true;
  // Today's winning-play rule (unchanged): a deep contest stack is eligible when
  // the combined play wins. `DEEP_STACK_THRESHOLD` keeps its meaning for the
  // **winning** multi-card trigger.
  if (playerDepth >= threshold && winning) {
    return true;
  }
  // A winning play below the deep-stack threshold keeps the pre-change refusal:
  // the winning trigger is unchanged, so a one-card occupant is never answered
  // with a stack that just wins it. The denial branch is the **non-winning**
  // reachability the problem statement names.
  if (winning) {
    return false;
  }
  // The denial branch (producer Q1 = B): a non-winning play is eligible when
  // `scoreDenialAttack` prices it as admissible (`net > threshold` **and** a
  // follow-up plan), at any player stack depth. This is the single admission
  // predicate the rung also reads — never a second, hand-rolled price — and it
  // is paid only where the pre-change rule already refused.
  return scoreDenialAttack(state, slotIndex, cardIds, options)?.admissible === true;
}

/**
 * Whether any **gate-legal play** (single or multi-card, into any free or own
 * slot) would win its face-off.
 *
 * Only cards actually held in the hand are considered — a play must be played
 * from the hand, and an empty hand can never produce a winning play (drawing
 * is preferred then, matching the pre-policy cadence). Gate-illegal candidates
 * — a non-coexisting contest, or an opening placement that would break the
 * timeline — are dropped here (RISE-0MVLJDVY600636W9 AC2): the policy never
 * reports a winning slot the transition would reject. The enumeration is
 * `enumerateHandPlays`' (a one-slot-at-a-time source of truth), so a winning
 * single card is found before any subset of it.
 *
 * **Attrition (parent AC7).** A play that wins on totals but would wipe the
 * adversary's own stack is a tie-equivalent mutual destruction, not a win, so
 * it never satisfies the win-first rung.
 */
/**
 * Whether `side` is the side owed the pending final chance
 * (RISE-0MX1TBYQ4005NWI3).
 */
function isFinalChanceTurn(state: RisingState, side: BoardSide): boolean {
  return state.finalChance !== null && state.finalChance.side === side;
}

/**
 * The best **wall-breaking tie** placement on the adversary's final chance, or
 * `null`.
 *
 * On the final chance the wall-builder controls every slot, so any contested
 * tie resolves as a mutual destruction that empties the wall slot and breaks
 * the wall (Q2=B). The winning rung already prefers a winning wall-breaking
 * placement; this helper supplies the tie half of the same preference. It is
 * pure and deterministic (the shared fallback ranking: timeline score, then
 * strength, slot, member set, death year and hand order), and returns `null`
 * for every turn that is not the adversary's final chance so the shipped ladder
 * is unchanged.
 */
function finalChanceWallBreakingTiePlay(
  state: RisingState,
  options: AdversaryTurnOptions,
  candidates: readonly RankedPlacement[] = keptCandidates(state, options),
): RankedPlacement | null {
  if (!isFinalChanceTurn(state, 'adversary')) {
    return null;
  }
  return bestOf(
    candidates.filter(
      (candidate) => candidate.evaluation.tie && !candidate.evaluation.uncontested,
    ),
    'fallback',
  );
}

function hasWinningPlay(
  state: RisingState,
  options: AdversaryTurnOptions,
): boolean {
  for (const play of enumerateHandPlays(state.adversaryHand)) {
    if (!mayPlayBatchInto(state, play.slotIndex, play.cardIds, options)) {
      continue;
    }
    if (play.cardIds.some((id) => isAdversaryCardOnBoard(state, id))) {
      continue;
    }
    if (!isPlayGateLegal(state, play.slotIndex, play.cardIds, options)) {
      continue;
    }
    const evaluation = evaluateAdversaryPlay(state, play.slotIndex, play.cardIds, options);
    if (evaluation?.winning) {
      // Under attrition a win that would wipe the own stack destroys both
      // stacks for no VP (parent AC7): it is not a win the policy may take.
      const timeline = scoreTimelinePlay(state, play.slotIndex, play.cardIds, options);
      if (!timeline?.attritionWipe) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Whether any hand card has a **gate-legal play** at any slot — a slot free on
 * the adversary side, or the adversary's **own stack** (stacking widens the
 * legal set, RISE-0MVOHRK1Z008MEN2) — with a non-empty hand kept from the
 * discard branch.
 *
 * A play is gate-legal when the **single placement gate** accepts it
 * ({@link evaluatePlacementGate}): a contest is decided by coexistence alone —
 * so a winnable contemporary face-off is never withheld because of an
 * unrelated neighbour's date — and an empty slot keeps the **shared timeline**
 * — player and adversary cards together — in non-decreasing death-year order
 * left → right, on the final stack shape. Sharing the helper is what makes the
 * discard gate, the candidate ranking and the player's highlights agree
 * (RISE-0MVPAAGM3008OJAB, play signature RISE-0MVSRUDCV0061WH0).
 *
 * A hand card outside the supplied deck has no known death year, so it is
 * treated as placeable (the legacy strongest-into-lowest-free-slot escape
 * places such cards today) — the discard branch only fires when every hand card
 * is genuinely unplaceable.
 */
export function hasLegalOrderedAdversaryPlacement(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): boolean {
  // An empty hand has nothing to discard: keep the pre-existing behavior
  // (the caller falls through to the placement attempt, which reports its
  // own no-card outcome). The discard branch only fires when there is a hand
  // card to discard.
  if (state.adversaryHand.length === 0) {
    return true;
  }
  // The discard fires when no **kept** play exists (the chooser's own candidate
  // set after no-op suppression) and no legacy unknown-card placement exists,
  // so the decision and the chooser can never disagree: a board whose only
  // legal plays are no-op stacks is a board with nothing useful to place, and
  // the discard escape stays reachable.
  return (
    suppressNoOps(state, options, playCandidates(state, options)).length > 0 ||
    legacyPlacementChoice(state, options) !== null
  );
}

/**
 * Whether `adversaryId` — a card in the adversary's hand — has **any
 * gate-legal play** in `state`: a single-card placement, or a batch play into
 * a slot the player does not hold, or a deep-stack contest the combined play
 * wins ({@link mayPlayBatchInto}), accepted by the
 * single placement gate ({@link isPlayGateLegal} →
 * `evaluatePlacementGate`).
 *
 * Derived from the very enumeration the policy ranks
 * ({@link enumerateHandPlays}) and the same gate the rules use, so this is
 * never a second, hand-rolled legality check. A card outside the supplied deck
 * has no known dates, so the gate treats it as placeable and this helper
 * reports it playable — the legacy unknown-card escape, preserved.
 */
function hasGateLegalPlayForCard(
  state: RisingState,
  adversaryId: string,
  options: AdversaryTurnOptions,
): boolean {
  if (!state.adversaryHand.includes(adversaryId)) {
    return false;
  }
  if (isAdversaryCardOnBoard(state, adversaryId)) {
    return false;
  }
  for (const play of enumerateHandPlays(state.adversaryHand)) {
    if (!play.cardIds.includes(adversaryId)) {
      continue;
    }
    if (!mayPlayBatchInto(state, play.slotIndex, play.cardIds, options)) {
      continue;
    }
    if (play.cardIds.some((id) => isAdversaryCardOnBoard(state, id))) {
      continue;
    }
    if (isPlayGateLegal(state, play.slotIndex, play.cardIds, options)) {
      return true;
    }
  }
  return false;
}

/**
 * The per-slot board after `orderedIds` is laid into `slotIndex` — the exact
 * shape the `adversary-play` transition builds (the play's members appended to
 * the adversary's existing stack, in {@link orderAdversaryPlay} order). Used by
 * the lookahead only; pure, never mutating `state`.
 */
function boardAfterAdversaryPlay(
  state: RisingState,
  slotIndex: number,
  orderedIds: readonly string[],
  deck: AdversaryDeck,
): readonly BoardSlot[] {
  const placements = orderedIds.map((adversaryId) => ({
    adversaryId,
    eraId: deck.find((card) => card.id === adversaryId)?.eraId ?? '',
  }));
  return state.board.map((slot, index) =>
    index === slotIndex
      ? {
          ...slot,
          adversary: [
            ...stackMembers(state.board, index, 'adversary'),
            ...placements,
          ],
        }
      : slot,
  );
}

/**
 * Whether **one** already-enumerated candidate play would make `adversaryId`
 * playable on the following adversary turn.
 *
 * The lookahead models the unblocking mechanism the placement triggers: the
 * immediate face-off resolution ({@link resolveImmediateFaceOffs} with the
 * build-resolved mechanic). A placement alone can never unblock a card — every
 * extra own card only tightens the coexistence and timeline constraints — but
 * the resolution can clear stacks and, at slot 0, shift the row left and empty
 * the last slot. The next board is rebuilt with
 * {@link loopBoardToStateBoard}, so the re-test reads exactly the rules' own
 * per-slot shape rather than a parallel projection.
 *
 * Bounded: it walks the candidates in the enumeration's deterministic order and
 * returns on the **first** unblocking play; candidates that resolve nothing (an
 * uncontested placement has no immediate contest) are skipped without a
 * re-test.
 */
function lookaheadMakesCardPlayable(
  state: RisingState,
  adversaryId: string,
  options: AdversaryTurnOptions,
  candidates: readonly RankedPlacement[],
): boolean {
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const mechanic = getProgressionMechanic();
  for (const candidate of candidates) {
    const slotIndex = candidate.evaluation.slotIndex;
    const placedState: RisingState = {
      ...state,
      board: boardAfterAdversaryPlay(
        state,
        slotIndex,
        candidate.evaluation.adversaryIds,
        deck,
      ),
    };
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(placedState, roster, deck),
      { side: 'adversary', slotIndex },
      { mechanic },
    );
    if (resolution.steps.length === 0) {
      continue;
    }
    const lookaheadState: RisingState = {
      ...placedState,
      board: loopBoardToStateBoard(resolution.board, placedState.board),
    };
    if (hasGateLegalPlayForCard(lookaheadState, adversaryId, options)) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a hand card is **unplayable**: it has no gate-legal play in `state`
 * **and** no single gate-legal own placement in that state would make it
 * playable on the next adversary turn.
 *
 * Both halves read the shared placement gate
 * ({@link hasGateLegalPlayForCard} → `evaluatePlacementGate`); the lookahead
 * applies one already-enumerated candidate play, resolves its immediate
 * contest with the rules' own `resolveImmediateFaceOffs`, rebuilds the board
 * with `loopBoardToStateBoard` and re-tests the card. Because that resolution
 * can clear a stack and — at slot 0 — shift the row left and empty the last
 * slot, a card can be unplayable now yet become playable after a legal own
 * placement; such a card is **not** unplayable.
 *
 * Limits: exactly one step is modelled (never a chain), and a card outside the
 * supplied deck keeps the legacy "treated as placeable" treatment, so it is
 * never classified unplayable. A card that is not in the hand is not a hand
 * card and returns `false`. Pure and deterministic: the same state always
 * yields the same answer, with no RNG, clock or I/O, and neither the state nor
 * `options` is mutated.
 *
 * @param state       The state to read (never mutated).
 * @param adversaryId The hand card to classify.
 * @param options     Turn options (deck, roster and the ranking weights).
 */
export function isAdversaryCardUnplayable(
  state: RisingState,
  adversaryId: string,
  options: AdversaryTurnOptions = {},
): boolean {
  if (!state.adversaryHand.includes(adversaryId)) {
    return false;
  }
  if (hasGateLegalPlayForCard(state, adversaryId, options)) {
    return false;
  }
  return !lookaheadMakesCardPlayable(
    state,
    adversaryId,
    options,
    playCandidates(state, options),
  );
}

/**
 * The hand-level form of {@link isAdversaryCardUnplayable}: every unplayable
 * card in `state.adversaryHand`, in **hand order** (the deterministic order the
 * discard chooser consumes).
 *
 * Bounded: the candidate space is enumerated lazily, and only once a card in
 * the supplied state has been found unplayable — a state whose hand is fully
 * playable performs no lookahead at all. Each candidate play is examined once
 * per card and the lookahead short-circuits on the first unblocking play.
 *
 * Pure and deterministic, with the same criterion, one-step lookahead,
 * unknown-deck exemption and limits as {@link isAdversaryCardUnplayable}.
 */
export function classifyUnplayableAdversaryCards(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): readonly string[] {
  let candidates: readonly RankedPlacement[] | null = null;
  const unplayable: string[] = [];
  for (const adversaryId of state.adversaryHand) {
    if (isAdversaryCardOnBoard(state, adversaryId)) {
      continue;
    }
    if (hasGateLegalPlayForCard(state, adversaryId, options)) {
      continue;
    }
    candidates ??= playCandidates(state, options);
    if (!lookaheadMakesCardPlayable(state, adversaryId, options, candidates)) {
      unplayable.push(adversaryId);
    }
  }
  return unplayable;
}

/** The outcome of the adversary drawing a card (F8 AC1). */
export interface AdversaryDrawResult {
  /** The next state (the original state when the draw was rejected). */
  readonly state: RisingState;
  /** Whether the draw was accepted. */
  readonly result: LegalityResult;
  /** The adversary id drawn into hand, or `null` when rejected. */
  readonly drawn: string | null;
}

/**
 * Draw the front card of the adversary's own seeded deck into its hand.
 *
 * Pure and free (no Memory/Insight economy — the confirmed loop draws for
 * nothing): a draw is legal while the deck holds a card and the hand is
 * below {@link HAND_CAP}. A rejected draw returns the original state with a
 * structured {@link LegalityResult}.
 */
export function adversaryDraw(state: RisingState): AdversaryDrawResult {
  const legality = canDraw(state.adversaryHand, state.adversaryDeck);
  if (!legality.legal) {
    return { state, result: legality, drawn: null };
  }
  const { hand, deck, drawn } = drawCard(state.adversaryHand, state.adversaryDeck);
  if (drawn === null) {
    return { state, result: legality, drawn: null };
  }
  return {
    state: {
      ...state,
      phase: 'draw',
      adversaryHand: hand,
      adversaryDeck: deck,
    },
    result: legality,
    drawn,
  };
}

/** A deterministic adversary placement choice: which cards, which slot. */
export interface AdversaryChoice {
  /**
   * The representative adversary id of the play — its **latest-dying card**
   * (for a one-card play, that card). The resulting stack's timeline year is
   * the latest death year over the existing members and this play, so the
   * representative's single-card gate verdict matches the play's.
   */
  readonly adversaryId: string;
  /** The board slot to play (a winning slot when one exists, otherwise the
   * least-bad slot). */
  readonly slotIndex: number;
  /**
   * Every card of the play, in stack order (bottom → top,
   * {@link orderAdversaryPlay}); present only for a multi-card play — a
   * one-card play returns exactly `{adversaryId, slotIndex}`.
   */
  readonly adversaryIds?: readonly string[];
}

/**
 * The per-decision cost one searched fallback placement spent
 * (RISE-0MWO54MO6002FTJP AC4). Surfaced from
 * {@link ./TheRisingAdversarySearch.searchAdversaryAction} so the headless
 * harness can fold the node/visit budget into the committed payload's
 * `searchCost` block instead of timing the policy a second time. It is carried
 * on the play/round result, never on {@link AdversaryChoice}, so the chooser's
 * public return stays the existing `{adversaryId, slotIndex}` shape.
 */
export interface AdversarySearchCost {
  /** How many visits the search consumed before deciding (the node count). */
  readonly visits: number;
  /** The deepest adversary ply actually walked. */
  readonly depthReached: number;
}

/**
 * The result of {@link evaluateSlotRetakeExpectation} — an inspectable record
 * of *why* a freed slot is (or is not) worth retiring for.
 *
 * Shaped like {@link DeckBandExpectation} so a caller reads the same fields:
 * the slot, the admissible window the empty-slot ordering rule imposes (its
 * years and the bands they fall in), the deck composition that matters and the
 * resulting probability-like estimate.
 */
export interface SlotRetakeExpectation {
  /** The freed slot the estimate was computed for. */
  readonly slotIndex: number;
  /**
   * The earliest death year the freed slot’s left neighbours admit, or `null`
   * when nothing sits to the left (the window has no lower bound).
   */
  readonly windowStartYear: number | null;
  /**
   * The latest death year the freed slot’s right neighbours admit, or `null`
   * when nothing sits to the right (the window has no upper bound).
   */
  readonly windowEndYear: number | null;
  /** The timeline band of {@link windowStartYear} ({@link timelineBandIndex}), or `null`. */
  readonly windowStartBand: number | null;
  /** The timeline band of {@link windowEndYear} ({@link timelineBandIndex}), or `null`. */
  readonly windowEndBand: number | null;
  /** The freed slot’s own timeline band ({@link slotTimelineBand}). */
  readonly slotBandIndex: number;
  /** Remaining-deck cards the shared ordering gate admits into the freed slot. */
  readonly fittingDeckCards: number;
  /** Cards left in the adversary deck (the estimate’s `N`). */
  readonly remainingDeck: number;
  /** Draws the estimate looked ahead over (`min(RETAKE_HORIZON_DRAWS, N)`). */
  readonly drawsConsidered: number;
  /** Whether the hand already holds a card placeable into the slot as it stands. */
  readonly heldFitting: boolean;
  /** `[0, 1]` — the chance a fitting card arrives within the horizon. */
  readonly estimate: number;
}

/**
 * `C(n, k)` as a float — small enough here (a deck of a few dozen cards) that
 * the running-product form is exact for the integers it is given and cannot
 * overflow. `k` outside `[0, n]` is the empty selection, `0`.
 */
function binomialCoefficient(n: number, k: number): number {
  if (k < 0 || k > n) {
    return 0;
  }
  const take = Math.min(k, n - k);
  let result = 1;
  for (let i = 0; i < take; i += 1) {
    result = (result * (n - i)) / (i + 1);
  }
  return result;
}

/**
 * The death-year window an **empty** slot admits, read from the shared
 * empty-slot ordering rule: every card left of the slot must have died no
 * later than the candidate, and every card right of it no earlier, so the
 * admissible window is `[max(left representatives), min(right representatives)]`.
 *
 * The representatives are {@link boardCardAt} (a stack binds by its latest-dying
 * member), exactly the cards {@link findOrderingViolations} compares, so this is
 * the same window the shared gate imposes rather than a second ordering model.
 * A closed window (`start > end`) admits no card at all.
 */
function emptySlotOrderingWindow(
  board: LoopBoard,
  slotIndex: number,
): { startYear: number | null; endYear: number | null } {
  let startYear: number | null = null;
  let endYear: number | null = null;
  for (const side of ['player', 'adversary'] as const) {
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (slot === slotIndex) {
        continue;
      }
      const representative = boardCardAt(board, side, slot);
      if (!representative) {
        continue;
      }
      if (slot < slotIndex) {
        startYear =
          startYear === null
            ? representative.deathYear
            : Math.max(startYear, representative.deathYear);
      } else {
        endYear =
          endYear === null
            ? representative.deathYear
            : Math.min(endYear, representative.deathYear);
      }
    }
  }
  return { startYear, endYear };
}

/**
 * The deterministic estimate that a **freed slot** can be retaken within a
 * bounded horizon — the advantage test the retire rung is gated on
 * (RISE-0MX0IGODG009WP74, parent AC2; reused by RISE-0MX0NW2GL000PRW1).
 *
 * The producer’s report was the adversary retiring slot 3, never refilling it,
 * then retiring slot 4 — dismantling its own wall one stuck turn at a time. A
 * retire is worth it only if the freed slot is likely to be refilled, so this
 * helper answers “would a card I can still play fit there?”:
 *
 * - **Window.** Simulate the retire (the whole own stack at `slotIndex`
 *   removed), then read the empty-slot admissible death-year window the
 *   neighbours impose through the shared ordering gate
 *   ({@link emptySlotOrderingWindow} / {@link canPlaceInOrder} — never a second
 *   ordering rule). A permanently closed window admits no card and reports `0`.
 * - **Composition.** Count the remaining deck’s cards the same gate admits into
 *   the freed slot. `state.adversaryDeck` is read as a **multiset** only — its
 *   order is never inspected (permutation invariance) and `Math.random()` is
 *   never called; the dates are the shared band model’s ({@link deathYear} /
 *   {@link timelineBandIndex}, exactly as {@link evaluateDeckExpectation} reads
 *   them).
 * - **Horizon.** “At least one fitting card among the next `RETAKE_HORIZON_DRAWS`
 *   draws” is `1 − C(N−K, h) / C(N, h)` with `h = min(horizon, N)`; an empty
 *   deck reports `0`.
 * - **Held card.** A hand card placeable into the slot **as it stands** (an
 *   own-stack extension while the slot still holds the stack) makes the refill
 *   certain — report `1` with no luck from the deck. This is what separates the
 *   legitimate first retire (a hand card fits now) from the self-defeating one
 *   (the only card that fits is the dead card the retire itself unblocks).
 *
 * Pure, deterministic and total: neither `state` nor `options` is mutated, and
 * the same state always reports the same record.
 *
 * @param state     The pre-retire state to read (never mutated).
 * @param slotIndex The slot whose **freed** refill prospects are estimated.
 * @param options   Turn options (the deck the death years are resolved from).
 */
export function evaluateSlotRetakeExpectation(
  state: RisingState,
  slotIndex: number,
  options: AdversaryTurnOptions = {},
): SlotRetakeExpectation {
  const deck = options.deck ?? ADVERSARIES;
  const roster = options.roster ?? ROSTER;
  const slotBand = slotTimelineBand(RISING_START_YEAR, slotIndex);

  // The freed-slot board: the retire transition empties the whole own stack, so
  // ordering alone then decides whether a drawn card fits — the window the
  // shared empty-slot rule imposes on that board.
  const board = state.board.map((slot, index) =>
    index === slotIndex ? { ...slot, adversary: [] } : slot,
  );
  const loopBoard = stateBoardToLoopBoard({ ...state, board }, roster, deck);
  const { startYear, endYear } = emptySlotOrderingWindow(loopBoard, slotIndex);

  // A hand card that is already gate-legal in the slot **as it stands** (an
  // own-stack extension while it is held) makes the refill certain: the hand
  // can retake the slot without waiting for a draw.
  const heldFitting = state.adversaryHand.some((adversaryId) =>
    isPlayGateLegal(state, slotIndex, [adversaryId], options),
  );

  // Deck composition: count the remaining cards the shared ordering gate admits
  // into the freed slot. Multiset only — the deck's order is never read.
  const fittingDeckCards = state.adversaryDeck.filter((adversaryId) => {
    const card = deck.find((candidate) => candidate.id === adversaryId);
    if (!card) {
      return false; // unknown to the deck: no resolvable date, so unbandable
    }
    return canPlaceInOrder(loopBoard, slotIndex, deathYear(card));
  }).length;

  const remainingDeck = state.adversaryDeck.length;
  const drawsConsidered = Math.min(RETAKE_HORIZON_DRAWS, remainingDeck);
  const estimate = heldFitting
    ? 1
    : remainingDeck === 0 || fittingDeckCards === 0
      ? 0
      : 1
        - binomialCoefficient(remainingDeck - fittingDeckCards, drawsConsidered)
          / binomialCoefficient(remainingDeck, drawsConsidered);

  return {
    slotIndex,
    windowStartYear: startYear,
    windowEndYear: endYear,
    windowStartBand:
      startYear === null ? null : timelineBandIndex(RISING_START_YEAR, startYear),
    windowEndBand:
      endYear === null ? null : timelineBandIndex(RISING_START_YEAR, endYear),
    slotBandIndex: slotBand.index,
    fittingDeckCards,
    remainingDeck,
    drawsConsidered,
    heldFitting,
    estimate,
  };
}

/**
 * The deterministic retire chooser (RISE-0MWKLL48T000UUOO, PD4; AC1/AC2).
 *
 * Answers “which of the adversary's own timeline stacks, when retired, makes a
 * hand card legally placeable?” — the unblocking rule the retire rung of
 * {@link adversaryDecision} is built on. Returns `null` when the current board
 * already has a legal ordered placement for some hand card (the placement rung
 * owns the turn then), when the hand is empty, or when no own uncontested stack
 * would unblock one.
 *
 * The walk is over the adversary's **own uncontested** stacks in **ascending
 * slot order**, and the shared legality seam
 * ({@link ./TheRisingState}'s `retireRejection`) is the eligibility gate: a
 * contested slot and a slot holding only the player's stack are refused there,
 * so this chooser can never target them (AC2). Each candidate slot is simulated
 * with that whole stack removed — the retire transition moves the **whole**
 * stack (producer answer Q1 = A) — and the board is re-tested with
 * {@link hasLegalOrderedAdversaryPlacement}. The first slot that unblocks a
 * play wins, which is the documented, deterministic tie-break (lowest slot
 * index); repeated evaluation of the same state always returns the same slot.
 *
 * Pure and total: neither `state` nor `options` is mutated, and there is no
 * RNG, clock or I/O.
 *
 * **The advantage gate (RISE-0MX0IGODG009WP74, AC3).** Unblocking a hand card
 * is necessary but not sufficient. Before a candidate is returned, the freed
 * slot’s deterministic refill estimate
 * ({@link evaluateSlotRetakeExpectation}) must clear
 * {@link RETAKE_ADVANTAGE_THRESHOLD}: a slot the deck is unlikely to refill is
 * kept rather than dismantled. When no candidate clears the bar this returns
 * `null` and {@link adversaryDecision} falls through to the existing discard
 * rung, so the refuse can never strand the AI in an illegal action. The
 * estimate is computed only for the candidate the chooser would return, never
 * for a slot it will not use.
 */
export function adversaryChooseRetire(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): { readonly slotIndex: number } | null {
  // The headless harness pins the rung off until its parity slice lands
  // (PD7, RISE-0MWKLL5IN007W3M1), so the committed evidence stays reproducible.
  if (options.retire === false) {
    return null;
  }
  // The rung is reachable exactly when **no** hand card has a legal ordered
  // placement (PD4). While one exists the placement rung owns the turn, so the
  // retire must never fire — this guard is what keeps the new rung from
  // displacing a winning, denial, sacrifice or fallback place.
  if (hasLegalOrderedAdversaryPlacement(state, options)) {
    return null;
  }
  for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
    // The one eligibility seam (shared with the transition and the player
    // gesture): refuse the player's stack, an empty slot and a contested slot.
    // Only the adversary's own uncontested stack survives this predicate.
    if (retireRejection(state.board, slotIndex, 'adversary') !== null) {
      continue;
    }
    // Simulate retiring the **whole** stack (Q1 = A): the slot's own side
    // empties, and the hand is re-tested against the resulting board.
    const board = state.board.map((slot, index) =>
      index === slotIndex ? { ...slot, adversary: [] } : slot,
    );
    if (hasLegalOrderedAdversaryPlacement({ ...state, board }, options)) {
      // The advantage test (RISE-0MX0IGODG009WP74, AC3): unblocking a hand
      // card is necessary but not sufficient. A retire is only worth the wall
      // card it gives up when the freed slot is likely to be retaken within the
      // bounded horizon, so refuse it when the deterministic refill estimate
      // cannot clear the documented bar. The estimate is computed only for this
      // candidate — the chooser never pays for a slot it will not return.
      if (
        evaluateSlotRetakeExpectation(state, slotIndex, options).estimate
        >= weightOption(options.retireAdvantageThreshold, RETAKE_ADVANTAGE_THRESHOLD)
      ) {
        return { slotIndex };
      }
    }
  }
  return null;
}

/**
 * The outcome of the adversary retiring one of its own uncontested timeline
 * stacks (RISE-0MWKLL48T000UUOO).
 */
export interface AdversaryRetireResult {
  /** The next state (the original state when the retire was rejected). */
  readonly state: RisingState;
  /** Whether the retire was accepted. */
  readonly result: LegalityResult;
  /** The slot the retired stack left, or `null` when the retire was rejected. */
  readonly slotIndex: number | null;
  /**
   * The retired card ids, in stack order (bottom → top) — the **whole** stack,
   * or empty when the retire was rejected. Read from the pre-retire board, so
   * it names exactly what moved to `adversaryDiscard`.
   */
  readonly retired: readonly string[];
}

/**
 * Retire the adversary's deterministic unblocking own stack to its face-up
 * discard pile ({@link adversaryChooseRetire}).
 *
 * Mirrors {@link adversaryDiscardCard}: the retire consumes the turn (the state
 * enters the `discard` phase until `end-turn` settles it) and one transition
 * moves the whole stack, so an illegal retire leaves the state untouched with
 * the rules reason (atomic rejection, AC3). Pure: a rejected retire (no
 * unblocking stack, wrong phase) returns the original state with a structured
 * {@link LegalityResult}.
 */
export function adversaryRetireCard(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRetireResult {
  const choice = adversaryChooseRetire(state, options);
  if (choice === null) {
    return {
      state,
      result: illegalAction(
        'The adversary has no uncontested timeline stack whose retirement unblocks a play.',
      ),
      slotIndex: null,
      retired: [],
    };
  }
  const { slotIndex } = choice;
  // Capture the stack before the transition empties it, so the result names
  // exactly the cards that moved (the whole stack, bottom → top).
  const retired = stackMembers(state.board, slotIndex, 'adversary').map(
    (member) => member.adversaryId,
  );
  const retiredResult = transition(state, { type: 'adversary-retire', slotIndex });
  if (!retiredResult.result.legal) {
    return { state, result: retiredResult.result, slotIndex: null, retired: [] };
  }
  return {
    state: retiredResult.state,
    result: legalAction(),
    slotIndex,
    retired,
  };
}

/**
 * The deterministic adversary discard choice (RISE-0MVLJDY46000S9I7 AC5,
 * unplayable preference RISE-0MVWIE46B005C8ME AC2).
 *
 * Gives up an **unplayable** hand card — one the shared classifier
 * ({@link isAdversaryCardUnplayable} / {@link classifyUnplayableAdversaryCards})
 * reports as having no gate-legal play now and none after a single legal own
 * placement — whenever the hand holds one, so the hand sheds the dead weight it
 * can never field rather than merely its weakest card. The lookahead is exactly
 * **one step deep** (a chain is never explored), so a card that would need two
 * placements is still given up first. The superseded
 * lowest-strength-only rule becomes the deterministic **tie-break**: among
 * equally unplayable (or equally playable) cards the **lowest strength** wins,
 * and equal strengths fall back to **hand order** (the earliest card wins).
 *
 * A card outside the supplied deck scores strength `0` (matching the legacy
 * placement escape's unknown-card treatment) and is never classified
 * unplayable, so an unknown-card hand keeps the original
 * lowest-strength/hand-order behaviour. Returns `null` when the hand is empty.
 *
 * Pure and deterministic: the same state always yields the same card, and
 * neither `state` nor `options` is mutated.
 */
export function adversaryChooseDiscard(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): string | null {
  const deck = options.deck ?? ADVERSARIES;
  // The shared classifier's hand-level form: hand order, bounded lookahead,
  // and the legacy unknown-deck exemption (such a card is never unplayable).
  const unplayable = new Set(classifyUnplayableAdversaryCards(state, options));
  // One pass over a ranked key — unplayable first, then lowest strength, then
  // hand order (the strict comparisons keep the earliest card on a tie).
  let best: string | null = null;
  let bestIsUnplayable = false;
  let bestStrength = Number.POSITIVE_INFINITY;
  for (const adversaryId of state.adversaryHand) {
    const isUnplayable = unplayable.has(adversaryId);
    const strength = deck.find((adversary) => adversary.id === adversaryId)?.strength ?? 0;
    const better =
      best === null ||
      (isUnplayable && !bestIsUnplayable) ||
      (isUnplayable === bestIsUnplayable && strength < bestStrength);
    if (better) {
      best = adversaryId;
      bestIsUnplayable = isUnplayable;
      bestStrength = strength;
    }
  }
  return best;
}

/**
 * The deterministic placement policy (RISE-0MVBEJ3S8006YFHK AC1/AC2/AC4,
 * refined by RISE-0MVEWCLVV006WN8L, now play-aware for the card-stacking epic
 * RISE-0MVOHRK1Z008MEN2).
 *
 * The candidate space is **every gate-legal play** from the hand — one card,
 * or several laid together into one slot (stacking on the adversary's own
 * stack or opening a new one) — from the single source of truth
 * {@link ./TheRisingPlays.enumerateHandPlays} (≤ 31 per slot, ≤ 155 per
 * action at the five-card hand cap). Each play is scored with the resolver's
 * arithmetic (summed strength + support bonus via
 * the shared helpers) and gated by the shared placement gate, so the policy
 * can never propose a play the `adversary-play` transition would reject.
 *
 * The win-first rule is unchanged: whenever a legal play would win its
 * face-off, the adversary plays the **winning play** — and only when no play
 * can win does it fall back to the no-win ladder. On the `instantFaceOff`
 * path a **strategic sacrifice** ({@link adversaryChooseSacrifice},
 * RISE-0MVPXOELJ0039KAL, parent AC7) is consulted between the winning set and
 * the fallback ladder: a losing placement whose net exceeds the documented
 * threshold is played deliberately, so it outranks an uncontested slot. Under
 * the shipped mechanics the sacrifice choice is always `null`. The ladder's
 * rungs are explicit and consulted in order, a rung being exhausted before
 * the next is considered (RISE-0MVLKAMKJ0014Y8R AC2):
 *
 * 1. a gate-legal **coexisting winning** play (a fight it can win);
 * 2. *(`instantFaceOff` only)* a **deliberate sacrifice** worth more than it
 *    costs;
 * 3. a gate-legal play into an **uncontested** slot (nothing to lose there);
 * 4. a gate-legal **coexisting tied** play (the cards trade for no VP, so it is
 *    worse than keeping the card in an empty slot but better than a loss —
 *    decision D4, RISE-0MVRMIF0T008A72W); under the attrition flag a winning
 *    placement that would **wipe** the own stack joins this rung, because a
 *    wipe is a tie-equivalent mutual destruction (parent AC7, delivered by
 *    RISE-0MVXY8KRE0021XKE) — so it never outranks rung 3 and always ranks
 *    below a survivable win;
 * 5. a gate-legal **coexisting losing** play (a possible fight it would lose —
 *    the last legal rung).
 *
 * Under attrition the winning rung (1) excludes a would-be wipe, and every won
 * play additionally pays `ATTRITION_LOSS_WEIGHT × lostStrength` in its timeline
 * score ({@link scoreTimelinePlay}).
 *
 * A non-coexisting contested slot is never a rung: such a contest is
 * historically impossible, so the policy does not rank it at all. Inside each
 * rung the candidates are ranked by the weighted timeline score
 * {@link scoreTimelinePlay} first, then the existing face-off margin (winning
 * rung) or strength (fallback rungs), then the lowest slot index, then the
 * **smallest member set** (no-op stacks never outrank a smaller play that
 * achieves the same outcome), then the earliest representative death year,
 * then hand order — fully deterministic for a given state (and therefore for
 * a given seed).
 *
 * **Batch-play eligibility (RISE-0MVUWCAMF006KGWH).** A multi-card play is a
 * candidate in a slot the player does not occupy, and in a player-held slot only
 * under the **deep-stack contest trigger** — a stack of at least
 * {@link DEEP_STACK_THRESHOLD} cards whose combined play wins the face-off
 * ({@link mayPlayBatchInto}, RISE-0MW18TL9N000NHS2): the AI still brings one
 * champion per duel wherever one champion suffices, and contests a deep stack
 * only with a combination that actually wins it. Single-card contests are
 * unaffected and the rules still allow anyone to stack (the player-side
 * capability is untouched); this
 * is an eligibility bound on the policy, and the documented default is the one
 * that restores the balance envelope the unbounded stacking broke — the helper
 * documents the measurements behind it.
 *
 * **No-op suppression (parent AC4).** The policy stacks only when stacking
 * changes the outcome: a multi-card play is dropped whenever a **proper
 * subset** of it is a legal play with the same outcome tier and an equal or
 * better blocking objective (block, slot-0 contest, timeline coverage). So a
 * batch that adds cards to an already-winning, already-uncontested or
 * already-losing slot is never preferred over the smaller play; a batch that
 * flips a losing/tie slot into a win — or earns a strictly better block — is
 * kept. A one-card play is always minimal.
 *
 * Returns `null` when no hand card has a gate-legal play (the caller's
 * discard escape handles that case — the policy never returns a slot the
 * `adversary-play` transition would reject).
 */
export function adversaryChoosePlacement(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryChoice | null {
  return choosePlacement(state, options).choice;
}

/** The chooser's placement plus any search cost it spent (internal, AC4). */
interface ChoosePlacementResult {
  readonly choice: AdversaryChoice | null;
  readonly searchCost: AdversarySearchCost | null;
}

/**
 * The placement chooser's full ladder, returning both the choice and the search
 * cost (when the reply-aware fallback rung fired) so {@link beginAdversaryTurn}
 * can carry the cost to the harness without changing the public
 * {@link adversaryChoosePlacement} return shape.
 */
function choosePlacement(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): ChoosePlacementResult {
  // The chooser's candidate set: gate-legal plays with no-op stacks suppressed
  // ({@link keptCandidates}). `adversaryDecision`'s advantage comparison reads
  // the same view, so the two can never disagree.
  const candidates = keptCandidates(state, options);

  // AC2: a play wins somewhere — rank the winning set by the timeline
  // score first, then the resolved margin. Under attrition a would-be wipe is
  // tie-equivalent, not a win (parent AC7), so it never enters this rung.
  const bestWin = bestOf(
    candidates.filter((candidate) => candidate.evaluation.winning && !isAttritionWipedWin(candidate)),
    'winning',
  );
  if (bestWin !== null) {
    return { choice: choiceOf(bestWin), searchCost: null };
  }

  // The final-chance wall-breaking tie rung (RISE-0MX1TBYQ4005NWI3 AC7): a tie
  // into a wall slot is a mutual destruction that empties the slot, so it
  // breaks the wall exactly as a win does. It sits immediately below the
  // winning rung and above denial/sacrifice/fallback, so a wall-breaking tie is
  // never passed over on the final turn.
  const finalChanceTie = finalChanceWallBreakingTiePlay(state, options, candidates);
  if (finalChanceTie !== null) {
    return { choice: choiceOf(finalChanceTie), searchCost: null };
  }

  // The denial rung (producer Q2 = A, RISE-0MW3GUQKX004W74K): sits between the
  // winning rung and the deliberate-sacrifice rung. A play whose
  // `scoreDenialAttack` is admissible — `net > threshold` **and** a follow-up
  // plan — buys a strong slot's removal even when it does not win it, so the
  // producer's "attack to weaken the enemy, with a plan to follow up" has an
  // admission path. It reads the same candidate set (and therefore the extended
  // `mayPlayBatchInto`, which admits the multi-card non-winning form), ranked by
  // the stated net then the shared tie-breaks, so the choice is deterministic.
  // The winning rung returned above, so no candidate pays the denial price
  // twice.
  const bestDenial = bestDenialPlay(state, options, candidates);
  if (bestDenial !== null) {
    return { choice: choiceOf(bestDenial), searchCost: null };
  }

  // The deliberate-sacrifice rung (`instantFaceOff` only,
  // RISE-0MVPXOELJ0039KAL, parent AC7): a losing placement worth more than it
  // costs is played before the no-win fallback, so a valued removal is never
  // passed over for an uncontested slot. `null` under the shipped mechanics,
  // leaving their fallback ladder byte-identical. The sacrifice rung keeps the
  // single-card form (stacking a losing slot never improves a removal).
  const sacrifice = adversaryChooseSacrifice(state, options);
  if (sacrifice !== null) {
    return {
      choice: { adversaryId: sacrifice.adversaryId, slotIndex: sacrifice.slotIndex },
      searchCost: null,
    };
  }

  // The reply-aware search replaces the no-win fallback ladder
  // (RISE-0MWO54MAC008SIJ7): the winning, final-chance, denial and sacrifice
  // rungs above short-circuit first, so their existing semantics survive; the
  // fallback placement is then chosen by the bounded search, which prices the
  // player's best reply before the play is committed. The search reuses the
  // shared placement gate, so a play the transition would reject is never
  // offered. `searched: false` (the before-baseline reproduction switch)
  // keeps the retired one-ply fallback instead.
  if (options.searched !== false) {
    const searched = searchAdversaryAction(state, options);
    if (searched !== null) {
      return {
        choice: choiceOfSearchAction(searched.action, options.deck ?? ADVERSARIES),
        searchCost: { visits: searched.visitsSpent, depthReached: searched.depthReached },
      };
    }
  }

  // The single-card search found no play (the only gate-legal plays are
  // multi-card stacks); fall back to the chooser's own multi-card-capable
  // ranking so the decision and the chooser can never disagree about a
  // reachable placement.
  const bestFallback = bestFallbackPlay(candidates);
  if (bestFallback !== null) {
    return { choice: choiceOf(bestFallback), searchCost: null };
  }

  // Legacy escape: hand cards **outside the deck** cannot be scored (their date
  // fit and coexistence are unknown, so the gate treats them as unconstrained).
  // Keep the strongest-into-lowest-slot selection for those only — a known
  // card was already scored by the candidate pass above, and if every known
  // play was rejected (non-coexisting / illegal) the escape must not resurrect
  // one. Candidates still pass the shared gate — never an illegal slot
  // (RISE-0MVLJDVY600636W9 AC2) and never a non-coexisting contested slot
  // (RISE-0MVLFQGU7002K8KY).
  return { choice: legacyPlacementChoice(state, options), searchCost: null };
}

/**
 * The deterministic legacy placement for a hand card **outside the supplied
 * deck**, or `null` when none exists: the first gate-legal (lowest slot, then
 * hand-order) unknown-card placement. Unknown cards cannot be scored (no
 * resolvable dates), so they are handled last and pass only the shared gate.
 */
function legacyPlacementChoice(
  state: RisingState,
  options: AdversaryTurnOptions,
): AdversaryChoice | null {
  const deck = options.deck ?? ADVERSARIES;
  for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
    for (const adversaryId of state.adversaryHand) {
      if (isMomentId(adversaryId)) {
        continue; // a moment is never a placement candidate (RISE-0MWJHR4IQ000MHPU)
      }
      if (deck.some((candidate) => candidate.id === adversaryId)) {
        continue; // a known card was already scored by the candidate pass
      }
      if (isAdversaryCardOnBoard(state, adversaryId)) {
        continue;
      }
      if (!isPlayGateLegal(state, slotIndex, [adversaryId], options)) {
        continue;
      }
      return { adversaryId, slotIndex };
    }
  }
  return null;
}

/** A play ranked by the timeline score plus its documented tie-breaks. */
interface RankedPlacement {
  readonly evaluation: AdversaryPlayEvaluation;
  readonly timeline: TimelinePlacementScore;
  /** The play's summed base strength (`Σ member strengths`). */
  readonly strength: number;
  /** The resulting stack's representative death year. */
  readonly deathYear: number;
  /** The earliest hand position of any card of the play. */
  readonly handIndex: number;
  /** The play's hand positions, ascending. */
  readonly handIndexes: readonly number[];
  /** How many cards the play carries. */
  readonly memberCount: number;
}

/**
 * Every gate-legal, coexisting play the policy may rank, scored through the
 * resolver's arithmetic (each candidate is fully evaluated, then ranked).
 */
function playCandidates(
  state: RisingState,
  options: AdversaryTurnOptions,
): RankedPlacement[] {
  const deck = options.deck ?? ADVERSARIES;
  // A moment in hand is never a placement candidate (it is not a figure and
  // cannot open a slot), so the scored candidate set excludes it entirely
  // (RISE-0MWJHR4IQ000MHPU).
  const hand = state.adversaryHand.filter((id) => !isMomentId(id));
  const candidates: RankedPlacement[] = [];
  for (const play of enumerateHandPlays(hand)) {
    if (!mayPlayBatchInto(state, play.slotIndex, play.cardIds, options)) {
      continue;
    }
    if (play.cardIds.some((id) => isAdversaryCardOnBoard(state, id))) {
      continue;
    }
    if (!isPlayGateLegal(state, play.slotIndex, play.cardIds, options)) {
      continue;
    }
    const evaluation = evaluateAdversaryPlay(
      state,
      play.slotIndex,
      play.cardIds,
      options,
    );
    if (!evaluation || !evaluation.coexisting) {
      continue;
    }
    const timeline = scoreTimelinePlay(
      state,
      play.slotIndex,
      evaluation.adversaryIds,
      options,
    );
    if (timeline === null) {
      continue;
    }
    candidates.push({
      evaluation,
      timeline,
      strength: play.cardIds.reduce(
        (total, id) => total + (deck.find((card) => card.id === id)?.strength ?? 0),
        0,
      ),
      deathYear: evaluation.representativeDeathYear,
      handIndex: Math.min(...play.handIndexes),
      handIndexes: play.handIndexes,
      memberCount: play.cardIds.length,
    });
  }
  return candidates;
}

/**
 * Drop every **no-op stack** from the candidate set (parent AC4, AI parity),
 * leaving only plays that change the outcome or advance the blocking
 * objective:
 *
 * - **Own-stack extensions** are dropped when the adversary's existing stack
 *   already has the same outcome tier and the extra cards cannot improve the
 *   block (the representative year does not rise in a winning slot; an
 *   uncontested or losing slot earns no block at all). So the AI never extends
 *   a stack just for the sake of it — it stacks only to flip a losing/tie slot
 *   into a win or to earn a block.
 * - **Multi-card plays** are dropped when a **proper subset** has the same
 *   outcome tier and the same-or-later representative year — that subset is a
 *   smaller play with an equal-or-better blocking objective, so the batch is a
 *   no-op. One-card plays with no own-stack baseline are always minimal.
 *
 * The comparison is on the outcome tier (winning > uncontested > tie > losing) and
 * the resulting stack's representative death year, which is exactly the input
 * the resolver's block objective reads (`denial` is monotone in it).
 *
 * Under attrition a **wipe** is its own severity: a play that turns a
 * tie-equivalent wipe into a survivable win (or the reverse) changes the cost
 * even though both win on totals, so it is never a no-op.
 */
function suppressNoOps(
  state: RisingState,
  options: AdversaryTurnOptions,
  candidates: readonly RankedPlacement[],
): RankedPlacement[] {
  const attritionOn = true;
  // The slot's existing stack (no new cards) is the baseline an extension must
  // improve on; `null` for a slot with no adversary stack (an ordinary play).
  const baselines = new Map<number, AdversaryPlayEvaluation>();
  for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
    const baseline = evaluateExistingSlot(state, slot, options);
    if (baseline) {
      baselines.set(slot, baseline);
    }
  }
  // The baseline wipe state reads the board **as it stands** — the same
  // projection `stateBoardToLoopBoard` gives the resolver.
  const baselineBoard = attritionOn
    ? stateBoardToLoopBoard(state, options.roster ?? ROSTER, options.deck ?? ADVERSARIES)
    : null;
  const baselineWipes = new Map<number, boolean>();
  if (baselineBoard) {
    for (const [slot, baseline] of baselines) {
      baselineWipes.set(
        slot,
        baseline.winning && attritionOutcomeFor(baselineBoard, slot).wiped,
      );
    }
  }
  return candidates.filter((candidate) => {
    const slotIndex = candidate.evaluation.slotIndex;
    const baseline = baselines.get(slotIndex);
    if (
      baseline &&
      isNoOpAgainst(
        candidate.evaluation,
        baseline,
        candidate.timeline.attritionWipe,
        baselineWipes.get(slotIndex) ?? false,
      )
    ) {
      return false;
    }
    if (candidate.memberCount === 1) {
      return true;
    }
    return !candidates.some(
      (other) =>
        other !== candidate &&
        other.evaluation.slotIndex === slotIndex &&
        other.memberCount < candidate.memberCount &&
        other.handIndexes.every((handIndex) => candidate.handIndexes.includes(handIndex)) &&
        isNoOpAgainst(
          candidate.evaluation,
          other.evaluation,
          candidate.timeline.attritionWipe,
          other.timeline.attritionWipe,
        ),
    );
  });
}

/**
 * Whether `play` changes nothing relative to `baseline`: the same outcome tier
 * and (in a winning slot) no later representative year, so the block objective
 * cannot improve. A wipe and a survivable win are different outcomes even
 * though both win on totals, so a severity change is never a no-op.
 */
function isNoOpAgainst(
  play: AdversaryPlayEvaluation,
  baseline: AdversaryPlayEvaluation,
  playWipe = false,
  baselineWipe = false,
): boolean {
  if (playWipe !== baselineWipe) {
    return false;
  }
  const playTier = tierOfEvaluation(play);
  if (playTier !== tierOfEvaluation(baseline)) {
    return false;
  }
  if (playTier === 'winning') {
    return play.representativeDeathYear <= baseline.representativeDeathYear;
  }
  // An uncontested, tied or losing slot earns no block, so no card change can
  // advance the blocking objective.
  return true;
}

/**
 * The outcome tier of an evaluation: winning > uncontested > tie > losing.
 *
 * A tie is its own tier, not a variant of a loss (decision D4,
 * RISE-0MVRMIF0T008A72W), so an extension that flips a lost slot to a tie is a
 * change of outcome and is kept.
 */
function tierOfEvaluation(evaluation: {
  readonly uncontested: boolean;
  readonly winning: boolean;
  readonly tie: boolean;
}): 'winning' | 'uncontested' | 'tie' | 'losing' {
  if (evaluation.uncontested) {
    return 'uncontested';
  }
  if (evaluation.winning) {
    return 'winning';
  }
  return evaluation.tie ? 'tie' : 'losing';
}

/**
 * The chooser's candidate set: every gate-legal play, with **no-op stacks**
 * suppressed.
 *
 * No-op suppression drops plays that change no outcome. When **every** legal
 * play is a no-op (e.g. only extensions of an already-winning own stack are
 * gate-legal), the full set is kept so the turn can still act —
 * `adversaryDecision` reads the same view, so it draws or discards instead when
 * nothing useful exists. Shared by {@link adversaryChoosePlacement} and the
 * discard trigger's advantage comparison, so the decision and the chooser can
 * never disagree about which plays exist.
 */
function keptCandidates(
  state: RisingState,
  options: AdversaryTurnOptions,
): readonly RankedPlacement[] {
  const all = playCandidates(state, options);
  const kept = suppressNoOps(state, options, all);
  return kept.length > 0 ? kept : all;
}

/**
 * Whether a ranked play wins on totals but would be wiped by the won contest's
 * attrition damage.
 *
 * A wipe is a **mutual destruction** in the resolver (both stacks leave, no VP
 * either side — parent decision D2), so the policy treats it as
 * tie-equivalent rather than as a win: it must never outrank a safe
 * non-contest placement, and it ranks below every crippling-but-surviving win
 * (parent AC7, RISE-0MVXY8KRE0021XKE). Always `false` while the attrition flag
 * is off, so the shipped ladder is byte-identical.
 */
function isAttritionWipedWin(candidate: RankedPlacement): boolean {
  return candidate.evaluation.winning && candidate.timeline.attritionWipe;
}

/**
 * The best play of the chooser's **no-win fallback ladder**, in rung order: an
 * **uncontested** slot (nothing to lose there) outranks a **coexisting tied**
 * slot (the cards trade for no VP — decision D4, RISE-0MVRMIF0T008A72W), and a
 * tied slot outranks a **coexisting losing** slot (which hands the player the
 * slot and its strength: the last legal rung). A rung is exhausted before the
 * next one is consulted, so a higher-scoring losing slot can never outrank an
 * uncontested slot; inside a rung the existing timeline score, strength, slot,
 * member-set and hand tie-breaks decide ({@link isMoreValuable}).
 *
 * Under attrition a would-be wipe joins the **tie** rung (both stacks leave, no
 * VP — parent AC7), so it can never outrank the uncontested rung and still beats
 * a plain loss. Its full-stack attrition penalty keeps it below a real tie
 * within that rung.
 */
function bestFallbackPlay(
  candidates: readonly RankedPlacement[],
): RankedPlacement | null {
  const contested = candidates.filter((candidate) => !candidate.evaluation.uncontested);
  return (
    bestOf(candidates.filter((candidate) => candidate.evaluation.uncontested), 'fallback') ??
    bestOf(
      contested.filter(
        (candidate) => candidate.evaluation.tie || isAttritionWipedWin(candidate),
      ),
      'fallback',
    ) ??
    bestOf(contested.filter((candidate) => candidate.evaluation.losing), 'fallback')
  );
}

/**
 * The best **admissible denial play** in the chooser's candidate set, or `null`
 * when none is priced as admissible.
 *
 * A denial play is one whose {@link scoreDenialAttack} reads `admissible` — the
 * net price exceeds `DENIAL_NET_THRESHOLD` **and** a follow-up plan exists — at
 * **any** player stack depth (producer Q1 = B). This is the ladder's single
 * source of truth for the denial rung: the chooser, the decision and the
 * discard comparison all read it, so they can never disagree about which denial
 * play exists.
 *
 * Ranking is the stated net first (highest wins), then the existing
 * {@link isMoreValuable} fallback tie-breaks, so the order is deterministic for
 * a given state. Runs only after the winning rung is known empty, so a winning
 * play never pays for the denial price twice.
 */
function bestDenialPlay(
  state: RisingState,
  options: AdversaryTurnOptions,
  candidates: readonly RankedPlacement[] = keptCandidates(state, options),
): RankedPlacement | null {
  let best: RankedPlacement | null = null;
  let bestNet = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    const score = scoreDenialAttack(
      state,
      candidate.evaluation.slotIndex,
      candidate.evaluation.adversaryIds,
      options,
    );
    if (score?.admissible !== true) {
      continue;
    }
    if (
      best === null ||
      score.net > bestNet ||
      (score.net === bestNet && isMoreValuable(candidate, best, 'fallback'))
    ) {
      best = candidate;
      bestNet = score.net;
    }
  }
  return best;
}

/**
 * The **best legal play** the policy would take from the position: the winning
 * play when one exists, otherwise the best **admissible denial** play (the
 * denial rung, whose price and follow-up plan make a valued removal worth the
 * cards), otherwise the no-win fallback ladder's best
 * ({@link bestFallbackPlay}). `null` only when no scored candidate exists (the
 * legacy unknown-card escape and the discard branch handle that).
 *
 * This is the chooser's own answer, shared with the discard trigger's advantage
 * comparison ({@link discardBeatsBestPlay}), so "the best legal play" means
 * exactly the play {@link adversaryChoosePlacement} would make.
 */
function bestLegalPlay(
  state: RisingState,
  options: AdversaryTurnOptions,
): RankedPlacement | null {
  const candidates = keptCandidates(state, options);
  return (
    bestOf(
      candidates.filter(
        (candidate) => candidate.evaluation.winning && !isAttritionWipedWin(candidate),
      ),
      'winning',
    ) ??
    bestDenialPlay(state, options, candidates) ??
    bestFallbackPlay(candidates)
  );
}

/** The deterministic choice of one ranked play. */
function choiceOf(candidate: RankedPlacement): AdversaryChoice {
  const ids = candidate.evaluation.adversaryIds;
  const base = {
    adversaryId: candidate.evaluation.adversaryId,
    slotIndex: candidate.evaluation.slotIndex,
  };
  return ids.length > 1 ? { ...base, adversaryIds: ids } : base;
}

/**
 * The deterministic {@link AdversaryChoice} of one searched play
 * (RISE-0MWO54MAC008SIJ7). The search's `cardIds` are already in
 * {@link orderAdversaryPlay} stack order; the representative (`adversaryId`) is
 * the latest-dying member, the same card the ranking's representative reads.
 */
function choiceOfSearchAction(
  action: AdversarySearchAction,
  deck: AdversaryDeck,
): AdversaryChoice {
  let representative = action.cardIds[0] ?? '';
  let representativeDeath = Number.NEGATIVE_INFINITY;
  for (const id of action.cardIds) {
    const card = deck.find((candidate) => candidate.id === id);
    const death = card === undefined ? Number.NEGATIVE_INFINITY : deathYear(card);
    if (death > representativeDeath) {
      representativeDeath = death;
      representative = id;
    }
  }
  return action.cardIds.length > 1
    ? { adversaryId: representative, slotIndex: action.slotIndex, adversaryIds: action.cardIds }
    : { adversaryId: representative, slotIndex: action.slotIndex };
}

/** The best candidate of a set, or `null` when it is empty. */
function bestOf(
  candidates: readonly RankedPlacement[],
  set: 'winning' | 'fallback',
): RankedPlacement | null {
  let best: RankedPlacement | null = null;
  for (const candidate of candidates) {
    if (best === null || isMoreValuable(candidate, best, set)) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Whether `candidate` outranks `current` within one candidate set.
 *
 * Winning set: score, then face-off margin, then lowest slot, then smallest
 * member set, then earliest representative death year, then hand order.
 * Fallback set: score, then strength, then lowest slot, then smallest member
 * set, then earliest representative death year, then hand order.
 */
function isMoreValuable(
  candidate: RankedPlacement,
  current: RankedPlacement,
  set: 'winning' | 'fallback',
): boolean {
  if (candidate.timeline.score !== current.timeline.score) {
    return candidate.timeline.score > current.timeline.score;
  }
  if (set === 'winning') {
    const candidateMargin =
      candidate.evaluation.adversaryTotal - (candidate.evaluation.playerTotal ?? 0);
    const currentMargin =
      current.evaluation.adversaryTotal - (current.evaluation.playerTotal ?? 0);
    if (candidateMargin !== currentMargin) {
      return candidateMargin > currentMargin;
    }
  } else if (candidate.strength !== current.strength) {
    return candidate.strength > current.strength;
  }
  if (candidate.evaluation.slotIndex !== current.evaluation.slotIndex) {
    return candidate.evaluation.slotIndex < current.evaluation.slotIndex;
  }
  if (candidate.memberCount !== current.memberCount) {
    // The smallest member set wins: a no-op stack must never outrank the
    // smaller play that achieves the same outcome (parent AC4).
    return candidate.memberCount < current.memberCount;
  }
  if (candidate.deathYear !== current.deathYear) {
    return candidate.deathYear < current.deathYear;
  }
  return candidate.handIndex < current.handIndex;
}

/** The outcome of the adversary playing its next play. */
export interface AdversaryPlayResult {
  /** The next state (the original state when the play was rejected). */
  readonly state: RisingState;
  /** Whether the play was accepted. */
  readonly result: LegalityResult;
  /** The representative adversary id of the play, or `null` when rejected. */
  readonly adversaryId: string | null;
  /** Every card of the play, in stack order — present only for a multi-card play. */
  readonly adversaryIds?: readonly string[];
  /** The slot the adversary played to, or `null` when rejected. */
  readonly slotIndex: number | null;
  /** Adversary victory points gained by the play itself (always `0` — the own-play rule is retired). */
  readonly adversaryVpGained: number;
  /** The face-off the play triggered, or `null` when no player card sat at the slot. */
  readonly faceOff: FaceOffResolution | null;
  /** Adversary victory points gained from a won face-off. */
  readonly faceOffVpGained: number;
  /**
   * The per-decision search cost, present only when the reply-aware search chose
   * the play (the no-win fallback, RISE-0MWO54MO6002FTJP AC4). Absent for every
   * short-circuit rung and the legacy escape.
   */
  readonly searchCost?: AdversarySearchCost;
}

/**
 * Begin an adversary turn: play the chosen **play** (one card, or several laid
 * together into one slot) to a board slot.
 *
 * Commits {@link adversaryChoosePlacement}'s choice to the slot via the
 * shared-board `adversary-play` transition, in the deterministic stack order
 * ({@link orderAdversaryPlay}). **No face-off resolves here** — the confirmed
 * loop awards conflicts only at the end of the board
 * ({@link ./TheRisingRules.resolveBoardFaceOffs}), so `faceOff` is always
 * `null` and a placement never scores on its own. The turn leaves the state in
 * the shared-board phase, closed by the caller once the board resolves.
 *
 * Pure: a rejected play (wrong phase, no cards) returns the original state
 * untouched with a structured {@link LegalityResult}.
 */
export function beginAdversaryTurn(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryPlayResult {
  const { choice, searchCost } = choosePlacement(state, options);
  if (choice === null) {
    return {
      state,
      result: illegalAction('No adversary hand card has a legal play. The caller’s discard escape handles this turn.'),
      adversaryId: null,
      slotIndex: null,
      adversaryVpGained: 0,
      faceOff: null,
      faceOffVpGained: 0,
    };
  }

  const { adversaryId, slotIndex } = choice;
  const deck = options.deck ?? ADVERSARIES;
  const cardIds = choice.adversaryIds ?? [choice.adversaryId];
  const placements = cardIds.map((id) => ({
    slotIndex,
    placement: { adversaryId: id, eraId: adversaryEraId(id, deck) },
  }));
  const played = transition(state, { type: 'adversary-play', placements });
  if (!played.result.legal) {
    return {
      state,
      result: played.result,
      adversaryId: null,
      slotIndex,
      adversaryVpGained: 0,
      faceOff: null,
      faceOffVpGained: 0,
    };
  }

  // The adversary's own-play VP rule is retired (F8 AC4), and scoring belongs
  // to the immediate face-off a placement forms — a placement never scores here.
  const result: AdversaryPlayResult = {
    state: played.state,
    result: legalAction(),
    adversaryId,
    slotIndex,
    adversaryVpGained: 0,
    faceOff: null,
    faceOffVpGained: 0,
    ...(searchCost !== null ? { searchCost } : {}),
  };
  return cardIds.length > 1 ? { ...result, adversaryIds: cardIds } : result;
}

function adversaryEraId(adversaryId: string, deck: AdversaryDeck): string {
  return deck.find((adversary) => adversary.id === adversaryId)?.eraId ?? '';
}

/**
 * The outcome of the adversary discarding a hand card (RISE-0MVLJDY46000S9I7
 * AC5).
 */
export interface AdversaryDiscardResult {
  /** The next state (the original state when the discard was rejected). */
  readonly state: RisingState;
  /** Whether the discard was accepted. */
  readonly result: LegalityResult;
  /** The adversary card discarded, or `null` when rejected. */
  readonly discarded: string | null;
}

/**
 * Discard the adversary's deterministic unplayable-or-lowest-strength hand card
 * to its face-up discard pile ({@link adversaryChooseDiscard}).
 *
 * The discard consumes the turn (the state enters the `discard` phase until
 * `end-turn` settles it). Pure: a rejected discard (empty hand, wrong phase)
 * returns the original state untouched with a structured
 * {@link LegalityResult}.
 */
export function adversaryDiscardCard(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryDiscardResult {
  const adversaryId = adversaryChooseDiscard(state, options);
  if (adversaryId === null) {
    return {
      state,
      result: illegalAction('The adversary has no hand card to discard.'),
      discarded: null,
    };
  }
  const discarded = transition(state, { type: 'adversary-discard', adversaryId });
  if (!discarded.result.legal) {
    return { state, result: discarded.result, discarded: null };
  }
  return { state: discarded.state, result: legalAction(), discarded: adversaryId };
}

/**
 * The outcome of a whole headless adversary turn under the F8 policy
 * (plus the discard escape, RISE-0MVLJDY46000S9I7 AC5).
 *
 * The turn takes exactly one deterministic action: it either **draws** a card
 * from the adversary's own seeded deck into its hand (free, capped),
 * **places** the strongest hand card at the lowest free board slot (a
 * contested slot resolves through the caller's immediate face-off, which this
 * helper does not run), or **discards** a hand card when no legal play exists
 * and no draw is legal, or when the best legal play would lose a face-off and
 * an unplayable card is in hand (an unplayable one first; see
 * {@link adversaryChooseDiscard} and {@link adversaryDecision}).
 */
export interface AdversaryRoundResult {
  /** The state after the turn (the original state when it could not start). */
  readonly state: RisingState;
  /** Whether the whole turn succeeded. */
  readonly result: LegalityResult;
  /** Which deterministic action the policy chose. */
  readonly decision: AdversaryDecision;
  /** The draw, or `null` when the turn placed or discarded instead. */
  readonly draw: AdversaryDrawResult | null;
  /** The adversary play that opened the turn (`adversaryId: null` on a draw). */
  readonly play: AdversaryPlayResult;
  /** The discard, or `null` when the turn drew, placed or retired (RISE-0MVLJDY46000S9I7 AC5). */
  readonly discard: AdversaryDiscardResult | null;
  /** The retire, or `null` when the turn drew, placed or discarded (RISE-0MWKLL48T000UUOO). */
  readonly retire: AdversaryRetireResult | null;
  /**
   * The chosen moment play (which moment, which target), or `null` when the
   * turn drew, placed, discarded or retired. The caller applies the model's
   * `play-moment` transition from this play (RISE-0MWJHR4IQ000MHPU).
   */
  readonly moment: MomentPlayScore | null;
  /**
   * The per-decision search cost, present only when the turn's placement was
   * chosen by the reply-aware search (RISE-0MWO54MO6002FTJP AC4). Absent for
   * draw, discard, retire and moment turns and for short-circuit placements.
   */
  readonly searchCost?: AdversarySearchCost;
}

/** A play-shaped result for a draw turn (no card was placed). */
function noAdversaryPlay(state: RisingState): AdversaryPlayResult {
  return {
    state,
    result: legalAction(),
    adversaryId: null,
    slotIndex: null,
    adversaryVpGained: 0,
    faceOff: null,
    faceOffVpGained: 0,
  };
}

/**
 * Run one whole headless adversary turn with the win-aware draw-or-play
 * policy (RISE-0MVBEJ3S8006YFHK).
 *
 * The action is the one {@link adversaryDecision} picks: **draw**, **place**,
 * **discard**, **retire** or **moment** (the two discard shapes — no legal
 * play at all, or a lose-only legal play while a draw is illegal — are
 * documented there; the retire shape is documented on
 * {@link adversaryChooseRetire}, and the moment shape — the chosen moment and
 * target, applied by the caller's `play-moment` transition — on
 * {@link adversaryChooseMoment}).
 *
 * When it says **draw**, the turn draws the front card
 * of the adversary's seeded deck into its hand. When it says **place**, the
 * adversary commits its winning (or least-bad) placement via
 * {@link beginAdversaryTurn} (the turn only places: a contested slot's face-off
 * and victory points are resolved by the caller's cascade). When it says
 * **discard** (RISE-0MVLJDY46000S9I7 AC5 — no hand card has a legal ordered
 * placement and no draw is legal — or the widened trigger of
 * RISE-0MVWIE5FA000Q3VX AC3: a draw is illegal, an unplayable card is in hand
 * and the best legal play would lose its face-off), the turn discards the
 * deterministic unplayable-or-lowest-strength hand card to the adversary's
 * face-up pile. A
 * contested placement resolves immediately in the caller's cascade; this helper
 * only places.
 */
export function playAdversaryRound(
  state: RisingState,
  options: AdversaryTurnOptions = {},
): AdversaryRoundResult {
  // Draw-and-play (RISE-0MX1TETZA009I0AG): under the flag the adversary takes a
  // two-step turn — draw first when the draw is legal, then play its best
  // placement (or a moment / retire / discard) against the enlarged hand. A
  // draw is never a standalone turn, so the round reports the follow-up
  // action's decision and leaves the shell in its phase (`place` / `discard`)
  // for the caller's settle. When the draw is illegal (hand at cap / empty
  // deck) the adversary acts without drawing. The legacy one-action ladder is
  // used unchanged when the flag is off.
  if (getDrawAndPlay()) {
    return playAdversaryDrawAndActRound(state, options);
  }
  return playAdversaryOneActionRound(state, options);
}

/**
 * The draw-and-play two-step adversary turn (RISE-0MX1TETZA009I0AG).
 *
 * Draws first when the draw is legal, then resolves the follow-up action on the
 * enlarged hand. The result carries the draw alongside the action and reports
 * the action's decision, so the caller's settle (`end-turn`) runs in the
 * follow-up phase rather than the raw `draw` phase (which the rules refuse).
 *
 * Pure and deterministic: the enlarged hand is just the drawn state, and the
 * follow-up ladder is {@link adversaryDecision} with the draw rung suppressed so
 * a single turn can never draw twice.
 */
function playAdversaryDrawAndActRound(
  state: RisingState,
  options: AdversaryTurnOptions,
): AdversaryRoundResult {
  const draw = adversaryDraw(state);
  if (!draw.result.legal || draw.drawn === null) {
    // The draw is illegal (hand cap / empty deck): act without drawing.
    return playAdversaryOneActionRound(
      state,
      options,
      adversaryDecision(state, options, false),
    );
  }
  const decision = (() => {
    const chosen = adversaryDecision(draw.state, options, false);
    // Producer Q2=A: the follow-up to a draw is a placement or a discard. A
    // retire is not offered as a drawn turn's follow-up, so an unblocking
    // retire falls back to the deterministic discard (the enlarged hand always
    // holds a discardable card).
    return chosen === 'retire' ? 'discard' : chosen;
  })();
  const action = playAdversaryOneActionRound(draw.state, options, decision);
  return { ...action, draw };
}

/**
 * One deterministic adversary action (draw / place / moment / retire /
 * discard) — the legacy one-action turn, and the action half of the two-step
 * turn.
 */
function playAdversaryOneActionRound(
  state: RisingState,
  options: AdversaryTurnOptions,
  decision: AdversaryDecision = adversaryDecision(state, options),
): AdversaryRoundResult {
  if (decision === 'draw') {
    const draw = adversaryDraw(state);
    return {
      state: draw.state,
      result: draw.result,
      decision: 'draw',
      draw,
      play: noAdversaryPlay(draw.state),
      discard: null,
      retire: null,
      moment: null,
    };
  }
  if (decision === 'discard') {
    const discard = adversaryDiscardCard(state, options);
    return {
      state: discard.state,
      result: discard.result,
      decision: 'discard',
      draw: null,
      play: noAdversaryPlay(discard.state),
      discard,
      retire: null,
      moment: null,
    };
  }
  if (decision === 'retire') {
    const retire = adversaryRetireCard(state, options);
    return {
      state: retire.state,
      result: retire.result,
      decision: 'retire',
      draw: null,
      play: noAdversaryPlay(retire.state),
      discard: null,
      retire,
      moment: null,
    };
  }
  if (decision === 'moment') {
    // The chooser surfaced the play; the state is unchanged and the play is
    // carried on the result for the turn controller to apply. The
    // `TheRisingTurnController` seam applies the `adversary-play-moment` transition
    // (naming the moment and the target slot), so this driver never duplicates
    // that transition (RISE-0MWJHR4IQ000MHPU).
    const moment = adversaryChooseMoment(state, options);
    return {
      state,
      result: legalAction(),
      decision: 'moment',
      draw: null,
      play: noAdversaryPlay(state),
      discard: null,
      retire: null,
      moment,
    };
  }
  const play = beginAdversaryTurn(state, options);
  if (!play.result.legal) {
    return {
      state,
      result: play.result,
      decision: 'place',
      draw: null,
      play,
      discard: null,
      retire: null,
      moment: null,
    };
  }
  return {
    state: play.state,
    result: play.result,
    decision: 'place',
    draw: null,
    play,
    discard: null,
    retire: null,
    moment: null,
    ...(play.searchCost !== undefined ? { searchCost: play.searchCost } : {}),
  };
}
