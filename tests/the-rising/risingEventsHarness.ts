/**
 * 1916: The Rising — test helpers for the typed event feed.
 *
 * Two small, reusable helpers shared by this slice and the later emission
 * children (RISE-0MVPYD7LE0010HPD):
 *
 * - {@link captureEvents} subscribes to an emitter with the engine **catch-all**
 *   (`onAny`) and collects every `(name, payload)` pair in emission order, so a
 *   test asserts the feed exactly as the dev `GlobalEventBuffer` sees it.
 * - {@link transcriptSequence} flattens a recorder's events into an ordered,
 *   immutable copy, so a test can compare the transcript against the emitted
 *   sequence.
 *
 * Both are deliberately tiny and behaviour-free: the engine does the forwarding
 * and the recorder holds the events, so these helpers only read.
 *
 * @module risingEventsHarness
 */

import type {
  GameEventEmitter,
  GameEventMap,
  GameEventName,
} from '@core-engine/GameEventEmitter';
import type {
  TheRisingTranscriptEvent,
  TheRisingTranscriptRecorder,
} from '../../src/TheRisingTranscript';

/** One captured emission: the event name and its typed payload. */
export interface CapturedEvent {
  /** The emitted event name (engine or game-specific). */
  readonly name: GameEventName;
  /** The payload the emitter forwarded. */
  readonly payload: GameEventMap[GameEventName];
}

/** A live capture attached to an emitter. */
export interface EventCapture {
  /** Every event captured so far, in emission order (a live view). */
  readonly events: readonly CapturedEvent[];
  /** The captured names, in emission order. */
  names(): string[];
  /** The captured payloads for one event name, in emission order. */
  ofName<N extends GameEventName>(name: N): Array<GameEventMap[N]>;
  /** Detach the catch-all subscription. */
  stop(): void;
}

/**
 * Capture every event an emitter forwards, via the engine catch-all.
 *
 * Uses `onAny` (not a per-name subscription) so game-specific names declared
 * through `GameEventMap` augmentation are captured exactly as
 * `PhaserEventBridge` / `GlobalEventBuffer` see them — no per-game name list.
 */
export function captureEvents(emitter: GameEventEmitter): EventCapture {
  const events: CapturedEvent[] = [];
  const off = emitter.onAny((name, payload) => {
    events.push({ name, payload });
  });
  return {
    events,
    names: () => events.map((event) => event.name),
    ofName: <N extends GameEventName>(name: N) =>
      events
        .filter((event) => event.name === name)
        .map((event) => event.payload as GameEventMap[N]),
    stop: off,
  };
}

/**
 * Flatten a recorder's events into an ordered copy.
 *
 * Returns the events in the order they were recorded — the same order the
 * emitted sequence must match (parent AC4).
 */
export function transcriptSequence(
  recorder: TheRisingTranscriptRecorder,
): readonly TheRisingTranscriptEvent[] {
  return [...recorder.getTranscript().events];
}
