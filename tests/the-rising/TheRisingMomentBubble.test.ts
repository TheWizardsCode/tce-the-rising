/**
 * 1916: The Rising — the board figure's adjacent moment bonus icon (the
 * moment-contribution bubble, RISE-0MXN08L9B000GJVM, re-sourced by
 * RISE-0MX2DW63R0026YEP).
 *
 * A board figure the slot-bound moment contributes to paints a second, smaller
 * bubble directly below its main strength badge showing the moment's
 * contribution to **that specific character** (allied `+value`, a key figure's
 * doubled printed strength, or a named enemy's `−value`), read through the
 * rules-layer aura (`slotMomentContributionForFigure`) — never re-derived in
 * the renderer. This suite pins the **renderer-free** half of the contract:
 *
 *  - the naming helper (`momentBubbleNames`), so the renderer and the browser
 *    specs can never drift on the names a regression would be caught by;
 *  - the label formatter (`momentBubbleLabel`): it delegates to the shared
 *    `formatSignedMomentValue`, so the icon, the moment face text and the
 *    tooltip can never disagree;
 *  - the arithmetic split: the main badge keeps `cardBadgeStrength`
 *    (`authored − strengthReduction`, the moment never folded in) and the two
 *    read together equal the rules total `stackStrength` fights at;
 *  - the tooltip agreement per card side: the attached-moment block's value
 *    phrase spells the shared signed labels (`momentValuePhrase`,
 *    `attachedMomentLines`);
 *  - the mid-duel in-place badge repaint (`repaintStrengthBadgeOn`) leaves the
 *    icon untouched and idempotent because it is a **sibling** group of the
 *    strength-badge group.
 *
 * The painted half — a real moment play adding the icon and the pre-play face
 * carrying none, both sides — lives in
 * `tests/the-rising/the-rising-interaction.browser.test.ts`, where a live
 * Phaser scene exists.
 *
 * @module tests/the-rising/TheRisingMomentBubble.test
 */

import { describe, expect, it, vi } from 'vitest';

// The renderer module imports Phaser and the shared `@ui` primitives at load
// time, which cannot run in the Node unit project. Mock them exactly as the
// other renderer-importing specs do; the helpers under test are pure.
vi.mock('phaser', () => ({ default: {} }));
vi.mock('@ui', () => ({
  FONT_FAMILY: 'mock-font',
  HandView: class {},
  PileView: class {},
  createDragDropManager: vi.fn(() => ({
    registerDraggable: vi.fn(),
    registerDropZone: vi.fn(),
    unregisterDraggable: vi.fn(),
    unregisterDropZone: vi.fn(),
    destroy: vi.fn(),
  })),
}));

import {
  BADGE_COLOURS,
  BADGE_NUMERAL_COLOURS,
  MOMENT_MINUS_SIGN,
  cardBadgeLabel,
  cardBadgeStrength,
  formatSignedMomentValue,
  momentBubbleLabel,
  momentValuePhrase,
  badgeStrengthValue,
} from '../../src/scenes/TheRisingCardFace';
import {
  momentBubbleNames,
  repaintStrengthBadgeOn,
} from '../../src/scenes/TheRisingRenderer';
import {
  MOMENT_CARDS,
  ROSTER,
  figureNameById,
  findMomentById,
  momentSignedValueForCard,
  type MomentCard,
  type MomentSide,
} from '../../src/TheRisingContent';
import {
  attachedMomentLines,
  momentTooltipSource,
} from '../../src/TheRisingCardTooltip';
import {
  BOARD_SLOT_COUNT,
  stackStrength,
  type BoardSlot,
  type RisingState,
  type SpiritPlacement,
} from '../../src/TheRisingState';
import { slotMomentContributionForFigure } from '../../src/TheRisingRules';

/** Both sides a moment can be played onto. */
const SIDES: readonly MomentSide[] = ['spirit', 'adversary'];

/**
 * A single-slot player board holding one placement, padded to the full board.
 *
 * @param placement The player placement at slot 0.
 */
function playerBoard(placement: SpiritPlacement, momentId?: string): BoardSlot[] {
  return Array.from({ length: BOARD_SLOT_COUNT }, (_, index) =>
    index === 0
      ? {
          player: [placement],
          adversary: [],
          ...(momentId === undefined ? {} : { playerMomentId: momentId }),
        }
      : { player: [], adversary: [] },
  );
}

/** A shipped moment card by id, failing loudly if the deck drifts. */
function shippedMoment(id: string): MomentCard {
  const moment = findMomentById(id);
  if (!moment) throw new Error(`moment deck is missing ${id}`);
  return moment;
}

describe('moment bubble naming helper (RISE-0MXN08L9B000GJVM AC6)', () => {
  it('names the group, circle and numeral after the card they are painted on', () => {
    const names = momentBubbleNames('richard-de-clare-strongbow');
    expect(names).toEqual({
      group: 'moment-bubble-group-richard-de-clare-strongbow',
      circle: 'moment-bubble-richard-de-clare-strongbow',
      numeral: 'moment-bubble-numeral-richard-de-clare-strongbow',
    });
  });

  it('keeps the three names distinct from each other and from the existing names', () => {
    const names = momentBubbleNames('richard-de-clare-strongbow');
    expect(new Set([names.group, names.circle, names.numeral]).size).toBe(3);
    // The badge group lives beside the bonus icon on the same face.
    expect(names.group).not.toBe('strength-badge-group-richard-de-clare-strongbow');
    expect(names.circle).not.toBe('strength-badge-richard-de-clare-strongbow');
    expect(names.numeral).not.toBe('strength-badge-numeral-richard-de-clare-strongbow');
  });
});

describe('moment bonus icon label formatting (shared formatter)', () => {
  it('renders every shipped moment\'s side reading through the shared signed formatter', () => {
    for (const moment of MOMENT_CARDS) {
      for (const side of SIDES) {
        const signed = momentSignedValueForCard(moment, side);
        // The bubble label is the helper's output rendered through the shared
        // signed formatter — the bubble never re-derives the arithmetic.
        expect(momentBubbleLabel(signed), `${moment.id} on ${side}`).toBe(
          formatSignedMomentValue(Math.abs(signed), signed < 0),
        );
        // And the sign itself follows the card's written polarity: a
        // single-person moment is positive-only; a two-person moment is
        // positive on the card's own side and mirrored (negative) on the other.
        const sign = moment.polarity === 'single' || moment.side === side ? '+' : MOMENT_MINUS_SIGN;
        expect(momentBubbleLabel(signed), `${moment.id} on ${side}`).toBe(
          `${sign}${moment.value}`,
        );
      }
    }
  });

  it('paints +1 on a spirit carrying a single-person spirit moment', () => {
    const moment = shippedMoment('moment-strongbow-waterford');
    expect(moment.polarity).toBe('single');
    const signed = momentSignedValueForCard(moment, 'spirit');
    expect(signed).toBe(1);
    expect(momentBubbleLabel(signed)).toBe('+1');
  });

  it('paints −1 on the adversary participant of a spirit two-person moment', () => {
    // moment-ruaidri-submission is a spirit-side `+1 spirit / −1 adversary`
    // moment: on the adversary participant its signed effect is negative.
    const moment = shippedMoment('moment-ruaidri-submission');
    expect(moment.polarity).toBe('two-person');
    const signed = momentSignedValueForCard(moment, 'adversary');
    expect(signed).toBe(-1);
    expect(momentBubbleLabel(signed)).toBe(`${MOMENT_MINUS_SIGN}1`);
    expect(momentBubbleLabel(signed)).not.toContain('-');
  });

  it('paints −2 on a spirit carrying an opponent-played adversary two-person moment', () => {
    // moment-murphy-lockout is an adversary-side two-person moment: its
    // mirrored polarity reads +2 on the adversary participant and −2 on the
    // spirit participant.
    const moment = shippedMoment('moment-murphy-lockout');
    expect(moment.side).toBe('adversary');
    expect(moment.polarity).toBe('two-person');
    const signed = momentSignedValueForCard(moment, 'spirit');
    expect(signed).toBe(-2);
    expect(momentBubbleLabel(signed)).toBe(`${MOMENT_MINUS_SIGN}2`);
  });

  it('keeps a single-person adversary moment positive on its own side', () => {
    const moment = shippedMoment('moment-king-john-1210');
    expect(moment.side).toBe('adversary');
    expect(moment.polarity).toBe('single');
    expect(momentSignedValueForCard(moment, 'adversary')).toBe(1);
    expect(momentSignedValueForCard(moment, 'spirit')).toBe(1);
    expect(momentBubbleLabel(momentSignedValueForCard(moment, 'adversary'))).toBe('+1');
  });
});

describe('moment bubble arithmetic split (RISE-0MXN08L9B000GJVM AC3)', () => {
  // A shipped strength-2 allied spirit on a slot carrying a +1 single-person
  // moment whose key figure is absent: the allied aura case. (The key figure's
  // own doubled strength is pinned by the slot-aura rules tests.)
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === 'hugh-de-lacy')!;
  const moment = shippedMoment('moment-devoy-catalpa');

  function placement(extra: Partial<SpiritPlacement> = {}): SpiritPlacement {
    return {
      spiritId: spirit.id,
      eraId: spirit.eraId,
      year: spirit.dateRange.from,
      ...extra,
    };
  }

  it('badges the base strength unchanged and bubbles the signed moment alongside it', () => {
    expect(spirit.strength).toBe(2);
    expect(cardBadgeLabel(spirit.strength, 0)).toBe('2');
    const board = playerBoard(placement(), moment.id);
    const contribution = slotMomentContributionForFigure(
      { board } as unknown as RisingState,
      0,
      'player',
      spirit.id,
    );
    expect(contribution?.momentId).toBe(moment.id);
    expect(contribution?.value).toBe(1);
    expect(momentBubbleLabel(contribution!.value)).toBe('+1');
    // The two bubbles read together are the total the rules fight at.
    expect(cardBadgeStrength(spirit.strength, 0) + contribution!.value).toBe(
      stackStrength(board, 0, 'player'),
    );
    expect(stackStrength(board, 0, 'player')).toBe(3);
  });

  it('keeps badge + bubble equal to the rules total when the card is also damaged', () => {
    // A strength-2 spirit with reduction 1 and a +1 moment badges 1 and +1;
    // the rules reduce the moment-inclusive base (max(0, 2 + 1 − 1) = 2).
    expect(cardBadgeLabel(spirit.strength, 1)).toBe('1');
    const board = playerBoard(placement({ strengthReduction: 1 }), moment.id);
    const contribution = slotMomentContributionForFigure(
      { board } as unknown as RisingState,
      0,
      'player',
      spirit.id,
    );
    expect(contribution?.value).toBe(1);
    expect(cardBadgeStrength(spirit.strength, 1) + contribution!.value).toBe(
      stackStrength(board, 0, 'player'),
    );
    expect(stackStrength(board, 0, 'player')).toBe(2);
  });

  it('never folds the moment into the main badge helper', () => {
    // cardBadgeStrength takes only authored strength and reduction: the same
    // inputs read identically with or without the moment attached.
    expect(cardBadgeStrength(spirit.strength, 0)).toBe(2);
    expect(cardBadgeStrength(spirit.strength, 1)).toBe(1);
  });
});

describe('moment bubble and tooltip value phrase agreement (RISE-0MXN08L9B000GJVM)', () => {
  /** The `Value:` line the host card's attached-moment tooltip block spells. */
  function attachedValueLine(moment: MomentCard): string {
    const source = momentTooltipSource(
      moment,
      moment.figures.map((figureId) => figureNameById(figureId)),
    );
    const line = attachedMomentLines(source).find((candidate) =>
      candidate.startsWith('Value: '),
    );
    if (!line) throw new Error(`attached moment tooltip has no value line for ${moment.id}`);
    return line;
  }

  it('spells the bubble’s signed label in the attached-moment tooltip for every shipped moment and side', () => {
    for (const moment of MOMENT_CARDS) {
      const valueLine = attachedValueLine(moment);
      expect(valueLine).toBe(`Value: ${momentValuePhrase(moment)}`);
      for (const side of SIDES) {
        const label = momentBubbleLabel(momentSignedValueForCard(moment, side));
        expect(valueLine, `${moment.id} on ${side}: "${label}" vs "${valueLine}"`).toContain(label);
      }
    }
  });

  it('repeats the phrase’s sole sign for a single-person moment', () => {
    for (const moment of MOMENT_CARDS.filter((card) => card.polarity === 'single')) {
      const valueLine = attachedValueLine(moment);
      const phraseLabel = formatSignedMomentValue(moment.value);
      expect(phraseLabel).toBe(`+${moment.value}`);
      for (const side of SIDES) {
        expect(momentBubbleLabel(momentSignedValueForCard(moment, side))).toBe(phraseLabel);
        expect(valueLine).toContain(phraseLabel);
      }
    }
  });

  it('equals the phrase half that belongs to the card side for a spirit two-person moment', () => {
    for (const moment of MOMENT_CARDS.filter(
      (card) => card.polarity === 'two-person' && card.side === 'spirit',
    )) {
      const valueLine = attachedValueLine(moment);
      // "+N spirit / −N adversary": the spirit half is +N, the adversary half −N.
      expect(momentBubbleLabel(momentSignedValueForCard(moment, 'spirit'))).toBe(
        formatSignedMomentValue(moment.value),
      );
      expect(momentBubbleLabel(momentSignedValueForCard(moment, 'adversary'))).toBe(
        formatSignedMomentValue(moment.value, true),
      );
      expect(valueLine).toContain(
        `allies +${moment.value} / key figure spirit doubled / named enemy adversary ${formatSignedMomentValue(
          moment.value,
          true,
        )}`,
      );
    }
  });

  it('follows the mirrored rules reading for an adversary two-person moment (AC2)', () => {
    // The bubble routes through momentSignedValueForCard, the rules source, so
    // on a mirrored adversary two-person card it reads +N on the adversary side
    // and −N on the spirit side — each of which the spirit-facing phrase
    // spells. The pre-existing tooltip copy's side-blind wording on these two
    // cards is tracked separately (RISE-0MXSTT9P7006MGNO).
    const mirrored = MOMENT_CARDS.filter(
      (card) => card.polarity === 'two-person' && card.side === 'adversary',
    );
    expect(mirrored.length).toBeGreaterThan(0);
    for (const moment of mirrored) {
      const valueLine = attachedValueLine(moment);
      const onAdversary = momentBubbleLabel(momentSignedValueForCard(moment, 'adversary'));
      const onSpirit = momentBubbleLabel(momentSignedValueForCard(moment, 'spirit'));
      expect(onAdversary).toBe(`+${moment.value}`);
      expect(onSpirit).toBe(`${MOMENT_MINUS_SIGN}${moment.value}`);
      expect(valueLine).toContain(onAdversary);
      expect(valueLine).toContain(onSpirit);
    }
  });
});

describe('mid-duel badge repaint leaves the moment bubble untouched (RISE-0MXN08L9B000GJVM AC4)', () => {
  interface FakePart {
    setText?: ReturnType<typeof vi.fn>;
    setColor?: ReturnType<typeof vi.fn>;
    setFillStyle?: ReturnType<typeof vi.fn>;
    setStrokeStyle?: ReturnType<typeof vi.fn>;
    text?: string;
  }

  function fakeContainer(children: Record<string, unknown>) {
    return {
      getByName: (name: string) => children[name] ?? null,
    };
  }

  /** A card face carrying both the strength badge group and the bubble group. */
  function faceWithBadgeAndBubble(cardId: string) {
    const badgeCircle: FakePart = { setFillStyle: vi.fn(), setStrokeStyle: vi.fn() };
    const badgeNumeral: FakePart = { setText: vi.fn(), setColor: vi.fn(), text: '2' };
    const badgeGroup = fakeContainer({
      [`strength-badge-${cardId}`]: badgeCircle,
      [`strength-badge-numeral-${cardId}`]: badgeNumeral,
    });

    const names = momentBubbleNames(cardId);
    const bubbleCircle: FakePart = { setFillStyle: vi.fn(), setStrokeStyle: vi.fn() };
    const bubbleNumeral: FakePart = { setText: vi.fn(), setColor: vi.fn(), text: '+1' };
    const bubbleGroup = fakeContainer({
      [names.circle]: bubbleCircle,
      [names.numeral]: bubbleNumeral,
    });

    const face = fakeContainer({
      [`strength-badge-group-${cardId}`]: badgeGroup,
      [names.group]: bubbleGroup,
    });
    return { face, badgeCircle, badgeNumeral, bubbleCircle, bubbleNumeral, bubbleGroup, names };
  }

  it('updates only the strength badge and never touches the bubble group', () => {
    const cardId = 'cathal-crobhdearg';
    const {
      face,
      badgeCircle,
      badgeNumeral,
      bubbleCircle,
      bubbleNumeral,
      bubbleGroup,
      names,
    } = faceWithBadgeAndBubble(cardId);

    expect(repaintStrengthBadgeOn(face, cardId, 1, true)).toBe(true);

    const level = badgeStrengthValue(1);
    expect(badgeCircle.setFillStyle).toHaveBeenCalledWith(BADGE_COLOURS[level]);
    expect(badgeNumeral.setText).toHaveBeenCalledWith('1');
    expect(badgeNumeral.setColor).toHaveBeenCalledWith(BADGE_NUMERAL_COLOURS[level]);

    // The bubble is a sibling group, not a child of the badge group, so the
    // repaint never reaches it and the bubble's objects stay as painted.
    expect(bubbleCircle.setFillStyle).not.toHaveBeenCalled();
    expect(bubbleCircle.setStrokeStyle).not.toHaveBeenCalled();
    expect(bubbleNumeral.setText).not.toHaveBeenCalled();
    expect(bubbleNumeral.setColor).not.toHaveBeenCalled();
    expect(face.getByName(names.group)).toBe(bubbleGroup);
    expect((bubbleGroup.getByName(names.numeral) as FakePart | null)?.text).toBe('+1');
  });

  it('is idempotent: repeated repaints leave the bubble intact and unduplicated', () => {
    const cardId = 'cathal-crobhdearg';
    const { face, bubbleNumeral, bubbleGroup, names } = faceWithBadgeAndBubble(cardId);

    expect(repaintStrengthBadgeOn(face, cardId, 1, true)).toBe(true);
    expect(repaintStrengthBadgeOn(face, cardId, 1, true)).toBe(true);

    expect(bubbleNumeral.setText).not.toHaveBeenCalled();
    expect(face.getByName(names.group)).toBe(bubbleGroup);
    expect((bubbleGroup.getByName(names.numeral) as FakePart | null)?.text).toBe('+1');
  });
});
