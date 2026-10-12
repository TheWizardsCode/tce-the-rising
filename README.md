# 1916: The Rising

_1916: The Rising_ is a single-game distribution of the
[Tableau Card Engine](https://github.com/TheWizardsCode/Tableau-Card-Engine):
a commemorative solitaire timeline game played across the span of Irish
history. This repository builds a launcher that contains exactly one playable
example game — **1916: The Rising** — alongside the core-owned **Gym** (always
present in the engine's game selector).

You are a *seanchaí* — a keeper of memory. The spirits of Ireland's past will
speak to someone who listens. Meet each spirit, hear a first-person testimony
drawn from a cited source, and lay them on a shared timeline in the correct
chronological order before the Rising clock reaches 1916.

## The game

### Core loop (one turn)

1. **Encounter** — the **Spirit Row** (market) offers a hand of available
   spirits drawn from era-grouped decks.
2. **Meet** — spend **Memory** to meet a spirit; the **Conversation** overlay
   opens.
3. **Converse** — choose one of two or three questions. Each answer yields a
   **testimony** (a first-person period clue) and awards **Insight**.
4. **Place** — play the spirit onto the **Timeline** track. Every empty
   insertion point is drawn as a card-sized slot, so you can see where the
   spirit will land before you commit. A placement is legal only when it
   preserves the relative chronological order of the spirits already placed;
   while a card is being dragged, the slots that can legally accept it are
   highlighted and the rest stay neutral.
5. **Resolve** — a correct placement awards base Insight plus an era-completion
   bonus; an illegal placement is rejected with feedback and the card stays in
   hand.
6. **Clock** — after each completed turn the **Rising clock** advances one
   decade-band.

### Win and loss

- **Win:** place every target spirit on the timeline in non-decreasing
  chronological order and reach the Insight target before the clock reaches
  1916.
- **Loss:** the clock reaches 1916 with the timeline incomplete, or Memory is
  depleted while spirits remain unplaced.

The timeline spans seven chapters, from the Norman landing (1169) to the Road
to the Rising (1913–1916), and the roster deliberately mixes Gaelic,
Old English and Anglo-Irish figures across communities.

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
| `src/` | Game code: content, rules, economy, clock, scene, renderer, animator and turn controller. |
| `src/layouts/rising.layout.json` | The SLL layout document that positions the whole board. |
| `src/data/sources.json` | Machine-readable historical source citations. |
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
