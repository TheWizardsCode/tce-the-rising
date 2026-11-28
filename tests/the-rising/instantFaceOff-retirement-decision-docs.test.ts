/**
 * The `instantFaceOff` retirement decision record
 * (RISE-0MWZC2DJ6006QDHN, child AC4 of RISE-0MWZ7P7WC006JTFE).
 *
 * The decision record is the durable output of the retirement, so the content
 * the parent's AC4 requires is pinned here rather than left to prose drift:
 *
 * - the producer ruling — retired, not retuned;
 * - the evidence that retuning was not viable (the lever frontier's disposal,
 *   `--slot-zero-weight` and VP-rate results on the clean "before" reading);
 * - the removal — the selector gate **and** the envelope-guard band, in one
 *   record so a later purge updates rather than duplicates it;
 * - the retained-as-historical evidence discipline; and
 * - the reversal path.
 *
 * The record's own figures are generated from the committed retune-before
 * payloads; this file asserts the **decision** the record carries, not its
 * prose. Headings and verdicts are matched case-insensitively so a light edit
 * does not fail, but a dropped verdict or a dead link does.
 *
 * @module tests/the-rising/instantFaceOff-retirement-decision-docs.test
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const DECISION_PATH = fileURLToPath(
  new URL(
    '../../docs/balance/instantFaceOff-retirement-decision.md',
    import.meta.url,
  ),
);

const DECISION = readFileSync(DECISION_PATH, 'utf8');
const COLLAPSED = DECISION.replace(/[*`>]/g, '').toLowerCase();

/** Every relative markdown link in the record, with its anchor stripped. */
function relativeLinks(): string[] {
  const targets: string[] = [];
  for (const match of DECISION.matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1]?.trim();
    if (!target || /^[a-z]+:/i.test(target) || target.startsWith('#')) {
      continue;
    }
    targets.push(target.split('#')[0] ?? target);
  }
  return targets;
}

describe('instantFaceOff retirement decision record (AC4)', () => {
  it('records the producer ruling: retired, not retuned', () => {
    expect(COLLAPSED).toMatch(/retired, not retuned/);
    // The retired value stops being selectable; the shipped default carries on.
    expect(COLLAPSED).toContain('progressivefaceoff');
    // The ruling names its parent work item so the record is attributable.
    expect(DECISION).toContain('RISE-0MWZ7P7WC006JTFE');
  });

  it('records the evidence that retuning was not viable', () => {
    // The clean "before" reading on the retune epic's own base.
    expect(COLLAPSED).toContain('0.908');
    expect(COLLAPSED).toContain('13.44');
    // The shipped default measured on the same batch, inside the envelope.
    expect(COLLAPSED).toContain('0.524');
    expect(COLLAPSED).toContain('1.40');
    // The accepted envelope constants the breach is judged against.
    expect(COLLAPSED).toContain('0.38');
    expect(COLLAPSED).toContain('1.9');

    // The three authorised levers the frontier swept.
    expect(COLLAPSED).toMatch(/disposal polic/);
    expect(COLLAPSED).toContain('--slot-zero-weight');
    expect(COLLAPSED).toMatch(/vp rate/);

    // Each lever's result, not just its name.
    expect(COLLAPSED).toMatch(/inert/);
    expect(COLLAPSED).toMatch(/rounding/);
    expect(COLLAPSED).toMatch(/degenerate|artefact|artifact/);
  });

  it('records the removal: the selector gate and the envelope-guard band', () => {
    // AC4 records the guard removal in the same narrative.
    expect(COLLAPSED).toMatch(/envelope[- ]guard/);
    expect(DECISION).toContain('PROGRESSION_MECHANICS');
    expect(DECISION).toContain('parseProgressionMechanic');
    expect(DECISION).toContain('INSTANT_FACE_OFF_WIN_RATE_MIN');
    expect(DECISION).toContain('INSTANT_FACE_OFF_ENVELOPE');
    // The retirement diagnostic names the retirement, not an unknown value.
    expect(COLLAPSED).toMatch(/names the\s+retirement|retirement diagnostic/);
    // The accepted envelope constants are untouched by the removal.
    expect(DECISION).toContain('ACCEPTED_WIN_RATE_FLOOR');
    expect(DECISION).toContain('ACCEPTED_VP_SPREAD_CEILING');
    // Retained internal disposal code is measurement-only, not purchasable.
    expect(COLLAPSED).toMatch(/measurement[- ]only/);
  });

  it('records the retained evidence discipline', () => {
    expect(COLLAPSED).toMatch(/retained as historical/);
    expect(COLLAPSED).toMatch(/never (hand-)?edited/);
    expect(COLLAPSED).toMatch(/no longer\s+asserted as a shipped baseline/);
    // The payloads are named as the record of their own era, not rewritten.
    expect(COLLAPSED).toContain('instantfaceoff-retune-before');
    expect(COLLAPSED).toContain('progressivefaceoff-retune-before');
  });

  it('records a reversal path', () => {
    expect(COLLAPSED).toMatch(/reversal path/);
    // The mechanical reversal is named, not implied.
    expect(COLLAPSED).toMatch(/git revert|re-add|restore/);
    // A reversal re-opens the breach and needs a fresh producer decision.
    expect(COLLAPSED).toMatch(/producer decision/);
  });

  it('links the lever frontier and the committed retune-before payloads', () => {
    expect(DECISION).toContain('instantFaceOff-retune-candidates.md');
    expect(DECISION).toContain(
      'rising-sweep-250-instantFaceOff-retune-before',
    );
    expect(DECISION).toContain(
      'rising-sweep-250-progressiveFaceOff-retune-before',
    );
  });

  it('every relative link resolves on disk', () => {
    const base = dirname(DECISION_PATH);
    const dead = relativeLinks().filter(
      (target) => !existsSync(resolve(base, target)),
    );
    expect(dead).toEqual([]);
  });
});
