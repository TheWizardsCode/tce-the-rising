/**
 * 1916: The Rising — the seeded stream a face-off's equal-strength damage
 * tie-break draws from (RISE-0MWKP0SOS003607R, parent RISE-0MWJO7YPR008DITC).
 *
 * A face-off absorbs damage weakest-first, and two members that share the
 * weakest strength are chosen with an **injected seeded RNG** (never
 * `Math.random()`), so the same board replays identically (parent AC5). This
 * module owns that derivation: it is the one place that folds a session seed,
 * a slot and a resolution step into a deterministic 32-bit seed.
 *
 * ## Where the value comes from
 *
 * The session seed is supplied by the caller (the turn controller derives it
 * from the saved game seed); the slot and the step make every contest its own
 * stream, so one contest's draws never shift another's. There is no build-time
 * flag and no configuration: the stream is part of the rules.
 *
 * ## Contract
 *
 * - {@link deriveFaceOffSeed} is pure and **never throws**: non-finite inputs
 *   are treated as `0` rather than throwing, so a hand-built caller can never
 *   crash a resolution by passing an odd seed.
 * - {@link createFaceOffRng} returns the `() => number` contract the rules
 *   layer consumes (values in `[0, 1)`), deterministic from
 *   `(seed, slotIndex, step)`.
 *
 * @module TheRisingFaceOffRng
 */

import { createSeededRng } from '@core-engine/SeededRng';

/** Reduce a caller-supplied seed to a finite 32-bit integer. */
function toSeedInteger(value: number): number {
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

/**
 * One 32-bit avalanche mix (the `lowbias32` finaliser).
 *
 * Sequential inputs (seed 1, slot 0; seed 1, slot 1; …) are spread across the
 * whole 32-bit space, so neighbouring contexts do not produce correlated first
 * draws — the reason a plain `seed + slot` is not used.
 */
function mix32(value: number): number {
  let hash = value | 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash ^= hash >>> 16;
  return hash | 0;
}

/**
 * Derive the deterministic seed for one resolution's equal-strength
 * tie-break.
 *
 * The mix takes the session seed and folds in the slot and the step, so
 * different contests do not share a draw sequence while any **one** contest
 * stays reproducible: the same `(seed, slotIndex, step)` always yields the same
 * number.
 *
 * @param seed      The session seed (or any caller-chosen base seed).
 * @param slotIndex The board slot being resolved.
 * @param step      The resolution step within the session — the cascade index
 *   for an immediate resolution, or a turn counter for a replay.
 * @returns A 32-bit integer seed for {@link createFaceOffRng}.
 */
export function deriveFaceOffSeed(
  seed: number,
  slotIndex: number,
  step: number,
): number {
  const base = mix32(toSeedInteger(seed));
  const slot = mix32(toSeedInteger(slotIndex) + 0x9e3779b9);
  const stride = mix32(toSeedInteger(step) + 0x85ebca6b);
  return mix32(mix32(base ^ slot) ^ stride);
}

/**
 * Create the seeded RNG a face-off's equal-strength damage tie-break draws
 * from.
 *
 * The returned `() => number` is the `options.rng` contract: values in
 * `[0, 1)`, deterministic from `(seed, slotIndex, step)` and reused by the
 * rules layer for every equal-strength choice in that resolution. Passing the
 * same three values twice replays the same tie-break; changing the seed changes
 * it (deterministically) without introducing `Math.random()`.
 *
 * @param seed      The session seed (or any caller-chosen base seed).
 * @param slotIndex The board slot being resolved.
 * @param step      The resolution step within the session (defaults to `0`).
 * @returns A seeded RNG producing values in `[0, 1)`.
 */
export function createFaceOffRng(
  seed: number,
  slotIndex: number,
  step = 0,
): () => number {
  return createSeededRng(deriveFaceOffSeed(seed, slotIndex, step));
}
