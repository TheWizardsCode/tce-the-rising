/**
 * 1916: The Rising — help-content parsing and right-click menu copy
 * (RISE-0MWO84H4V000ESXO, parent RISE-0MWNEC7QC003KN5W).
 *
 * The player-facing rules live in `src/help-content.json` and are adapted into
 * the shared {@link HelpSection} shape by `src/TheRisingHelpContent.ts`. This
 * spec pins the two things a copy-only change can silently get wrong:
 *
 * - **the JSON still parses and renders:** every authored section becomes a
 *   non-empty `{ heading, body }` pair with no unresolved `{{placeholder}}`, so
 *   the help panel never receives malformed copy or a literal interpolation
 *   token;
 * - **the new right-click copy exists and names the shipped terms:** hand-card
 *   details plus *Play to Slot N* / *Discard*, timeline-stack details plus
 *   *Move up* / *Move down* / *Discard* (retire), the **1-based** slot labels,
 *   and every dismissal path — matching the labels the context-menu model
 *   emits (`TheRisingContextMenu`).
 *
 * The documentation slice (AC4/AC5) also covers the README and the two design
 * pages, so this spec asserts the same gesture is described there alongside the
 * tooltip it reuses.
 *
 * @module tests/the-rising/TheRisingHelpContent.test
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  THERISING_HELP_HEADINGS,
  THERISING_HELP_SECTIONS,
  buildRisingHelpSections,
  defaultRisingHelpValues,
} from '../../src/TheRisingHelpContent';
import { getTurnDraw } from '../../src/TheRisingTurnDraw';

function readRepoFile(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)),
    'utf8',
  );
}

/** The parsed body of one authored section. */
function sectionBody(heading: string): string {
  const section = buildRisingHelpSections().find((candidate) => candidate.heading === heading);
  if (!section) {
    throw new Error(`help content must carry the "${heading}" section`);
  }
  return section.body ?? '';
}

const README = readRepoFile('README.md');
const STACKING_DESIGN = readRepoFile('docs/card-stacking-design.md');
const TOOLTIP_TRIGGER_DESIGN = readRepoFile('docs/spirit-strength-design.md');

describe('help content — the JSON parses into renderable sections (AC2)', () => {
  it('builds every authored section with a non-empty heading and body', () => {
    const sections = buildRisingHelpSections();

    expect(sections.map((section) => section.heading)).toEqual([...THERISING_HELP_HEADINGS]);
    expect(sections.length).toBeGreaterThan(0);

    for (const section of sections) {
      expect(typeof section.heading).toBe('string');
      expect(section.heading.trim().length).toBeGreaterThan(0);
      expect(typeof section.body).toBe('string');
      expect((section.body ?? '').trim().length).toBeGreaterThan(0);
    }
  });

  it('leaves no interpolation placeholder unresolved in the shipped copy', () => {
    const unresolved = THERISING_HELP_SECTIONS.filter((section) =>
      /\{\{\w+\}\}/.test(section.body ?? ''),
    );

    expect(unresolved.map((section) => section.heading)).toEqual([]);
  });

  it('interpolates a supplied dynamic value through the existing pattern (AC2)', () => {
    const values = { ...defaultRisingHelpValues(), boardSlotCount: 9 };
    const body = buildRisingHelpSections(values).find(
      (section) => section.heading === 'Right-click Menu',
    )?.body;

    expect(body).toContain('9-slot timeline');
    expect(body).not.toContain('{{boardSlotCount}}');
  });
});

describe('help content — the right-click menu copy is shipped (AC1/AC3)', () => {
  it('describes the hand-card menu: details, Play to Slot N and Discard', () => {
    const body = sectionBody('Right-click Menu');

    expect(body).toMatch(/right-click/i);
    expect(body).toMatch(/hand card/i);
    expect(body).toMatch(/Play to Slot N/);
    expect(body).toMatch(/\*\*Discard\*\*/);
    // The detail block is the tooltip's facts, not a second description.
    expect(body).toMatch(/same facts its tooltip carries/i);
  });

  it('describes the timeline-stack menu: details, Move up, Move down and Discard (retire)', () => {
    const body = sectionBody('Right-click Menu');

    expect(body).toMatch(/timeline stacks/i);
    expect(body).toMatch(/Move up/);
    expect(body).toMatch(/Move down/);
    expect(body).toMatch(/Discard\*\* \(retire\)/);
    expect(body).toMatch(/whole stack is the unit/i);
  });

  it('names which slot each move direction targets', () => {
    const body = sectionBody('Right-click Menu');

    // RISE-0MWJNMYZ4002CK5V: *Move up* is the next higher-numbered slot, drawn
    // to the right (a later time period), and *Move down* the next lower one,
    // drawn to the left (an earlier time period), so the copy can never invert.
    expect(body).toMatch(/\*\*Move up\*\* moves the stack one slot to the \*\*right\*\* on the timeline/);
    expect(body).toMatch(/Slot 3 moves up into Slot 4/);
    expect(body).toMatch(/a later time period/);
    expect(body).toMatch(/\*\*Move down\*\* moves it one slot to the \*\*left\*\*/);
    expect(body).toMatch(/an earlier time period/);
  });

  it('uses the shipped 1-based slot labels (Slot 1 is timeline index 0) (AC3)', () => {
    const body = sectionBody('Right-click Menu');

    expect(body).toMatch(/1-based/);
    expect(body).toMatch(/Slot 1\*\* is the first timeline position \(index 0\)/);
  });

  it('names every dismissal path and the no-state-change guarantee', () => {
    const body = sectionBody('Right-click Menu');

    expect(body).toMatch(/Escape/);
    expect(body).toMatch(/left-click or right-click outside/i);
    expect(body).toMatch(/right-click on another card/i);
    expect(body).toMatch(/board repaint/i);
    expect(body).toMatch(/window blur/i);
    expect(body).toMatch(/tab being hidden/i);
    expect(body).toMatch(/without changing state/i);
    expect(body).toMatch(/fully inside the viewport/i);
    expect(body).toMatch(/never starts a drag/i);
    expect(body).toMatch(/spends a turn/i);
  });

  it('adds a right-click step to the in-game test plan', () => {
    const testPlan = sectionBody('Test Plan');

    expect(testPlan).toMatch(/Right-click one of your hand cards/);
    expect(testPlan).toMatch(/Right-click one of your timeline stacks/);
    expect(testPlan).toMatch(/Escape/);
  });
});

describe('docs — the right-click path is documented with the gestures it reuses (AC4/AC5)', () => {
  it('the README carries a Right-click menu section for hand cards and timeline stacks', () => {
    expect(README).toMatch(/^### Right-click menu$/m);
    expect(README).toMatch(/Play to Slot N/);
    expect(README).toMatch(/Move up/);
    expect(README).toMatch(/Move down/);
    expect(README).toMatch(/\*\*Move up\*\* moves the stack one slot to the \*\*right\*\* on the/);
    expect(README).toMatch(/\*\*higher-numbered\*\* slot, a later time period/);
    expect(README).toMatch(/\*\*Move down\*\* moves it one slot to the/);
    expect(README).toMatch(/Escape/);
    expect(README).toMatch(/never starts a drag/i);
    expect(README).toContain('src/TheRisingContextMenu.ts');
  });

  it('the stacking design page documents the whole-stack right-click route', () => {
    expect(STACKING_DESIGN).toMatch(/Right-click route/);
    expect(STACKING_DESIGN).toMatch(/canMoveStackOnTimeline/);
    expect(STACKING_DESIGN).toMatch(/retire-spirit/);
    // The overlay is the engine's shared component now (RISE-0MX231P5D002GSYL):
    // the page points at `ui/ContextMenu`, never at a game-local copy.
    expect(STACKING_DESIGN).toMatch(/ui\/ContextMenu/);
    expect(STACKING_DESIGN).not.toMatch(/src\/scenes\/TheRisingContextMenuView\.ts/);
  });

  it('the tooltip design page states that right-click bypasses the hover dwell', () => {
    expect(TOOLTIP_TRIGGER_DESIGN).toMatch(/Right-click bypasses the dwell/);
    expect(TOOLTIP_TRIGGER_DESIGN).toMatch(/immediately/i);
    expect(TOOLTIP_TRIGGER_DESIGN).toMatch(/supersedes that card's tooltip/);
  });
});

describe('docs — the turn-draw flag, draw step and End turn are documented (RISE-0MXN5PEA7004T4E8)', () => {
  it('the README flag table lists VITE_RISING_TURN_DRAW with its default and rulesets', () => {
    expect(README).toMatch(/\| `VITE_RISING_TURN_DRAW` \| `true`, `false` \| `true` \(on\) \|/);
    // The prose beneath the table explains both rulesets gated by the one flag.
    expect(README).toMatch(/\*\*Turn draw \(`VITE_RISING_TURN_DRAW`\)\.\*\*/);
    expect(README).toMatch(/Both of its behaviours are\s+gated by the one flag/);
    expect(README).toMatch(/the turn-draw ruleset[^]*?already drawn/);
    expect(README).toMatch(/manual-draw[^]*?manual deck click/i);
    // It composes with — without depending on — draw-and-play.
    expect(README).toMatch(/without depending on[^]*?`VITE_RISING_DRAW_AND_PLAY`/);
    expect(README).toContain('getTurnDraw()');
  });

  it('the README turn prose states the automatic opening draw, the settling actions and the legacy deck click', () => {
    expect(README).toMatch(/turn-draw[^]*?opens with the front card of the draw deck \*\*already drawn\*\*/);
    expect(README).toMatch(/below the cap of five and the deck is not empty/);
    expect(README).toMatch(/settled by a \*\*play\*\*, a \*\*discard\*\*, a \*\*retire\*\* or \*\*End turn\*\*/);
    expect(README).toMatch(/legacy\s+build[^]*?keeps the \*\*manual deck click\*\*/);
    // The HUD pass is described as a general pass that never draws or moves a card.
    expect(README).toMatch(/\*\*End turn\*\* — the \*\*End turn\*\* button \(between the timeline and your hand/);
    expect(README).toMatch(/general pass/);
    expect(README).toMatch(/without drawing or moving a card/);
    // No stale "draw is optional" / mandatory deck click copy survives.
    expect(README).not.toMatch(/draw is optional/i);
  });

  it('the README file inventory names the resolver and the layout row keeps the turnBar.center anchor', () => {
    expect(README).toMatch(/\| `src\/TheRisingTurnDraw\.ts` \|/);
    expect(README).toMatch(/\| `src\/TheRisingTurnDraw\.ts` \|[^\n]*getTurnDraw\(\)[^\n]*single source of truth/);
    expect(README).toMatch(/\| `src\/layouts\/rising\.layout\.json` \|[^\n]*turnBar\.center/);
  });

  it('the help copy describes the draw step, the End turn reason and the quick-reference entry', () => {
    const howToPlay = sectionBody('How to Play');
    expect(howToPlay).toMatch(/turn-draw ruleset is enabled/);
    expect(howToPlay).toMatch(/below the cap of five and the deck is not empty/);
    expect(howToPlay).toMatch(/\*\*End turn\*\*[^]*?nothing is worth placing/);
    expect(howToPlay).toMatch(/manual deck click/);

    const controls = sectionBody('Controls');
    expect(controls).toMatch(/^\[ Draw button \]:/m);
    // The button sits between the timeline and the player's hand (producer
    // review 2026-12-19), not at the top of the board.
    expect(controls).toMatch(/between the timeline and your hand/i);
    expect(controls).not.toMatch(/top centre of the board/i);
    expect(controls).toMatch(/^\[ End turn \]:/m);
    expect(controls).toMatch(/\[ End turn \][^\n]*general pass/);
    expect(controls).toMatch(/nothing in your hand is worth placing/);
    expect(controls).toMatch(/never draws and never moves a card/);
    expect(controls).toMatch(/one undo restores the previous turn/);

    const testPlan = sectionBody('Test Plan');
    expect(testPlan).toMatch(/^13\. Press \*\*End turn\*\*/m);
  });

  it('the help copy interpolates the turn-draw ruleset this build plays', () => {
    expect(defaultRisingHelpValues().turnDraw).toBe(getTurnDraw() ? 'enabled' : 'disabled');

    const disabled = buildRisingHelpSections({
      ...defaultRisingHelpValues(),
      turnDraw: 'disabled',
    })
      .find((section) => section.heading === 'How to Play')
      ?.body;
    expect(disabled).toMatch(/turn-draw ruleset is disabled/);

    const enabled = buildRisingHelpSections({
      ...defaultRisingHelpValues(),
      turnDraw: 'enabled',
    })
      .find((section) => section.heading === 'How to Play')
      ?.body;
    expect(enabled).toMatch(/turn-draw ruleset is enabled/);
  });
});
