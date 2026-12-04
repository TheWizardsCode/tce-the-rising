/**
 * Balance-envelope guard for the shipped mechanic (RISE-0MWXFK94X0035KEA
 * AC2/AC6, retargeted by RISE-0MWZC2CEM0039ACM).
 *
 * This spec is the retune's **yardstick**: it proves the shared evaluator
 * judges the accepted envelope on both axes, and — critically — that the guard
 * has teeth. A green that would also pass on a perturbed payload is
 * indistinguishable from a broken guard, so every single-figure perturbation of
 * an in-envelope fixture must flip the verdict to out-of-envelope.
 *
 * `instantFaceOff` was retired rather than retuned (RISE-0MWZC2CEM0039ACM,
 * parent RISE-0MWZ7P7WC006JTFE), so its two-sided retune band is gone and this
 * guard asserts **only** the shipped `progressiveFaceOff` envelope: win-rate
 * floor 0.38, VP-spread ceiling 1.9. The band constants are asserted absent, so
 * a reintroduced band fails here instead of quietly re-baselining the
 * yardstick.
 *
 * Parent AC trace: **AC5 — Guard** (only the shipped mechanic is asserted, the
 * `instantFaceOff` band is removed with the retirement reason, the accepted
 * constants stay fixed) and **AC6 — Validation** (every single-figure
 * perturbation flips the verdict).
 */
import { describe, expect, it } from "vitest";

import * as envelopeModule from "../../src/TheRisingBalanceEnvelope";
import {
  ACCEPTED_ENVELOPE,
  ACCEPTED_VP_SPREAD_CEILING,
  ACCEPTED_WIN_RATE_FLOOR,
  describeEnvelopeVerdict,
  evaluateEnvelope,
  type CadenceOutcomeFigures,
  type EnvelopeBand,
} from "../../src/TheRisingBalanceEnvelope";

/**
 * A fixture that sits inside the accepted envelope: win rate 0.50, player
 * 15.92 VP vs adversary 14.52 VP (spread 1.40). Each perturbation below moves
 * exactly one figure off that base.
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

describe("the accepted envelope is pinned and the retired band is gone (AC5)", () => {
  it("pins the accepted floor, ceiling and envelope shape", () => {
    // These are the producer's fixed numbers. A retune that widens one of them
    // is re-baselining the yardstick, not balancing the mechanic — so the pin
    // fails here rather than shipping a relaxed envelope.
    expect(ACCEPTED_WIN_RATE_FLOOR).toBe(0.38);
    expect(ACCEPTED_VP_SPREAD_CEILING).toBe(1.9);
    expect(ACCEPTED_ENVELOPE).toEqual({
      minWinRate: 0.38,
      maxWinRate: null,
      vpSpreadCeiling: 1.9,
    });
  });

  it("no longer exports the retired instantFaceOff band constants", () => {
    // The mechanic was retired, so the retune band its constants expressed is
    // not part of the yardstick. Asserting absence keeps a reintroduced band
    // from re-entering the shared module unnoticed.
    expect(Object.keys(envelopeModule)).not.toContain(
      "INSTANT_FACE_OFF_WIN_RATE_MIN",
    );
    expect(Object.keys(envelopeModule)).not.toContain(
      "INSTANT_FACE_OFF_WIN_RATE_MAX",
    );
    expect(Object.keys(envelopeModule)).not.toContain(
      "INSTANT_FACE_OFF_ENVELOPE",
    );
  });
});

describe("the envelope evaluator reports both axes (AC5)", () => {
  it("judges against the accepted envelope by default", () => {
    const verdict = evaluateEnvelope(IN_BAND_FIXTURE);
    expect(verdict.band).toEqual(ACCEPTED_ENVELOPE);
    expect(verdict.winRate).toBe(0.5);
    expect(verdict.vpSpread).toBeCloseTo(1.4, 10);
    expect(verdict.inEnvelope).toBe(true);
    expect(verdict.failures).toEqual([]);
  });

  it("computes the spread as the absolute player/adversary VP difference", () => {
    const playerAhead = evaluateEnvelope({
      winRate: 0.5,
      averagePlayerVp: 14.52,
      averageAdversaryVp: 15.92,
    });
    expect(playerAhead.vpSpread).toBeCloseTo(1.4, 10);
    expect(playerAhead.inEnvelope).toBe(true);
  });

  it("marks a payload below the win-rate floor out of envelope", () => {
    const verdict = evaluateEnvelope(
      withFigure(IN_BAND_FIXTURE, { winRate: 0.37 }),
    );
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toEqual(["win-rate-below-floor"]);
  });

  it("marks a payload above the VP-spread ceiling out of envelope", () => {
    const verdict = evaluateEnvelope(
      withFigure(IN_BAND_FIXTURE, { averagePlayerVp: 16.63 }),
    );
    expect(verdict.vpSpread).toBeCloseTo(2.11, 10);
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toEqual(["vp-spread-above-ceiling"]);
  });

  it("treats the accepted envelope as floor-only (no win-rate ceiling)", () => {
    // The accepted envelope legitimately allows a high win rate; the retired
    // instantFaceOff band was the only two-sided target, and it is gone. If a
    // ceiling were quietly reintroduced, this case would go red.
    const verdict = evaluateEnvelope(
      withFigure(IN_BAND_FIXTURE, { winRate: 0.908 }),
    );
    expect(verdict.inEnvelope).toBe(true);
    expect(verdict.failures).toEqual([]);
  });

  it("reports every breached axis at once", () => {
    const verdict = evaluateEnvelope({
      winRate: 0.2,
      averagePlayerVp: 32.84,
      averageAdversaryVp: 19.4,
    });
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toEqual([
      "win-rate-below-floor",
      "vp-spread-above-ceiling",
    ]);
  });

  it("fails closed on a NaN figure rather than passing it", () => {
    const verdict = evaluateEnvelope({
      winRate: Number.NaN,
      averagePlayerVp: 15.92,
      averageAdversaryVp: 14.52,
    });
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toContain("win-rate-below-floor");
  });

  it("renders a stable, quotable verdict line", () => {
    const inside = evaluateEnvelope(IN_BAND_FIXTURE);
    expect(describeEnvelopeVerdict(inside)).toBe(
      "in envelope (win rate 0.5; VP spread 1.40; win rate ≥ 0.38, spread ceiling 1.9)",
    );
    const outside = evaluateEnvelope({
      winRate: 0.2,
      averagePlayerVp: 32.84,
      averageAdversaryVp: 19.4,
    });
    expect(describeEnvelopeVerdict(outside)).toContain("failed:");
    expect(describeEnvelopeVerdict(outside)).toContain(
      "vp-spread-above-ceiling",
    );
  });
});

describe("a two-sided window stays a generic capability (no shipped mechanic uses one)", () => {
  // `EnvelopeBand.maxWinRate` is retained for a future mechanic that targets a
  // two-sided window. No shipped mechanic — and no exported constant — uses
  // one after the instantFaceOff retirement, so this band is defined inline
  // rather than named: it documents the capability without re-baselining
  // anything shipped.
  const GENERIC_TWO_SIDED_BAND: EnvelopeBand = {
    minWinRate: 0.4,
    maxWinRate: 0.6,
    vpSpreadCeiling: 1.9,
  };

  it("honours an explicit two-sided band when one is supplied", () => {
    const verdict = evaluateEnvelope(
      withFigure(IN_BAND_FIXTURE, { winRate: 0.61 }),
      GENERIC_TWO_SIDED_BAND,
    );
    expect(verdict.inEnvelope).toBe(false);
    expect(verdict.failures).toEqual(["win-rate-above-band"]);
    expect(describeEnvelopeVerdict(verdict)).toContain("win rate 0.4–0.6");
  });
});

describe("the guard has teeth: a single-figure perturbation flips the verdict (AC5)", () => {
  // Each case moves exactly one figure of the in-envelope fixture off the
  // accepted envelope. If the evaluator ever stopped reading that axis, the
  // case would stay green and the guard would be vacuous. The accepted
  // envelope is floor-only, so the win-rate teeth move *downward* — an upward
  // move is in-envelope by the accepted rules (asserted above).
  const perturbations: readonly {
    readonly name: string;
    readonly change: Partial<CadenceOutcomeFigures>;
    readonly failure: string;
  }[] = [
    {
      name: "win rate below the floor",
      change: { winRate: 0.37 },
      failure: "win-rate-below-floor",
    },
    {
      name: "player VP raised past the spread ceiling",
      change: { averagePlayerVp: 16.63 },
      failure: "vp-spread-above-ceiling",
    },
    {
      name: "adversary VP lowered past the spread ceiling",
      change: { averageAdversaryVp: 13.81 },
      failure: "vp-spread-above-ceiling",
    },
  ];

  for (const { name, change, failure } of perturbations) {
    it(`flips a perturbation of the ${name}`, () => {
      const base = evaluateEnvelope(IN_BAND_FIXTURE);
      expect(base.inEnvelope).toBe(true);

      const perturbed = evaluateEnvelope(withFigure(IN_BAND_FIXTURE, change));
      expect(perturbed.inEnvelope).toBe(false);
      expect(perturbed.failures).toContain(failure);
    });
  }

  it("keeps the unperturbed fixture green, so the flips are the perturbation", () => {
    // The control: without a change the same fixture passes, so a green on the
    // perturbed cases cannot be explained away by the evaluator being red.
    expect(evaluateEnvelope(IN_BAND_FIXTURE).inEnvelope).toBe(true);
  });
});
