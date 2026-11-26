/**
 * 1916: The Rising — card tooltip dwell documentation accuracy
 * (RISE-0MWNEACUU009KOTH).
 *
 * The hover-intent dwell is host configuration — `RISING_CARD_TOOLTIP_HOVER_DELAY_MS`
 * (1 s) and `RISING_CARD_TOOLTIP_TOUCH_DELAY_MS` (0.5 s) — but the player-facing
 * description of it is prose in the README and the two design notes. That prose
 * drifted silently: when the producer shortened the mouse dwell from 1.5 s to
 * 1 s (2026-11-21) every surface was updated except the card-tooltip paragraph
 * in `README.md`, which kept printing "1.5 s". The audit caught it (AC12) only
 * because a human read the file.
 *
 * These assertions pin the documented figures to the shipped constants, so a
 * future dwell change that is not carried into the docs fails the suite instead
 * of shipping copy that misdescribes the game.
 *
 * @module tests/the-rising/card-tooltip-dwell-docs.test
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  RISING_CARD_TOOLTIP_HOVER_DELAY_MS,
  RISING_CARD_TOOLTIP_TOUCH_DELAY_MS,
} from '../../src/scenes/TheRisingConstants';

function readRepoFile(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)),
    'utf8',
  );
}

const README = readRepoFile('README.md');
const SPIRIT_STRENGTH = readRepoFile('docs/spirit-strength-design.md');
const CARD_STACKING = readRepoFile('docs/card-stacking-design.md');

/** The prose spelling of a millisecond delay, in seconds (1000 → "1"). */
function secondsOf(delayMs: number): string {
  return String(delayMs / 1000);
}

const MOUSE_SECONDS = secondsOf(RISING_CARD_TOOLTIP_HOVER_DELAY_MS);
const TOUCH_SECONDS = secondsOf(RISING_CARD_TOOLTIP_TOUCH_DELAY_MS);

/** The two `| … |` rows of the design note's dwell table. */
function dwellTableRow(input: string): string {
  const match = SPIRIT_STRENGTH.match(new RegExp(`^\\| ${input}[^\\n]*`, 'm'));
  return match ? match[0] : '';
}

describe('card tooltip dwell documentation (RISE-0MWNEACUU009KOTH)', () => {
  it('ships the documented dwells as host configuration', () => {
    expect(RISING_CARD_TOOLTIP_HOVER_DELAY_MS).toBe(1000);
    expect(RISING_CARD_TOOLTIP_TOUCH_DELAY_MS).toBe(500);
  });

  it('states the shipped mouse and touch dwell in the README card-face paragraph', () => {
    const paragraph = README.match(/same face for \*\*[^*]+\*\* \(mouse\)[^\n]*/);

    expect(paragraph, 'README card tooltip dwell paragraph').not.toBeNull();
    expect(paragraph?.[0]).toContain(`**${MOUSE_SECONDS} s** (mouse)`);
    expect(paragraph?.[0]).toContain(
      `**${TOUCH_SECONDS} s** (touch press-and-hold)`,
    );
  });

  it('pins the design note dwell table to the constants', () => {
    expect(dwellTableRow('Mouse hover')).toContain(
      `**${RISING_CARD_TOOLTIP_HOVER_DELAY_MS} ms**`,
    );
    expect(dwellTableRow('Mouse hover')).toContain(
      '`RISING_CARD_TOOLTIP_HOVER_DELAY_MS`',
    );
    expect(dwellTableRow('Touch press-and-hold')).toContain(
      `**${RISING_CARD_TOOLTIP_TOUCH_DELAY_MS} ms**`,
    );
    expect(dwellTableRow('Touch press-and-hold')).toContain(
      '`RISING_CARD_TOOLTIP_TOUCH_DELAY_MS`',
    );
  });

  it('states the shipped dwell in the card-stacking note', () => {
    expect(CARD_STACKING).toContain(
      `dwell — ${MOUSE_SECONDS} s of resting on the same face with a mouse, ` +
        `${TOUCH_SECONDS} s for a touch`,
    );
  });

  it('leaves no stale 1.5 s dwell claim in the user-facing docs', () => {
    // The only legitimate surviving mention of 1.5 s is the constant's own
    // historical note explaining why the original value was shortened.
    const staleMouseDwell = /\*\*1\.5 s\*\* \(mouse\)|dwell — 1\.5 s/;

    expect(README).not.toMatch(staleMouseDwell);
    expect(CARD_STACKING).not.toMatch(staleMouseDwell);
    expect(SPIRIT_STRENGTH).not.toMatch(staleMouseDwell);
  });
});
