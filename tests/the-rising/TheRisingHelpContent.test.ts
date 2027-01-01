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
import { momentPolarityRule } from '../../src/TheRisingCardTooltip';
import { getTurnDraw } from '../../src/TheRisingTurnDraw';
import { MOMENT_MINUS_SIGN } from '../../src/scenes/TheRisingCardFace';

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
    expect(README).toMatch(
      /settled by a \*\*play\*\*, a\s+\*\*discard\*\*, a \*\*retire\*\*, a \*\*timeline move\*\* or \*\*End turn\*\*/,
    );
    // The parked turn-draw phase is the whole action window (audit-rejection
    // fix, RISE-0MXN027SG002QVJ9): a timeline move or moment stays legal there.
    expect(README).toMatch(/automatic draw parks the turn for your whole action window/);
    expect(README).toMatch(/legacy\s+build[^]*?keeps the \*\*manual deck click\*\*/);
    // The HUD pass is described as a general pass that never draws or moves a card.
    expect(README).toMatch(/\*\*End turn\*\* — the \*\*End turn\*\* button \(above your discard pile/);
    expect(README).toMatch(/general pass/);
    expect(README).toMatch(/without drawing or moving a card/);
    // No stale "draw is optional" / mandatory deck click copy survives.
    expect(README).not.toMatch(/draw is optional/i);
  });

  it('the README file inventory names the resolver and the layout row keeps the endTurn.center anchor', () => {
    expect(README).toMatch(/\| `src\/TheRisingTurnDraw\.ts` \|/);
    expect(README).toMatch(/\| `src\/TheRisingTurnDraw\.ts` \|[^\n]*getTurnDraw\(\)[^\n]*single source of truth/);
    expect(README).toMatch(/\| `src\/layouts\/rising\.layout\.json` \|[^\n]*endTurn\.center/);
  });

  it('the help copy describes the draw step, the End turn reason and the quick-reference entry', () => {
    const howToPlay = sectionBody('How to Play');
    expect(howToPlay).toMatch(/turn-draw ruleset is enabled/);
    expect(howToPlay).toMatch(/below the cap of five and the deck is not empty/);
    expect(howToPlay).toMatch(/\*\*End turn\*\*[^]*?nothing is worth placing/);
    expect(howToPlay).toMatch(/manual deck click/);

    const controls = sectionBody('Controls');
    expect(controls).toMatch(/^\[ Draw button \]:/m);
    // The button sits above the player's discard pile (producer review
    // 2026-12-28), not at the top of the board and not centred on the board.
    expect(controls).toMatch(/above your discard pile/i);
    expect(controls).not.toMatch(/between the timeline and your hand/i);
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

/**
 * RISE-0MXUB0WG8005GSU5 (parent RISE-0MXU9ZQ8Q004QFNP): the docs slice for the
 * pre-face-off staging, the `Initiate Face-Off?` confirmation gate and the
 * all-participant arena. The change is presentation only, so these assertions
 * pin three things a documentation-only change can silently get wrong: the
 * copy names the shipped dialog title and both actions, it states that
 * cancelling costs nothing, and it never implies a rule or a balance change.
 */
describe('docs — the face-off confirmation gate is documented (RISE-0MXUB0WG8005GSU5)', () => {
  it('the README carries a section for the player-initiated confirmation', () => {
    expect(README).toMatch(/^### Confirming a contested placement$/m);
    expect(README).toMatch(/`Initiate Face-Off\?`/);
    expect(README).toMatch(/`\[ Yes \]` and `\[ No \]`/);
    // The gate reads the play provisionally and sources the staged set from the
    // rules layer, never from what is on screen.
    expect(README).toMatch(/provisional/);
    expect(README).toContain('evaluateSupportBonus');
    expect(README).toContain('stackFanSpreads');
    expect(README).toContain('supportPreviewFanBudget');
    // Every staged supporting card fans out around the contested slot so it
    // reads as its own card instead of stacking behind its neighbours.
    expect(README).toMatch(/fanned per side around the slot centre/);
    expect(README).toMatch(/instead of\s+stacking behind its neighbours/);
    // The dialog is a compact, scrim-free surface placed clear of the staged
    // cards (RISE-0MY64FNEJ002XHLK), not the shared full-screen overlay helper.
    expect(README).toContain('RISING_FACE_OFF_DIALOG_WIDTH');
    expect(README).toContain('RISING_FACE_OFF_DIALOG_HEIGHT');
    expect(README).toMatch(/compact, scrim-free confirmation\s+surface/);
    expect(README).toMatch(/no\*\*\s+full-screen scrim/);
    expect(README).toMatch(/staged support card at the contested slot stays\s+visible/);
    expect(README).toMatch(/RISE-0MXUB0TD90093OOV/);
    // The contested-placement bullet links the new section.
    expect(README).toMatch(/\[Confirming a contested placement\]\(#confirming-a-contested-placement\)/);
  });

  it('the README states that cancelling a contest costs nothing', () => {
    expect(README).toMatch(/cancelling costs nothing/i);
    expect(README).toMatch(/no autosave write/i);
    expect(README).toMatch(/no undo command is created/i);
    expect(README).toMatch(/the turn can be spent differently/);
    // Every staged card returns to the slot it came from.
    expect(README).toMatch(/returnSupportPreview/);
    expect(README).toMatch(/goes\s+back to the slot it came from/);
  });

  it('the README keeps the adversary out of the gate and the reduced-motion path operable', () => {
    expect(README).toMatch(/adversary-initiated face-off keeps its existing direct sequence/);
    expect(README).toMatch(/conditional on player initiation/);
    expect(README).toMatch(/RISE-0MXUB0VTY000H4T8/);
    expect(README).toMatch(/fully operable/);
  });

  it('the README describes the full-participant arena presentation and its attack beats', () => {
    expect(README).toMatch(/^### Confirming a contested placement$/m);
    expect(README).toMatch(/playSupportAttackBeat/);
    expect(README).toMatch(/RISING_SUPPORT_ATTACK_BEAT_MS/);
    expect(README).toMatch(/RISING_FACEOFF_SUPPORT_BUDGET_MS/);
    expect(README).toMatch(/arenaSequenceFitsBudget/);
    // Every participant attacks, survivors included.
    expect(README).toMatch(/every remaining participant/i);
    // The rows stage every member of every contributing support stack, removed
    // supporters included (RISE-0MXUB0ULW007RC7A).
    expect(README).toMatch(/every member of each contributing support stack/);
    expect(README).toMatch(/including the supporters the resolution removes/);
  });

  it('the help copy carries the same explanation in player-facing language', () => {
    const body = sectionBody('Confirming a Face-Off');

    expect(body).toMatch(/`Initiate Face-Off\?`/);
    expect(body).toMatch(/\*\*`Yes`\*\*/);
    expect(body).toMatch(/\*\*`No`\*\*/);
    // The staged set is both sides' whole commitment, from the rules records.
    expect(body).toMatch(/every member of each contributing support stack/);
    expect(body).toMatch(/fanned out side by side around the slot/);
    expect(body).toMatch(/every participating card is visible/);
    expect(body).toMatch(/rules records/);
    // Cancelling costs nothing.
    expect(body).toMatch(/cancels the contest at no cost/);
    expect(body).toMatch(/no turn is spent/);
    expect(body).toMatch(/no autosave write/);
    expect(body).toMatch(/spend the turn differently/);
    // Input is gated while the dialog is open, and it survives reduced motion.
    expect(body).toMatch(/board, the hand and drag input are refused/);
    expect(body).toMatch(/reduced motion/);
    expect(body).toMatch(/The adversary does not ask\./);
  });

  it('the help test plan steps the confirmation gate', () => {
    const testPlan = sectionBody('Test Plan');

    expect(testPlan).toMatch(/^14\. /m);
    expect(testPlan).toMatch(/`Initiate Face-Off\?`/);
    expect(testPlan).toMatch(/turn unspent/);
  });

  it('the help copy introduces no rule or balance value the build does not ship', () => {
    const body = sectionBody('Confirming a Face-Off');

    // No new numeric strength, VP or percentage claim: the copy is about the
    // question asked, not new arithmetic.
    expect(body).not.toMatch(/\b\d+ (?:victory points|VP|strength)\b/);
    expect(body).not.toMatch(/\d+%/);
  });

  it('the stacking design page records the change as presentation only', () => {
    expect(STACKING_DESIGN).toMatch(/^## The face-off stage is presentation only$/m);
    // Participants are read from the existing rules records.
    expect(STACKING_DESIGN).toContain('evaluateSupportBonus');
    expect(STACKING_DESIGN).toMatch(/`SupportBonus\.helpers`/);
    expect(STACKING_DESIGN).toMatch(/`memberStrengths`/);
    expect(STACKING_DESIGN).toMatch(/presentation-only naming fallback/);
    // Every unchanged surface the AC names.
    expect(STACKING_DESIGN).toMatch(/face-off arithmetic/i);
    expect(STACKING_DESIGN).toMatch(/symmetric damage exchange/i);
    expect(STACKING_DESIGN).toMatch(/victory points/i);
    expect(STACKING_DESIGN).toMatch(/removal scope/i);
    expect(STACKING_DESIGN).toMatch(/support sweep/i);
    expect(STACKING_DESIGN).toMatch(/VITE_RISING_FACE_OFF_SUPPORT_SWEEP/);
    expect(STACKING_DESIGN).toMatch(/adversary policy/i);
    expect(STACKING_DESIGN).toMatch(/undo\/redo/i);
  });

  it('the design page states the cancellation is free and the rows are record-sourced', () => {
    expect(STACKING_DESIGN).toMatch(/cancelling a contest costs nothing/i);
    expect(STACKING_DESIGN).toMatch(/byte-for-byte equal/);
    expect(STACKING_DESIGN).toMatch(/no autosave write/);
    expect(STACKING_DESIGN).toMatch(/stages each of its members/);
    // The supporting rules sections stay untouched by the presentation change.
    expect(STACKING_DESIGN).toMatch(/RISE-0MXUB0ULW007RC7A/);
    expect(STACKING_DESIGN).toMatch(/RISE-0MXUB0V7M0068KB9/);
  });

  it('the docs describe the compact, scrim-free confirmation surface (RISE-0MY64FNEJ002XHLK)', () => {
    expect(STACKING_DESIGN).toMatch(/confirmation surface is compact and scrim-free/i);
    expect(STACKING_DESIGN).toMatch(/no\*\* full-screen scrim/);
    expect(STACKING_DESIGN).toContain('RISING_FACE_OFF_DIALOG_WIDTH');
    // The staged cards fan out side by side around the contested slot so each
    // one stays visible (the shared stack-fan geometry, budgeted to the
    // viewport edge) while the player answers.
    expect(STACKING_DESIGN).toMatch(/The staging fan is the shared stack fan/);
    expect(STACKING_DESIGN).toContain('supportPreviewFanBudget');
    // The staged cards stay visible while the player answers, and the dialog
    // opens only once the staging slide has settled.
    expect(STACKING_DESIGN).toMatch(/stay visible while the player answers/);
    expect(STACKING_DESIGN).toMatch(/staging slide has settled/);

    const body = sectionBody('Confirming a Face-Off');
    expect(body).toMatch(/small `Initiate Face-Off\?` dialog appears below them/);
    expect(body).toMatch(/no full-screen dimming/);
    expect(body).toMatch(/compact enough that every staged card stays visible/);
    expect(body).toMatch(/settled/);

    const testPlan = sectionBody('Test Plan');
    expect(testPlan).toMatch(/once they have settled, a small `Initiate Face-Off\?` dialog opens below them leaving the staged cards visible/);
  });
});

/**
 * The Key Moments copy states the slot-aura strength model: every allied
 * character gains the authored value, the card's own-side participant is the
 * key figure whose printed strength doubles in place of the bonus, and the
 * opposing participant is the named enemy which loses the authored value.
 * The help text must agree with the tooltip's `momentPolarityRule` for both
 * deck sides.
 */
describe('help content — Key Moments states doubling, named-enemy debuff and own-side polarity', () => {
  /** The single help paragraph that states the moment polarity rule. */
  function polaritySentence(): string {
    const line = sectionBody('Key Moments')
      .split('\n')
      .map((candidate) => candidate.trim())
      .find((candidate) => candidate.includes('Polarity decides who a moment helps'));
    if (!line) {
      throw new Error('the Key Moments section must state the polarity rule');
    }
    return line;
  }

  it('states the aura, doubled key figure and named-enemy reduction', () => {
    const body = sectionBody('Key Moments');

    expect(body).toMatch(/every allied character on that slot/i);
    expect(body).toMatch(/key figure[\s\S]{0,120}doubl/i);
    expect(body).toMatch(/named enemy[\s\S]{0,120}(?:loses|reduced)/i);
    // A single-person moment names no enemy, so it debuffs no one.
    expect(body).toMatch(/single-person moment names no (?:named )?enemy/i);
  });

  it('states the polarity as read from the card’s own side', () => {
    const sentence = polaritySentence();

    expect(sentence).toMatch(/read from the card'?s own side/i);
    // The card's own participant is the doubled key figure and the opposing
    // participant the debuffed named enemy, whichever side holds the card.
    expect(sentence).toMatch(/own(?:-| )side participant[^.]{0,60}key figure/i);
    expect(sentence).toMatch(/opposing participant[^.]{0,60}named enemy/i);
    // The old whole-side `+N`/`−N` polarity claim is gone.
    expect(sentence).not.toMatch(/own side receives `\+N`/i);
    expect(sentence).not.toMatch(/opposing participant `−N`/i);
  });

  it('states the concession polarity as a spirit-side actor card debuffing every adversary', () => {
    const sentence = polaritySentence();

    expect(sentence).toMatch(/concession moment[\s\S]{0,80}spirit-side/i);
    expect(sentence).toMatch(/naming one adversary actor/i);
    expect(sentence).toMatch(/every adversary on the slot/i);
    expect(sentence).toMatch(/reduced by `N` strength/i);
  });

  it('agrees with the shipped tooltip polarity rule for both deck sides', () => {
    const sentence = polaritySentence();

    for (const side of ['spirit', 'adversary'] as const) {
      const opposing = side === 'spirit' ? 'adversary' : 'spirit';
      // One source of truth: the tooltip names the card's own participant as
      // the doubled key figure and the opposing one as the reduced named enemy …
      const rule = momentPolarityRule('two-person', 2, side);
      expect(rule).toContain(`the key figure (${side} participant) doubles`);
      expect(rule).toContain(`the named enemy (${opposing} participant) is reduced`);
      // … and the help copy reads the same participant order for that side.
      expect(sentence).toContain(`key figure ${side} doubled`);
      expect(sentence).toContain(
        `named enemy ${opposing} \`${MOMENT_MINUS_SIGN}N\``,
      );
    }
  });
});

/**
 * The Key Moments copy states the no-battle sweep rule
 * (RISE-0MX0J5U5Y001ZI8G): an enemy placement onto a slot holding a moment
 * with no allied characters moves the moment face-up to its owner's discard
 * pile with no face-off, and a moment on a defended slot is not swept.
 */
describe('help content — Key Moments states the no-battle sweep rule (AC4)', () => {
  it('states the enemy-placement sweep with no battle and its discard destination', () => {
    const body = sectionBody('Key Moments');

    expect(body).toMatch(/sweep|swept/i);
    expect(body).toMatch(/no battle|no face-off/i);
    expect(body).toMatch(/enemy|opposing/i);
    expect(body).toMatch(/discard pile/i);
    expect(body).toMatch(/allied character/i);
  });
});
