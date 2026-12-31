/**
 * Adoption contract for the shared completion-driven drag helper
 * (RISE-0MXHG3T32005V1FY, RISE-0MX7O0XGD004UTIA).
 *
 * `./dragGestures` waits for the gesture's own observable progress — a drag in
 * flight before the move, the drag's end plus the pressed card's snap-back /
 * reorder tween before the assertions — because a fixed per-beat sleep races
 * the frame loop: on a CPU-starved host the press and the move coalesce into
 * one frame (no drag at all) and a 250 ms sleep can outlive a 200 ms tween,
 * which made the browser suite hang rather than fail.
 *
 * The browser specs prove the behaviour; this spec pins the **shape** that
 * makes the behaviour hold, so a later edit cannot quietly reintroduce a local
 * pointer-dispatch body, a per-describe gesture copy or a fixed drag beat:
 *
 *   1. the per-describe copies (`simulateDrag`, `dragPointerBetween`,
 *      `dragWithMidpoint`) are gone — one gesture implementation, in
 *      `./dragGestures`;
 *   2. the one remaining local split helper (`dragAndHold`) delegates to the
 *      shared beats and paces none of them itself;
 *   3. the one deliberate exception — the right-button gesture that must never
 *      start a drag — paces its beats with `nextFrame`, not a fixed sleep.
 *
 * A structural pin is the right tool here: the defect being excluded is a
 * *pacing* change that is invisible to an assertion on the end state when the
 * host is idle (the old code passed on an idle machine).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SPEC = path.join(__dirname, 'the-rising-interaction.browser.test.ts');

/** The per-describe gesture copies that must not come back. */
const REMOVED_HELPERS = [
  'simulateDrag',
  'dragPointerBetween',
  'dragWithMidpoint',
] as const;

/** The local split helper that stays, delegating to the shared beats. */
const SPLIT_HELPER = 'dragAndHold';

const SHARED_HELPER_CALL =
  /\b(dragGesture|startDragGesture|moveDragPointer|releaseDragGesture|nextFrame)\(/;

/** Source of the interaction spec, read once for every assertion below. */
const SOURCE = fs.readFileSync(SPEC, 'utf8');

/**
 * Every `function <name>(...)` body in `source`, brace-balanced.
 *
 * A tiny scanner rather than a full parse: the spec is TypeScript with no
 * dependencies to lean on here (the unit project runs without the browser
 * toolchain) and the bodies are plain function declarations.
 */
function functionBodies(source: string, name: string): string[] {
  const bodies: string[] = [];
  const marker = `function ${name}(`;
  let from = source.indexOf(marker);
  while (from >= 0) {
    const open = source.indexOf('{', source.indexOf(')', from));
    let depth = 0;
    let end = open;
    for (let index = open; index < source.length; index += 1) {
      if (source[index] === '{') depth += 1;
      else if (source[index] === '}') {
        depth -= 1;
        if (depth === 0) {
          end = index;
          break;
        }
      }
    }
    bodies.push(source.slice(open, end + 1));
    from = source.indexOf(marker, end);
  }
  return bodies;
}

describe('drag helper adoption (interaction spec)', () => {
  it.each(REMOVED_HELPERS)('%s is gone — one gesture implementation, in ./dragGestures', (name) => {
    expect(
      functionBodies(SOURCE, name),
      `${name} must not come back: the interaction spec must call ./dragGestures directly`,
    ).toHaveLength(0);
    expect(SOURCE, `${name} must not be called from a spec either`).not.toContain(`${name}(`);
  });

  it(`${SPLIT_HELPER} delegates to ./dragGestures and paces no beat itself`, () => {
    const bodies = functionBodies(SOURCE, SPLIT_HELPER);
    expect(bodies.length, `${SPLIT_HELPER} must exist in the interaction spec`).toBeGreaterThan(0);

    for (const body of bodies) {
      expect(body, `${SPLIT_HELPER} must use the shared helper`).toMatch(SHARED_HELPER_CALL);
      expect(body, `${SPLIT_HELPER} must not dispatch pointer events itself`).not.toContain('dispatchEvent(');
      expect(body, `${SPLIT_HELPER} must not sleep a drag beat`).not.toContain('setTimeout(');
      expect(body, `${SPLIT_HELPER} must not sleep a drag beat`).not.toMatch(/\bsleep\(/);
    }
  });

  it('every drag in the interaction spec goes through the shared helper', () => {
    // The shared gesture is imported and used at the drag call sites; the
    // spec's own pointer-dispatch helper is left for clicks and hovers only.
    expect(SOURCE, 'the spec must import the shared gesture').toContain("from './dragGestures'");
    const gestures = SOURCE.match(/\bdragGesture\(/g) ?? [];
    expect(gestures.length, 'the spec must drive its drags with dragGesture').toBeGreaterThan(0);
  });

  it('the right-button non-drag gesture beats on frames, not fixed sleeps', () => {
    const rightButtonDrag = SOURCE.slice(
      SOURCE.indexOf('// A right-button drag to a slot never becomes a play/discard drag.'),
    ).slice(0, 1_400);
    expect(rightButtonDrag, 'the right-button exception must stay documented').toContain(
      'does **not** use the shared helper',
    );
    expect(rightButtonDrag, 'the right-button gesture must beat on frames').toContain('await nextFrame();');
    expect(rightButtonDrag, 'the right-button gesture must not sleep a beat').not.toContain('settlePointer();');
  });
});
