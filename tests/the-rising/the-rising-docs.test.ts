/**
 * 1916: The Rising — player-facing rules copy in the README
 * (RISE-0MVLJE04R001BR4G).
 *
 * The README is the maintained rules reference outside the game, so it must
 * state the delivered rules: **ordered placement** (per side, non-decreasing
 * death years across occupied slots, gaps and equal death years allowed, no
 * re-sorting and no adversary constraint) and the **discard** action (consumes
 * the turn, face-up discard pile, draw again next turn, legal during the grace
 * turn). The copy is the deliverable, so these assertions read the committed
 * README by section rather than grepping an arbitrary phrase.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const README = readFileSync(
  fileURLToPath(new URL('../../README.md', import.meta.url)),
  'utf-8',
);

/**
 * The body of a `###` section, up to the next `##`/`###` heading.
 *
 * Throws when the heading is missing so a renamed section fails loudly rather
 * than silently asserting against an empty string.
 */
function section(heading: string): string {
  const marker = `### ${heading}`;
  const start = README.indexOf(marker);
  if (start === -1) {
    throw new Error(`README section "${heading}" not found`);
  }
  const rest = README.slice(start + marker.length);
  const nextHeading = rest.search(/\n#{2,3} /);
  const body = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
  // Collapse the prose wrapping so assertions match phrases, not line breaks.
  return body.replace(/\s+/g, ' ').toLowerCase();
}

describe('README rules copy (RISE-0MVLJE04R001BR4G)', () => {
  it('states ordered placement in the core loop', () => {
    const coreLoop = section('Core loop');

    expect(coreLoop).toMatch(/placement is \*\*ordered\*\*/);
    expect(coreLoop).toMatch(/non-decreasing order left/);
    expect(coreLoop).toMatch(/empty slots \(gaps\) and equal death/);
    expect(coreLoop).toMatch(/adversary's row never constrains/);
    expect(coreLoop).toMatch(/never re-sorted/);
    // The highlight/rejection behaviour the rule produces in the UI.
    expect(coreLoop).toMatch(/not highlighted/);
    expect(coreLoop).toMatch(/rejected with a reason/);
  });

  it('states the discard action in the core loop', () => {
    const coreLoop = section('Core loop');

    expect(coreLoop).toMatch(/discard pile/);
    expect(coreLoop).toMatch(/consumes your\s+turn/);
    expect(coreLoop).toMatch(/face-up/);
    expect(coreLoop).toMatch(/never reshuffled/);
    expect(coreLoop).toMatch(/next turn can draw/);
  });

  it('states the adversary obeys ordered placement and discards only when stuck', () => {
    const adversary = section('The adversary');

    expect(adversary).toMatch(/ordered-placement/);
    expect(adversary).toMatch(/discards/);
    expect(adversary).toMatch(/no hand card has a legal ordered placement/);
  });

  it('contains no free-placement claim anywhere', () => {
    expect(README).not.toMatch(/placement is free/i);
    expect(README).not.toMatch(/free placement/i);
    expect(README).not.toMatch(/any free slot/i);
  });
});
