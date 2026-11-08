/**
 * "Reveal AI Cards" debug tool and the game-side Debug Tools list
 * (RISE-0MVCFSM9B0019M8L).
 *
 * The adversary's hand is hidden information: it renders face-down in every
 * build, using the adversary deck's own orange back (`deckBackKey('adversary')`)
 * so a card looks the same in the hand as on the deck. This module exposes the
 * dev-only toggle that flips the hand face-up for debugging, plus the scene's
 * full dev-only Debug Tools list.
 *
 * The toggle is **session-only**: the reveal state lives in this module (the
 * scene resets it at the start of every session) and is never written to
 * `localStorage` or the engine's `SettingsStore` (producer answer Q3 (B)).
 * Because the list is only ever constructed behind `import.meta.env.DEV`
 * (build-time `false` in production), the whole module — including the four
 * re-included engine creators — is tree-shaken from production bundles.
 *
 * @module src/scenes/debug/revealAdversaryTool
 */

import type Phaser from 'phaser';
import {
  createAiDecisionViewerTool,
  createGameEventLogTool,
  createSessionExportTool,
  createStateInspectorTool,
  type DebugToolsEntry,
} from '@ui/debug';
import { getEventLogPalette, setEventLogPalette } from '@ui/SettingsStore';
import { THERISING_EVENT_PALETTES } from '../../TheRisingEventPalette';

/** Whether the adversary hand is currently revealed (session-scoped). */
let adversaryHandRevealed = false;

/**
 * Reset the reveal state to hidden.
 *
 * The scene calls this at the start of every session so a fresh session (or a
 * resumed one) always starts face-down and the debug entry's live description
 * cannot drift from the rendered hand.
 */
export function resetRevealAdversaryHandToolState(): void {
  adversaryHandRevealed = false;
}

/**
 * Create the dev-only "Reveal AI Cards" Debug Tools entry.
 *
 * The description is function-valued so the Settings panel re-resolves it
 * live while open ("AI cards: hidden / revealed"). `activate` flips the
 * session-scoped state and repaints the adversary hand through the scene's
 * renderer immediately — no restart, no scene reload.
 */
export function createRevealAdversaryHandTool(): DebugToolsEntry {
  return {
    label: 'Reveal AI Cards',
    description: () =>
      adversaryHandRevealed ? 'AI cards: revealed' : 'AI cards: hidden',
    activate: (scene: Phaser.Scene) => {
      adversaryHandRevealed = !adversaryHandRevealed;
      // The entry only runs inside TheRisingScene, whose renderer owns the
      // face-down flag. Guard so a missing/partial renderer never throws.
      const rising = scene as Phaser.Scene & {
        boardRenderer?: { setAdversaryFacesHidden: (hidden: boolean) => void };
      };
      rising.boardRenderer?.setAdversaryFacesHidden(!adversaryHandRevealed);
    },
  };
}

/**
 * Resolve the persisted Game Events palette index against the Rising's
 * palette list, falling back to index 0 when nothing (or an out-of-range
 * index) is stored. Read at **activate** time so the choice survives
 * close/reopen and a page reload (parent AC3).
 */
function resolveEventLogPaletteIndex(): number {
  return getEventLogPalette(undefined, THERISING_EVENT_PALETTES.length) ?? 0;
}

/**
 * The Rising's Game Events overlay: the engine tool plus the game's two
 * palettes and a persisted `[ Palette: … ]` preference (RISE-0MW0V2CQ2006JDQV).
 *
 * The tool is rebuilt on every `activate` so the starting palette is re-read
 * from `SettingsStore` — cycling a palette, closing the overlay and reopening
 * it therefore shows the last choice rather than the one captured at startup.
 */
export function createTheRisingGameEventLogTool(): DebugToolsEntry {
  const build = (): DebugToolsEntry =>
    createGameEventLogTool({
      palettes: THERISING_EVENT_PALETTES,
      paletteIndex: resolveEventLogPaletteIndex(),
      onPaletteChange: (index) => {
        setEventLogPalette(index);
      },
    });

  const template = build();
  return {
    label: template.label,
    description: template.description,
    activate: (scene: Phaser.Scene) => build().activate(scene),
  };
}

/**
 * The game's full dev-only Debug Tools list.
 *
 * Supplying a custom `debugTools` list to `initSettingsPanel` replaces the
 * engine defaults, so this must re-include the four engine creators
 * (session-export, state-inspector, event-log, AI-decision-viewer) plus the
 * new reveal toggle — otherwise the dev tools silently lose the defaults.
 */
export function buildTheRisingDebugTools(): DebugToolsEntry[] {
  return [
    createSessionExportTool(),
    createStateInspectorTool(),
    createTheRisingGameEventLogTool(),
    createAiDecisionViewerTool(),
    createRevealAdversaryHandTool(),
  ];
}
