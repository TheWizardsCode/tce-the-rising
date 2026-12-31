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
 * so it needed **no schema change** — it landed while `RISING_STATE_VERSION` was
 * still `4`, and v4 payloads — including states that have lived through a
 * timeline shift — kept loading unchanged.
 *
 * The stack-aware board shape (`RISE-0MVSRU8Y3001CZGD`) is another **additive**
 * extension, so no version bump was due for it either: a board slot's per-side
 * value on the wire is **either** the legacy single placement (or `null`)
 * **or** the new ordered-array stack, and `deserializeRisingState` normalises
 * the legacy form to a one-card stack — exactly as it defaults the discard
 * piles. New saves always write the array form (the in-memory state holds
 * arrays), so a resumed legacy run behaves like one that never stacked.
 *
 * The three-state face-off outcome (`RISE-0MVRMIB7Z008P1HB`) is a third
 * **additive** extension, so again no version bump is due: the persisted
 * `lastFaceOff` record carries an explicit `outcome` in place of the retired
 * `playerWon` boolean, and `deserializeRisingState` (the state load path this
 * serializer delegates to) normalises a record written in the old shape —
 * deriving the outcome from its stored totals — so a checkpoint written before
 * the tie rule loads unchanged.
 *
 * **v4 → v5: the death-date `clock` leaves the state
 * (RISE-0MVRZKAKN002SFWM).** The clock belonged to the retired legacy mechanic
 * (parent RISE-0MVPY83CA00335W3), so `clock` is gone
 * from {@link RisingState}, from the wire format and from the structural guard,
 * and `RISING_STATE_VERSION` moves `4` → `5`. It is a clean break, so
 * {@link risingStateSerializer} provides the core's optional
 * `migrate` hook: a v4 payload — with or without the field — is accepted with
 * `clock` dropped.
 *
 * **v5 → v6: the retired +1 chronological bonus leaves the persisted
 * face-off record (RISE-0MVTU0HG7002DZWM).** `lastFaceOff.placementBonus`
 * (folded from the resolution's chronological bonus) is dropped, and
 * `RISING_STATE_VERSION` moves `5` → `6`.
 *
 * The **persisted damage reduction** (`RISE-0MVXY8I670004VOV`) is another
 * **additive** extension, so no version bump is due at v6: a damaged card's
 * damage rides on its own board placement as an optional
 * `strengthReduction`, and `deserializeRisingState` treats its absence as "no
 * damage", so a v5 checkpoint written before the field existed loads as a
 * reduction-free board and a damaged board round-trips byte-identically. A
 * malformed value is dropped rather than failing the load, exactly as an
 * absent field is tolerated — the same normalise-on-load discipline the dual
 * board-slot shape and the discard piles use.
 *
 * **v6 → v7: the key-moments deck plumbing (RISE-0MWJ74HWP002J54C).** Each
 * side's draw deck and hand become a composed draw stream (figure ids and
 * moment ids interleaved in one string array) and a board placement gains an
 * optional `momentId`. Both are additive — the streams are still plain string
 * arrays and an absent `momentId` means no moment — so the v6→v7 `migrate`
 * step is a version stamp rather than a data transform: a v6 save loads
 * unchanged and simply reports as v7.
 *
 * **v7 → v8: the final-chance grant (RISE-0MX1TBYQ4005NWI3).** A completed
 * whole-timeline wall grants the opponent exactly one final turn to break it,
 * and the pending grant is a persisted `RisingState` field. A v7 save was
 * written before the grant existed, so the v7→v8 step **adds**
 * `finalChance: null` — a data transform, not a bare re-stamp — and the save
 * reports as v8.
 *
 * Migration stays **forward-only** (the core rejects a payload from a newer
 * schema), and it is a **pure function of the payload**: no I/O,
 * no time, no randomness, and no throw when a payload already lacks the
 * retired field.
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
 * Migrate a serialised state written by an older schema to the current one.
 *
 * **v4 → v5 (RISE-0MVRZKAKN002SFWM):** drop the retired death-date `clock`.
 * A v4 payload that has already lost the field migrates to the same shape.
 *
 * **v5 → v6 (RISE-0MVTU0HG7002DZWM):** drop the retired
 * `lastFaceOff.placementBonus` (the chronological bonus is gone). A v5 payload
 * whose record already lacks the field migrates to the same shape, and an
 * absent `lastFaceOff` (`null`) is untouched.
 *
 * **v6 → v7 (RISE-0MWJ74HWP002J54C):** the key-moments deck plumbing is
 * additive (composed draw streams stay plain string arrays; `momentId` is an
 * optional placement field), so nothing is dropped or rewritten — the payload
 * is simply re-stamped as v7.
 *
 * **v7 → v8 (RISE-0MX1TBYQ4005NWI3):** the final-chance grant is a new
 * persisted field, so a v7 payload (which never carries it) gains
 * `finalChance: null` — a data transform. A payload that already carries the
 * field is left untouched, so the step is idempotent.
 *
 * Finally, the payload is stamped with {@link RISING_STATE_VERSION}. The
 * migration is **total** — it never throws on a well-formed payload, whatever
 * it carries.
 *
 * Pure by construction: the payload string is parsed, edited and re-serialised,
 * with no I/O, no time and no randomness, so the same input always yields the
 * same output. Older payloads still fail downstream: a v3 payload keeps its
 * retired fields and is rejected by the structural guard, so this hook is
 * forward-migration, never a compatibility shim. A payload that is not JSON at
 * all, or not a JSON object, is passed through untouched so
 * {@link deserializeRisingState} reports it with its canonical message instead
 * of this hook raising a `TypeError`/`SyntaxError`.
 *
 * @param data - The serialised state, shaped for `fromVersion`.
 * @param fromVersion - The schema version that wrote `data`.
 */
export function migrateRisingSerializedState(
  data: RisingSerializedState,
  fromVersion: number,
): RisingSerializedState {
  if (fromVersion >= RISING_STATE_VERSION) {
    return data;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return data;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return data;
  }
  const migrated = parsed as Record<string, unknown>;
  delete migrated.clock;
  const lastFaceOff = migrated.lastFaceOff;
  if (typeof lastFaceOff === 'object' && lastFaceOff !== null) {
    delete (lastFaceOff as Record<string, unknown>).placementBonus;
  }
  // v7 → v8: a pre-grant save has no `finalChance` field; add the explicit
  // `null` (no pending chance) so it round-trips as a v8 state.
  if (!('finalChance' in migrated)) {
    migrated.finalChance = null;
  }
  // v8 → v9: a figure-attached moment (`momentId` on a placement) becomes a
  // slot-bound moment (`playerMomentId` / `adversaryMomentId`), at most one per
  // slot across both sides. Scan the player stack bottom → top, then the
  // adversary stack bottom → top: the first moment found stays bound to the
  // slot on its own side and every surplus moment goes face-up to its owner's
  // discard pile. `momentId` is stripped from every placement.
  if (Array.isArray(migrated.board)) {
    const playerDiscard = Array.isArray(migrated.playerDiscard)
      ? [...(migrated.playerDiscard as unknown[])]
      : [];
    const adversaryDiscard = Array.isArray(migrated.adversaryDiscard)
      ? [...(migrated.adversaryDiscard as unknown[])]
      : [];
    const migratedBoard = (migrated.board as unknown[]).map((rawSlot) => {
      if (typeof rawSlot !== 'object' || rawSlot === null || Array.isArray(rawSlot)) {
        return rawSlot;
      }
      const slot = { ...(rawSlot as Record<string, unknown>) };
      const toArray = (value: unknown): unknown[] =>
        Array.isArray(value) ? [...value] : value === null || value === undefined ? [] : [value];
      let keptMoment: { readonly side: 'player' | 'adversary'; readonly id: string } | null = null;
      const convert = (members: unknown[], side: 'player' | 'adversary'): unknown[] =>
        members.map((rawMember) => {
          if (typeof rawMember !== 'object' || rawMember === null || Array.isArray(rawMember)) {
            return rawMember;
          }
          const member = { ...(rawMember as Record<string, unknown>) };
          if (typeof member.momentId !== 'string') {
            return member;
          }
          const id = member.momentId;
          delete member.momentId;
          if (keptMoment === null) {
            keptMoment = { side, id };
          } else if (side === 'player') {
            playerDiscard.push(id);
          } else {
            adversaryDiscard.push(id);
          }
          return member;
        });
      const player = convert(toArray(slot.player), 'player');
      const adversary = convert(toArray(slot.adversary), 'adversary');
      if (slot.player !== null && slot.player !== undefined) slot.player = player;
      if (slot.adversary !== null && slot.adversary !== undefined) slot.adversary = adversary;
      if (keptMoment !== null) {
        const bound: { readonly side: 'player' | 'adversary'; readonly id: string } = keptMoment;
        if (bound.side === 'player') slot.playerMomentId = bound.id;
        else slot.adversaryMomentId = bound.id;
      }
      return slot;
    });
    migrated.board = migratedBoard;
    migrated.playerDiscard = playerDiscard;
    migrated.adversaryDiscard = adversaryDiscard;
  }
  migrated.version = RISING_STATE_VERSION;
  return JSON.stringify(migrated);
}

/**
 * The Rising's versioned save serializer.
 *
 * `serialize` / `deserialize` delegate to the state module's structural
 * helpers; the schema version is the state format version. The `migrate` hook
 * forward-migrates an older payload (v4 → v5 drops `clock`); a payload from a
 * newer schema is still a hard failure.
 */
export const risingStateSerializer: SaveSerializer<RisingState, RisingSerializedState> = {
  schemaVersion: THERISING_SAVE_SCHEMA_VERSION,
  serialize: (state) => serializeRisingState(state),
  deserialize: (data) => deserializeRisingState(data),
  migrate: (data, fromVersion) => migrateRisingSerializedState(data, fromVersion),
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
 * An older payload is forward-migrated (a v4 payload drops its retired `clock`,
 * a v5 payload drops `lastFaceOff.placementBonus`, and a v6 payload is
 * re-stamped as v7) before the structural guard runs, so existing saves keep
 * loading after the v7 bump.
 *
 * @throws {Error} When the payload's schema version is newer than the
 *   serializer (forward compatibility is not offered) or the payload fails the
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
 * game-end animation. Called once a session ends (the match reaches a rule-driven
 * end) and on New Game, so a finished game is never offered for resume.
 */
export function requestRisingClear(store: SaveLoadStore): void {
  void clearTurnCheckpoint(store).catch(() => {
    // A failed checkpoint clear must never interrupt play.
  });
}
