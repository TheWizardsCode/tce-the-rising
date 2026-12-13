/**
 * Adoption contract for the shared completion-driven drag helper
 * (RISE-0MXHG3T32005V1FY).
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
 * pointer-dispatch body or a fixed drag beat:
 *
 *   1. every local drag helper delegates to `./dragGestures`;
 *   2. none of them dispatches its own pointer events or sleeps a beat;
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

/** The local drag helpers the interaction spec must keep delegating. */
const DELEGATING_HELPERS = [
  'dragPointerBetween',
  'simulateDrag',
  'dragWithMidpoint',
  'dragAndHold',
] as const;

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
  it.each(DELEGATING_HELPERS)('%s delegates to ./dragGestures and paces no beat itself', (name) => {
    const bodies = functionBodies(SOURCE, name);
    expect(bodies.length, `${name} must exist in the interaction spec`).toBeGreaterThan(0);

    for (const body of bodies) {
      expect(body, `${name} must use the shared helper`).toMatch(SHARED_HELPER_CALL);
      expect(body, `${name} must not dispatch pointer events itself`).not.toContain('dispatchEvent(');
      expect(body, `${name} must not sleep a drag beat`).not.toContain('setTimeout(');
      expect(body, `${name} must not sleep a drag beat`).not.toMatch(/\bsleep\(/);
    }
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
