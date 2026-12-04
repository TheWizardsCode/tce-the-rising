/**
 * Bounded waits for animation completion in tests.
 *
 * A fixed sleep is not a completion signal. Sleeping for an animation's nominal
 * duration assumes the render loop advances its tween in wall-clock time, which
 * breaks exactly when the host is busy (several agents' suites on one machine
 * starve the loop and the tween lands late). Sleeping then manufactures a red
 * suite — and a triage `test-failure` item — out of a healthy tree
 * (RISE-0MX61YAUI0054N7M), while the same sleep happily passes a tween that is
 * genuinely stuck mid-way.
 *
 * The durable shape is the one the renderer already offers: await the tween's
 * own completion callback, bounded by a wall-clock ceiling so a stuck animation
 * still fails (with a diagnostic) instead of hanging.
 *
 * @module tests/helpers/waitForBounded
 */

/** Options for {@link waitForBounded}. */
export interface BoundedWaitOptions {
  /**
   * Wall-clock ceiling, in milliseconds, for the signal to arrive. Size it
   * generously above the animation's nominal duration (host contention stretches
   * it), and below the test project's `testTimeout` so a stuck animation fails
   * here with a diagnostic rather than as an opaque test timeout.
   */
  timeoutMs: number;
  /** Human-readable name of the awaited thing, used in the failure message. */
  label: string;
  /**
   * Reports the observable state at failure time (e.g. the current alpha), so
   * the diagnostic says *how far* the animation got rather than only that it
   * gave up.
   */
  describeState?: () => string;
}

/** Raised when a bounded wait gives up before its signal arrives. */
export class BoundedWaitTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BoundedWaitTimeoutError';
  }
}

/**
 * Await *signal*, failing with a diagnostic when it has not arrived by
 * *options.timeoutMs*.
 *
 * Resolves as soon as the completion signal arrives (never waiting out the
 * ceiling), and propagates a rejected signal unchanged so a real error is never
 * masked by the deadline.
 *
 * @param signal Completion promise — for a tween, resolve it from the tween's
 *               `onComplete` callback.
 * @param options Deadline, label and state reporter.
 */
export async function waitForBounded(
  signal: Promise<unknown>,
  options: BoundedWaitOptions,
): Promise<void> {
  const { timeoutMs, label, describeState } = options;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError(
      `waitForBounded(${label}): timeoutMs must be a positive finite number, ` +
        `got ${String(timeoutMs)}`,
    );
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      let observed = '';
      try {
        const state = describeState?.();
        if (state) observed = ` (observed ${state})`;
      } catch {
        // A state reporter must never mask the deadline itself.
      }
      reject(
        new BoundedWaitTimeoutError(
          `${label} did not complete within ${timeoutMs}ms${observed} — the ` +
            'completion signal never arrived. A stuck or mis-timed animation ' +
            'is still a failure; check the tween duration and its onComplete.',
        ),
      );
    }, timeoutMs);
  });

  try {
    await Promise.race([signal, deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
