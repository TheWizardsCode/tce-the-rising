/**
 * The retire-advantage decision record (RISE-0MX0NW3OT003SRJ5, parent
 * RISE-0MX0IGODG009WP74).
 *
 * The decision record is the durable output of the measured re-baseline, so its
 * required content is pinned here: the producer's accept with an **explicit AC4
 * override**, the current-tree end-mix/turn-length movement that triggers that
 * override, the fresh committed twin, the envelope verdict, the two documented
 * constants and the reproduction command. The record's own figures are generated
 * from the committed `rising-sweep-250-retire-advantage` twins (pinned by
 * `rising-cadence-evidence.test.ts` / `TheRisingMechanicCadence.test.ts`); this
 * file asserts the *decision* the record carries, not its prose. Matchings are
 * case-insensitive so a light edit does not fail the suite, but a dropped
 * verdict does.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const DECISION = readFileSync(
  fileURLToPath(new URL('../../docs/balance/retire-advantage-decision.md', import.meta.url)),
  'utf8',
);
const COLLAPSED = DECISION.replace(/[*`]/g, '').toLowerCase();

describe('retire-advantage decision record (RISE-0MX0NW3OT003SRJ5)', () => {
  it('records the producer accept and its explicit AC4 override', () => {
    expect(COLLAPSED).toMatch(/decision: accept the re-baseline/);
    // The override is explicit: the AC4 rejection criterion is named and the
    // producer's decision to override it is recorded, never hidden.
    expect(COLLAPSED).toMatch(/ac4/);
    expect(COLLAPSED).toMatch(/rejection criterion/);
    expect(COLLAPSED).toMatch(/explicit override/);
    expect(COLLAPSED).toMatch(/producer decision 2/);
  });

  it('records the current-tree end-mix and turn-length movement honestly', () => {
    // The regression the override covers: deck-exhausted 58 → 68, turns up.
    expect(DECISION).toMatch(/58/);
    expect(DECISION).toMatch(/68/);
    expect(DECISION).toMatch(/192/);
    expect(DECISION).toMatch(/182/);
    expect(DECISION).toMatch(/148\.25/);
    expect(DECISION).toMatch(/154\.44/);
    expect(COLLAPSED).toMatch(/draw-and-play/);
    expect(COLLAPSED).toMatch(/superseded/);
  });

  it('records the envelope verdict on the current tree', () => {
    expect(DECISION).toMatch(/0\.520/);
    expect(DECISION).toMatch(/0\.38/);
    expect(DECISION).toMatch(/1\.29/);
    expect(DECISION).toMatch(/1\.9/);
  });

  it('records the retired instantFaceOff handling and the sensitivity re-pin', () => {
    expect(COLLAPSED).toContain('instantfaceoff');
    expect(COLLAPSED).toMatch(/no longer reproduced/);
    expect(COLLAPSED).toMatch(/stays as history/);
    expect(COLLAPSED).toMatch(/weight-sensitivity/);
    expect(COLLAPSED).toMatch(/re-pinned/);
    expect(COLLAPSED).toContain('tempox0.5');
  });

  it('cites the fresh committed twin and keeps the pre-change twin as history', () => {
    expect(DECISION).toContain('rising-sweep-250-retire-advantage/');
    expect(DECISION).toContain('rising-sweep-250-retire-advantage-sensitivity/');
    expect(DECISION).toContain('rising-sweep-250-strategic-player/');
    expect(COLLAPSED).toMatch(/history is annotated, never rewritten/);
  });

  it('records the per-side retire and discard totals the harness measured', () => {
    expect(COLLAPSED).toMatch(/retire actions \(player \/ adversary\)/);
    expect(COLLAPSED).toMatch(/discard-pile totals \(player \/ adversary\)/);
    // The per-side figures are present, not a single blended number.
    expect(DECISION).toMatch(/1 582 \/ 981/);
    expect(DECISION).toMatch(/3 144 \/ 4 213/);
  });

  it('names the two documented constants and the reproduction command', () => {
    expect(DECISION).toContain('RETAKE_HORIZON_DRAWS');
    expect(DECISION).toContain('RETAKE_ADVANTAGE_THRESHOLD');
    expect(DECISION).toContain('evaluateSlotRetakeExpectation');
    expect(DECISION).toMatch(/--seeds 250/);
    expect(DECISION).toMatch(/scripts\/rising-cadence-report\.ts/);
    expect(DECISION).toMatch(/--weight-sensitivity/);
  });

  it('records the no-deadlock guarantee', () => {
    expect(COLLAPSED).toMatch(/no deadlock/);
    expect(COLLAPSED).toMatch(/masked stall/);
    expect(COLLAPSED).toMatch(/illegal transition/);
  });
});
