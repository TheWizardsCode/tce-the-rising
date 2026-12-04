/**
 * 1916: The Rising — rules documentation accuracy (RISE-0MWKP0W3I009TD02).
 *
 * The parent epic (RISE-0MWJO7YPR008DITC) replaced the capped support bonus and
 * the winner-pays attrition / loser-attenuation aftermath with **full-strength
 * support** and a **symmetric damage exchange**. The player-facing copy
 * (`src/help-content.json`), the README, the two design notes and the balance
 * decision record all describe that model, so this spec pins the two things a
 * docs slice can silently get wrong:
 *
 * - **arithmetic drift (AC5):** every worked example the docs quote is resolved
 *   here through the shipped rules layer, so a documented figure that no longer
 *   matches the code fails the suite;
 * - **retired rules coming back (AC1/AC2/AC4):** the copy must not advertise the
 *   retired `+2` cap, attrition or loser attenuation, and the replacement
 *   decision must exist and be linked from the balance README.
 *
 * The examples are the ones the docs actually print: `3 + 1 + 1 = 5` support, a
 * single strength-3 helper giving the full 3 (not `ceil(3 / 2) = 2`), and the
 * `4 vs 5` damage-exchange walk-through.
 *
 * @module tests/the-rising/rising-face-off-docs.test
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { resolveBoardFaceOffs } from '../../src/TheRisingRules';
import {
  buildAttritionBoard,
  type AttritionMember,
  type AttritionStack,
} from './attritionFixtures';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

function readRepoFile(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), 'utf8');
}

/** Every `.ts` source file under `src/`, for the retired-surface guard. */
function srcFiles(dir = join(REPO_ROOT, 'src')): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return entry === 'node_modules' || entry.startsWith('.') ? [] : srcFiles(path);
    }
    return entry.endsWith('.ts') ? [path] : [];
  });
}

const README = readRepoFile('README.md');
const CARD_STACKING = readRepoFile('docs/card-stacking-design.md');
const SPIRIT_STRENGTH = readRepoFile('docs/spirit-strength-design.md');
const HELP_JSON = readRepoFile('src/help-content.json');
const BALANCE_README = readRepoFile('docs/balance/README.md');
const DECISION = readRepoFile('docs/balance/face-off-damage-exchange-decision.md');

/** The contested slot of every fixture (non-zero, so no slot-0 shift applies). */
const CONTESTED_SLOT = 1;

/** One adult window shared by every fixture card, so every neighbour is eligible. */
const ADULT_YEARS = { birthYear: 1100, deathYear: 1200 } as const;

function member(cardId: string, strength: number): AttritionMember {
  return { cardId, strength, ...ADULT_YEARS };
}

function stack(
  side: AttritionStack['side'],
  slotIndex: number,
  members: readonly AttritionMember[],
): AttritionStack {
  return { side, slotIndex, members };
}

/** Resolve one fixture through the shared board resolver. */
function resolveFixture(stacks: readonly AttritionStack[]) {
  const result = resolveBoardFaceOffs(buildAttritionBoard(stacks));
  const faceOff = result.faceOffs.find((entry) => entry.slotIndex === CONTESTED_SLOT);
  if (!faceOff) {
    throw new Error('fixture must contest slot 1 so the example resolves');
  }
  return { result, faceOff };
}

describe('rules documentation — worked examples match the resolver (AC5)', () => {
  it('credits the full 3 + 1 + 1 = 5 the support copy quotes', () => {
    const { faceOff } = resolveFixture([
      stack('player', 0, [member('p-sup-a', 1), member('p-sup-b', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
    ]);

    // The helper stack is one neighbour contributing its summed 2.
    expect(faceOff.playerSupport.totalStrength).toBe(2);
    expect(faceOff.playerSupport.bonus).toBe(2);
    expect(faceOff.playerTotal).toBe(5);
    expect(faceOff.adversaryTotal).toBe(2);
  });

  it('credits a single strength-3 helper in full: 3 + 3 = 6, not ceil(3 / 2) = 2', () => {
    const { faceOff } = resolveFixture([
      stack('player', 0, [member('p-sup', 3)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
    ]);

    expect(faceOff.playerSupport.totalStrength).toBe(3);
    expect(faceOff.playerSupport.bonus).toBe(3);
    expect(faceOff.playerTotal).toBe(6);
  });

  it('matches the documented 4 vs 5 exchange: 4 VP, winner survives at 1', () => {
    const { result, faceOff } = resolveFixture([
      stack('player', 0, [member('p-sup', 1)]),
      stack('player', CONTESTED_SLOT, [member('p-champ', 3)]),
      stack('adversary', CONTESTED_SLOT, [member('a-champ', 5)]),
    ]);

    expect(faceOff.playerTotal).toBe(4);
    expect(faceOff.adversaryTotal).toBe(5);
    expect(faceOff.outcome).toBe('adversary');
    expect(faceOff.adversaryVp).toBe(4);
    expect(faceOff.playerVp).toBe(0);

    // The surviving adversary champion keeps the strength the damage left it.
    const champion = result.swept.cards.find(
      (card) => card.side === 'adversary' && card.cardId === 'a-champ',
    );
    expect(champion?.strength).toBe(1);
    // The player's champion and supporter are removed by the 5 damage.
    expect(result.swept.cards.some((card) => card.cardId === 'p-champ')).toBe(false);
    expect(result.swept.cards.some((card) => card.cardId === 'p-sup')).toBe(false);
  });
});

describe('rules documentation — retired rules are not advertised (AC1/AC2/AC4)', () => {
  const helpText = (
    JSON.parse(HELP_JSON) as { sections: readonly { heading: string; body: string }[] }
  ).sections
    .map((section) => `${section.heading}\n${section.body}`)
    .join('\n');

  it('the in-game help states the shipped model and drops the retired rules', () => {
    expect(helpText).toMatch(/simultaneous damage exchange/i);
    expect(helpText).toMatch(/no cap and no halving/i);
    expect(helpText).toMatch(
      /summed base strength of the opposing cards the exchange actually removed/i,
    );
    expect(helpText).not.toMatch(/attrition/i);
    expect(helpText).not.toMatch(/loser.?attenuation/i);
    expect(helpText).not.toMatch(/\+2[^.]{0,40}cap/i);
    expect(helpText).not.toMatch(/scores the loser's strength/i);
    expect(helpText).not.toMatch(/own card's strength/i);
  });

  it('the README face-off and support copy states the shipped rules', () => {
    expect(README).toMatch(/no cap and no halving/);
    expect(README).toMatch(/symmetric damage exchange/);
    expect(README).toMatch(/champion stack first/);
    expect(README).not.toMatch(/\+2 per side per slot/i);
    expect(README).not.toMatch(/\(#face-off-loser-attenuation\)/);
    expect(README).not.toMatch(/VITE_RISING_FACE_OFF_ATTRITION=true/);
  });

  it('the design notes describe the exchange without the retired cap or flags', () => {
    for (const doc of [CARD_STACKING, SPIRIT_STRENGTH]) {
      expect(doc).toMatch(/symmetric damage exchange/i);
      expect(doc).toMatch(/champion stack[^.]{0,20}first/i);
      expect(doc).not.toMatch(/capped at the maximum of \*\*\+2/);
      expect(doc).not.toMatch(/VITE_RISING_FACE_OFF_ATTRITION/);
      expect(doc).not.toMatch(/VITE_RISING_FACE_OFF_LOSER_ATTENUATION/);
    }
  });

  it('the card-stacking design note retires the support cap from its live vocabulary (AC10)', () => {
    // The `hold` term used to price durability against "the support cap". With
    // full-strength support shipped there is no cap left to beat, so the live
    // design vocabulary must not name one. Historical balance decision records
    // may cite the retired cap as history — only the live note is pinned here.
    expect(CARD_STACKING).not.toMatch(/plus the support cap/i);
    expect(CARD_STACKING).toMatch(/no cap and no/i);
  });

  it('records the replacement decision and links it from the balance README', () => {
    expect(DECISION).toMatch(/What replaced what/i);
    expect(DECISION).toMatch(/no longer exist in the code/i);
    expect(BALANCE_README).toContain('face-off-damage-exchange-decision.md');
  });
});

describe('face-off entry-badge contract is documented (RISE-0MWNE4ZH3008AACX AC5)', () => {
  it('the card-stacking design note states the entry → exchange badge order', () => {
    // The reveal now paints each staged badge to the strength the card holds
    // **going in** and lets the exchange repaint carry it to the recorded final
    // value. Pin that contract so a future repaint-order change must update the
    // live design note rather than silently regress the badge.
    expect(CARD_STACKING).toMatch(/Entry badge, then the exchange/);
    expect(CARD_STACKING).toMatch(/pre-resolution/i);
    expect(CARD_STACKING).toMatch(/going in/);
    expect(CARD_STACKING).toMatch(/per-exchange repaint/i);
    expect(CARD_STACKING).toMatch(/reduced motion/i);
    expect(CARD_STACKING).toContain('RISE-0MWNE4ZH3008AACX');
  });
});

describe('the retired in-place stand-off presentation is gone from src and the docs (RISE-0MWR0QDZU0034ZSI AC5)', () => {
  // Every stand-off now presents through the arena (or settles statically when
  // the renderer has no stage). The retired in-place choreography was deleted,
  // so neither the code nor the notes may name it again — dead choreography
  // left behind is how the original defect survived.

  /** The deleted surface. Built from fragments so this guard cannot flag itself. */
  const RETIRED_IDENTIFIERS = [
    'playCascade' + 'Step',
    'presentCascade' + 'Step',
    'CascadeStep' + 'Options',
    'tuck' + 'Helpers',
    'tuckAnd' + 'Return',
    'tuckInAndDefer' + 'Return',
    'HelperTuck' + 'Options',
    'HelperTuck' + 'Move',
    'collectHelperTuck' + 'Moves',
    'finishStep' + 'Presentation',
    'presentStep' + 'Duel',
  ] as const;

  it('no source file names the retired surface', () => {
    const offenders = srcFiles().flatMap((path) => {
      const text = readFileSync(path, 'utf8');
      return RETIRED_IDENTIFIERS.filter((identifier) => text.includes(identifier))
        .map((identifier) => `${path.replace(`${REPO_ROOT}/`, '')}: ${identifier}`);
    });
    expect(offenders).toEqual([]);
  });

  it('the constants file carries no retired helper-tuck beat block', () => {
    // `RISING_HELPER_TUCK_DEPTH` is retained only as the depth anchor the
    // legal-target glow derives from; the beat's own comment block goes with
    // the beat.
    expect(readRepoFile('src/scenes/TheRisingConstants.ts')).not.toMatch(/Helper tuck beat/);
  });

  it('the card-stacking design note names one presentation path, never an in-place fallback', () => {
    expect(CARD_STACKING).not.toMatch(/in-place duel fallback/i);
    expect(CARD_STACKING).not.toMatch(/both presentation paths/i);
    // The rule the note states must describe the shipped path: the arena (and
    // the static settlement when it cannot be staged).
    expect(CARD_STACKING).toMatch(/single face-off path/i);
  });
});
