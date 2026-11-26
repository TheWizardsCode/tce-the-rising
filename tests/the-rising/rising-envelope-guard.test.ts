/**
 * Two-sided balance-envelope guard (RISE-0MWXFK94X0035KEA AC2/AC6).
 *
 * This spec is the retune's **yardstick**: it proves the shared evaluator
 * judges the accepted envelope on both axes, and — critically — that the guard
 * has teeth. A green that would also pass on a perturbed payload is
 * indistinguishable from a broken guard, so every single-figure perturbation of
 * an in-band fixture must flip the verdict to out-of-envelope.
 *
 * The committed-payload wiring lands with the retuned payload (the "ship the
 * chosen lever" child): today the committed `instantFaceOff` payload still
 * breaches, so asserting it here would be red on an otherwise-correct tree.
 * These tests therefore run on fixtures only and pass without moving a shipped
 * constant or touching a committed payload.
 *
 * Parent AC trace: **AC2 — No envelope constant is relaxed and no breach is
 * re-baselined** (win-rate floor 0.38, VP-spread ceiling 1.9 fixed) and **AC6 —
 * Validation** (the guard fails when a payload is perturbed).
 */
import { describe, expect, it } from 'vitest';

import {
  ACCEPTED_ENVELOPE,
  ACCEPTED_VP_SPREAD_CEILING,
  ACCEPTED_WIN_RATE_FLOOR,
  INSTANT_FACE_OFF_ENVELOPE,
  INSTANT_FACE_OFF_WIN_RATE_MAX,
  INSTANT_FACE_OFF_WIN_RATE_MIN,
  describeEnvelopeVerdict,
  evaluateEnvelope,
  type CadenceOutcomeFigures,
} from '../../src/TheRisingBalanceEnvelope';

/**
 * A fixture that sits inside every envelope this item cares about: win rate
 * 0.50, player 15.92 VP vs adversary 14.52 VP (spread 1.40). Each perturbation
 * below moves exactly one figure off that base.
 */
const IN_BAND_FIXTURE: CadenceOutcomeFigures = {
  winRate: 0.5,
  averagePlayerVp: 15.92,
  averageAdversaryVp: 14.52,
};

/** A deep, immutable-safe copy so a test can perturb one figure in isolation. */
function withFigure(
  base: CadenceOutcomeFigures,
  change: Partial<CadenceOutcomeFigures>,
): CadenceOutcomeFigures {
  return { ...base, ...change };
}

describe('accepted balance envelope constants are pinned (AC2)', () => {
  it('pins the accepted floor, ceiling and retune band', () => {
    // These are the producer's fixed numbers. A retune that widens one of them
    // is re-baselining the yardstick, not balancing the mechanic — so the pin
    // fails here rather than shipping a relaxed envelope.
    expect(ACCEPTED_WIN_RATE_FLOOR).toBe(0.38);
    expect(ACCEPTED_VP_SPREAD_CEILING).toBe(1.9);
    expect(INSTANT_FACE_OFF_WIN_RATE_MIN).toBe(0.4);
    expect(INSTANT_FACE_OFF_WIN_RATE_MAX).toBe(0.6);
    expect(ACCEPTED_ENVELOPE).toEqual({
      minWinRate: 0.38,
      maxWinRate: null,
      vpSpreadCeiling: 1.9,
    });
    expect(INSTANT_FACE_OFF_ENVELOPE).toEqual({
      minWinRate: 0.4,
      maxWinRate: 0.6,
      vpSpreadCeiling: 1.9,
    });
  });
});

describe('the envelope evaluator reports both axes (AC1)', () => {
  it('reports the win rate, the computed VP spread and an in-envelope verdict', () => {
    const verdict = evaluateEnvelope(IN_BAND_FIXTURE, INSTANT_FACE_OFF_ENVELOPE);
    expect(verdict.winRate).toBe(0.5);
    expect(verdict.vpSpread).toBeCloseTo(1.4, 10);
    expect(verdict.inEnvelope).toBe(true);
    expect(verdict.failures).toEqual([]);
  });

  it('computes the spread as the absolute player/adversary VP difference', () => {
    const playerAhead = evaluateEnvelope(
      { winRate: 0.5, averagePlayerVp: 14.52, averageAdversaryVp: 15.92 },
      INSTANT_FACE_OFF_ENVELOPE,
    );
    expect(playerAhead.vpSpread).toBeCloseTo(1.4, 10);
    expect(playerAhead.inEnvelope).toBe(true);
  });

  it('marks a payload below the win-rate floor out of envelope', () => {
    const verdict = evaluateEnvelope(
      withFigure(IN_BAND_FIXTURE, { winRate: 0.37 }),
      INSTANT_FACE_OFF_ENVELOPE,
    );
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toEqual(['win-rate-below-floor']);
  });

  it('marks a payload above the two-sided band out of envelope', () => {
    const verdict = evaluateEnvelope(
      withFigure(IN_BAND_FIXTURE, { winRate: 0.61 }),
      INSTANT_FACE_OFF_ENVELOPE,
    );
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toEqual(['win-rate-above-band']);
  });

  it('marks a payload above the VP-spread ceiling out of envelope', () => {
    const verdict = evaluateEnvelope(
      withFigure(IN_BAND_FIXTURE, { averagePlayerVp: 16.63 }),
      INSTANT_FACE_OFF_ENVELOPE,
    );
    expect(verdict.vpSpread).toBeCloseTo(2.11, 10);
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toEqual(['vp-spread-above-ceiling']);
  });

  it('treats the accepted envelope as floor-only (no win-rate ceiling)', () => {
    // The accepted envelope legitimately allows a high win rate; only the
    // instantFaceOff retune band adds the 0.60 ceiling.
    const verdict = evaluateEnvelope(
      withFigure(IN_BAND_FIXTURE, { winRate: 0.908 }),
      ACCEPTED_ENVELOPE,
    );
    expect(verdict.inEnvelope).toBe(true);
    expect(verdict.failures).toEqual([]);
  });

  it('reports every breached axis at once', () => {
    const verdict = evaluateEnvelope(
      { winRate: 0.95, averagePlayerVp: 32.84, averageAdversaryVp: 19.4 },
      INSTANT_FACE_OFF_ENVELOPE,
    );
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toEqual([
      'win-rate-above-band',
      'vp-spread-above-ceiling',
    ]);
  });

  it('fails closed on a NaN figure rather than passing it', () => {
    const verdict = evaluateEnvelope(
      { winRate: Number.NaN, averagePlayerVp: 15.92, averageAdversaryVp: 14.52 },
      INSTANT_FACE_OFF_ENVELOPE,
    );
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toContain('win-rate-below-floor');
  });

  it('renders a stable, quotable verdict line', () => {
    const inside = evaluateEnvelope(IN_BAND_FIXTURE, INSTANT_FACE_OFF_ENVELOPE);
    expect(describeEnvelopeVerdict(inside)).toBe(
      'in envelope (win rate 0.5; VP spread 1.40; win rate 0.4–0.6, spread ceiling 1.9)',
    );
    const outside = evaluateEnvelope(
      { winRate: 0.908, averagePlayerVp: 32.84, averageAdversaryVp: 19.4 },
      INSTANT_FACE_OFF_ENVELOPE,
    );
    expect(describeEnvelopeVerdict(outside)).toContain('failed:');
    expect(describeEnvelopeVerdict(outside)).toContain('win-rate-above-band');
  });
});

describe('the guard has teeth: a single-figure perturbation flips the verdict (AC6)', () => {
  // Each case moves exactly one figure of the in-band fixture off the band. If
  // the evaluator ever stopped reading that axis, the case would stay green and
  // the guard would be vacuous.
  const perturbations: readonly {
    readonly name: string;
    readonly change: Partial<CadenceOutcomeFigures>;
    readonly failure: string;
  }[] = [
    {
      name: 'win rate above the band',
      change: { winRate: 0.61 },
      failure: 'win-rate-above-band',
    },
    {
      name: 'win rate below the floor',
      change: { winRate: 0.37 },
      failure: 'win-rate-below-floor',
    },
    {
      name: 'player VP raised past the spread ceiling',
      change: { averagePlayerVp: 16.63 },
      failure: 'vp-spread-above-ceiling',
    },
    {
      name: 'adversary VP lowered past the spread ceiling',
      change: { averageAdversaryVp: 13.81 },
      failure: 'vp-spread-above-ceiling',
    },
  ];

  for (const { name, change, failure } of perturbations) {
    it(`flips a perturbation of the ${name}`, () => {
      const base = evaluateEnvelope(IN_BAND_FIXTURE, INSTANT_FACE_OFF_ENVELOPE);
      expect(base.inEnvelope).toBe(true);

      const perturbed = evaluateEnvelope(
        withFigure(IN_BAND_FIXTURE, change),
        INSTANT_FACE_OFF_ENVELOPE,
      );
      expect(perturbed.inEnvelope).toBe(false);
      expect(perturbed.failures).toContain(failure);
    });
  }

  it('keeps the unperturbed fixture green, so the flips are the perturbation', () => {
    // The control: without a change the same fixture passes, so a green on the
    // perturbed cases cannot be explained away by the evaluator being red.
    expect(
      evaluateEnvelope(IN_BAND_FIXTURE, INSTANT_FACE_OFF_ENVELOPE).inEnvelope,
    ).toBe(true);
  });
});
