/**
 * 1916: The Rising — moment polarity copy agreement with the rules reading
 * (RISE-0MXSTT9P7006MGNO AC1/AC4).
 *
 * Every two-person moment face and tooltip used to spell its polarity as the
 * **spirit-facing** reading (`+N spirit / −N adversary`) regardless of the
 * card's own `side`, while the rules layer reads polarity through
 * `momentSignedValueForCard`, which honours the card's side. The two shipped
 * `side: 'adversary'` two-person cards (`moment-lake-vinegar-hill`,
 * `moment-murphy-lockout`) therefore printed copy that contradicted the
 * effect they actually have.
 *
 * These specs sweep **every shipped moment card** and assert that the face
 * value phrase, the tooltip `Value:` line, the tooltip polarity-rule sentence
 * and the per-participant `+N` / `−N` portrait labels all match the signed
 * value the rules compute for each participant of that card — so a side-blind
 * copy path can never ship unnoticed again.
 */
import { describe, expect, it } from 'vitest';
import {
  MOMENT_CARDS,
  figureNameById,
  momentSignedValueForCard,
  type MomentCard,
  type MomentSide,
} from '../../src/TheRisingContent';
import {
  MOMENT_MINUS_SIGN,
  formatSignedMomentValue,
  momentParticipantValueLabel,
  momentValuePhrase,
} from '../../src/scenes/TheRisingCardFace';
import {
  momentPolarityRule,
  momentTooltipLines,
  momentTooltipSource,
} from '../../src/TheRisingCardTooltip';

/** Both participant sides, in a fixed order. */
const PARTICIPANT_SIDES: readonly MomentSide[] = ['spirit', 'adversary'];

/** Format a rules-computed signed value exactly as the copy must render it. */
function expectedLabel(signed: number): string {
  return formatSignedMomentValue(Math.abs(signed), signed < 0);
}

/** The `Value:` line the rules reading spells for a card, derived independently. */
function expectedValueLine(moment: MomentCard): string {
  if (moment.polarity === 'single') return `Value: +${moment.value} strength`;
  // Own side first, mirroring the face phrase (AC1).
  const otherSide: MomentSide = moment.side === 'spirit' ? 'adversary' : 'spirit';
  const ownSigned = momentSignedValueForCard(moment, moment.side);
  const otherSigned = momentSignedValueForCard(moment, otherSide);
  return `Value: ${expectedLabel(ownSigned)} ${moment.side} / ${expectedLabel(
    otherSigned,
  )} ${otherSide}`;
}

/** The polarity-rule sentence the rules reading spells for a card. */
function expectedPolarityRule(moment: MomentCard): string {
  if (moment.polarity === 'single') {
    return `Single-person: place on a timeline slot — every allied character on that slot adds +${moment.value} strength (positive only).`;
  }
  const otherSide: MomentSide = moment.side === 'spirit' ? 'adversary' : 'spirit';
  const ownSigned = momentSignedValueForCard(moment, moment.side);
  const otherSigned = momentSignedValueForCard(moment, otherSide);
  return `Two-person: place on a timeline slot — every allied character on that slot adds ${expectedLabel(
    ownSigned,
  )} strength; ${expectedLabel(ownSigned)} strength on the ${moment.side} participant, ${expectedLabel(otherSigned)} on the ${otherSide} participant.`;
}

/** The face value phrase the rules reading spells for a card. */
function expectedValuePhrase(moment: MomentCard): string {
  if (moment.polarity === 'single') return `+${moment.value} strength`;
  // The positive half reads first: a spirit card keeps the shipped
  // `+N spirit / −N adversary` wording, an adversary card mirrors it.
  const otherSide: MomentSide = moment.side === 'spirit' ? 'adversary' : 'spirit';
  const ownSigned = momentSignedValueForCard(moment, moment.side);
  const otherSigned = momentSignedValueForCard(moment, otherSide);
  return `${expectedLabel(ownSigned)} ${moment.side} / ${expectedLabel(otherSigned)} ${otherSide}`;
}

describe('moment polarity copy agrees with the rules reading on every shipped card (RISE-0MXSTT9P7006MGNO)', () => {
  it('spells the face value phrase from the card’s own side', () => {
    for (const moment of MOMENT_CARDS) {
      expect(momentValuePhrase(moment), moment.id).toBe(expectedValuePhrase(moment));
    }
  });

  it('spells the tooltip Value line from the card’s own side', () => {
    for (const moment of MOMENT_CARDS) {
      const source = momentTooltipSource(
        moment,
        moment.figures.map((figureId) => figureNameById(figureId)),
      );
      const lines = momentTooltipLines(source);
      expect(lines, moment.id).toContain(expectedValueLine(moment));
    }
  });

  it('spells the tooltip polarity-rule sentence from the card’s own side', () => {
    for (const moment of MOMENT_CARDS) {
      expect(
        momentPolarityRule(moment.polarity, moment.value, moment.side),
        moment.id,
      ).toBe(expectedPolarityRule(moment));
    }
  });

  it('labels each participant’s portrait with the signed value the rules apply to it', () => {
    for (const moment of MOMENT_CARDS) {
      for (const participantSide of PARTICIPANT_SIDES) {
        const signed = momentSignedValueForCard(moment, participantSide);
        expect(
          momentParticipantValueLabel(moment, participantSide),
          `${moment.id} on ${participantSide}`,
        ).toBe(expectedLabel(signed));
      }
    }
  });

  it('mirrors the two-person copy on the shipped adversary cards and keeps the spirit wording verbatim', () => {
    // The two shipped mirrored cards: the adversary reading must be the exact
    // mirror of the spirit reading.
    for (const id of ['moment-lake-vinegar-hill', 'moment-murphy-lockout']) {
      const moment = MOMENT_CARDS.find((card) => card.id === id);
      expect(moment, id).toBeDefined();
      expect(moment!.side).toBe('adversary');
      expect(moment!.polarity).toBe('two-person');
      expect(momentValuePhrase(moment!)).toBe(
        `+${moment!.value} adversary / ${MOMENT_MINUS_SIGN}${moment!.value} spirit`,
      );
      expect(
        momentParticipantValueLabel(moment!, 'adversary'),
      ).toBe(`+${moment!.value}`);
      expect(
        momentParticipantValueLabel(moment!, 'spirit'),
      ).toBe(`${MOMENT_MINUS_SIGN}${moment!.value}`);
    }
    // A shipped spirit two-person card keeps the historical wording byte-for-byte.
    const spiritCard = MOMENT_CARDS.find(
      (card) => card.id === 'moment-ruaidri-submission',
    )!;
    expect(momentValuePhrase(spiritCard)).toBe(
      `+${spiritCard.value} spirit / ${MOMENT_MINUS_SIGN}${spiritCard.value} adversary`,
    );
  });

  it('keeps single-person moments positive-only and byte-identical on either side (regression)', () => {
    for (const moment of MOMENT_CARDS.filter((card) => card.polarity === 'single')) {
      expect(momentValuePhrase(moment), moment.id).toBe(`+${moment.value} strength`);
      for (const participantSide of PARTICIPANT_SIDES) {
        expect(momentParticipantValueLabel(moment, participantSide), moment.id).toBe(
          `+${moment.value}`,
        );
      }
      expect(
        momentPolarityRule(moment.polarity, moment.value, moment.side),
        moment.id,
      ).toBe(
        `Single-person: place on a timeline slot — every allied character on that slot adds +${moment.value} strength (positive only).`,
      );
    }
  });
});