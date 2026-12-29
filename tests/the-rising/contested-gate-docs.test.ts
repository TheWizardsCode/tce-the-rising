/**
 * 1916: The Rising — docs and help copy for the widened contested gate
 * (RISE-0MY6735T2001N7WV, parent RISE-0MY64VLOY006PHWN).
 *
 * The placement gate now checks every member of the opposing stack, not only
 * its top card (RISE-0MY67343I006PUSX). The player-facing help copy and the
 * live design notes must state the widened rule, and no live documentation may
 * keep claiming the contested gate reads only a single opposing figure.
 *
 * @module tests/the-rising/contested-gate-docs.test
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

function readRepoFile(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)),
    'utf8',
  );
}

const CARD_STACKING = readRepoFile('docs/card-stacking-design.md');
const AI_ADVERSARY = readRepoFile('docs/ai-adversary-design.md');
const SPIRIT_STRENGTH = readRepoFile('docs/spirit-strength-design.md');
const HELP_JSON = readRepoFile('src/help-content.json');
const README = readRepoFile('README.md');

/** Collapse prose line wraps so a regex matches across wrapped lines. */
function squash(text: string): string {
  return text.replace(/\s+/g, ' ');
}

const CARD_STACKING_FLAT = squash(CARD_STACKING);
const AI_ADVERSARY_FLAT = squash(AI_ADVERSARY);
const SPIRIT_STRENGTH_FLAT = squash(SPIRIT_STRENGTH);
const README_FLAT = squash(README);

const HELP_SECTIONS = (
  JSON.parse(HELP_JSON) as { sections: readonly { heading: string; body: string }[] }
).sections;

function helpBody(heading: string): string {
  const section = HELP_SECTIONS.find((candidate) => candidate.heading === heading);
  if (!section) {
    throw new Error(`help-content.json must carry a "${heading}" section`);
  }
  return section.body;
}

const HELP_TEXT = HELP_SECTIONS.map((section) => `${section.heading}\n${section.body}`).join('\n');

describe('contested gate docs — card-stacking design note', () => {
  it('states the contested gate covers every member of the opposing stack', () => {
    expect(CARD_STACKING_FLAT).toMatch(/every member of the opposing stack/i);
  });

  it('states that an impossible contest can no longer be formed', () => {
    expect(CARD_STACKING_FLAT).toMatch(/impossible contest can no longer be formed/i);
  });

  it('no longer claims the gate reads only one opposing figure', () => {
    expect(CARD_STACKING_FLAT).not.toMatch(/with the \*\*opposing figure\*\*/i);
    expect(CARD_STACKING_FLAT).not.toMatch(/meet the occupant on its own/i);
  });
});

describe('contested gate docs — AI adversary design note', () => {
  it('records adversary coexistence parity through the shared gate', () => {
    expect(AI_ADVERSARY_FLAT).toMatch(/shared placement gate/i);
    expect(AI_ADVERSARY_FLAT).toMatch(/every member of the opposing stack/i);
    expect(AI_ADVERSARY_FLAT).toMatch(/impossible contest/i);
  });
});

describe('contested gate docs — spirit-strength design note', () => {
  it('states the placement-gate summary against every opposing stack member', () => {
    expect(SPIRIT_STRENGTH_FLAT).toMatch(/every member of the opposing stack/i);
  });
});

describe('contested gate docs — in-game help copy', () => {
  it('states the widened contested-slot rule in the Stacking section', () => {
    const body = helpBody('Stacking');
    expect(body).toMatch(/every member of the opposing stack/i);
    expect(body).toMatch(/impossible contest can no longer be formed/i);
  });

  it('keeps the contemporary wording consistent across the help sections', () => {
    expect(helpBody('How to Play')).toMatch(/every member of the opposing stack/i);
    expect(helpBody('Controls')).toMatch(/every member of the opposing stack/i);
    expect(helpBody('Test Plan')).toMatch(/every member of the opposing stack/i);
  });

  it('no longer claims the contested gate reads only one opposing card or figure', () => {
    expect(HELP_TEXT).not.toMatch(/\bopposing card\b/i);
    expect(HELP_TEXT).not.toMatch(/the two figures could have been alive at the same time/i);
    expect(HELP_TEXT).not.toMatch(/whose occupant it could never have met/i);
    expect(HELP_TEXT).not.toMatch(/whose occupant you could have met/i);
  });
});

describe('contested gate docs — README no longer claims the old single-opponent rule', () => {
  it('states the shared gate covers every member of the opposing stack', () => {
    expect(README_FLAT).toMatch(/every member of the opposing stack/i);
  });

  it('drops the singular opposing-figure contested wording', () => {
    expect(README_FLAT).not.toMatch(/\bopposing figure\b/i);
    expect(README_FLAT).not.toMatch(/the occupant it could never have met/i);
  });
});
