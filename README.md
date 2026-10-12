# 1916: The Rising

_1916: The Rising_ is a single-game distribution of the
[Tableau Card Engine](https://github.com/TheWizardsCode/Tableau-Card-Engine):
a commemorative solitaire timeline game played across the span of Irish
history. This repository builds a launcher that contains exactly one playable
example game — **1916: The Rising** — alongside the core-owned **Gym** (always
present in the engine's game selector).

You are a *seanchaí* — a keeper of memory. The spirits of Ireland's past will
speak to someone who listens, but you do not walk the timeline alone. An active
**adversary**, drawn from the same 1169–1916 history, contests you for the fate
of the Rising: meet each spirit, hear a first-person testimony drawn from a
cited source, and answer the adversary's next card before the **Rising clock**
reaches 1916. The side with the most **victory points** when the clock strikes
1916 wins.

## The game

### The adversary

`src/data/adversaries.json` ships **22 adversaries** — one per spirit, grouped
across the same seven era chapters (three per era, four in *Fenians, the Land
War & Home Rule*) — each with a **strength** of 1–3, a documented date range
inside 1169–1916 and a canonical **counter spirit**. Every adversary cites a
resolvable source, and a pure `validateAdversaries` enforces the 1:1 bijection
between adversaries and spirits.

### Core loop (one round)

1. **Encounter** — the **Spirit Row** (market) offers a band of available
   spirits drawn from era-grouped decks.
2. **Meet** — spend **Memory** to meet a spirit; the **Conversation** overlay
   opens.
3. **Converse** — choose one of two or three questions. Each answer yields a
   **testimony** (a first-person period clue) and awards **Insight**.
4. **Place or hold** — after the conversation you may either **place** the
   spirit on the timeline or **hold** it in your hand. Correctly ordered
   placements still score Insight: every empty insertion point is drawn as a
   card-sized slot, so you can see where the spirit will land before you
   commit; while a card is dragged the slots that can legally accept it are
   highlighted. Holding costs no placement Insight and keeps the spirit in
   hand; held spirits accumulate across rounds, so you can answer the
   adversary now or save a spirit for a stronger adversary later. Either way
   the spirit turn itself does not move the clock.
5. **Adversary turn** — once your spirit turn settles, the adversary
   automatically plays its next card to its own timeline, strengthening its
   position and scoring its turn victory points before you respond.
6. **Counter or decline** — answer the active adversary with a held spirit.
   Drag a hand spirit onto the active adversary card to counter; click that
   card to decline. A spirit is a *correct counter* exactly when its date range
   overlaps the adversary's; the adversary's canonical paired spirit is an
   *exact pair*. A correct counter scores the player the adversary's strength
   in victory points; an exact pair adds the pair bonus. A **wrong play** (no
   overlap) discards the spirit to the **Clouded** pile and scores the
   adversary its strength in victory points. Declining spends no spirit.
7. **Clock** — your response closes the round, and the **Rising clock**
   advances one decade-band.

### Victory and defeat

The session ends when the **Rising clock** reaches **1916**. Both sides bank
victory points as they play:

- **Correct counter** — the player scores the adversary's strength (1–3); the
  canonical pair adds the pair bonus.
- **Wrong play** — the spirit is discarded to the Clouded pile and the
  adversary scores its strength.
- **Adversary turn** — the adversary scores its strength as each card is
  played.

The side with the most victory points at 1916 wins; a **tie is a player win**.
Both totals render in the HUD. The pure race evaluation lives in
`evaluateVpOutcome`; it is the sole session-outcome evaluator — the earlier
timeline-completion + Insight-target solitaire outcome helpers have been
removed.

The timeline spans seven chapters, from the Norman landing (1169) to the Road
to the Rising (1913–1916), and the roster deliberately mixes Gaelic,
Old English and Anglo-Irish figures across communities.

### Saving and resuming

The game saves automatically after **every state-changing card action** —
placing a spirit, the adversary's play, your counter or decline, and
undo/redo — to a single local save slot. Saves are fire-and-forget: a storage
failure never interrupts play, so closing the tab never loses your progress.

When you next open the game and an **unfinished** session is stored, a
**Resume Saved Game?** prompt offers two choices:

- **Resume** restores the checkpointed session exactly — turn, phase, clock,
  victory points, hands, decks and timeline.
- **New Game** clears the checkpoint and starts a fresh session.

A finished game (the clock reaching 1916) and choosing New Game both clear the
checkpoint, so a completed session is never offered for resume. Replay mode
neither reads nor writes the player's checkpoint. Persistence reuses the shared
`SaveLoadStore` / `CheckpointManager` over the single `turn-start` run slot.

## Repository model

This repository follows the TCE multi-repo model: a game lives in its own
`tce-<game>` repository with its source at repo-root `src/`, and composes the
engine as a `./core` git submodule. The core never submodules games; the
distribution composes this repository as a **sibling** checkout
(`../tce-the-rising`) via `configs/*.json` presets.

## Prerequisites

- **Node.js 20** and npm.
- **Git**, with the `./core` submodule initialised.
- A browser for the browser test profile (the unit profile runs headless in
  Node).

Clone with the submodule in one step:

```bash
git clone --recurse-submodules git@github.com:TheWizardsCode/tce-the-rising.git
cd tce-the-rising
```

If you cloned without `--recurse-submodules`, initialise it afterwards:

```bash
git submodule update --init --recursive
```

## Install, test and build

```bash
npm install       # install the dependency tree
npm test          # unit suite (vitest run --project unit)
npm run build     # type-check (tsc --noEmit) + production bundle into dist/
```

Run the game locally in watch mode:

```bash
npm run dev       # Vite dev server on http://localhost:3000
```

Serve the production bundle locally:

```bash
npm run build
npm run preview
```

The `./core` submodule is pinned to a specific engine commit; update it with
`git submodule update --remote core` only as part of a deliberate engine bump.

## Project layout

| Path | Purpose |
|------|---------|
| `main.ts` | Launcher entry point (Phaser boot + Game Selector). |
| `index.html` | HTML shell for the web build. |
| `src/` | Game code: content, rules, economy, clock, adversary turn, scene, renderer, animator and turn controller. |
| `src/TheRisingAdversary.ts` | The pure, deterministic adversary turn (play, counter/decline, clock). |
| `src/layouts/rising.layout.json` | The SLL layout document that positions the whole board, including the adversary row and both VP totals. |
| `src/data/sources.json` | Machine-readable historical source citations. |
| `src/data/adversaries.json` | Machine-readable adversary deck (22 cards, 1:1 with the spirits). |
| `src/help-content.json` | In-game help copy. |
| `tests/` | Vitest unit and browser suites. |
| `public/assets/` | Audio and thumbnail assets bundled into the build. |
| `configs/game.json` | The single-game preset (Gym + 1916: The Rising). |
| `core/` | Git submodule pointing at the Tableau Card Engine. |

## Assets and attribution

- **Card art** — spirit cards render over the project's canonical card back
  plus procedurally drawn text labels; the game ships no bespoke card
  illustrations and no third-party artwork.
- **Audio** — the nine SFX under `public/assets/audio/the-rising/` are copies of
  the shared procedurally generated default set.
- **Thumbnail** — `public/assets/games/the-rising/thumbnail.png` is an in-house
  placeholder.
- **Historical sources** — every spirit card cites at least one published
  reference. The canonical citation table is `src/data/sources.json`, mirrored
  for attribution in the core repository's
  [`public/assets/CREDITS.md`](core/public/assets/CREDITS.md).

All content is commemorative and source-backed rather than partisan.

## Licensing

This project is released under the [MIT licence](package.json). All assets are
permissive (MIT/Apache-2.0/CC0 or similar); see
[`core/public/assets/CREDITS.md`](core/public/assets/CREDITS.md) for the full
attribution list.

## Related

- [Tableau Card Engine](https://github.com/TheWizardsCode/Tableau-Card-Engine) —
  the shared engine and toolchain composed here as `./core`.
