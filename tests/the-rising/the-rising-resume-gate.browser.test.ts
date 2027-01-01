/**
 * 1916: The Rising — the pre-selection startup gate browser proof
 * (RISE-0MY63OT830083SLM AC1–AC5).
 *
 * Boots the real {@link TheRisingScene} in the headless Phaser browser and
 * pins the startup contract around the "Resume Saved Game?" dialog:
 *
 *   - AC1 — with a valid unfinished checkpoint the dialog is shown and **no
 *     game action occurs** until the player selects an option: the fresh
 *     session is built but its session-boundary auto-draw is gated (no card
 *     drawn, no deal animation, no turn advanced);
 *   - AC2 — New Game clears the checkpoint, keeps the fresh session and
 *     performs the deferred opening draw;
 *   - AC3 — Resume rebuilds the session from the checkpoint and the
 *     controller's guard matrix stays the single source of truth for whether
 *     a draw fires (an idle turn draws once; a turn parked in `draw` or a
 *     mid-turn checkpoint draws nothing);
 *   - AC4 — with no valid checkpoint no dialog is shown and the fresh session
 *     opens with its auto-draw (the deferred draw is not a new wait for the
 *     player to act on);
 *   - AC5 — while the dialog is up, board interactions (deck click, End turn)
 *     stay inert behind the overlay's interactive backdrop.
 *
 * Reduced motion is enabled so each deal presentation settles on its own
 * short beat; every outcome is awaited through the bounded condition helper
 * (never a fixed sleep).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { TheRisingAnimator } from '../../src/scenes/TheRisingAnimator';
import { waitForSceneBounded } from '../helpers/sceneBoot';
import { destroyPhaserGame } from '@core-tests/helpers/phaserCanvasPool';
import { SaveLoadStore } from '@core-engine';
import {
  clearTurnCheckpoint,
  loadTurnCheckpoint,
  saveTurnCheckpoint,
} from '../../src/TheRisingSaveLoad';
import {
  STARTING_HAND_SIZE,
  createInitialState,
  type RisingState,
} from '../../src/TheRisingState';
import { ROSTER } from '../../src/TheRisingContent';

/** The wall-clock ceiling for an observable scene outcome to arrive. */
const WAIT_WALL_LIMIT_MS = 40_000;
/** How often the bounded condition helper re-checks its predicate. */
const WAIT_POLL_INTERVAL_MS = 25;

/** The overlay's title text, as `createDefaultResumeOverlay` renders it. */
const RESUME_OVERLAY_TITLE = 'Resume Saved Game?';
/** The overlay's Resume button label. */
const RESUME_BUTTON_LABEL = '[ Resume ]';
/** The overlay's New Game button label. */
const NEW_GAME_BUTTON_LABEL = '[ New Game ]';

/** The page URL captured before any test edits its query string. */
const ORIGINAL_HREF = window.location.href;

/** Wait for an observable predicate, capped by a wall-clock ceiling. */
async function waitForCondition(
  predicate: () => boolean,
  wallLimitMs = WAIT_WALL_LIMIT_MS,
): Promise<boolean> {
  const deadline = Date.now() + wallLimitMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, WAIT_POLL_INTERVAL_MS));
  }
  return predicate();
}

/** Advance a few animation frames so Phaser's input list sees new objects. */
async function nextFrames(count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/** Toggle `?mode=replay` on the page URL (read by `detectReplayMode`). */
function setReplayQuery(on: boolean): void {
  const url = new URL(ORIGINAL_HREF);
  if (on) url.searchParams.set('mode', 'replay');
  else url.searchParams.delete('mode');
  window.history.replaceState(null, '', url.toString());
}

/** Find a scene text object by its exact rendered content. */
function findText(
  scene: TheRisingScene,
  content: string,
): Phaser.GameObjects.Text | null {
  for (const child of scene.children.list) {
    if (child instanceof Phaser.GameObjects.Text && child.text === content) {
      return child;
    }
  }
  return null;
}

/** A small fixture state with an explicit hand/deck split and phase. */
function fixtureState(
  overrides: {
    readonly hand?: readonly string[];
    readonly drawDeck?: readonly string[];
    readonly adversaryDeck?: readonly string[];
    readonly phase?: RisingState['phase'];
  } = {},
): RisingState {
  const hand = overrides.hand ?? [];
  const drawDeck = overrides.drawDeck ?? [ROSTER.spirits[0]!.id, ROSTER.spirits[1]!.id];
  const base = createInitialState({
    seed: 'resume-gate-fixture',
    // `createInitialState` consumes an explicit starting hand from the front
    // of an explicit draw deck, so compose the two into one deck stream: the
    // hand is dealt first and the remaining deck lands exactly as requested.
    drawDeck: [...hand, ...drawDeck],
    startingHand: hand,
    adversaryDeck: overrides.adversaryDeck ?? ['blackshade'],
    adversaryHand: [],
  });
  return overrides.phase ? { ...base, phase: overrides.phase } : base;
}

describe('TheRisingScene pre-selection startup gate (RISE-0MY63OT830083SLM)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    setReplayQuery(false);
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /** Dispatch a native DOM click (mousedown + mouseup) at scene coordinates. */
  async function dispatchClick(
    scene: TheRisingScene,
    sceneX: number,
    sceneY: number,
  ): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new MouseEvent('mousedown', {
        clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
        clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(
      new MouseEvent('mouseup', {
        clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
        clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  /** Wait for an overlay label to be rendered, then return its text object. */
  async function waitForOverlayText(
    scene: TheRisingScene,
    label: string,
  ): Promise<Phaser.GameObjects.Text> {
    expect(await waitForCondition(() => findText(scene, label) !== null)).toBe(true);
    // Give Phaser's input plugin a frame to index the newly-added buttons.
    await nextFrames(2);
    return findText(scene, label)!;
  }

  /** Press an overlay button at its rendered scene position. */
  async function clickOverlayButton(
    scene: TheRisingScene,
    button: Phaser.GameObjects.Text,
  ): Promise<void> {
    await dispatchClick(scene, button.x, button.y);
  }

  it('AC1 — with a checkpoint the dialog is up and no game action occurs before a choice', async () => {
    const dealSpy = vi.spyOn(TheRisingAnimator.prototype, 'dealFromMarket');
    const store = new SaveLoadStore();
    await saveTurnCheckpoint(
      store,
      fixtureState({
        hand: [ROSTER.spirits[0]!.id],
        drawDeck: [ROSTER.spirits[1]!.id],
        phase: 'draw',
      }),
    );

    const scene = await bootScene();

    // The checkpoint load resolves and the dialog is shown.
    await waitForOverlayText(scene, RESUME_OVERLAY_TITLE);

    // Let several frames pass: the session-boundary auto-draw is gated while
    // the dialog is up, so the fresh session's hand is still just the dealt
    // starting hand (no card drawn, no turn opened, no deal animation).
    await nextFrames(4);
    expect(scene.risingState.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(scene.risingState.phase).toBe('idle');
    expect(scene.risingState.turn).toBe(0);
    expect(dealSpy).not.toHaveBeenCalled();

    // The checkpoint is untouched — offering resume never rewrites it.
    expect(await loadTurnCheckpoint(new SaveLoadStore())).not.toBeNull();
  });

  it('AC2 — New Game clears the checkpoint and performs the deferred opening draw on the fresh session', async () => {
    const fixture = fixtureState({
      hand: [ROSTER.spirits[0]!.id],
      drawDeck: [ROSTER.spirits[1]!.id],
      phase: 'draw',
    });
    await saveTurnCheckpoint(new SaveLoadStore(), fixture);

    const scene = await bootScene();
    const newGameButton = await waitForOverlayText(scene, NEW_GAME_BUTTON_LABEL);
    await clickOverlayButton(scene, newGameButton);

    // The deferred opening draw lands on the fresh session: the starting hand
    // of three plus exactly the front card drawn at the session boundary.
    expect(
      await waitForCondition(
        () => scene.risingState.hand.length === STARTING_HAND_SIZE + 1,
      ),
    ).toBe(true);
    expect(scene.risingState.phase).toBe('draw');
    // New Game keeps the *fresh* session — not the checkpointed one (whose
    // seed and single-card hand were the fixture's).
    expect(scene.risingState.seed).not.toBe(fixture.seed);
    expect(scene.risingState.hand).not.toEqual(fixture.hand);

    // New Game cleared the checkpoint...
    expect(await loadTurnCheckpoint(new SaveLoadStore())).toBeNull();
    // ...and the deferred draw is still a session-boundary draw: its settles
    // never seed a checkpoint the next launch would offer to resume.
    expect(await waitForCondition(() => scene.turnController.isEndTurnEnabled)).toBe(true);
    expect(await loadTurnCheckpoint(new SaveLoadStore())).toBeNull();
  });

  it('AC3 — Resume rebuilds the checkpointed session; a turn parked in draw draws nothing', async () => {
    const fixture = fixtureState({
      hand: [ROSTER.spirits[0]!.id],
      drawDeck: [ROSTER.spirits[1]!.id],
      phase: 'draw',
    });
    await saveTurnCheckpoint(new SaveLoadStore(), fixture);

    const scene = await bootScene();
    const resumeButton = await waitForOverlayText(scene, RESUME_BUTTON_LABEL);
    await clickOverlayButton(scene, resumeButton);

    // The session is rebuilt from the checkpoint (its seed is the fixture's).
    expect(
      await waitForCondition(() => scene.risingState.seed === fixture.seed),
    ).toBe(true);
    // The guard matrix owns the draw decision: a turn parked in `draw` draws
    // nothing, so the restored hand and deck are exactly the checkpoint's.
    await nextFrames(4);
    expect(scene.risingState.hand).toEqual(fixture.hand);
    expect(scene.risingState.drawDeck).toEqual(fixture.drawDeck);
    expect(scene.risingState.phase).toBe('draw');
  });

  it('AC3 — Resume of an idle turn lets the guard matrix open it with a single draw', async () => {
    const front = ROSTER.spirits[0]!;
    const next = ROSTER.spirits[1]!;
    const fixture = fixtureState({ hand: [], drawDeck: [front.id, next.id], phase: 'idle' });
    await saveTurnCheckpoint(new SaveLoadStore(), fixture);

    const scene = await bootScene();
    const resumeButton = await waitForOverlayText(scene, RESUME_BUTTON_LABEL);
    await clickOverlayButton(scene, resumeButton);

    expect(
      await waitForCondition(() => scene.risingState.seed === fixture.seed),
    ).toBe(true);
    // The resumed idle player turn opens with the automatic draw — once.
    expect(scene.risingState.hand).toEqual([front.id]);
    expect(scene.risingState.drawDeck).toEqual([next.id]);
    expect(scene.risingState.phase).toBe('draw');
  });

  it('AC4 — with no checkpoint no dialog is shown and the fresh session opens with its auto-draw', async () => {
    const scene = await bootScene();

    // The (empty) checkpoint check resolves to the fresh start and performs
    // the deferred opening draw — no dialog was ever rendered.
    expect(
      await waitForCondition(
        () => scene.risingState.hand.length === STARTING_HAND_SIZE + 1,
      ),
    ).toBe(true);
    expect(scene.risingState.phase).toBe('draw');
    expect(findText(scene, RESUME_OVERLAY_TITLE)).toBeNull();

    // The deferred draw is still a session-boundary draw: its settles never
    // seed a checkpoint the next launch would offer to resume.
    expect(await waitForCondition(() => scene.turnController.isEndTurnEnabled)).toBe(true);
    expect(await loadTurnCheckpoint(new SaveLoadStore())).toBeNull();
  });

  it('AC5 — board interactions stay inert while the resume dialog is up', async () => {
    await saveTurnCheckpoint(
      new SaveLoadStore(),
      fixtureState({
        hand: [ROSTER.spirits[0]!.id],
        drawDeck: [ROSTER.spirits[1]!.id],
        phase: 'draw',
      }),
    );

    const scene = await bootScene();
    await waitForOverlayText(scene, RESUME_OVERLAY_TITLE);
    const layout = scene.boardRenderer.getLayout();

    const handBefore = [...scene.risingState.hand];
    const turnBefore = scene.risingState.turn;
    const phaseBefore = scene.risingState.phase;

    // The deck click would draw a card, and End turn would hand the round to
    // the adversary, if the overlay's interactive backdrop did not swallow the
    // pointer press first.
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);
    await dispatchClick(scene, layout.endTurn.center.x, layout.endTurn.center.y);
    await dispatchClick(scene, layout.board.center.x, layout.board.center.y);

    await nextFrames(4);
    expect(scene.risingState.hand).toEqual(handBefore);
    expect(scene.risingState.turn).toBe(turnBefore);
    expect(scene.risingState.phase).toBe(phaseBefore);
  });
});
