import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ADULT_AGE_MIN,
  ADVERSARIES,
  ERAS,
  MAX_ADVERSARY_STRENGTH,
  MIN_ADVERSARY_STRENGTH,
  MAX_MOMENT_CARDS_PER_SIDE,
  MIN_MOMENT_CARDS_PER_SIDE,
  MAX_MOMENT_VALUE,
  MIN_MOMENT_VALUE,
  MAX_SPIRIT_STRENGTH,
  MIN_SPIRIT_STRENGTH,
  MOMENT_CARDS,
  MOMENT_ID_PREFIX,
  REQUIRED_SPIRITS_PER_ERA,
  REQUIRED_TESTIMONIES_PER_SPIRIT,
  ROSTER,
  SOURCES,
  SPIRITS,
  SPIRIT_STRENGTHS,
  TIMELINE_END_YEAR,
  adultWindow,
  adultWindowFromYears,
  adultWindowsOverlap,
  deathYear,
  findMomentById,
  getSpiritsByEra,
  isMomentId,
  lifetimesOverlap,
  momentParticipants,
  momentSignedValue,
  momentSignedValueForCard,
  momentSlotAdjustment,
  seedToNumber,
  selectSpirits,
  validateAdversaries,
  validateMomentCards,
  validateRoster,
  type Adversary,
  type DateRange,
  type Era,
  type MomentCard,
  type Roster,
  type Spirit,
} from '../../src/TheRisingContent';

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;
type MutableRoster = DeepMutable<{ eras: readonly Era[]; spirits: readonly Spirit[] }>;

function mutableRoster(): MutableRoster {
  return JSON.parse(JSON.stringify({ eras: ERAS, spirits: SPIRITS })) as MutableRoster;
}

function errorCodes(result: ReturnType<typeof validateRoster>): string[] {
  return result.errors.map((error) => error.code);
}

type MutableAdversary = DeepMutable<Adversary>;

function mutableAdversaries(): MutableAdversary[] {
  return JSON.parse(JSON.stringify(ADVERSARIES)) as MutableAdversary[];
}

function adversaryErrorCodes(result: ReturnType<typeof validateAdversaries>): string[] {
  return result.errors.map((error) => error.code);
}

describe('TheRisingContent — roster completeness (AC1, AC5)', () => {
  it('defines seven era chapters', () => {
    expect(ERAS).toHaveLength(7);
    expect(new Set(ERAS.map((era) => era.id)).size).toBe(7);
  });

  it('provides at least three spirits in every era and at least 21 overall', () => {
    for (const era of ERAS) {
      expect(
        era.spiritIds.length,
        `era "${era.id}" must define at least ${REQUIRED_SPIRITS_PER_ERA} spirits`,
      ).toBeGreaterThanOrEqual(REQUIRED_SPIRITS_PER_ERA);
    }
    expect(SPIRITS.length).toBeGreaterThanOrEqual(ERAS.length * REQUIRED_SPIRITS_PER_ERA);
    expect(SPIRITS.length).toBeGreaterThanOrEqual(21);
  });

  it('gives every spirit a name, date range, era, reference and testimonies', () => {
    for (const spirit of SPIRITS) {
      expect(spirit.id.length, `spirit id for "${spirit.name}"`).toBeGreaterThan(0);
      expect(spirit.name.trim().length, `name for "${spirit.id}"`).toBeGreaterThan(0);
      expect(spirit.commonName.trim().length, `common name for "${spirit.id}"`).toBeGreaterThan(0);
      expect(spirit.summary.trim().length, `summary for "${spirit.id}"`).toBeGreaterThan(0);
      expect(spirit.dateRange.from, `from for "${spirit.id}"`).toBeLessThanOrEqual(spirit.dateRange.to);
      expect(spirit.dateRange.label.trim().length, `date label for "${spirit.id}"`).toBeGreaterThan(0);
      expect(spirit.primaryReference.id.length, `primary reference for "${spirit.id}"`).toBeGreaterThan(0);
      expect(spirit.testimonies.length).toBeGreaterThanOrEqual(REQUIRED_TESTIMONIES_PER_SPIRIT);
    }
  });

  it('lists every spirit in exactly one era, with no orphans', () => {
    const eraMembership = new Map<string, number>();
    for (const era of ERAS) {
      for (const spiritId of era.spiritIds) {
        eraMembership.set(spiritId, (eraMembership.get(spiritId) ?? 0) + 1);
      }
    }
    for (const spirit of SPIRITS) {
      expect(eraMembership.get(spirit.id), `spirit "${spirit.id}" must appear in one era`).toBe(1);
    }
    for (const spiritId of eraMembership.keys()) {
      expect(SPIRITS.some((spirit) => spirit.id === spiritId), `era references unknown "${spiritId}"`).toBe(true);
    }
  });

  it('declares each era spirit id in non-decreasing chronological order', () => {
    const byId = new Map(SPIRITS.map((spirit) => [spirit.id, spirit]));
    for (const era of ERAS) {
      const fromYears = era.spiritIds.map((id) => byId.get(id)?.dateRange.from ?? Number.NaN);
      for (let index = 1; index < fromYears.length; index += 1) {
        expect(fromYears[index], `era "${era.id}" order`).toBeGreaterThanOrEqual(fromYears[index - 1]);
      }
    }
  });

  it('passes its own validator with no errors', () => {
    const result = validateRoster(ROSTER);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

describe('TheRisingContent — source attribution (AC4)', () => {
  it('records well-formed sources keyed by their id', () => {
    const sources = Object.entries(SOURCES);
    expect(sources.length).toBeGreaterThan(0);
    for (const [key, source] of sources) {
      expect(source.id).toBe(key);
      expect(source.title.trim().length, `title for "${key}"`).toBeGreaterThan(0);
      expect(source.author.trim().length, `author for "${key}"`).toBeGreaterThan(0);
      expect(Number.isFinite(source.year), `year for "${key}"`).toBe(true);
      expect(['book', 'paper', 'archive']).toContain(source.kind);
    }
  });

  it('resolves every spirit reference and testimony citation', () => {
    for (const spirit of SPIRITS) {
      expect(SOURCES[spirit.primaryReference.id], `primary source for "${spirit.id}"`).toBeDefined();
      for (const [index, testimony] of spirit.testimonies.entries()) {
        expect(
          SOURCES[testimony.source.id],
          `testimony ${index} source for "${spirit.id}"`,
        ).toBeDefined();
      }
    }
  });

  it('cites every recorded source at least once (no orphan citations)', () => {
    const cited = new Set<string>();
    for (const spirit of SPIRITS) {
      cited.add(spirit.primaryReference.id);
      for (const testimony of spirit.testimonies) {
        cited.add(testimony.source.id);
      }
    }
    for (const sourceId of Object.keys(SOURCES)) {
      expect(cited.has(sourceId), `source "${sourceId}" is never cited`).toBe(true);
    }
  });

  it('flags a spirit with a missing or unknown primary reference', () => {
    const missing = mutableRoster();
    missing.spirits[0].primaryReference = { id: '' };
    expect(errorCodes(validateRoster(missing))).toContain('missing-primary-reference');

    const unknown = mutableRoster();
    unknown.spirits[0].primaryReference = { id: 'not-a-source' };
    expect(errorCodes(validateRoster(unknown))).toContain('unknown-source');
  });
});

describe('TheRisingContent — testimony structure (AC2, AC5)', () => {
  it('gives every testimony a question, an answer and a source citation', () => {
    for (const spirit of SPIRITS) {
      for (const [index, testimony] of spirit.testimonies.entries()) {
        expect(testimony.question.trim(), `question ${index} for "${spirit.id}"`).not.toBe('');
        expect(testimony.question.trim().endsWith('?'), `question ${index} for "${spirit.id}"`).toBe(true);
        expect(testimony.answer.trim().length, `answer ${index} for "${spirit.id}"`).toBeGreaterThan(20);
        expect(testimony.source.id.trim().length, `source ${index} for "${spirit.id}"`).toBeGreaterThan(0);
      }
    }
  });

  it('flags too few testimonies', () => {
    const roster = mutableRoster();
    roster.spirits[0].testimonies = roster.spirits[0].testimonies.slice(0, 2);
    expect(errorCodes(validateRoster(roster))).toContain('too-few-testimonies');
  });

  it('flags an empty question or answer', () => {
    const roster = mutableRoster();
    roster.spirits[0].testimonies[0].question = '   ';
    expect(errorCodes(validateRoster(roster))).toContain('invalid-testimony');
  });

  it('flags a testimony with no source citation', () => {
    const roster = mutableRoster();
    roster.spirits[0].testimonies[0].source = { id: '' };
    expect(errorCodes(validateRoster(roster))).toContain('missing-testimony-source');
  });

  it('flags a testimony citing an unknown source', () => {
    const roster = mutableRoster();
    roster.spirits[0].testimonies[0].source = { id: 'ghost-source' };
    expect(errorCodes(validateRoster(roster))).toContain('unknown-source');
  });
});

describe('TheRisingContent — date and identity validation (AC2, AC5)', () => {
  it('flags an era whose spirits are out of chronological order', () => {
    const roster = mutableRoster();
    const era = roster.eras[0];
    era.spiritIds = [...era.spiritIds].reverse();
    expect(errorCodes(validateRoster(roster))).toContain('era-dates-not-chronological');
  });

  it('flags an inverted date range', () => {
    const roster = mutableRoster();
    roster.spirits[0].dateRange = { from: 1200, to: 1100, label: '1200–1100' };
    expect(errorCodes(validateRoster(roster))).toContain('invalid-date-range');
  });

  it('flags duplicate spirit ids', () => {
    const roster = mutableRoster();
    roster.spirits[1].id = roster.spirits[0].id;
    expect(errorCodes(validateRoster(roster))).toContain('duplicate-id');
  });

  it('flags duplicate era ids', () => {
    const roster = mutableRoster();
    roster.eras[1].id = roster.eras[0].id;
    expect(errorCodes(validateRoster(roster))).toContain('duplicate-era-id');
  });

  it('flags an empty name', () => {
    const roster = mutableRoster();
    roster.spirits[0].name = '   ';
    expect(errorCodes(validateRoster(roster))).toContain('empty-name');
  });

  it('flags an era with too few spirits', () => {
    const roster = mutableRoster();
    roster.eras[0].spiritIds = roster.eras[0].spiritIds.slice(0, 2);
    expect(errorCodes(validateRoster(roster))).toContain('era-too-few-spirits');
  });

  it('flags a spirit bound to an unknown era', () => {
    const roster = mutableRoster();
    roster.spirits[0].eraId = 'no-such-era';
    expect(errorCodes(validateRoster(roster))).toContain('unknown-era');
  });

  it('flags an empty roster', () => {
    expect(validateRoster({ eras: [], spirits: [] }).ok).toBe(false);
    expect(errorCodes(validateRoster({ eras: [], spirits: [] }))).toContain('empty-roster');
  });
});

describe('TheRisingContent — deterministic roster loading (AC3, AC5)', () => {
  it('returns the grouped spirits of an era in declared order', () => {
    for (const era of ERAS) {
      expect(getSpiritsByEra(era.id).map((spirit) => spirit.id)).toEqual([...era.spiritIds]);
    }
    expect(getSpiritsByEra('missing-era')).toEqual([]);
  });

  it('draws the same subset for the same seed', () => {
    const first = selectSpirits(2024, 7).map((spirit) => spirit.id);
    const second = selectSpirits(2024, 7).map((spirit) => spirit.id);
    expect(first).toEqual(second);
    expect(first).toHaveLength(7);
  });

  it('draws the same subset for the same string seed', () => {
    const first = selectSpirits('rising-1916', 5).map((spirit) => spirit.id);
    const second = selectSpirits('rising-1916', 5).map((spirit) => spirit.id);
    expect(first).toEqual(second);
  });

  it('produces different subsets for different seeds', () => {
    const first = selectSpirits(1, 6).map((spirit) => spirit.id);
    const second = selectSpirits(2, 6).map((spirit) => spirit.id);
    expect(first).not.toEqual(second);
  });

  it('returns unique spirits drawn only from the roster', () => {
    const rosterIds = new Set(SPIRITS.map((spirit) => spirit.id));
    const drawn = selectSpirits(99, 10);
    expect(drawn).toHaveLength(10);
    expect(new Set(drawn.map((spirit) => spirit.id)).size).toBe(10);
    for (const spirit of drawn) {
      expect(rosterIds.has(spirit.id)).toBe(true);
    }
  });

  it('does not mutate the source roster', () => {
    const before = SPIRITS.map((spirit) => spirit.id);
    selectSpirits(12345, SPIRITS.length);
    expect(SPIRITS.map((spirit) => spirit.id)).toEqual(before);
  });

  it('clamps the requested count to the roster bounds', () => {
    expect(selectSpirits(5, 0)).toEqual([]);
    expect(selectSpirits(5, -3)).toEqual([]);
    expect(selectSpirits(5, SPIRITS.length + 100)).toHaveLength(SPIRITS.length);
  });

  it('hashes seeds deterministically to a 32-bit integer', () => {
    expect(seedToNumber('rising-1916')).toBe(seedToNumber('rising-1916'));
    expect(seedToNumber('rising-1916')).not.toBe(seedToNumber('rising-1619'));
    expect(Number.isInteger(seedToNumber('rising-1916'))).toBe(true);
    expect(seedToNumber(42)).toBe(42);
    expect(seedToNumber(42.9)).toBe(42);
  });
});

describe('TheRisingContent — spirit strength (RISE-0MV75X0CS0059QL1)', () => {
  it('gives every spirit an explicit strength in the 1–3 range', () => {
    for (const spirit of ROSTER.spirits) {
      expect(Number.isInteger(spirit.strength)).toBe(true);
      expect(spirit.strength).toBeGreaterThanOrEqual(1);
      expect(spirit.strength).toBeLessThanOrEqual(3);
    }
  });

  it('mixes the strength values so face-offs are not trivial', () => {
    const values = new Set(ROSTER.spirits.map((spirit) => spirit.strength));
    expect(values.size).toBeGreaterThan(1);
  });

  it('mixes the spirit death years across the timeline (dates kept)', () => {
    const years = new Set(ROSTER.spirits.map((spirit) => spirit.dateRange.to));
    expect(years.size).toBeGreaterThan(1);
    for (const spirit of ROSTER.spirits) {
      expect(spirit.dateRange.to).toBeGreaterThanOrEqual(spirit.dateRange.from);
    }
  });

  it('validates the roster including the strength range', () => {
    const result = validateRoster(ROSTER);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects an out-of-range spirit strength', () => {
    const bad = {
      ...ROSTER,
      spirits: ROSTER.spirits.map((spirit, handled) =>
        handled === 0 ? { ...spirit, strength: 0 as never } : spirit,
      ),
    };
    const result = validateRoster(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].code).toBe('invalid-spirit-strength');
    }
  });
});

/**
 * The shipped spirit-strength values exactly as they stood in the inline
 * `SPIRIT_PROFILES`/`SPIRITS` array before the data-file refactor
 * (RISE-0MVPZ300R005GL6G). Keeping the table pins the values the balance pass
 * started from: the move itself was value-preserving, and the only differences
 * between this baseline and `src/data/spirit-strengths.json` are the 16
 * re-assignments documented in {@link BALANCE_PASS_SPIRIT_REASSIGNMENT}.
 *
 * `tom-clarke` was added after the refactor by the content-rebalance
 * (RISE-0MW2VG0CN0065SOT) with the authored value that shipped; the balance
 * re-solve at the 67-card target (138) left it unchanged, so it needs no
 * re-assignment entry. `pat-nally` was added by the Pat Nally / W. E. Forster
 * pair (RISE-0MXVURZJ8006UWA7) at the authored strength 2 that shipped; the
 * 68-card target (140) leaves it unchanged, so it likewise needs no
 * re-assignment entry.
 */
const PRE_REFACTOR_SPIRIT_STRENGTHS: Readonly<Record<string, number>> = {
  'diarmait-mac-murchada': 2,
  'ruaidri-ua-conchobair': 3,
  'richard-de-clare-strongbow': 3,
  'aoife-mac-murrough': 1,
  'john-de-courcy': 3,
  'cathal-crobhdearg': 2,
  'hugh-de-lacy': 2,
  'finghin-mac-carthaigh': 2,
  'richard-de-burgh': 3,
  'art-macmurrough-kavanagh': 2,
  'grace-omalley': 3,
  'hugh-oneill': 3,
  'edward-bruce': 3,
  'james-butler-ormond': 2,
  'gearaid-mor-fitzgerald': 3,
  'silken-thomas': 2,
  'sorley-boy-macdonnell': 3,
  'shane-oneill': 3,
  'fiach-mchugh-obyrne': 3,
  'hugh-roe-odonnell': 3,
  'rory-odonnell': 1,
  'owen-roe-oneill': 3,
  'patrick-sarsfield': 2,
  'geoffrey-keating': 1,
  'felim-oneill-kinard': 2,
  'maire-rua-obrien': 2,
  'dubhaltach-mac-fhirbhisigh': 1,
  'richard-talbot-tyrconnell': 3,
  'daibhidh-o-bruadair': 1,
  'jonathan-swift': 1,
  'lord-edward-fitzgerald': 2,
  'wolfe-tone': 3,
  'turlough-ocarolan': 2,
  'aogan-o-rahaille': 1,
  'art-o-laoghaire': 2,
  'eibhlin-dubh-ni-chonaill': 1,
  'brian-merriman': 1,
  'father-john-murphy': 2,
  'daniel-oconnell': 2,
  'asenath-nicholson': 1,
  'thomas-davis': 1,
  'michael-dwyer': 2,
  'robert-emmet': 2,
  'anne-devlin': 1,
  'william-smith-obrien': 2,
  'james-fintan-lalor': 1,
  'john-mitchel': 2,
  'margaret-aylward': 1,
  'james-stephens': 2,
  'michael-davitt': 2,
  'charles-stewart-parnell': 3,
  'maud-gonne': 2,
  'john-omahony': 2,
  'thomas-francis-meagher': 3,
  'jeremiah-odonovan-rossa': 3,
  'john-devoy': 2,
  'fanny-parnell': 1,
  'anna-parnell': 2,
  'pat-nally': 2,
  'james-connolly': 3,
  'constance-markievicz': 2,
  'patrick-pearse': 3,
  'lady-augusta-gregory': 1,
  'tom-clarke': 2,
  'wb-yeats': 1,
  'eva-gore-booth': 1,
  'roger-casement': 3,
  'james-larkin': 3,
};

/**
 * The 19 spirit strengths re-assigned from the pre-refactor baseline — the
 * balance pass (RISE-0MVPZ33MJ002CRJC) plus the later Lady Augusta Gregory
 * retune (RISE-0MX4ITRMY009I1GH) that raised Gregory to 3 and demoted both
 * James Larkin and Patrick Pearse to 2 so both decks stay at 138 points — each
 * with the pre-balance value it superseded.
 *
 * `npm run balance:strength -- --write` produced the balance pass from the
 * ranked priorities: equal deck totals (136/136) first, then a bell curve in
 * every era chapter on both sides, then a women's mean 0 < delta <= 0.5 above
 * the men's, then the direction rule (increases on female cards, decreases on
 * male ones), then fewest cards changed. Seventeen of the nineteen changes
 * follow the direction rule outright; the seven male cards that gain strength
 * across both decks (two spirits here — `dubhaltach-mac-fhirbhisigh` and
 * `brian-merriman` — and five adversaries) are forced, because those
 * chapters' only low-strength cards are male and the per-era bell curve
 * outranks the direction rule. The solver minimises such violations rather
 * than eliminating them.
 */
const BALANCE_PASS_SPIRIT_REASSIGNMENT: Readonly<
  Record<string, { readonly from: number; readonly to: number }>
> = {
  'ruaidri-ua-conchobair': { from: 3, to: 1 },
  'edward-bruce': { from: 3, to: 1 },
  'gearaid-mor-fitzgerald': { from: 3, to: 1 },
  'sorley-boy-macdonnell': { from: 3, to: 2 },
  'shane-oneill': { from: 3, to: 2 },
  'fiach-mchugh-obyrne': { from: 3, to: 2 },
  'dubhaltach-mac-fhirbhisigh': { from: 1, to: 2 },
  'eibhlin-dubh-ni-chonaill': { from: 1, to: 3 },
  'brian-merriman': { from: 1, to: 3 },
  'anne-devlin': { from: 1, to: 3 },
  'asenath-nicholson': { from: 1, to: 3 },
  'margaret-aylward': { from: 1, to: 3 },
  'john-omahony': { from: 2, to: 1 },
  'roger-casement': { from: 3, to: 2 },
  'james-connolly': { from: 3, to: 2 },
  'eva-gore-booth': { from: 1, to: 2 },
  'lady-augusta-gregory': { from: 1, to: 3 },
  'james-larkin': { from: 3, to: 2 },
  'patrick-pearse': { from: 3, to: 2 },
  // Added by the 68-card retune (RISE-0MXVURZJ8006UWA7): two within-chapter
  // swaps — the Fenians chapter's third 3-strength slot passes to the new
  // `pat-nally` card, and the Plantation chapter's third 3-strength slot moves
  // to Felim O'Neill — which restore the pinned strategic reading to the
  // accepted balance envelope without changing either chapter's shape or
  // points.
  'pat-nally': { from: 2, to: 3 },
  'charles-stewart-parnell': { from: 3, to: 2 },
  'felim-oneill-kinard': { from: 2, to: 3 },
  'richard-talbot-tyrconnell': { from: 3, to: 2 },
};

/** The committed data file parsed straight from disk (not the typed import). */
const SPIRIT_STRENGTHS_FILE = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../src/data/spirit-strengths.json', import.meta.url)),
    'utf-8',
  ),
) as Record<string, unknown>;

describe('TheRisingContent — spirit strength data file (RISE-0MVPZ300R005GL6G)', () => {
  const rosterIds = SPIRITS.map((spirit) => spirit.id);

  it('authors exactly the shipped roster ids in src/data/spirit-strengths.json', () => {
    expect(rosterIds).toHaveLength(SPIRITS.length);
    expect(Object.keys(SPIRIT_STRENGTHS_FILE).sort()).toEqual([...rosterIds].sort());
    expect(Object.keys(SPIRIT_STRENGTHS).sort()).toEqual([...rosterIds].sort());
  });

  it('re-assigns exactly the documented spirit strengths (balance pass)', () => {
    // The committed table must differ from the pre-refactor baseline in exactly
    // the documented cards, and by exactly the documented amounts: an
    // undocumented edit, a silent revert or a half-applied re-assignment fails
    // here. The resulting totals, bell curves and gender tilt are guarded by
    // `TheRisingBalanceGuard.test.ts`.
    const actual: Record<string, { from: number; to: number }> = {};
    for (const [id, strength] of Object.entries(SPIRIT_STRENGTHS_FILE)) {
      const from = PRE_REFACTOR_SPIRIT_STRENGTHS[id];
      if (from === undefined) {
        throw new Error(`The baseline has no pre-refactor strength for "${id}".`);
      }
      if (from !== strength) {
        actual[id] = { from, to: strength as number };
      }
    }

    expect(actual).toEqual(BALANCE_PASS_SPIRIT_REASSIGNMENT);
  });

  it('merges the data-file values into every roster spirit (public shape unchanged)', () => {
    for (const spirit of SPIRITS) {
      expect(spirit.strength, `strength for "${spirit.id}"`).toBe(SPIRIT_STRENGTHS[spirit.id]);
      expect(Number.isInteger(spirit.strength)).toBe(true);
      expect(spirit.strength).toBeGreaterThanOrEqual(MIN_SPIRIT_STRENGTH);
      expect(spirit.strength).toBeLessThanOrEqual(MAX_SPIRIT_STRENGTH);
    }
  });

  it('rejects an out-of-range data value with invalid-spirit-strength', () => {
    const targetId = rosterIds[0];
    const roster = mutableRoster();
    roster.spirits[0].strength = 5 as never;
    const strengths = { ...SPIRIT_STRENGTHS, [targetId]: 5 as never };
    const result = validateRoster(roster, SOURCES, strengths);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, targetId)).toContain('invalid-spirit-strength');
  });

  it('fails loudly when a roster id has no data-file entry (missing-spirit-strength)', () => {
    const targetId = rosterIds[0];
    const strengths = { ...SPIRIT_STRENGTHS } as Record<string, unknown>;
    delete strengths[targetId];
    const result = validateRoster(ROSTER, SOURCES, strengths as never);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, targetId)).toContain('missing-spirit-strength');
    // A missing entry is reported distinctly, not as an out-of-range value.
    expect(spiritErrorCodes(result, targetId)).not.toContain('invalid-spirit-strength');
  });

  it('fails loudly when the data file has an entry with no roster id (unknown-spirit-strength)', () => {
    const strengths = { ...SPIRIT_STRENGTHS, 'ghost-spirit': 2 as never };
    const result = validateRoster(ROSTER, SOURCES, strengths);
    expect(result.ok).toBe(false);
    expect(errorCodes(result)).toContain('unknown-spirit-strength');
  });
});

describe('TheRisingContent — death-year helper (F3 AC1/AC4)', () => {
  it('exposes the death year for every spirit in the roster', () => {
    expect(SPIRITS.length).toBeGreaterThanOrEqual(22);
    for (const spirit of SPIRITS) {
      expect(deathYear(spirit), `death year for "${spirit.id}"`).toBe(spirit.dateRange.to);
    }
  });

  it('exposes the death year for every adversary in the deck', () => {
    expect(ADVERSARIES.length).toBeGreaterThanOrEqual(22);
    for (const adversary of ADVERSARIES) {
      expect(deathYear(adversary), `death year for "${adversary.id}"`).toBe(adversary.dateRange.to);
    }
  });

  it('is the upper bound of the documented date range (death dates kept)', () => {
    for (const spirit of SPIRITS) {
      expect(deathYear(spirit)).toBeGreaterThanOrEqual(spirit.dateRange.from);
    }
    for (const adversary of ADVERSARIES) {
      expect(deathYear(adversary)).toBeGreaterThanOrEqual(adversary.dateRange.from);
    }
  });
});

describe('TheRisingContent — adversary deck completeness (AC1–AC4)', () => {
  it('exports one adversary per spirit, matching era for era', () => {
    expect(ADVERSARIES).toHaveLength(SPIRITS.length);
    const spiritsPerEra = new Map<string, number>();
    for (const spirit of SPIRITS) {
      spiritsPerEra.set(spirit.eraId, (spiritsPerEra.get(spirit.eraId) ?? 0) + 1);
    }
    const adversariesPerEra = new Map<string, number>();
    for (const adversary of ADVERSARIES) {
      adversariesPerEra.set(adversary.eraId, (adversariesPerEra.get(adversary.eraId) ?? 0) + 1);
    }
    expect([...adversariesPerEra.entries()].sort()).toEqual([...spiritsPerEra.entries()].sort());
  });

  it('gives every adversary a name, common name, summary and paired counter', () => {
    for (const adversary of ADVERSARIES) {
      expect(adversary.id.length, `id for "${adversary.name}"`).toBeGreaterThan(0);
      expect(adversary.name.trim(), `name for "${adversary.id}"`).not.toBe('');
      expect(adversary.commonName.trim(), `common name for "${adversary.id}"`).not.toBe('');
      expect(adversary.summary.trim(), `summary for "${adversary.id}"`).not.toBe('');
      expect(adversary.counterSpiritId.trim(), `counter for "${adversary.id}"`).not.toBe('');
    }
  });

  it('keeps every death year inside the 1169–1916 timeline', () => {
    for (const adversary of ADVERSARIES) {
      // A birth year legitimately precedes the timeline start (Henry II, b. 1133);
      // the timeline bounds the death year — the clock's chronological key.
      expect(adversary.dateRange.to, `to for "${adversary.id}"`).toBeLessThanOrEqual(TIMELINE_END_YEAR);
      expect(adversary.dateRange.from, `from < to for "${adversary.id}"`).toBeLessThan(
        adversary.dateRange.to,
      );
      expect(adversary.dateRange.label.trim(), `label for "${adversary.id}"`).not.toBe('');
    }
  });

  it('keeps every strength within the declared bounds', () => {
    for (const adversary of ADVERSARIES) {
      expect(adversary.strength, `strength for "${adversary.id}"`).toBeGreaterThanOrEqual(
        MIN_ADVERSARY_STRENGTH,
      );
      expect(adversary.strength, `strength for "${adversary.id}"`).toBeLessThanOrEqual(
        MAX_ADVERSARY_STRENGTH,
      );
      expect(Number.isInteger(adversary.strength), `integer strength for "${adversary.id}"`).toBe(true);
    }
  });
});

describe('TheRisingContent — adversary bijection and sources (AC3, AC4)', () => {
  it('pairs every spirit with exactly one adversary', () => {
    const counters = ADVERSARIES.map((adversary) => adversary.counterSpiritId);
    expect(new Set(counters).size).toBe(ADVERSARIES.length);
    const spiritIds = new Set(SPIRITS.map((spirit) => spirit.id));
    for (const counter of counters) {
      expect(spiritIds.has(counter), `counter "${counter}" must be a spirit`).toBe(true);
    }
    for (const spirit of SPIRITS) {
      expect(counters.filter((counter) => counter === spirit.id)).toHaveLength(1);
    }
  });

  it('pairs every adversary with a distinct figure from its counter spirit', () => {
    const byId = new Map(SPIRITS.map((spirit) => [spirit.id, spirit]));
    for (const adversary of ADVERSARIES) {
      const spirit = byId.get(adversary.counterSpiritId)!;
      expect(spirit, `counter spirit for "${adversary.id}"`).toBeDefined();
      expect(adversary.id, `"${adversary.id}" must not reuse its spirit's id`).not.toBe(
        spirit.id,
      );
      expect(
        adversary.name.trim().toLowerCase(),
        `"${adversary.id}" must not be the same figure as its counter spirit`,
      ).not.toBe(spirit.name.trim().toLowerCase());
    }
  });

  it('overlaps each adversary with its canonical counter spirit', () => {
    const byId = new Map(SPIRITS.map((spirit) => [spirit.id, spirit]));
    for (const adversary of ADVERSARIES) {
      const spirit = byId.get(adversary.counterSpiritId);
      expect(spirit, `counter spirit for "${adversary.id}"`).toBeDefined();
      const overlaps =
        adversary.dateRange.from <= spirit!.dateRange.to && spirit!.dateRange.from <= adversary.dateRange.to;
      expect(overlaps, `"${adversary.id}" must overlap "${adversary.counterSpiritId}"`).toBe(true);
    }
  });

  it('resolves every adversary primary reference', () => {
    for (const adversary of ADVERSARIES) {
      expect(SOURCES[adversary.primaryReference.id], `source for "${adversary.id}"`).toBeDefined();
    }
  });

  it('passes its own validator with no errors', () => {
    const result = validateAdversaries(ADVERSARIES, SPIRITS, SOURCES);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

describe('TheRisingContent — adversary validation failures (AC5, AC6)', () => {
  it('flags duplicate adversary ids', () => {
    const deck = mutableAdversaries();
    deck[1].id = deck[0].id;
    expect(adversaryErrorCodes(validateAdversaries(deck, SPIRITS, SOURCES))).toContain('duplicate-id');
  });

  it('flags an unknown era', () => {
    const deck = mutableAdversaries();
    deck[0].eraId = 'no-such-era';
    expect(adversaryErrorCodes(validateAdversaries(deck, SPIRITS, SOURCES))).toContain('unknown-era');
  });

  it('flags a missing or unknown primary reference', () => {
    const missing = mutableAdversaries();
    missing[0].primaryReference = { id: '' };
    expect(adversaryErrorCodes(validateAdversaries(missing, SPIRITS, SOURCES))).toContain(
      'missing-primary-reference',
    );

    const unknown = mutableAdversaries();
    unknown[0].primaryReference = { id: 'not-a-source' };
    expect(adversaryErrorCodes(validateAdversaries(unknown, SPIRITS, SOURCES))).toContain('unknown-source');
  });

  it('flags an out-of-range strength', () => {
    const tooStrong = mutableAdversaries();
    Object.assign(tooStrong[0], { strength: MAX_ADVERSARY_STRENGTH + 1 });
    expect(adversaryErrorCodes(validateAdversaries(tooStrong, SPIRITS, SOURCES))).toContain(
      'invalid-strength',
    );

    const tooWeak = mutableAdversaries();
    Object.assign(tooWeak[0], { strength: MIN_ADVERSARY_STRENGTH - 1 });
    expect(adversaryErrorCodes(validateAdversaries(tooWeak, SPIRITS, SOURCES))).toContain('invalid-strength');
  });

  it('flags a death year outside the timeline (a birth year may precede it)', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: 1100, to: 2000, label: '1100–2000' };
    expect(adversaryErrorCodes(validateAdversaries(deck, SPIRITS, SOURCES))).toContain('date-out-of-range');
  });

  it('flags an inverted date range', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: 1200, to: 1100, label: '1200–1100' };
    expect(adversaryErrorCodes(validateAdversaries(deck, SPIRITS, SOURCES))).toContain('invalid-date-range');
  });

  it('flags an empty name or summary', () => {
    const emptyName = mutableAdversaries();
    emptyName[0].name = '   ';
    expect(adversaryErrorCodes(validateAdversaries(emptyName, SPIRITS, SOURCES))).toContain('empty-name');

    const emptySummary = mutableAdversaries();
    emptySummary[0].summary = '   ';
    expect(adversaryErrorCodes(validateAdversaries(emptySummary, SPIRITS, SOURCES))).toContain(
      'empty-summary',
    );
  });

  it('flags a missing or unknown counter spirit', () => {
    const missing = mutableAdversaries();
    missing[0].counterSpiritId = '';
    expect(adversaryErrorCodes(validateAdversaries(missing, SPIRITS, SOURCES))).toContain(
      'missing-counter-spirit',
    );

    const unknown = mutableAdversaries();
    unknown[0].counterSpiritId = 'not-a-spirit';
    expect(adversaryErrorCodes(validateAdversaries(unknown, SPIRITS, SOURCES))).toContain(
      'unknown-counter-spirit',
    );
  });

  it('flags a non-bijective counter mapping (duplicate and unpaired)', () => {
    const duplicate = mutableAdversaries();
    duplicate[1].counterSpiritId = duplicate[0].counterSpiritId;
    const duplicateCodes = adversaryErrorCodes(validateAdversaries(duplicate, SPIRITS, SOURCES));
    expect(duplicateCodes).toContain('duplicate-counter-spirit');
    expect(duplicateCodes).toContain('unpaired-spirit');

    const shortDeck = mutableAdversaries();
    const removed = shortDeck.pop()!;
    expect(removed.id.length).toBeGreaterThan(0);
    expect(adversaryErrorCodes(validateAdversaries(shortDeck, SPIRITS, SOURCES))).toContain('unpaired-spirit');
  });

  it('flags an empty deck', () => {
    const result = validateAdversaries([], SPIRITS, SOURCES);
    expect(result.ok).toBe(false);
    expect(adversaryErrorCodes(result)).toContain('empty-deck');
  });
});

// ── Adult-window coexistence predicate (coexistence spec AC1, AC2) ──────────

/**
 * A minimal spirit fixture carrying a chosen birth and death year, so the
 * boundary and empty-window cases do not depend on shipped data drifting.
 */
function windowFigure(birthYear: number, deathYear: number, id: string): Spirit {
  return {
    ...SPIRITS[0],
    id,
    dateRange: {
      from: birthYear,
      to: deathYear,
      label: `c. ${birthYear}–${deathYear}`,
      birthEstimated: true,
    },
  };
}

/**
 * Synthetic windows used by the boundary cases. Under the decided window
 * (`[birth + 20, death]`, RISE-0MVXW2HRT000GO5E) they are:
 * - `fixture-a`: [1202, 1230]
 * - `fixture-b`: [1230, 1260] (touches `fixture-a` at exactly 1230)
 * - `fixture-c`: [1231, 1260] (one-year gap after `fixture-a`)
 * - `fixture-d`: [1220, 1217] (empty: died at 17)
 */
const WINDOW_FIXTURES: readonly Spirit[] = [
  windowFigure(1182, 1230, 'fixture-a'),
  windowFigure(1210, 1260, 'fixture-b'),
  windowFigure(1211, 1260, 'fixture-c'),
  windowFigure(1200, 1217, 'fixture-d'),
];

const WINDOW_ROSTER: Roster = { eras: [], spirits: [...WINDOW_FIXTURES] };

describe('TheRisingContent — adult window (coexistence spec AC1)', () => {
  it('uses the documented adult age and no upper age bound', () => {
    expect(ADULT_AGE_MIN).toBe(20);
    // The retired upper bound no longer participates in the window arithmetic:
    // a long-lived figure's window ends at its death year, not at `birth + 70`.
    expect(adultWindowFromYears(1400, 1490)).toEqual({ from: 1420, to: 1490 });
  });

  it.each([
    { name: 'documented birth and death years', birth: 1133, death: 1189, from: 1153, to: 1189 },
    { name: 'a death shortly after adulthood', birth: 1182, death: 1230, from: 1202, to: 1230 },
    { name: 'a death before adulthood (empty window)', birth: 1200, death: 1217, from: 1220, to: 1217 },
    { name: 'a figure who lived past seventy (no upper clamp)', birth: 1400, death: 1490, from: 1420, to: 1490 },
    { name: 'a death after the maximum adult age', birth: 1792, death: 1855, from: 1812, to: 1855 },
  ])('computes the window for $name', ({ birth, death, from, to }) => {
    expect(adultWindowFromYears(birth, death)).toEqual({ from, to });
  });

  it('resolves a shipped figure id to its adult window', () => {
    // Henry II (b. 1133, d. 1189): adult from his twentieth year (1153) until
    // his death in 1189.
    expect(adultWindow('henry-ii')).toEqual({ from: 1153, to: 1189 });
  });

  it('returns null for an unknown figure id (documented, never throws)', () => {
    expect(adultWindow('no-such-figure')).toBeNull();
  });
});

// ── The one "contemporary" definition (RISE-0MVSRU9I8005A4PU) ───────────────
//
// Every overlap in the game — the contested-slot rule, the same-side stacking
// rule and the id-keyed `lifetimesOverlap` — reads this one helper, so the
// boundary and empty-window behaviour can only be defined once.

describe('TheRisingContent — adultWindowsOverlap (one definition of contemporary)', () => {
  it.each([
    { name: 'a clear overlap', a: { from: 1151, to: 1189 }, b: { from: 1116, to: 1198 }, overlaps: true },
    { name: 'a shared boundary year (inclusive)', a: { from: 1418, to: 1440 }, b: { from: 1440, to: 1490 }, overlaps: true },
    { name: 'windows one year apart', a: { from: 1418, to: 1440 }, b: { from: 1441, to: 1490 }, overlaps: false },
    { name: 'disjoint centuries', a: { from: 1151, to: 1189 }, b: { from: 1810, to: 1855 }, overlaps: false },
    { name: 'a contained window', a: { from: 1151, to: 1189 }, b: { from: 1160, to: 1170 }, overlaps: true },
    { name: 'an empty window on the left', a: { from: 1218, to: 1217 }, b: { from: 1151, to: 1189 }, overlaps: false },
    { name: 'an empty window on the right', a: { from: 1151, to: 1189 }, b: { from: 1218, to: 1217 }, overlaps: false },
  ])('$name', ({ a, b, overlaps }) => {
    expect(adultWindowsOverlap(a, b)).toBe(overlaps);
    // Symmetric: the rule never depends on argument order.
    expect(adultWindowsOverlap(b, a)).toBe(overlaps);
  });

  it('agrees with lifetimesOverlap for every fixture pair (one rule, two adapters)', () => {
    const fixtures = WINDOW_ROSTER.spirits;
    for (const first of fixtures) {
      for (const second of fixtures) {
        const byWindow = adultWindowsOverlap(
          adultWindowFromYears(first.dateRange.from, first.dateRange.to),
          adultWindowFromYears(second.dateRange.from, second.dateRange.to),
        );
        expect(lifetimesOverlap(first.id, second.id, WINDOW_ROSTER)).toBe(byWindow);
      }
    }
  });
});

describe('TheRisingContent — lifetimesOverlap (coexistence spec AC1)', () => {
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly a: string;
    readonly b: string;
    readonly overlaps: boolean;
    readonly roster?: Roster;
  }> = [
    {
      name: 'clear overlap: Henry II (b. 1133, d. 1189) and Ruaidrí (b. 1116, d. 1198)',
      a: 'henry-ii',
      b: 'ruaidri-ua-conchobair',
      overlaps: true,
    },
    {
      name: 'disjoint centuries: Henry II and Asenath Nicholson (b. 1792, d. 1855)',
      a: 'henry-ii',
      b: 'asenath-nicholson',
      overlaps: false,
    },
    {
      name: 'windows touching at exactly one shared year count as overlap',
      a: 'fixture-a',
      b: 'fixture-b',
      overlaps: true,
      roster: WINDOW_ROSTER,
    },
    {
      name: 'windows one year apart do not overlap',
      a: 'fixture-a',
      b: 'fixture-c',
      overlaps: false,
      roster: WINDOW_ROSTER,
    },
    {
      name: 'an empty adult window never coexists',
      a: 'fixture-d',
      b: 'fixture-a',
      overlaps: false,
      roster: WINDOW_ROSTER,
    },
    {
      name: 'an unknown figure id never coexists (documented false, never throws)',
      a: 'no-such-figure',
      b: 'henry-ii',
      overlaps: false,
    },
  ];

  for (const coexistenceCase of cases) {
    it(coexistenceCase.name, () => {
      const roster = coexistenceCase.roster ?? ROSTER;
      expect(lifetimesOverlap(coexistenceCase.a, coexistenceCase.b, roster)).toBe(
        coexistenceCase.overlaps,
      );
      expect(lifetimesOverlap(coexistenceCase.b, coexistenceCase.a, roster)).toBe(
        coexistenceCase.overlaps,
      );
    });
  }

  it('is deterministic: the same inputs always give the same result', () => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      expect(adultWindow('henry-ii')).toEqual({ from: 1153, to: 1189 });
      expect(lifetimesOverlap('henry-ii', 'ruaidri-ua-conchobair')).toBe(true);
      expect(lifetimesOverlap('henry-ii', 'asenath-nicholson')).toBe(false);
    }
  });

  it('answers without a DOM (the content module is renderer-free)', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof window).toBe('undefined');
    expect(lifetimesOverlap('henry-ii', 'ruaidri-ua-conchobair')).toBe(true);
  });
});

// ── Birth-year data contract (coexistence spec AC3) ─────────────────────────

describe('TheRisingContent — birth-year contract (AC3)', () => {
  const figures: ReadonlyArray<{ readonly id: string; readonly dateRange: DateRange }> = [
    ...SPIRITS,
    ...ADVERSARIES,
  ];

  it('defaults birthEstimated to false for documented birth years', () => {
    const documented = figures.filter((figure) => !figure.dateRange.label.startsWith('c. '));
    expect(documented.length).toBeGreaterThan(0);
    for (const figure of documented) {
      expect(figure.dateRange.birthEstimated ?? false, `"${figure.id}"`).toBe(false);
    }
  });

  it('marks every estimated birth year with a c. label prefix', () => {
    const estimated = figures.filter((figure) => figure.dateRange.birthEstimated === true);
    expect(estimated.length).toBeGreaterThan(0);
    for (const figure of estimated) {
      expect(
        figure.dateRange.label.startsWith(`c. ${figure.dateRange.from}`),
        `"${figure.id}" must display its estimated birth year circa-marked`,
      ).toBe(true);
    }
  });

  it('flags every circa-marked birth year as estimated', () => {
    const circaMarked = figures.filter((figure) => figure.dateRange.label.startsWith('c. '));
    expect(circaMarked.length).toBeGreaterThan(0);
    for (const figure of circaMarked) {
      expect(
        figure.dateRange.birthEstimated,
        `"${figure.id}" displays a circa-marked birth year and must be flagged as estimated`,
      ).toBe(true);
    }
  });

  it('gives every shipped figure a non-empty adult window', () => {
    for (const figure of figures) {
      expect(adultWindow(figure.id), `"${figure.id}" must resolve`).not.toBeNull();
      const window = adultWindow(figure.id)!;
      expect(window.from, `"${figure.id}" adult window`).toBeLessThanOrEqual(window.to);
    }
  });
});

// ── Birth-year sweep corrections (RISE-0MVLKAHE5002GKNX) ─────────────────────
//
// Each row records a birth year the 2026 web sweep corrected after checking the
// figure's sources: a period marker that had been stored as a birth year, a
// wrong namesake's year, or an unsourced year replaced by the agreed
// `death − 50` fallback. Pinning them here stops the defects from creeping back
// into the shipped data. The circa/estimate label contract itself is covered by
// the birth-year contract block above.

describe('TheRisingContent — verified birth-year sweep corrections', () => {
  const byId = new Map<string, DateRange>(
    [...SPIRITS, ...ADVERSARIES].map((figure) => [figure.id, figure.dateRange]),
  );

  it.each([
    // A non-birth year had been recorded as the birth year.
    { id: 'thomas-de-clare', from: 1245, estimated: true },
    { id: 'sir-george-grey', from: 1799, estimated: false },
    { id: 'william-martin-murphy', from: 1845, estimated: false },
    // No reliable birth year survives the sweep -> `death − 50`, circa-marked.
    { id: 'john-fitzgerald-desmond', from: 1211, estimated: true },
    { id: 'john-de-bermingham', from: 1279, estimated: true },
    { id: 'dubhaltach-mac-fhirbhisigh', from: 1621, estimated: true },
    // Sources give only a circa year, so it must be flagged as an estimate.
    { id: 'maurice-fitzgerald-offaly', from: 1194, estimated: true },
    { id: 'thomas-cromwell', from: 1485, estimated: true },
  ])('$id records the verified birth year $from', ({ id, from, estimated }) => {
    const dateRange = byId.get(id);
    expect(dateRange, `"${id}" must resolve`).toBeDefined();
    expect(dateRange!.from).toBe(from);
    expect(dateRange!.birthEstimated ?? false).toBe(estimated);
    expect(dateRange!.from).toBeLessThan(dateRange!.to);
  });

  it('applies the death − 50 fallback consistently to unsourced birth years', () => {
    for (const id of ['john-fitzgerald-desmond', 'john-de-bermingham', 'dubhaltach-mac-fhirbhisigh']) {
      const dateRange = byId.get(id)!;
      expect(dateRange.from, `"${id}" fallback`).toBe(dateRange.to - 50);
      expect(dateRange.birthEstimated, `"${id}" must be flagged`).toBe(true);
    }
  });
});

// ── Birth-year content validation (coexistence spec AC4) ────────────────────

function spiritErrorCodes(result: ReturnType<typeof validateRoster>, spiritId: string): string[] {
  return result.errors.filter((error) => error.spiritId === spiritId).map((error) => error.code);
}

function adversaryCodesFor(result: ReturnType<typeof validateAdversaries>, adversaryId: string): string[] {
  return result.errors.filter((error) => error.adversaryId === adversaryId).map((error) => error.code);
}

describe('TheRisingContent — birth-year validation (AC4)', () => {
  it('accepts a valid figure (including an estimated birth year before the timeline)', () => {
    const roster = mutableRoster();
    const spirit = roster.spirits.find((candidate) => candidate.id === 'ruaidri-ua-conchobair')!;
    spirit.dateRange = { from: 1120, to: 1198, label: 'c. 1120–1198', birthEstimated: true };
    const result = validateRoster(roster);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('rejects a spirit with a missing birth year', () => {
    const roster = mutableRoster();
    const spirit = roster.spirits.find((candidate) => candidate.id === 'ruaidri-ua-conchobair')!;
    spirit.dateRange = { from: Number.NaN, to: 1198, label: '1198' };
    const result = validateRoster(roster);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, 'ruaidri-ua-conchobair')).toContain('missing-birth-year');
  });

  it('rejects a spirit whose birth year is not strictly before its death year', () => {
    const roster = mutableRoster();
    const spirit = roster.spirits.find((candidate) => candidate.id === 'ruaidri-ua-conchobair')!;
    spirit.dateRange = { from: 1200, to: 1200, label: '1200' };
    const result = validateRoster(roster);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, 'ruaidri-ua-conchobair')).toContain('invalid-date-range');
  });

  it('rejects a spirit whose adult window is empty', () => {
    const roster = mutableRoster();
    const spirit = roster.spirits.find((candidate) => candidate.id === 'ruaidri-ua-conchobair')!;
    spirit.dateRange = { from: 1200, to: 1217, label: '1200–1217' };
    const result = validateRoster(roster);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, 'ruaidri-ua-conchobair')).toContain('empty-adult-window');
  });

  it('rejects a spirit whose label does not open with its birth year', () => {
    const roster = mutableRoster();
    const spirit = roster.spirits.find((candidate) => candidate.id === 'ruaidri-ua-conchobair')!;
    spirit.dateRange = { from: 1200, to: 1300, label: '1100–1300' };
    const result = validateRoster(roster);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, 'ruaidri-ua-conchobair')).toContain('label-birth-year-mismatch');
  });

  it('rejects an estimated birth year that is not displayed circa-marked', () => {
    const roster = mutableRoster();
    const spirit = roster.spirits.find((candidate) => candidate.id === 'ruaidri-ua-conchobair')!;
    spirit.dateRange = { from: 1200, to: 1300, label: '1200–1300', birthEstimated: true };
    const result = validateRoster(roster);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, 'ruaidri-ua-conchobair')).toContain('label-birth-year-mismatch');
  });

  it('rejects a circa-marked birth year that is not flagged as estimated', () => {
    const roster = mutableRoster();
    const spirit = roster.spirits.find((candidate) => candidate.id === 'ruaidri-ua-conchobair')!;
    spirit.dateRange = { from: 1120, to: 1198, label: 'c. 1120–1198' };
    const result = validateRoster(roster);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, 'ruaidri-ua-conchobair')).toContain('label-birth-year-mismatch');
  });

  it('rejects a label that only shares a year prefix with the birth year', () => {
    const roster = mutableRoster();
    const spirit = roster.spirits.find((candidate) => candidate.id === 'ruaidri-ua-conchobair')!;
    spirit.dateRange = { from: 1120, to: 1198, label: '11200–11980' };
    const result = validateRoster(roster);
    expect(result.ok).toBe(false);
    expect(spiritErrorCodes(result, 'ruaidri-ua-conchobair')).toContain('label-birth-year-mismatch');
  });

  it('accepts a valid adversary whose birth year precedes the timeline start', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: 1133, to: 1189, label: 'c. 1133–1189', birthEstimated: true };
    const result = validateAdversaries(deck, SPIRITS, SOURCES);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('rejects an adversary with a missing birth year', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: Number.NaN, to: 1189, label: '1189' };
    const result = validateAdversaries(deck, SPIRITS, SOURCES);
    expect(result.ok).toBe(false);
    expect(adversaryCodesFor(result, deck[0].id)).toContain('missing-birth-year');
  });

  it('rejects an adversary whose birth year is not strictly before its death year', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: 1200, to: 1200, label: '1200' };
    const result = validateAdversaries(deck, SPIRITS, SOURCES);
    expect(result.ok).toBe(false);
    expect(adversaryCodesFor(result, deck[0].id)).toContain('invalid-date-range');
  });

  it('rejects an adversary whose adult window is empty', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: 1200, to: 1217, label: '1200–1217' };
    const result = validateAdversaries(deck, SPIRITS, SOURCES);
    expect(result.ok).toBe(false);
    expect(adversaryCodesFor(result, deck[0].id)).toContain('empty-adult-window');
  });

  it('rejects an adversary whose label does not open with its birth year', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: 1200, to: 1300, label: '1100–1300' };
    const result = validateAdversaries(deck, SPIRITS, SOURCES);
    expect(result.ok).toBe(false);
    expect(adversaryCodesFor(result, deck[0].id)).toContain('label-birth-year-mismatch');
  });

  it('rejects an adversary estimated birth year that is not displayed circa-marked', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: 1200, to: 1300, label: '1200–1300', birthEstimated: true };
    const result = validateAdversaries(deck, SPIRITS, SOURCES);
    expect(result.ok).toBe(false);
    expect(adversaryCodesFor(result, deck[0].id)).toContain('label-birth-year-mismatch');
  });

  it('rejects an adversary circa-marked birth year that is not flagged as estimated', () => {
    const deck = mutableAdversaries();
    deck[0].dateRange = { from: 1133, to: 1189, label: 'c. 1133–1189' };
    const result = validateAdversaries(deck, SPIRITS, SOURCES);
    expect(result.ok).toBe(false);
    expect(adversaryCodesFor(result, deck[0].id)).toContain('label-birth-year-mismatch');
  });
});

// ── Shipped birth-year data sweep (RISE-0MVLKAEXD007HVLB AC1–AC5) ───────────

/**
 * A shipped figure reduced to the fields the birth-year sweep inspects, so the
 * same invariants can be checked over both decks — and over the known-defective
 * pre-correction data the sweep exists to catch.
 */
interface ShippedFigure {
  readonly kind: 'spirit' | 'adversary';
  readonly id: string;
  readonly dateRange: DateRange;
}

/** Every shipped figure, spirits first, exactly as the decks ship. */
const SHIPPED_FIGURES: readonly ShippedFigure[] = [
  ...SPIRITS.map((spirit) => ({
    kind: 'spirit' as const,
    id: spirit.id,
    dateRange: spirit.dateRange,
  })),
  ...ADVERSARIES.map((adversary) => ({
    kind: 'adversary' as const,
    id: adversary.id,
    dateRange: adversary.dateRange,
  })),
];

/**
 * Every birth-year contract violation for one figure, as human-readable
 * messages naming the figure; an empty array means the figure complies.
 *
 * The sweep states the published data contract (AC1, AC2): a birth year
 * strictly before the death year, a non-empty adult window, a label that opens
 * with the birth year, and a `c. ` circa marker that agrees with
 * `birthEstimated` in both directions.
 */
function birthYearViolations(figure: ShippedFigure): string[] {
  const issues: string[] = [];
  const { from, to, label } = figure.dateRange;
  const estimated = figure.dateRange.birthEstimated === true;
  const named = `${figure.kind} "${figure.id}"`;

  if (!Number.isInteger(from)) {
    issues.push(`${named} has no birth year (dateRange.from is ${from})`);
  }
  if (!(from < to)) {
    issues.push(`${named} birth year ${from} is not strictly before death year ${to}`);
  }

  // Derive the window from the figure's own years so the sweep also judges a
  // hypothetical figure that is not part of the shipped decks.
  const window = adultWindowFromYears(from, to);
  if (!(window.from <= window.to)) {
    issues.push(`${named} has an empty adult window (${window.from}–${window.to})`);
  }

  // A whole-number match: the label must open with the birth year itself, so a
  // shorter year is not satisfied by a longer number that merely starts with it.
  const labelYear = /^(c\. )?(\d+)(?![0-9])/.exec(label);
  if (!labelYear) {
    issues.push(`${named} label "${label}" does not open with a year`);
  } else {
    const circaMarked = labelYear[1] !== undefined;
    const shown = Number(labelYear[2]);
    if (shown !== from) {
      issues.push(`${named} label "${label}" opens with ${shown}, not its birth year ${from}`);
    }
    if (circaMarked !== estimated) {
      issues.push(
        `${named} label "${label}" is ${circaMarked ? 'circa-marked' : 'not circa-marked'} but birthEstimated is ${estimated}`,
      );
    }
  }

  return issues;
}

describe('TheRisingContent — shipped birth-year data invariants (AC1, AC2)', () => {
  it('sweeps every shipped spirit and every shipped adversary', () => {
    // A real floor, not a literal shipped size: each era chapter must hold at
    // least REQUIRED_SPIRITS_PER_ERA spirits, so the decks can never shrink
    // below the content contract's minimum (3 per era x 7 eras = 21) without
    // tripping this sweep.
    const minimumShippedDeck = ERAS.length * REQUIRED_SPIRITS_PER_ERA;
    expect(SPIRITS.length, 'the spirit deck under test').toBeGreaterThanOrEqual(minimumShippedDeck);
    expect(ADVERSARIES.length, 'the adversary deck under test').toBeGreaterThanOrEqual(minimumShippedDeck);
    expect(SHIPPED_FIGURES).toHaveLength(SPIRITS.length + ADVERSARIES.length);
  });

  it('gives every shipped figure a birth year strictly before its death year', () => {
    const violations = SHIPPED_FIGURES.filter(
      (figure) => !Number.isInteger(figure.dateRange.from) || !(figure.dateRange.from < figure.dateRange.to),
    ).map((figure) => `${figure.id} (${figure.dateRange.from}–${figure.dateRange.to})`);
    expect(violations, 'figures whose birth year is missing or not before their death year').toEqual([]);
  });

  it('gives every shipped figure a non-empty adult window', () => {
    const emptyWindows = SHIPPED_FIGURES.flatMap((figure) => {
      const window = adultWindow(figure.id);
      if (!window) {
        return [`${figure.id} (no resolvable adult window)`];
      }
      return window.from > window.to ? [`${figure.id} (empty window ${window.from}–${window.to})`] : [];
    });
    expect(emptyWindows, 'shipped figures with an empty adult window').toEqual([]);
  });

  it('labels every card with its birth year, circa-marked exactly when the birth year is estimated', () => {
    expect(SHIPPED_FIGURES.flatMap(birthYearViolations)).toEqual([]);
  });

  it('flags the pre-correction defects the data items had to fix (red before, green after)', () => {
    const preCorrection: readonly ShippedFigure[] = [
      // Finghin Mac Carthaigh shipped with no birth year at all (`from == to`), label `d. 1261`.
      { kind: 'spirit', id: 'finghin-mac-carthaigh', dateRange: { from: 1261, to: 1261, label: 'd. 1261' } },
      // Strongbow shipped with the 1169 landing year as his birth year, leaving an empty adult window.
      { kind: 'adversary', id: 'strongbow', dateRange: { from: 1169, to: 1176, label: '1169–1176' } },
    ];

    for (const defect of preCorrection) {
      expect(birthYearViolations(defect), `the sweep must flag "${defect.id}"`).not.toEqual([]);
    }

    // The shipped figures those defects became pass the same sweep: the data
    // correction, not a relaxed test, is what turns the invariants green.
    for (const id of ['finghin-mac-carthaigh', 'strongbow']) {
      const corrected = SHIPPED_FIGURES.find((figure) => figure.id === id);
      expect(corrected, `"${id}" must ship`).toBeDefined();
      expect(birthYearViolations(corrected!), `"${id}" must comply as shipped`).toEqual([]);
    }
  });
});

describe('TheRisingContent — shipped birth-year regression (AC3)', () => {
  it('accepts the shipped roster and adversary deck through the default validators', () => {
    const roster = validateRoster();
    const deck = validateAdversaries();
    expect(roster.errors).toEqual([]);
    expect(deck.errors).toEqual([]);
    expect({ roster: roster.ok, adversaries: deck.ok }).toEqual({ roster: true, adversaries: true });
  });
});

describe('TheRisingContent — Finghin Mac Carthaigh estimated birth year (AC4)', () => {
  it('gives the figure a non-empty adult window and a circa-marked label', () => {
    const finghin = SPIRITS.find((spirit) => spirit.id === 'finghin-mac-carthaigh');
    expect(finghin, 'finghin-mac-carthaigh must ship').toBeDefined();
    expect(finghin!.dateRange.label).toBe('c. 1211–1261');
    expect(finghin!.dateRange.birthEstimated).toBe(true);

    const window = adultWindow('finghin-mac-carthaigh');
    expect(window, 'finghin-mac-carthaigh must resolve an adult window').not.toBeNull();
    expect(window).toEqual({ from: 1231, to: 1261 });
  });
});

// ── The seven defective birth years (RISE-0MVLKAG7C001R1VD AC1, AC2) ─────────

/**
 * The corrected birth years bound by this item: the six adversary cards whose
 * `dateRange.from` no longer collides with the 1169 landing year (four were
 * corrected by the content-model item, three by this one). The general
 * invariant sweep cannot bind these — 1169 is a plausible birth year — so the
 * exact values are locked here, with the circa marker forced to agree with
 * `birthEstimated` in both directions.
 */
const CORRECTED_ADVERSARY_DATES: ReadonlyArray<{
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly label: string;
}> = [
  { id: 'henry-ii', from: 1133, to: 1189, label: '1133–1189' },
  { id: 'strongbow', from: 1130, to: 1176, label: 'c. 1130–1176' },
  { id: 'william-marshal', from: 1146, to: 1219, label: 'c. 1146/7–1219' },
  { id: 'william-de-burgh', from: 1160, to: 1206, label: 'c. 1160–1206' },
  { id: 'king-john', from: 1166, to: 1216, label: '1166–1216' },
  { id: 'raymond-fitzgerald', from: 1140, to: 1185, label: 'c. 1140–1185' },
];

describe('TheRisingContent — corrected adversary birth years (RISE-0MVLKAG7C001R1VD AC1, AC2)', () => {
  for (const expected of CORRECTED_ADVERSARY_DATES) {
    it(`ships "${expected.id}" with birth year ${expected.from} and label "${expected.label}"`, () => {
      const adversary = ADVERSARIES.find((card) => card.id === expected.id);
      expect(adversary, `adversary "${expected.id}" must ship`).toBeDefined();

      const { dateRange } = adversary!;
      expect(dateRange.from, `from for "${expected.id}"`).toBe(expected.from);
      expect(dateRange.to, `to for "${expected.id}"`).toBe(expected.to);
      expect(dateRange.label, `label for "${expected.id}"`).toBe(expected.label);
      // The circa marker must agree with birthEstimated in both directions.
      expect(dateRange.birthEstimated === true, `birthEstimated for "${expected.id}"`).toBe(
        expected.label.startsWith('c. '),
      );

      // The corrected birth year still yields a non-empty adult window.
      const window = adultWindow(expected.id);
      expect(window, `adult window for "${expected.id}"`).not.toBeNull();
      expect(window!.from, `adult window for "${expected.id}"`).toBeLessThanOrEqual(window!.to);
    });
  }

  it('validates the corrected deck with no errors', () => {
    const result = validateAdversaries(ADVERSARIES, SPIRITS, SOURCES);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

// ── Cross-deck id uniqueness (RISE-0MVMX6BP8003JFMG AC1, AC2, AC5) ──────────
//
// Every figure id names exactly one figure. The two Ormond figures are the
// shipped proof: the spirit keeps the plain slug (the 3rd Earl, c. 1359–1405)
// and the adversary carries the ordinal (the 1st Duke, 1610–1688), so an
// id-keyed lookup (`findFigure` → `adultWindow` / `lifetimesOverlap`) can never
// silently resolve one figure's dates for the other.
//
// The cross-deck check lives in `validateAdversaries`, which already receives
// the spirit roster, so a future deck edit that re-uses a spirit id fails the
// content contract instead of reaching play.

/** James Butler, 3rd Earl of Ormond — the spirit that keeps the plain slug. */
const EARL_ORMOND = 'james-butler-ormond';
/** James Butler, 1st Duke of Ormond — the renamed adversary. */
const DUKE_ORMOND = 'james-butler-1st-duke-ormond';

describe('TheRisingContent — cross-deck id uniqueness (AC1)', () => {
  it('ships no id in both the spirit roster and the adversary deck', () => {
    const spiritIds = new Set(ROSTER.spirits.map((spirit) => spirit.id));
    const collisions = ADVERSARIES.filter((adversary) => spiritIds.has(adversary.id)).map(
      (adversary) => adversary.id,
    );
    expect(
      collisions,
      `ids shared by a spirit and an adversary: ${collisions.join(', ')}`,
    ).toEqual([]);
  });

  it('ships the Earl as a spirit and the 1st Duke as an adversary under distinct ids', () => {
    const earls = ROSTER.spirits.filter((spirit) => spirit.id === EARL_ORMOND);
    expect(earls, `spirit "${EARL_ORMOND}" must ship exactly once`).toHaveLength(1);
    expect(earls[0].name).toBe('James Butler, 3rd Earl of Ormond');

    const dukes = ADVERSARIES.filter((adversary) => adversary.id === DUKE_ORMOND);
    expect(dukes, `adversary "${DUKE_ORMOND}" must ship exactly once`).toHaveLength(1);
    expect(dukes[0].name).toBe('James Butler, 1st Duke of Ormond');
    expect(dukes[0].dateRange).toMatchObject({ from: 1610, to: 1688 });

    // The retired shared id no longer names an adversary at all.
    expect(ADVERSARIES.some((adversary) => adversary.id === EARL_ORMOND)).toBe(false);
  });
});

describe('TheRisingContent — validateAdversaries rejects a cross-deck id collision (AC2)', () => {
  it('reports id-collides-with-spirit for an adversary sharing a supplied spirit id', () => {
    // A synthetic colliding deck: the Duke's real card re-uses the Earl's id.
    const deck = mutableAdversaries();
    const duke = deck.find((adversary) => adversary.id === DUKE_ORMOND);
    expect(duke, `adversary "${DUKE_ORMOND}" must ship`).toBeDefined();
    duke!.id = EARL_ORMOND;

    const result = validateAdversaries(deck, SPIRITS, SOURCES);
    expect(result.ok).toBe(false);
    const collisions = result.errors.filter((error) => error.code === 'id-collides-with-spirit');
    expect(collisions).toHaveLength(1);
    expect(collisions[0].adversaryId).toBe(EARL_ORMOND);
    expect(collisions[0].spiritId).toBe(EARL_ORMOND);
    expect(collisions[0].message).toContain(EARL_ORMOND);
  });

  it('accepts the shipped deck, whose ids are disjoint from the spirit roster', () => {
    const result = validateAdversaries(ADVERSARIES, SPIRITS, SOURCES);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

describe('TheRisingContent — each Ormond id resolves its own figure (AC5)', () => {
  it('resolves the Earl and the Duke to their own adult windows', () => {
    // Earl: birth 1359 → 1359+20 = 1379 … death 1405.
    expect(adultWindow(EARL_ORMOND)).toEqual({ from: 1379, to: 1405 });
    // Duke: birth 1610 → 1630 … death 1688.
    expect(adultWindow(DUKE_ORMOND)).toEqual({ from: 1630, to: 1688 });
  });

  it('reports the two windows as non-overlapping', () => {
    const earl = adultWindow(EARL_ORMOND);
    const duke = adultWindow(DUKE_ORMOND);
    expect(earl && duke, 'both figures must resolve').toBeTruthy();
    expect(earl!.to).toBeLessThan(duke!.from);
    expect(lifetimesOverlap(EARL_ORMOND, DUKE_ORMOND)).toBe(false);
    expect(lifetimesOverlap(DUKE_ORMOND, EARL_ORMOND)).toBe(false);
  });

  it('resolves the Duke against a 17th-century contemporary and the Earl against a 14th', () => {
    // The point of distinct ids: an id-keyed lookup now returns the dates of
    // the figure the id belongs to, so these verdicts can never be swapped.
    expect(lifetimesOverlap(DUKE_ORMOND, 'daibhidh-o-bruadair')).toBe(true);
    expect(lifetimesOverlap(DUKE_ORMOND, 'geoffrey-keating')).toBe(true);
    expect(lifetimesOverlap(EARL_ORMOND, 'geoffrey-keating')).toBe(false);
  });
});

// ── Moment cards (RISE-0MWJ74D7Z001TDJ3) ────────────────────────────────────

type MutableMomentCard = DeepMutable<MomentCard>;

function mutableMoments(): MutableMomentCard[] {
  return JSON.parse(JSON.stringify(MOMENT_CARDS)) as MutableMomentCard[];
}

function momentErrorCodes(result: ReturnType<typeof validateMomentCards>): string[] {
  return result.errors.map((error) => error.code);
}

/** Resolve a moment card's figures to their roster era ids (unknown ids dropped). */
function momentEraIds(card: MomentCard): string[] {
  const eraById = new Map<string, string>();
  for (const spirit of SPIRITS) {
    eraById.set(spirit.id, spirit.eraId);
  }
  for (const adversary of ADVERSARIES) {
    eraById.set(adversary.id, adversary.eraId);
  }
  return card.figures
    .map((figureId) => eraById.get(figureId))
    .filter((eraId): eraId is string => eraId !== undefined);
}

describe('TheRisingContent — moment deck content (RISE-0MWJ74D7Z001TDJ3)', () => {
  it('ships a curated 10–15 moment cards per side, scarcer than the figures', () => {
    expect(MOMENT_CARDS.length).toBeGreaterThanOrEqual(20);
    expect(MOMENT_CARDS.length).toBeLessThanOrEqual(30);
    const spiritCount = MOMENT_CARDS.filter((card) => card.side === 'spirit').length;
    const adversaryCount = MOMENT_CARDS.filter((card) => card.side === 'adversary').length;
    expect(spiritCount).toBeGreaterThanOrEqual(MIN_MOMENT_CARDS_PER_SIDE);
    expect(spiritCount).toBeLessThanOrEqual(MAX_MOMENT_CARDS_PER_SIDE);
    expect(adversaryCount).toBeGreaterThanOrEqual(MIN_MOMENT_CARDS_PER_SIDE);
    expect(adversaryCount).toBeLessThanOrEqual(MAX_MOMENT_CARDS_PER_SIDE);
  });

  it('gives every moment card an id, title, text, value, polarity, side, figures and a reference', () => {
    for (const card of MOMENT_CARDS) {
      expect(card.id.trim().length, `moment "${card.id}" has a blank id`).toBeGreaterThan(0);
      expect(card.title.trim().length, `moment "${card.id}" has a blank title`).toBeGreaterThan(0);
      expect(card.text.trim().length, `moment "${card.id}" has blank text`).toBeGreaterThan(0);
      expect(card.value).toBeGreaterThanOrEqual(MIN_MOMENT_VALUE);
      expect(card.value).toBeLessThanOrEqual(MAX_MOMENT_VALUE);
      expect(['single', 'two-person', 'concession']).toContain(card.polarity);
      expect(['spirit', 'adversary']).toContain(card.side);
      expect(card.figures.length, `moment "${card.id}" has no figures`).toBeGreaterThan(0);
      expect(card.primaryReference.id.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(MOMENT_CARDS.map((card) => card.id)).size).toBe(MOMENT_CARDS.length);
  });

  it('uses mostly +1 values with a minority of +2, and a minority of two-person cards', () => {
    const plusOnes = MOMENT_CARDS.filter((card) => card.value === MIN_MOMENT_VALUE).length;
    const plusTwos = MOMENT_CARDS.filter((card) => card.value === MAX_MOMENT_VALUE).length;
    expect(plusOnes).toBeGreaterThan(plusTwos);
    expect(plusTwos).toBeGreaterThan(0);

    const single = MOMENT_CARDS.filter((card) => card.polarity === 'single').length;
    const twoPerson = MOMENT_CARDS.filter((card) => card.polarity === 'two-person').length;
    expect(single).toBeGreaterThan(twoPerson);
    expect(twoPerson).toBeGreaterThan(0);

    // Each side's deck independently holds a clear majority of +1 values and
    // a minority of two-person cards.
    for (const side of ['spirit', 'adversary'] as const) {
      const deck = MOMENT_CARDS.filter((card) => card.side === side);
      expect(deck.filter((card) => card.value === MIN_MOMENT_VALUE).length).toBeGreaterThan(
        deck.filter((card) => card.value === MAX_MOMENT_VALUE).length,
      );
      expect(deck.filter((card) => card.value === MAX_MOMENT_VALUE).length).toBeGreaterThan(0);
      expect(deck.filter((card) => card.polarity === 'two-person').length).toBeGreaterThan(0);
    }
  });

  it('spans all seven era chapters in each side\'s deck', () => {
    const eraIds = new Set(ERAS.map((era) => era.id));
    for (const side of ['spirit', 'adversary'] as const) {
      const covered = new Set(
        MOMENT_CARDS.filter((card) => card.side === side)
          .flatMap(momentEraIds)
          .filter((eraId) => eraIds.has(eraId)),
      );
      expect(covered.size, `side "${side}" must cover all seven era chapters`).toBe(eraIds.size);
    }
  });

  it('resolves every moment card’s key figure, named enemy and named actor from figures and side', () => {
    const spiritIds = new Set(SPIRITS.map((spirit) => spirit.id));
    const adversaryIds = new Set(ADVERSARIES.map((adversary) => adversary.id));
    for (const card of MOMENT_CARDS) {
      const { keyFigure, namedEnemy, namedActor } = momentParticipants(card);
      if (card.polarity === 'concession') {
        // A concession card is spirit-side and names one opposing-side actor:
        // no key figure, no named enemy, and the actor is an adversary.
        expect(keyFigure, `${card.id} concession names no key figure`).toBeNull();
        expect(namedEnemy, `${card.id} concession names no named enemy`).toBeNull();
        expect(namedActor, `${card.id} concession names an actor`).not.toBeNull();
        expect(adversaryIds.has(namedActor!)).toBe(true);
        expect(namedActor).toBe(card.figures[0]);
        continue;
      }
      expect(keyFigure, `${card.id} must name a key figure`).not.toBeNull();
      expect(namedActor, `${card.id} is not a concession card`).toBeNull();
      const keyIsSpirit = spiritIds.has(keyFigure!);
      const keyIsAdversary = adversaryIds.has(keyFigure!);
      expect(keyIsSpirit || keyIsAdversary, `${card.id} key figure must resolve`).toBe(true);
      expect(keyIsSpirit ? 'spirit' : 'adversary', `${card.id} key figure side`).toBe(card.side);
      if (card.polarity === 'single') {
        expect(namedEnemy, `${card.id} single-person names no enemy`).toBeNull();
      } else {
        expect(namedEnemy, `${card.id} two-person names an enemy`).not.toBeNull();
        const enemyIsSpirit = spiritIds.has(namedEnemy!);
        expect(enemyIsSpirit ? 'spirit' : 'adversary', `${card.id} named enemy side`).not.toBe(
          card.side,
        );
      }
    }
  });

  it('gives every figure at most one moment card', () => {
    const seen = new Set<string>();
    for (const card of MOMENT_CARDS) {
      for (const figureId of card.figures) {
        expect(seen.has(figureId), `figure "${figureId}" appears on more than one moment card`).toBe(
          false,
        );
        seen.add(figureId);
      }
    }
  });

  it('resolves every moment figure and citation against the shared namespace and SOURCES', () => {
    const figureIds = new Set([...SPIRITS.map((spirit) => spirit.id), ...ADVERSARIES.map((a) => a.id)]);
    const sourceIds = new Set(Object.keys(SOURCES));
    for (const card of MOMENT_CARDS) {
      for (const figureId of card.figures) {
        expect(figureIds.has(figureId), `unknown figure "${figureId}" on moment "${card.id}"`).toBe(
          true,
        );
      }
      expect(sourceIds.has(card.primaryReference.id), `unknown source on moment "${card.id}"`).toBe(
        true,
      );
    }
  });

  it('passes its own validator with no errors', () => {
    const result = validateMomentCards();
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

describe('TheRisingContent — moment validation failures (RISE-0MWJ74D7Z001TDJ3)', () => {
  it('rejects an empty deck', () => {
    const result = validateMomentCards([], SPIRITS, ADVERSARIES, SOURCES);
    expect(result.ok).toBe(false);
    expect(momentErrorCodes(result)).toContain('empty-deck');
  });

  it('flags missing and duplicate ids', () => {
    const missing = mutableMoments();
    missing[0].id = '';
    expect(momentErrorCodes(validateMomentCards(missing, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'missing-id',
    );

    const duplicate = mutableMoments();
    duplicate[1].id = duplicate[0].id;
    expect(momentErrorCodes(validateMomentCards(duplicate, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'duplicate-id',
    );
  });

  it('flags an empty title or text', () => {
    const title = mutableMoments();
    title[0].title = '   ';
    expect(momentErrorCodes(validateMomentCards(title, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'empty-title',
    );

    const text = mutableMoments();
    text[0].text = '';
    expect(momentErrorCodes(validateMomentCards(text, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'empty-text',
    );
  });

  it('flags an empty or wrongly sized figures list', () => {
    const empty = mutableMoments();
    empty[0].figures = [];
    expect(momentErrorCodes(validateMomentCards(empty, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'empty-figures',
    );

    const singleWithTwo = mutableMoments();
    singleWithTwo[0].figures = [singleWithTwo[0].figures[0], singleWithTwo[0].figures[0]];
    expect(
      momentErrorCodes(validateMomentCards(singleWithTwo, SPIRITS, ADVERSARIES, SOURCES)),
    ).toContain('invalid-figure-count');

    const twoPersonWithOne = mutableMoments();
    const twoPerson = twoPersonWithOne.find((card) => card.polarity === 'two-person')!;
    twoPerson.figures = [twoPerson.figures[0]];
    expect(
      momentErrorCodes(validateMomentCards(twoPersonWithOne, SPIRITS, ADVERSARIES, SOURCES)),
    ).toContain('invalid-figure-count');
  });

  it('flags a two-person moment that does not pair one spirit with one adversary', () => {
    const deck = mutableMoments();
    const twoPerson = deck.find((card) => card.polarity === 'two-person')!;
    twoPerson.figures = [twoPerson.figures[0], 'wolfe-tone']; // both spirits
    expect(momentErrorCodes(validateMomentCards(deck, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'two-person-sides-mismatch',
    );
  });

  it('flags an unknown figure id', () => {
    const deck = mutableMoments();
    deck[0].figures = ['not-a-figure'];
    expect(momentErrorCodes(validateMomentCards(deck, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'unknown-figure',
    );
  });

  it('flags a figure appearing on a second moment card (one-moment-per-figure)', () => {
    const deck = mutableMoments();
    // Reuse the first figure of card 1 on card 0; all other fields stay valid.
    deck[0].figures = [deck[1].figures[0]];
    expect(momentErrorCodes(validateMomentCards(deck, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'duplicate-figure',
    );
  });

  it('flags a value outside the 1–2 range', () => {
    const tooStrong = mutableMoments();
    Object.assign(tooStrong[0], { value: MAX_MOMENT_VALUE + 1 });
    expect(momentErrorCodes(validateMomentCards(tooStrong, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'invalid-value',
    );

    const tooWeak = mutableMoments();
    Object.assign(tooWeak[0], { value: MIN_MOMENT_VALUE - 1 });
    expect(momentErrorCodes(validateMomentCards(tooWeak, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'invalid-value',
    );
  });

  it('flags an unknown polarity or side', () => {
    const polarity = mutableMoments();
    Object.assign(polarity[0], { polarity: 'triple' });
    expect(momentErrorCodes(validateMomentCards(polarity, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'invalid-polarity',
    );

    const side = mutableMoments();
    Object.assign(side[0], { side: 'elsewhere' });
    expect(momentErrorCodes(validateMomentCards(side, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'unknown-side',
    );
  });

  it('flags a missing or unknown primary reference', () => {
    const missing = mutableMoments();
    missing[0].primaryReference = { id: '' };
    expect(
      momentErrorCodes(validateMomentCards(missing, SPIRITS, ADVERSARIES, SOURCES)),
    ).toContain('missing-primary-reference');

    const unknown = mutableMoments();
    unknown[0].primaryReference = { id: 'not-a-source' };
    expect(momentErrorCodes(validateMomentCards(unknown, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'unknown-source',
    );
  });

  it('flags a side whose deck falls outside the 10–15 bounds', () => {
    const oneSided = MOMENT_CARDS.filter((card) => card.side === 'spirit');
    const result = validateMomentCards(oneSided, SPIRITS, ADVERSARIES, SOURCES);
    expect(result.ok).toBe(false);
    expect(momentErrorCodes(result)).toContain('side-count-out-of-range');
  });

  it('rejects a concession moment whose named figure is a spirit (concession-sides-mismatch)', () => {
    const namingSpirit = mutableMoments();
    const peel = namingSpirit.find((card) => card.id === 'moment-peel-emancipation')!;
    // A spirit figure on a concession card is a side mismatch, whatever else is wrong with it.
    Object.assign(peel, { figures: ['daniel-oconnell'] });
    expect(
      momentErrorCodes(validateMomentCards(namingSpirit, SPIRITS, ADVERSARIES, SOURCES)),
    ).toContain('concession-sides-mismatch');
  });

  it('rejects an adversary-side concession moment (concession-sides-mismatch)', () => {
    const adversarySide = mutableMoments();
    const peel = adversarySide.find((card) => card.id === 'moment-peel-emancipation')!;
    Object.assign(peel, { side: 'adversary' });
    expect(
      momentErrorCodes(validateMomentCards(adversarySide, SPIRITS, ADVERSARIES, SOURCES)),
    ).toContain('concession-sides-mismatch');
  });

  it('accepts the shipped concession card and keeps the deck inside the per-side envelope', () => {
    expect(
      momentErrorCodes(validateMomentCards(MOMENT_CARDS, SPIRITS, ADVERSARIES, SOURCES)),
    ).not.toContain('concession-sides-mismatch');
    expect(validateMomentCards().ok).toBe(true);
  });
});

describe('TheRisingContent — concession polarity and the Peel re-cast (RISE-0MY9CVSG3001I9Y5)', () => {
  const peel = MOMENT_CARDS.find((card) => card.id === 'moment-peel-emancipation')!;

  it('re-casts moment-peel-emancipation on the spirit side at value 1, keeping id, title, text, year and reference', () => {
    expect(peel).toBeDefined();
    expect(peel.side).toBe('spirit');
    expect(peel.polarity).toBe('concession');
    expect(peel.value).toBe(1);
    expect(peel.figures).toEqual(['sir-robert-peel']);
    expect(peel.title).toBe("Peel's Change of Heart");
    expect(peel.year).toBe(1829);
    expect(peel.primaryReference.id).toBe('macdonagh-oconnell');
    expect(peel.text.length).toBeGreaterThan(0);
    expect(findMomentById('moment-peel-emancipation')).toBe(peel);
  });

  it('ships 13 spirit / 11 adversary moment cards, both inside the 10–15 envelope', () => {
    const spiritCount = MOMENT_CARDS.filter((card) => card.side === 'spirit').length;
    const adversaryCount = MOMENT_CARDS.filter((card) => card.side === 'adversary').length;
    expect(spiritCount).toBe(13);
    expect(adversaryCount).toBe(11);
    expect(spiritCount).toBeGreaterThanOrEqual(MIN_MOMENT_CARDS_PER_SIDE);
    expect(spiritCount).toBeLessThanOrEqual(MAX_MOMENT_CARDS_PER_SIDE);
    expect(adversaryCount).toBeGreaterThanOrEqual(MIN_MOMENT_CARDS_PER_SIDE);
    expect(adversaryCount).toBeLessThanOrEqual(MAX_MOMENT_CARDS_PER_SIDE);
  });

  it('names the historical adversary actor as the concession card’s subject', () => {
    expect(momentParticipants(peel)).toEqual({
      keyFigure: null,
      namedEnemy: null,
      namedActor: 'sir-robert-peel',
    });
  });

  it('lifts every allied spirit by +value with no key-figure doubling', () => {
    // Any allied spirit on the moment's side gains +value, never doubled.
    expect(momentSlotAdjustment(peel, 'daniel-oconnell', 'spirit', 3)).toBe(1);
    expect(momentSlotAdjustment(peel, 'cathal-crobhdearg', 'spirit', 2)).toBe(1);
  });

  it('shaves value from the named actor and every other adversary on the opposing side', () => {
    expect(momentSlotAdjustment(peel, 'sir-robert-peel', 'adversary', 3)).toBe(-1);
    // Every other adversary there too, not only the named actor.
    expect(momentSlotAdjustment(peel, 'king-john', 'adversary', 3)).toBe(-1);
    expect(momentSlotAdjustment(peel, 'duke-of-wellington', 'adversary', 2)).toBe(-1);
  });

  it('reads +value on the spirit side and −value on the adversary side from the card’s own side', () => {
    expect(momentSignedValue(peel, 'spirit')).toBe(1);
    expect(momentSignedValue(peel, 'adversary')).toBe(-1);
    expect(momentSignedValueForCard(peel, 'spirit')).toBe(1);
    expect(momentSignedValueForCard(peel, 'adversary')).toBe(-1);
  });

  it('keeps single-person and two-person arithmetic byte-identical (regression)', () => {
    // A single-person spirit card: allies +value, no key-figure doubling for
    // a non-figure ally, key figure doubled, opposing side untouched.
    const single = MOMENT_CARDS.find((card) => card.id === 'moment-oconnell-emancipation')!;
    expect(single.polarity).toBe('single');
    expect(momentSlotAdjustment(single, 'daniel-oconnell', 'spirit', 2)).toBe(2);
    expect(momentSlotAdjustment(single, 'cathal-crobhdearg', 'spirit', 2)).toBe(single.value);
    expect(momentSlotAdjustment(single, 'sir-robert-peel', 'adversary', 3)).toBe(0);

    // A two-person spirit card: key figure doubled, named enemy −value, other
    // adversaries untouched.
    const twoPerson = MOMENT_CARDS.find((card) => card.id === 'moment-ruaidri-submission')!;
    expect(twoPerson.polarity).toBe('two-person');
    const [spiritFigure, adversaryFigure] = momentParticipants(twoPerson).keyFigure !== null
      ? [momentParticipants(twoPerson).keyFigure!, momentParticipants(twoPerson).namedEnemy!]
      : ['', ''];
    expect(
      momentSlotAdjustment(twoPerson, spiritFigure, 'spirit', 3),
    ).toBe(3);
    expect(momentSlotAdjustment(twoPerson, adversaryFigure, 'adversary', 3)).toBe(
      -twoPerson.value,
    );
    expect(momentSlotAdjustment(twoPerson, 'sir-robert-peel', 'adversary', 3)).toBe(0);
  });
});

describe('TheRisingContent — moment id namespace and lookup (RISE-0MWJH81U8008OPED)', () => {
  it('keeps every shipped moment id in the moment- namespace, never a figure id', () => {
    for (const card of MOMENT_CARDS) {
      expect(card.id.startsWith(MOMENT_ID_PREFIX), `moment "${card.id}" must use the moment- namespace`).toBe(
        true,
      );
      expect(isMomentId(card.id)).toBe(true);
    }
    for (const spirit of SPIRITS) {
      expect(isMomentId(spirit.id), `spirit "${spirit.id}" must not read as a moment`).toBe(false);
    }
    for (const adversary of ADVERSARIES) {
      expect(isMomentId(adversary.id), `adversary "${adversary.id}" must not read as a moment`).toBe(
        false,
      );
    }
  });

  it('rejects a moment id that collides with a spirit id', () => {
    const deck = mutableMoments();
    deck[0].id = SPIRITS[0].id;
    expect(momentErrorCodes(validateMomentCards(deck, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'moment-id-collides-with-figure',
    );
  });

  it('rejects a moment id that collides with an adversary id', () => {
    const deck = mutableMoments();
    deck[0].id = ADVERSARIES[0].id;
    expect(momentErrorCodes(validateMomentCards(deck, SPIRITS, ADVERSARIES, SOURCES))).toContain(
      'moment-id-collides-with-figure',
    );
  });

  it('resolves a moment id through its own lookup and never a figure id', () => {
    const card = MOMENT_CARDS[0];
    expect(findMomentById(card.id)).toBe(card);
    // Figure ids and unknown ids never resolve as a moment.
    expect(findMomentById(SPIRITS[0].id)).toBeUndefined();
    expect(findMomentById(ADVERSARIES[0].id)).toBeUndefined();
    expect(findMomentById('not-a-moment')).toBeUndefined();
  });
});

describe('TheRisingContent — Pat Nally spirit and W. E. Forster adversary (RISE-0MXVURZJ8006UWA7)', () => {
  const spiritById = new Map(SPIRITS.map((spirit) => [spirit.id, spirit]));
  const adversaryById = new Map(ADVERSARIES.map((adversary) => [adversary.id, adversary]));

  it('ships Pat Nally as a spirit in the Fenians, the Land War & Home Rule chapter', () => {
    const nally = spiritById.get('pat-nally');
    expect(nally).toBeDefined();
    expect(nally?.eraId).toBe('fenians-land-war-home-rule');
    // The 68-card retune (same work item) moved the Fenians chapter's third
    // strength-3 slot to Nally, keeping the chapter's 2 / 6 / 3 shape and 23
    // points; Forster stays at the authored strength 2.
    expect(nally?.strength).toBe(3);
    expect(nally?.dateRange.birthEstimated).toBe(true);
    const era = ERAS.find((candidate) => candidate.id === 'fenians-land-war-home-rule');
    const ids = era?.spiritIds ?? [];
    expect(ids).toContain('pat-nally');
    // Chronological placement: after Anna Parnell (b. 1852), before Maud Gonne (b. 1866).
    expect(ids.indexOf('pat-nally')).toBe(ids.indexOf('anna-parnell') + 1);
    expect(ids.indexOf('pat-nally')).toBeLessThan(ids.indexOf('maud-gonne'));
  });

  it('carries his refusal to inform on Parnell in a sourced testimony', () => {
    const nally = spiritById.get('pat-nally')!;
    const refusal = nally.testimonies.find((testimony) =>
      testimony.answer.includes('Go back and tell those whom you represent'),
    );
    expect(refusal).toBeDefined();
    expect(refusal?.answer).toContain('would not be a traitor to his country');
    expect(refusal?.answer).toContain('Mint of England');
    expect(SOURCES[refusal!.source.id]).toBeDefined();
  });

  it('pairs W. E. Forster with Pat Nally in the same chapter and keeps the decks 1:1', () => {
    const forster = adversaryById.get('william-edward-forster');
    expect(forster).toBeDefined();
    expect(forster?.eraId).toBe('fenians-land-war-home-rule');
    expect(forster?.strength).toBe(2);
    expect(forster?.counterSpiritId).toBe('pat-nally');
    expect(ADVERSARIES).toHaveLength(SPIRITS.length);
    const paired = new Set(ADVERSARIES.map((adversary) => adversary.counterSpiritId));
    expect(paired.size).toBe(SPIRITS.length);
    for (const spirit of SPIRITS) {
      expect(paired.has(spirit.id), `no adversary counters ${spirit.id}`).toBe(true);
    }
  });
});
