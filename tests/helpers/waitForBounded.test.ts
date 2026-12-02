/**
 * Pins the bounded-wait helper used by the browser suites to replace fixed
 * sleeps as completion signals (RISE-0MX61YAUI0054N7M).
 *
 * The two paths that matter: a signal that arrives resolves the wait (without
 * waiting out the ceiling), and a signal that never arrives fails with a
 * diagnostic naming the deadline and the observed state — never a hang, never a
 * silent pass. A rejected signal is propagated unchanged so a real error is
 * never masked by the deadline.
 */
import { describe, expect, it } from 'vitest';
import {
  BoundedWaitTimeoutError,
  waitForBounded,
} from './waitForBounded';

describe('waitForBounded', () => {
  it('resolves as soon as the completion signal arrives, not at the deadline', async () => {
    const startedAt = Date.now();
    let completed = false;
    const signal = new Promise<void>((resolve) => {
      setTimeout(() => {
        completed = true;
        resolve();
      }, 5);
    });

    await waitForBounded(signal, {
      timeoutMs: 30_000,
      label: 'arena backdrop reveal fade',
      describeState: () => 'backdrop.alpha=0.5000',
    });

    expect(completed).toBe(true);
    // Far below the 30 s ceiling: a resolved signal must not wait it out.
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  });

  it('fails with the deadline and the observed state when the signal never arrives', async () => {
    const never = new Promise<void>(() => {
      /* the tween never reports completion */
    });

    await expect(
      waitForBounded(never, {
        timeoutMs: 25,
        label: 'arena backdrop reveal fade',
        describeState: () => 'backdrop.alpha=0.9829',
      }),
    ).rejects.toBeInstanceOf(BoundedWaitTimeoutError);

    await expect(
      waitForBounded(new Promise<void>(() => {}), {
        timeoutMs: 25,
        label: 'arena backdrop reveal fade',
        describeState: () => 'backdrop.alpha=0.9829',
      }),
    ).rejects.toThrow(
      /arena backdrop reveal fade did not complete within 25ms \(observed backdrop\.alpha=0\.9829\)/,
    );
  });

  it('omits the observed-state clause when no state reporter is supplied', async () => {
    await expect(
      waitForBounded(new Promise<void>(() => {}), {
        timeoutMs: 15,
        label: 'arena backdrop clear fade',
      }),
    ).rejects.toThrow(/arena backdrop clear fade did not complete within 15ms —/);
  });

  it('propagates a rejected signal unchanged instead of masking it as a timeout', async () => {
    const failure = new Error('tween was destroyed before completing');

    await expect(
      waitForBounded(Promise.reject(failure), {
        timeoutMs: 1_000,
        label: 'arena backdrop reveal fade',
      }),
    ).rejects.toBe(failure);
  });

  it('rejects a non-positive or non-finite deadline with a RangeError', async () => {
    await expect(
      waitForBounded(Promise.resolve(), { timeoutMs: 0, label: 'reveal' }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      waitForBounded(Promise.resolve(), {
        timeoutMs: Number.POSITIVE_INFINITY,
        label: 'reveal',
      }),
    ).rejects.toBeInstanceOf(RangeError);
  });
});
