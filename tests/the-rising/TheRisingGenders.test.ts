/**
 * 1916: The Rising — gender map coverage guard (RISE-0MVPZ30W4001TUDL).
 *
 * The authoring contract for `src/data/genders.json`: every one of the shipped
 * cards (each spirit plus each adversary) is classified `female` or `male`, no
 * card is left out, no unknown id is introduced and no third value creeps in.
 * The suite fails by naming the offending card id, so a roster or deck that
 * grows without a classification trips the guard loudly instead of silently
 * reaching the tilt rule.
 *
 * One structural fact the tests pin: the two Ormond figures carry **distinct**
 * ids — the 14th-century spirit (the 3rd Earl of Ormond, 1359–1405) keeps
 * `james-butler-ormond`, the 17th-century adversary (the 1st Duke, 1610–1688)
 * is `james-butler-1st-duke-ormond` — so every shipped card resolves through
 * its own distinct id and each figure is classified on its own entry
 * (RISE-0MVMX6BP8003JFMG).
 *
 * The deck sizes asserted here are derived from the live roster
 * (`ROSTER.spirits.length`, `ADVERSARIES.length`) rather than literals, so a
 * content author adding a card does not have to edit this guard.
 */
import { describe, expect, it } from 'vitest';
import { ADVERSARIES, ROSTER, SPIRITS } from '../../src/TheRisingContent';
import {
  CARD_GENDERS,
  GENDERS,
  genderOf,
  isCardGender,
  validateGenders,
} from '../../src/TheRisingGenders';

/** Every shipped card id, spirits first then adversaries. */
const SHIPPED_IDS: readonly string[] = [
  ...ROSTER.spirits.map((spirit) => spirit.id),
  ...ADVERSARIES.map((adversary) => adversary.id),
];

/**
 * Every shipped card, both decks together — derived from the live roster
 * (`ROSTER.spirits.length + ADVERSARIES.length`), never a literal count, so
 * a content author adding a card does not have to edit this guard.
 */
const SHIPPED_CARD_COUNT = ROSTER.spirits.length + ADVERSARIES.length;

/** Drop one key from the shipped table (used to simulate a missing entry). */
function without(id: string): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...GENDERS };
  delete copy[id];
  return copy;
}

function errorCodesOf(
  genders: Readonly<Record<string, unknown>>,
  cardIds: readonly string[] = SHIPPED_IDS,
): string[] {
  return validateGenders(genders, cardIds).errors.map((error) => error.code);
}

describe('TheRisingGenders — shipped coverage (AC1)', () => {
  it('classifies every shipped card', () => {
    expect(ROSTER.spirits).toHaveLength(SPIRITS.length);
    expect(ADVERSARIES).toHaveLength(ADVERSARIES.length);
    expect(SHIPPED_IDS).toHaveLength(SHIPPED_CARD_COUNT);
  });

  it('keys the table by the shipped card ids exactly (no missing, no unknown)', () => {
    const distinctShipped = new Set(SHIPPED_IDS);
    // Every card id is unique across both decks, so the union is the deck's
    // full card count with no duplicate keys.
    expect(distinctShipped.size).toBe(SHIPPED_CARD_COUNT);
    expect(Object.keys(GENDERS)).toHaveLength(SHIPPED_CARD_COUNT);

    const result = validateGenders(GENDERS, SHIPPED_IDS);
    // Listed rather than thrown so a failure names every offending id at once.
    expect(result.errors.map((error) => error.message)).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('classifies the two Ormond figures on their own, now-distinct ids', () => {
    const spirits = ROSTER.spirits.filter((spirit) => spirit.id === 'james-butler-ormond');
    expect(spirits).toHaveLength(1);
    expect(spirits[0].name).toContain('3rd Earl');

    const adversaries = ADVERSARIES.filter(
      (adversary) => adversary.id === 'james-butler-1st-duke-ormond',
    );
    expect(adversaries).toHaveLength(1);
    expect(adversaries[0].name).toContain('1st Duke');
    // No adversary re-uses the spirit id any more.
    expect(ADVERSARIES.some((adversary) => adversary.id === 'james-butler-ormond')).toBe(false);

    expect(GENDERS['james-butler-ormond']).toBe('male');
    expect(GENDERS['james-butler-1st-duke-ormond']).toBe('male');
    expect(genderOf('james-butler-ormond')).toBe('male');
    expect(genderOf('james-butler-1st-duke-ormond')).toBe('male');
  });

  it('classifies every adversary as male (RISE-0MVPZ30W4001TUDL scope note)', () => {
    const nonMale = ADVERSARIES.filter((adversary) => GENDERS[adversary.id] !== 'male');
    expect(nonMale, `non-male adversaries: ${nonMale.map((a) => a.id).join(', ')}`).toEqual([]);
  });

  it('classifies exactly the authored female count, F = 13', () => {
    const femaleIds = Object.keys(GENDERS).filter((id) => GENDERS[id] === 'female');
    expect(femaleIds).toHaveLength(13);
  });
});

describe('TheRisingGenders — lookups (AC4)', () => {
  it('resolves every shipped id to female or male, never undefined', () => {
    for (const cardId of SHIPPED_IDS) {
      const gender = genderOf(cardId);
      expect(
        isCardGender(gender),
        `genderOf("${cardId}") returned ${JSON.stringify(gender)}`,
      ).toBe(true);
    }
  });

  it('returns undefined only for an id that is not a shipped card', () => {
    expect(genderOf('not-a-shipped-card')).toBeUndefined();
  });

  it('exposes only female and male as admissible values', () => {
    expect(CARD_GENDERS).toEqual(['female', 'male']);
    expect(isCardGender('female')).toBe(true);
    expect(isCardGender('male')).toBe(true);
    expect(isCardGender('unknown')).toBe(false);
    expect(isCardGender('other')).toBe(false);
    expect(isCardGender(undefined)).toBe(false);
  });
});

describe('TheRisingGenders — validation rejects all three failure modes (AC2, AC3)', () => {
  it('rejects a value outside female|male and names the offending card', () => {
    const mutation = { ...GENDERS, 'maud-gonne': 'queen' };
    const result = validateGenders(mutation, SHIPPED_IDS);
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].code).toBe('invalid-gender');
    expect(result.errors[0].cardId).toBe('maud-gonne');
    expect(result.errors[0].message).toContain('maud-gonne');
  });

  it('rejects a missing card id and names it', () => {
    const missingId = 'eva-gore-booth';
    const result = validateGenders(without(missingId), SHIPPED_IDS);
    expect(result.ok).toBe(false);
    expect(errorCodesOf(without(missingId))).toContain('missing-gender');
    const missing = result.errors.filter((error) => error.code === 'missing-gender');
    expect(missing).toHaveLength(1);
    expect(missing[0].cardId).toBe(missingId);
    expect(missing[0].message).toContain(missingId);
  });

  it('rejects an unknown card id and names it', () => {
    const mutation = { ...GENDERS, 'not-a-shipped-card': 'female' };
    const result = validateGenders(mutation, SHIPPED_IDS);
    expect(result.ok).toBe(false);
    const unknown = result.errors.filter((error) => error.code === 'unknown-card-id');
    expect(unknown).toHaveLength(1);
    expect(unknown[0].cardId).toBe('not-a-shipped-card');
    expect(unknown[0].message).toContain('not-a-shipped-card');
  });

  it('collapses duplicate input ids instead of double-reporting', () => {
    const duplicated = [...SHIPPED_IDS, 'diarmait-mac-murchada'];
    const missing = validateGenders(without('diarmait-mac-murchada'), duplicated)
      .errors.filter((error) => error.code === 'missing-gender');
    expect(missing).toHaveLength(1);
  });

  it('reports a clean table as ok', () => {
    expect(validateGenders(GENDERS, SHIPPED_IDS).ok).toBe(true);
  });
});
