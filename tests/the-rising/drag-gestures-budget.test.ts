/**
 * Wall-clock budget contract for the shared completion-driven drag helper
 * (RISE-0MX7O0XGD004UTIA AC4).
 *
 * The browser project's `testTimeout` is read from `vite.config.ts` (240 s
 * since RISE-0MY3ZVNVW0073CWU; 60 s when this contract landed). A wedged
 * frame loop must fail the *gesture* as a loud assertion **inside** that
 * timeout, or the run hangs until vitest kills the test instead — which is
 * exactly the "passes on an idle machine, hangs on a loaded one" failure this
 * hardening exists to remove.
 *
 * The trap this pins: applying the ceiling per beat (start + drag end + tween
 * settle = 3 × 30 s) silently outgrows the test timeout, so one gesture must
 * own **one** budget, not one per beat.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DRAG_SETTLE_LIMIT_MS } from './dragGestures';

const CONFIG = path.join(__dirname, '../../vite.config.ts');
const HELPER = path.join(__dirname, './dragGestures.ts');

/** The browser project's `testTimeout` (ms), parsed from the vite config. */
function browserProjectTestTimeoutMs(config: string): number {
  const project = config.slice(config.indexOf("name: 'browser'"));
  const match = /testTimeout:\s*([\d_]+)/.exec(project);
  expect(match, "the browser project's testTimeout must be readable").toBeTruthy();
  return Number(match![1]!.replace(/_/g, ''));
}

describe('dragGestures — wall-clock budget', () => {
  it('one gesture ceiling stays inside the browser project testTimeout', () => {
    const limit = browserProjectTestTimeoutMs(fs.readFileSync(CONFIG, 'utf8'));
    expect(
      DRAG_SETTLE_LIMIT_MS,
      'a wedged loop must fail the gesture before vitest kills the test',
    ).toBeLessThan(limit);
  });

  it('dragGesture shares one budget across its beats instead of per beat', () => {
    const source = fs.readFileSync(HELPER, 'utf8');
    const body = source.slice(source.indexOf('export async function dragGesture('));
    // The budget is minted once for the gesture …
    expect(body, 'dragGesture must build one budget').toContain('gestureBudget(options)');
    // … and the same deadline is handed to the start and the release beats.
    expect(body, 'the start beat must share the gesture budget').toContain(
      'startDragGesture(scene, from, shared)',
    );
    expect(body, 'the release beat must share the gesture budget').toContain(
      'releaseDragGesture(scene, from, to, shared)',
    );
  });

  it('start and release accept a shared deadline rather than minting their own', () => {
    const source = fs.readFileSync(HELPER, 'utf8');
    for (const fn of ['startDragGesture', 'releaseDragGesture']) {
      const body = source.slice(source.indexOf(`export async function ${fn}(`));
      expect(body, `${fn} must take its deadline from the shared budget`).toContain(
        'const budget = gestureBudget(options)',
      );
    }
  });
});
