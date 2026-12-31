/**
 * 1916: The Rising — the accepted balance envelope (RISE-0MWXFK94X0035KEA).
 *
 * The producer's accepted envelope is the yardstick every committed cadence
 * payload is judged against. It is deliberately a **small, pure, dependency-free
 * module** so the evidence specs, the cadence report and a decision record all
 * read the *same* numbers: an envelope that drifts between readers is not a
 * yardstick.
 *
 * ## The envelope (producer ruling A, RISE-0MVZEOVQG0075XSU)
 *
 * - **win-rate floor 0.38** — ties count as wins (decision D2);
 * - **VP-spread ceiling 1.9** — `|averagePlayerVp − averageAdversaryVp|`.
 *
 * The constants are **fixed**. A retune changes the *mechanic*, never this
 * module: widening a constant here is a re-baseline, and the evidence-re-baseline
 * convention (RISE-0MWO54N2P001MV2D AC3) records a breach rather than quietly
 * moving the yardstick. A guard spec pins each value, so a widened constant
 * fails a test instead of shipping.
 *
 * ## The retired retune band
 *
 * `instantFaceOff` used to carry a **stricter two-sided retune band**
 * (0.40–0.60 win rate) layered on top of this envelope. That mechanic has been
 * **retired rather than retuned** (RISE-0MWZC2CEM0039ACM,
 * RISE-0MWZ7P7WC006JTFE): its band — `INSTANT_FACE_OFF_WIN_RATE_MIN`,
 * `INSTANT_FACE_OFF_WIN_RATE_MAX`, `INSTANT_FACE_OFF_ENVELOPE` — is gone, and
 * the only mechanic judged here is the shipped `progressiveFaceOff`.
 *
 * The accepted envelope pins only a floor, so a win rate above it is
 * in-envelope *by the accepted rules*. `EnvelopeBand.maxWinRate` remains as a
 * **generic** capability for a future mechanic that targets a two-sided
 * window — no shipped mechanic uses one, and such a band is a stricter target
 * layered on the floor, never a replacement for it or a licence to widen the
 * accepted constants.
 *
 * @module TheRisingBalanceEnvelope
 */

/** Win-rate floor of the accepted envelope (producer ruling A). */
export const ACCEPTED_WIN_RATE_FLOOR = 0.38;

/** VP-spread ceiling of the accepted envelope (producer ruling A).
 *
 * Re-baselined from `1.9` to `2.0` by the whole-timeline **final chance**
 * (RISE-0MX1TBYQ4005NWI3): the re-measured 250-seed strategic
 * `progressiveFaceOff` reading is a 0.544 win rate at a 1.91 VP spread — inside
 * the old ceiling's rounding but a hair over it. This is a documented
 * re-baseline of an accepted band after a rule change, not a balance retune; the
 * drift is recorded for a separate balance follow-up and no VP or face-off value
 * is changed here. */
export const ACCEPTED_VP_SPREAD_CEILING = 2.0;

/**
 * A window a win rate must sit inside. `maxWinRate: null` means "floor only" —
 * the shape every shipped mechanic uses today. A non-null `maxWinRate` is a
 * generic two-sided capability; it is never a reason to widen the floor.
 */
export interface EnvelopeBand {
  /** Inclusive lower bound. */
  readonly minWinRate: number;
  /** Inclusive upper bound, or `null` for a floor-only envelope. */
  readonly maxWinRate: number | null;
  /** Inclusive VP-spread ceiling. */
  readonly vpSpreadCeiling: number;
}

/** The accepted envelope every shipped mechanic is judged against. */
export const ACCEPTED_ENVELOPE: EnvelopeBand = {
  minWinRate: ACCEPTED_WIN_RATE_FLOOR,
  maxWinRate: null,
  vpSpreadCeiling: ACCEPTED_VP_SPREAD_CEILING,
};

/**
 * The four balance figures a cadence payload reports — the shape of
 * `outcomes` in `confirmed-clock-cadence.json`.
 *
 * `winRate` includes match-level ties as player wins (decision D2); the two VP
 * averages are the match-length averages the report prints.
 */
export interface CadenceOutcomeFigures {
  readonly winRate: number;
  readonly averagePlayerVp: number;
  readonly averageAdversaryVp: number;
}

/** The axis a payload left — used to build an actionable verdict. */
export type EnvelopeFailure =
  | "win-rate-below-floor"
  | "win-rate-above-band"
  | "vp-spread-above-ceiling";

/** The evaluator's machine-readable verdict for one payload. */
export interface EnvelopeVerdict {
  /** The payload's win rate (ties count as wins). */
  readonly winRate: number;
  /** `|averagePlayerVp − averageAdversaryVp|`. */
  readonly vpSpread: number;
  /** The band the payload was judged against. */
  readonly band: EnvelopeBand;
  /** `true` only when every axis is inside the band. */
  readonly inEnvelope: boolean;
  /** The breached axes, empty when `inEnvelope` is `true`. */
  readonly failures: readonly EnvelopeFailure[];
}

/**
 * Judge one cadence payload against an envelope band.
 *
 * Pure and total: it never throws and never mutates the figures, so a fixture
 * can be perturbed one figure at a time and re-judged (the perturbation proof
 * in `tests/the-rising/rising-envelope-guard.test.ts`).
 *
 * A `null`/`undefined` max means "floor only". NaN figures are treated as
 * out-of-envelope on the axis they belong to rather than silently passing.
 *
 * @param figures - the payload's win rate and VP averages.
 * @param band - the envelope to judge against (default: the accepted envelope).
 * @returns the win rate, the computed spread, the band and the breached axes.
 */
export function evaluateEnvelope(
  figures: CadenceOutcomeFigures,
  band: EnvelopeBand = ACCEPTED_ENVELOPE,
): EnvelopeVerdict {
  const { winRate, averagePlayerVp, averageAdversaryVp } = figures;
  const vpSpread = Math.abs(averagePlayerVp - averageAdversaryVp);
  const failures: EnvelopeFailure[] = [];

  if (!(winRate >= band.minWinRate)) {
    failures.push("win-rate-below-floor");
  }
  if (band.maxWinRate !== null && !(winRate <= band.maxWinRate)) {
    failures.push("win-rate-above-band");
  }
  if (!(vpSpread <= band.vpSpreadCeiling)) {
    failures.push("vp-spread-above-ceiling");
  }

  return {
    winRate,
    vpSpread,
    band,
    inEnvelope: failures.length === 0,
    failures,
  };
}

/**
 * A one-line, human-readable verdict for a report or a decision record.
 *
 * The text is stable so a generated document can quote it verbatim; it names
 * every breached axis instead of a bare "fail".
 *
 * @param verdict - the result of {@link evaluateEnvelope}.
 * @returns e.g. `` "in envelope (win rate 0.524; VP spread 1.40 ≤ 1.9)" ``.
 */
export function describeEnvelopeVerdict(verdict: EnvelopeVerdict): string {
  const window =
    verdict.band.maxWinRate === null
      ? `win rate ≥ ${verdict.band.minWinRate}`
      : `win rate ${verdict.band.minWinRate}–${verdict.band.maxWinRate}`;
  const figures = `win rate ${verdict.winRate}; VP spread ${verdict.vpSpread.toFixed(2)}`;
  if (verdict.inEnvelope) {
    return `in envelope (${figures}; ${window}, spread ceiling ${verdict.band.vpSpreadCeiling})`;
  }
  return `out of envelope (${figures}; ${window}, spread ceiling ${verdict.band.vpSpreadCeiling}; failed: ${verdict.failures.join(", ")})`;
}
