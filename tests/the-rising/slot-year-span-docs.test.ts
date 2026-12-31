/**
 * 1916: The Rising — slot year-span docs accuracy (RISE-0MX0MVHY60076I45,
 * parent RISE-0MX0I5F5N009L4KR).
 *
 * Every occupied slot paints the running intersection of its occupants' adult
 * windows, and the docs must explain what that value means, that the shared
 * helper computes it (no parallel arithmetic), and why a legally-formed
 * contested slot can still read `No contemporaries`. This spec pins the design
 * page and the README to the shipped behaviour so the prose cannot drift from
 * the helper (`src/TheRisingSlotYearSpan.ts`).
 *
 * The helper is imported and its rendered outputs asserted against what the
 * docs quote, so a change to the span format or the empty-overlap message
 * without a matching docs update fails here.
 *
 * @module tests/the-rising/slot-year-span-docs.test
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL,
  formatSlotYearSpanLabel,
} from '../../src/TheRisingSlotYearSpan';

function readRepoFile(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)),
    'utf8',
  );
}

const DESIGN = readRepoFile('docs/card-stacking-design.md');
const README = readRepoFile('README.md');

/** Extract the design page's § *What the slot year span means* section body. */
function slotYearSpanSection(): string {
  const heading = '## What the slot year span means';
  const start = DESIGN.indexOf(heading);
  if (start < 0) {
    throw new Error(`design page must carry the "${heading}" section`);
  }
  const next = DESIGN.indexOf('\n## ', start + heading.length);
  return next < 0 ? DESIGN.slice(start) : DESIGN.slice(start, next);
}

/** Extract the README's opening board/rules summary (before "## The game"). */
function readmeSummary(): string {
  const game = README.indexOf('## The game');
  if (game < 0) {
    throw new Error('README must carry the "## The game" section');
  }
  return README.slice(0, game);
}

describe('slot year span docs — the design page states the contract (AC1/AC2/AC4)', () => {
  it("states the value is the running intersection of every occupant's adult window", () => {
    const section = slotYearSpanSection();
    // Whitespace-insensitive: the prose may be re-wrapped freely.
    expect(section).toMatch(
      /running\s+intersection\s+of\s+every\s+occupant's\s+adult\s+window/i,
    );
  });

  it('names the shared helper and forbids parallel arithmetic', () => {
    const section = slotYearSpanSection();
    expect(section).toContain('src/TheRisingSlotYearSpan.ts');
    expect(section).toContain('slotAdultWindowSpan');
    expect(section).toContain('formatSlotYearSpanLabel');
    // "computed **once**, by the shared helper" — one arithmetic source only.
    expect(section).toMatch(/computed \*\*once\*\*, by the shared helper/i);
    expect(section).toMatch(/re-derives no arithmetic/i);
  });

  it("places the label in the slot's empty half, keeping the player stack clear", () => {
    const section = slotYearSpanSection();
    expect(section).toMatch(/empty half/i);
    expect(section).toMatch(/adversary half/i);
    expect(section).toMatch(/player half/i);
    // A contested slot has no empty half; the player's own stack stays clear.
    expect(section).toMatch(/contested.*fills both\s+halves/is);
    expect(section).toMatch(/player's own stack/i);
  });

  it('explains the No contemporaries case through the contested-slot relaxation', () => {
    const section = slotYearSpanSection();
    expect(section).toMatch(
      /A contested slot relaxes\s+the play-internal pair rule/i,
    );
    expect(section).toMatch(/need not share one common adult year/i);
    expect(section).toMatch(/every\s+individual play was legal/i);
    expect(section).toContain('`No contemporaries`');
  });

  it('names the en dash YYYY–YYYY format and no decorative treatment (AC4)', () => {
    const section = slotYearSpanSection();
    // The format is the UK-English en dash (U+2013), inclusive years.
    expect(section).toContain('YYYY–YYYY');
    expect(section).toMatch(/en\s+dash\s+\(U\+2013\)/i);
    expect(section).not.toMatch(/colou?r band/i);
    expect(section).not.toMatch(/decorative treatment/i);
  });
});

describe('slot year span docs — the README summary mentions the span (AC3)', () => {
  it('mentions the on-slot year span in the board/rules summary', () => {
    const summary = readmeSummary();
    expect(summary).toMatch(/occupied slot/i);
    expect(summary).toContain('YYYY–YYYY');
    expect(summary).toContain('No contemporaries');
  });

  it('keeps the contemporary contest rule the span sits beside', () => {
    expect(readmeSummary()).toMatch(/adult lifetimes overlap/i);
  });
});

describe('slot year span docs — the docs point at live behaviour', () => {
  it('the helper still renders the en dash span and the empty-overlap message', () => {
    // The prose names these two outputs; the helper is the single source of
    // truth, so a change to either must fail here and prompt a docs update.
    expect(formatSlotYearSpanLabel({ from: 1850, to: 1867 })).toBe('1850–1867');
    expect(formatSlotYearSpanLabel({ from: 1872, to: 1867 })).toBe(
      SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL,
    );
    expect(SLOT_YEAR_SPAN_EMPTY_OVERLAP_LABEL).toBe('No contemporaries');
  });
});
