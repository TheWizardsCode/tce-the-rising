/**
 * 1916: The Rising — moment polarity copy agreement with the rules reading
 * (RISE-0MXSTT9P7006MGNO AC1/AC4).
 *
 * Every two-person moment face and tooltip restates the slot-aura rule from
 * the card's own side: the card's key figure doubles its printed strength in
 * place of the `+value` bonus, the opposing named enemy loses the authored
 * value, and every other allied character gains the authored value. The two
 * shipped `side: 'adversary'` two-person cards (`moment-lake-vinegar-hill`,
 * `moment-murphy-lockout`) mirror the spirit wording.
 *
 * These specs sweep **every shipped moment card** and assert that the face
 * value phrase, the tooltip `Value:` line, the tooltip polarity-rule sentence
 * and the per-participant portrait labels all agree with the single-sourced
 * authored value — so a side-blind copy path can never ship unnoticed again.
 */
import { describe, expect, it } from 'vitest';
import {
  MOMENT_CARDS,
  figureNameById,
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
  if (moment.polarity === 'concession') {
    return `Value: allies +${moment.value} / adversaries ${expectedLabel(-moment.value)} on the slot`;
  }
  const otherSide: MomentSide = moment.side === 'spirit' ? 'adversary' : 'spirit';
  return `Value: allies +${moment.value} / key figure ${moment.side} doubled / named enemy ${otherSide} ${expectedLabel(
    -moment.value,
  )}`;
}

/** The polarity-rule sentence the rules reading spells for a card. */
function expectedPolarityRule(moment: MomentCard): string {
  if (moment.polarity === 'single') {
    return `Single-person: place on a timeline slot — every allied character on that slot adds +${moment.value} strength; its key figure doubles its printed strength in place of the bonus (positive only, no named enemy).`;
  }
  if (moment.polarity === 'concession') {
    return `Concession: place on a timeline slot — every allied character on that slot adds +${moment.value} strength, and every adversary on the slot (the named actor and every other adversary there) is reduced by ${moment.value} strength.`;
  }
  const otherSide: MomentSide = moment.side === 'spirit' ? 'adversary' : 'spirit';
  return `Two-person: place on a timeline slot — every allied character on that slot adds +${moment.value} strength; the key figure (${moment.side} participant) doubles its printed strength in place of the bonus, and the named enemy (${otherSide} participant) is reduced by ${moment.value} strength.`;
}

/** The face value phrase the rules reading spells for a card. */
function expectedValuePhrase(moment: MomentCard): string {
  if (moment.polarity === 'single') return `+${moment.value} strength`;
  if (moment.polarity === 'concession') {
    return `allies +${moment.value} / adversaries ${expectedLabel(-moment.value)} on the slot`;
  }
  const otherSide: MomentSide = moment.side === 'spirit' ? 'adversary' : 'spirit';
  return `allies +${moment.value} / key figure ${moment.side} doubled / named enemy ${otherSide} ${expectedLabel(
    -moment.value,
  )}`;
}

/** The portrait label on one participant side: key figure doubled, enemy −N; concession has no ×2. */
function expectedParticipantLabel(moment: MomentCard, participantSide: MomentSide): string {
  if (moment.polarity === 'single') return `+${moment.value}`;
  if (moment.polarity === 'concession') {
    return participantSide === moment.side ? `+${moment.value}` : expectedLabel(-moment.value);
  }
  return participantSide === moment.side ? '\u00d72' : expectedLabel(-moment.value);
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

  it('labels each participant’s portrait from the card’s own side — key figure doubled, named enemy reduced', () => {
    for (const moment of MOMENT_CARDS) {
      for (const participantSide of PARTICIPANT_SIDES) {
        expect(
          momentParticipantValueLabel(moment, participantSide),
          `${moment.id} on ${participantSide}`,
        ).toBe(expectedParticipantLabel(moment, participantSide));
      }
    }
  });

  it('mirrors the two-person copy on the shipped adversary cards and keeps the spirit wording', () => {
    // The two shipped mirrored cards: the adversary reading must be the exact
    // mirror of the spirit reading.
    for (const id of ['moment-lake-vinegar-hill', 'moment-murphy-lockout']) {
      const moment = MOMENT_CARDS.find((card) => card.id === id);
      expect(moment, id).toBeDefined();
      expect(moment!.side).toBe('adversary');
      expect(moment!.polarity).toBe('two-person');
      expect(momentValuePhrase(moment!)).toBe(
        `allies +${moment!.value} / key figure adversary doubled / named enemy spirit ${MOMENT_MINUS_SIGN}${moment!.value}`,
      );
      expect(momentParticipantValueLabel(moment!, 'adversary')).toBe('\u00d72');
      expect(
        momentParticipantValueLabel(moment!, 'spirit'),
      ).toBe(`${MOMENT_MINUS_SIGN}${moment!.value}`);
    }
    // A shipped spirit two-person card keeps the spirit-first wording.
    const spiritCard = MOMENT_CARDS.find(
      (card) => card.id === 'moment-ruaidri-submission',
    )!;
    expect(momentValuePhrase(spiritCard)).toBe(
      `allies +${spiritCard.value} / key figure spirit doubled / named enemy adversary ${MOMENT_MINUS_SIGN}${spiritCard.value}`,
    );
  });

  it('states the concession rule for the shipped Peel card — allies +N / adversaries −N, no doubling, named actor −N', () => {
    const peel = MOMENT_CARDS.find((card) => card.id === 'moment-peel-emancipation')!;
    expect(peel.side).toBe('spirit');
    expect(peel.polarity).toBe('concession');
    expect(momentValuePhrase(peel)).toBe(
      `allies +${peel.value} / adversaries ${MOMENT_MINUS_SIGN}${peel.value} on the slot`,
    );
    expect(momentParticipantValueLabel(peel, 'spirit')).toBe(`+${peel.value}`);
    expect(momentParticipantValueLabel(peel, 'adversary')).toBe(
      `${MOMENT_MINUS_SIGN}${peel.value}`,
    );
    expect(momentPolarityRule(peel.polarity, peel.value, peel.side)).toContain(
      `every adversary on the slot (the named actor and every other adversary there) is reduced by ${peel.value} strength`,
    );

    // The tooltip value line and role tag name the concession shape.
    const source = momentTooltipSource(
      peel,
      peel.figures.map((figureId) => figureNameById(figureId)),
    );
    expect(source.namedActor).toBe(figureNameById('sir-robert-peel'));
    const lines = momentTooltipLines(source);
    expect(lines).toContain(
      `Value: allies +${peel.value} / adversaries ${MOMENT_MINUS_SIGN}${peel.value} on the slot`,
    );
    expect(lines.join('\n')).toContain('(named actor)');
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
        `Single-person: place on a timeline slot — every allied character on that slot adds +${moment.value} strength; its key figure doubles its printed strength in place of the bonus (positive only, no named enemy).`,
      );
    }
  });
});