/**
 * The contested-slot gate cadence decision record (RISE-0MVS6H3KI0037TVF, F3
 * of RISE-0MVRN4V5H0015D7M).
 *
 * The decision record is the durable output of the balance review, so its
 * required content is pinned here: the producer's Q1 = C accept, the
 * per-mechanic envelope verdict, the pacing verdict, the committed reference
 * sweeps, the reproduction commands, the never-re-tighten-the-gate rule and
 * the retune extension path.
 *
 * The record's own figures are generated from the committed `-final-tree`
 * twins (pinned by `rising-cadence-evidence.test.ts`); this file asserts the
 * *decision* the record carries, not its prose. Section headings and the key
 * verdicts are matched case-insensitively so a light edit does not fail the
 * suite, but a dropped verdict does.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const DECISION_PATH = fileURLToPath(
  new URL(
    '../../docs/balance/contested-slot-gate-cadence-decision.md',
    import.meta.url,
  ),
);

const DECISION = readFileSync(DECISION_PATH, 'utf8');
const COLLAPSED = DECISION.replace(/[*`]/g, '').toLowerCase();

describe('contested-slot gate cadence decision record (F3)', () => {
  it('records the producer Q1 = C accept and the in-scope mechanics', () => {
    expect(COLLAPSED).toMatch(/q1 = c/);
    expect(COLLAPSED).toMatch(/q2 = a/);
    expect(COLLAPSED).toMatch(/q3 = a/);
    // The accept is explicit: the split stands and no retune is taken here.
    expect(COLLAPSED).toMatch(/split stands/);
    expect(COLLAPSED).toMatch(/no compensating retune/);
    // Both shipped mechanics are in scope.
    expect(COLLAPSED).toContain('progressivefaceoff');
    expect(COLLAPSED).toContain('instantfaceoff');
  });

  it('records the per-mechanic envelope verdict on the final tree', () => {
    // The shipped default is outside the accepted envelope; the disposal
    // mechanic is inside. Both verdicts must survive an edit.
    const section = DECISION.slice(DECISION.indexOf('## The final-tree envelope verdict'));
    expect(section).not.toHaveLength(0);
    expect(section.toLowerCase()).toMatch(/progressivefaceoff[\s\S]*outside/);
    expect(section.toLowerCase()).toMatch(/instantfaceoff[\s\S]*inside/);
    // The current accepted envelope (producer ruling A) is named.
    expect(section).toMatch(/0\.38/);
    expect(section).toMatch(/RISE-0MVZEOVQG0075XSU/);
  });

  it('records the pacing verdict, which the envelope does not cover', () => {
    expect(COLLAPSED).toMatch(/pacing verdict/);
    expect(COLLAPSED).toMatch(/average player turns/);
    expect(COLLAPSED).toMatch(/discards per match/);
    // The proposed bounds are explicitly a proposal, never invented pass/fail.
    expect(COLLAPSED).toMatch(/proposed bounds/);
    expect(COLLAPSED).toMatch(/not pinned here/);
  });

  it('cites only committed final-tree sweeps as the accepted reference', () => {
    expect(DECISION).toContain('rising-sweep-250-progressiveFaceOff-final-tree');
    expect(DECISION).toContain('rising-sweep-250-instantFaceOff-final-tree');
    // The accepted evidence names a clean base commit, never a dirty tree.
    expect(DECISION).toMatch(/`fc36b55` \(clean, no `-dirty`\)/);
    // The latestDeath continuity evidence is cited as evidence only.
    expect(DECISION).toContain('rising-sweep-1000/');
    expect(COLLAPSED).toMatch(/continuity evidence only/);
  });

  it('records the reproduction commands for the per-build mechanism', () => {
    expect(DECISION).toMatch(/VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff/);
    expect(DECISION).toMatch(/--seeds 250/);
    expect(DECISION).toMatch(/scripts\/rising-cadence-report\.ts/);
  });

  it('records the standing rule that the gate is never re-tightened', () => {
    expect(COLLAPSED).toMatch(/never re-tightened/);
    expect(COLLAPSED).toMatch(/coexistence \(adult-window\) rule alone/);
    expect(COLLAPSED).toMatch(/evaluateplacementgate/);
    expect(COLLAPSED).toMatch(/findorderingviolations/);
  });

  it('records the retune extension path with non-gate knobs only', () => {
    expect(COLLAPSED).toMatch(/extended, not replaced/);
    expect(COLLAPSED).toMatch(/non-gate/);
    expect(DECISION).toMatch(/DATE_FIT_WEIGHT/);
    expect(DECISION).toMatch(/ORDER_VIOLATION_PENALTY/);
    expect(DECISION).toMatch(/BLOCK_FACEOFF_WEIGHT/);
    expect(DECISION).toMatch(/BLOCK_SWEEP_WEIGHT/);
  });
});
