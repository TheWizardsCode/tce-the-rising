/**
 * 1916: The Rising — versioned save/load persistence.
 *
 * Wraps the game's pure {@link RisingState} serialisation in the shared
 * {@link SaveSerializer} contract so the core {@link SaveLoadStore} can persist
 * and restore a session, and the {@link CheckpointManager} can autosave a
 * checkpoint after every state-changing card action (placement, adversary play,
 * counter, decline and undo/redo).
 *
 * The serializer stores the state's JSON string as its wire format and carries
 * {@link RISING_STATE_VERSION} as the schema version, so
 * {@link serializeWithVersion} / {@link deserializeWithVersion} reject a
 * payload written by an incompatible schema instead of silently corrupting a
 * session.
 *
 * The immediate-resolution cadence (`progressiveFaceOff`, RISE-0MVM8CQ6B002KMAZ)
 * adds only events (`resolve-slot` / `shift-timeline`) and no persisted field,
 * so it needs **no schema change**: `RISING_STATE_VERSION` stays `4` and v4
 * payloads — including states that have lived through a timeline shift — keep
 * loading unchanged. A v5 clean break (and a `migrate` hook) is deliberately
 * absent; the state module records that decision and its reasoning.
 *
 * The stack-aware board shape (`RISE-0MVSRU8Y3001CZGD`) is another **additive**
 * extension, so the version again stays `4` and no `migrate` hook is due: a
 * board slot's per-side value on the wire is **either** the legacy single
 * placement (or `null`) **or** the new ordered-array stack, and
 * `deserializeRisingState` normalises the legacy form to a one-card stack —
 * exactly as it defaults the discard piles. New saves always write the array
 * form (the in-memory state holds arrays), so a resumed legacy run behaves
 * like one that never stacked.
 *
 * @module src/TheRisingSaveLoad
 */

import {
  SaveLoadStore,
  deserializeWithVersion,
  serializeWithVersion,
  type SaveSerializer,
  type VersionedPayload,
} from '@core-engine/SaveLoad';
import { CheckpointManager } from '@core-engine/CheckpointManager';
import {
  RISING_STATE_VERSION,
  deserializeRisingState,
  serializeRisingState,
  type RisingState,
} from './TheRisingState';
import { THERISING_GAME_TYPE } from './TheRisingTranscript';

/** The checkpoint slot used for the end-of-turn autosave. */
export const THERISING_RUN_SLOT = 'turn-start';

/** The schema version written alongside every The Rising save. */
export const THERISING_SAVE_SCHEMA_VERSION = RISING_STATE_VERSION;

/** The Rising's serialized wire format: the state's JSON string. */
export type RisingSerializedState = string;

/**
 * The Rising's versioned save serializer.
 *
 * `serialize` / `deserialize` delegate to the state module's structural
 * helpers; the schema version is the state format version. No `migrate` hook
 * is provided, so any version mismatch is a hard failure.
 */
export const risingStateSerializer: SaveSerializer<RisingState, RisingSerializedState> = {
  schemaVersion: THERISING_SAVE_SCHEMA_VERSION,
  serialize: (state) => serializeRisingState(state),
  deserialize: (data) => deserializeRisingState(data),
};

/** Serialize a state into a version-tagged payload. */
export function serializeRisingStateVersioned(
  state: RisingState,
): VersionedPayload<RisingSerializedState> {
  return serializeWithVersion(risingStateSerializer, state);
}

/**
 * Restore a state from a version-tagged payload.
 *
 * @throws {Error} When the payload's schema version does not match the
 *   serializer (forward or backward incompatibility) or the payload fails the
 *   structural state guard.
 */
export function deserializeRisingStateVersioned(
  payload: VersionedPayload<RisingSerializedState>,
): RisingState {
  return deserializeWithVersion(risingStateSerializer, payload);
}

/**
 * Create a canonical {@link CheckpointManager} for The Rising run checkpoints.
 *
 * @param store - A {@link SaveLoadStore} instance.
 */
export function createTheRisingCheckpointManager(
  store: SaveLoadStore,
): CheckpointManager<RisingState, RisingSerializedState> {
  return new CheckpointManager(
    store,
    THERISING_GAME_TYPE,
    THERISING_RUN_SLOT,
    risingStateSerializer,
  );
}

/** Save the end-of-turn checkpoint for a state. Safe to call fire-and-forget. */
export async function saveTurnCheckpoint(
  store: SaveLoadStore,
  state: RisingState,
): Promise<void> {
  await createTheRisingCheckpointManager(store).save(state);
}

/** Load the most recent end-of-turn checkpoint, or `null` when none exists. */
export async function loadTurnCheckpoint(
  store: SaveLoadStore,
): Promise<RisingState | null> {
  return createTheRisingCheckpointManager(store).load();
}

/** Remove the end-of-turn checkpoint. Safe when none exists. */
export async function clearTurnCheckpoint(store: SaveLoadStore): Promise<void> {
  await createTheRisingCheckpointManager(store).clear();
}

// ── Session autosave/resume seam (F1 acceptance-spec contract) ───────────────
//
// The three helpers below are the **game-specific session seam** pinned by the
// F1 acceptance specs (RISE-0MV5QQZDD00112QN). F2/F3/F4 implement the bodies
// and wire them into `TheRisingScene`; any helper that has not landed yet
// throws, so its red specs fail on the missing behaviour rather than on a
// missing import:
//
//   - F2 (RISE-0MV5QR3B8000GCLT) -> requestRisingAutosave (landed; see below)
//   - F3 (RISE-0MV5QR3G4001C4D3) -> checkAndResumeRisingSession (landed; see below)
//   - F4 (RISE-0MV5QR3RS003NDE1) -> requestRisingClear (landed; see below)

/** Options for {@link checkAndResumeRisingSession}. */
export interface RisingResumeOptions {
  /** Start a brand-new session (no checkpoint, or the player chose New Game). */
  readonly freshStart: () => void;
  /** Continue the checkpointed session (the player chose Resume). */
  readonly resume: (state: RisingState) => void;
  /** Render the resume overlay and wire its Resume / New Game callbacks. */
  readonly createOverlay: (
    state: RisingState,
    onResume: () => void,
    onNewGame: () => void,
  ) => void;
}

/**
 * Autosave a settled session to the single run checkpoint (F2, AC1).
 *
 * Fire-and-forget: the checkpoint write is dispatched on the existing
 * {@link THERISING_RUN_SLOT} (`turn-start`) slot and any failure — a rejected
 * write or unavailable storage — is swallowed, so play is never interrupted.
 * Repeated calls overwrite that one slot, so the checkpoint stays idempotent.
 */
export function requestRisingAutosave(
  store: SaveLoadStore,
  state: RisingState,
): void {
  void saveTurnCheckpoint(store, state).catch(() => {
    // A failed checkpoint save must never interrupt play.
  });
}

/**
 * Offer resume-or-new-game for a saved checkpoint (F3).
 *
 * Thin game-specific wrapper over
 * {@link createTheRisingCheckpointManager}: with a valid checkpoint the
 * overlay is offered with Resume / New Game; with none (or a schema-version
 * mismatch, which the manager treats as "no checkpoint") the fresh session
 * starts immediately and no overlay is shown. Storage failures fall through to
 * a fresh start so the game is always playable.
 *
 * @param store   - The shared {@link SaveLoadStore} instance.
 * @param options - The fresh-start, resume and overlay callbacks.
 */
export async function checkAndResumeRisingSession(
  store: SaveLoadStore,
  options: RisingResumeOptions,
): Promise<void> {
  const manager = createTheRisingCheckpointManager(store);
  await manager.checkAndResume(
    options.freshStart,
    options.resume,
    options.createOverlay,
  );
}

/**
 * Clear the run checkpoint (F4, AC1/AC4).
 *
 * Fire-and-forget: the checkpoint is removed from the single run slot
 * (`turn-start`) and any failure — a rejected clear or unavailable storage —
 * is swallowed, so clearing is best-effort and never blocks play or the
 * game-end animation. Called once a session ends (the clock reaches 1916) and
 * on New Game, so a finished game is never offered for resume.
 */
export function requestRisingClear(store: SaveLoadStore): void {
  void clearTurnCheckpoint(store).catch(() => {
    // A failed checkpoint clear must never interrupt play.
  });
}
