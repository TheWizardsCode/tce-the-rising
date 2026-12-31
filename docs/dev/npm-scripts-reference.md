# npm scripts and repository tooling reference

Developer reference for the `package.json` scripts and the repo-local scripts
under `scripts/`. The user-facing quick start is
[Install, test and build](../../README.md#install-test-and-build); this page
is the per-capability contract — the command, the files that own it, and how
it fails.

Entries whose implementation lives in the engine ship under `core/scripts/`;
where `package.json` still names a repo-root `scripts/…` path that this
repository does not carry, that is called out in the row.

## Core lifecycle

| Script | Runs | Contract |
| --- | --- | --- |
| `dev` | `npm run engine:sync && vite --host` | Syncs the engine, then starts the Vite dev server on `http://localhost:3000`. |
| `engine:sync` | `node ./core/scripts/engine-sync.mjs sync` | Advances `./core` to the tip of the branch `.gitmodules` declares (`dev`). Refuses when `./core` has uncommitted changes (`never clobber`), warns and exits `0` when the remote is unreachable, and in an unpinned repo stages the new gitlink without committing. |
| `build` | `tsc --noEmit && vite build` | Type-check plus the production bundle into `dist/`. |
| `preview` | `vite preview --host` | Serves the built bundle locally. |
| `test` | `vitest run --project unit` | The full unit project. |
| `test:unit` | `vitest run --project unit` | Explicit alias of `test` (`unit`, `browser` and `fast` are the Vitest projects in `vite.config.ts`). |
| `test:dev` | `vitest run --project fast` | Fast feedback profile: the unit project minus the heavy evidence/sweep files. |
| `test:smoke` | `bash scripts/run-smoke-tests.sh` | Runs the browser smoke spec only — see [`run-smoke-tests`](#run-smoke-tests). |

## Testing helpers

### `run-smoke-tests`

`scripts/run-smoke-tests.sh` is the thin repo-local wrapper behind
`npm run test:smoke`. It runs the browser smoke spec
(`tests/the-rising/the-rising-smoke.browser.test.ts`) through the engine's
retry runner:

```bash
npx tsx core/scripts/vitest-run-with-retry.ts --project browser \
  --timeout-ms 1200000 tests/the-rising/the-rising-smoke.browser.test.ts
```

The command is kept identical to the `smoke` type in
`.pi/skills_extensions/test/extension.json` so `npm run test:smoke` and
`/skill:test --type smoke` cannot drift apart;
`tests/the-rising/smoke-script-wiring.test.ts` pins the wiring, the
executable bit, `set -euo pipefail`, and that the wrapper never reaches for
the engine-only `--project smoke` project or repo-root helper scripts. It is
deliberately not a copy of the engine's `core/scripts/run-smoke-tests.sh`.

### `core:deps` and `bootstrap-core-deps`

`npm run core:deps` runs `node scripts/bootstrap-core-deps.mjs` — the
`bootstrap-core-deps` repair command for the `core` submodule's
`node_modules` in the game repo's main checkout.

- The corruption it repairs: an `npm install` run inside a *worktree's*
  `core/` replaces the framework-materialised `core/node_modules` link with a
  self-referential `core/node_modules/node_modules` link and leaves the rest
  of the tree empty.
- It builds a per-entry symlink farm in `<repo>/core/node_modules` from an
  existing engine install, so local cache directories (`.vite`,
  `.vite-temp`) stay local to the checkout.
- It is idempotent: a healthy tree is a no-op (exit `0`, nothing touched).
- It refuses to build inside a linked worktree and verifies every declared
  dependency afterwards, failing closed on a missing package.
- Engine-install discovery order: `CORE_DEPS_SOURCE` (authoritative), then
  the `core` `origin` remote when it is a `file://` URL, then the sibling
  checkout `../Tableau-Card-Engine`. When none is usable it never runs an
  install itself — it exits non-zero naming the manual fallback (`npm ci`
  inside the main checkout's `core`).

Pinned by `tests/infra/core-deps-bootstrap.test.ts`.

## Balance and measurement

| Script | Runs | Contract |
| --- | --- | --- |
| `balance:strength` | `tsx scripts/rising-strength-balance.ts` | Designer-facing strength solver report; `--write` persists the re-assignment, `--json` prints machine-readable output. Exit `0` balanced/`--write` persisted, `1` out of balance, `2` target infeasible, `3` usage/input error. Invariants live in `src/TheRisingBalance.ts`. |
| `balance:spread` | `tsx scripts/rising-era-spread.ts` | Era-spread report: per-chapter counts, derived mean, ±1 tolerance and verdict. Exit `0` in tolerance, `1` out of tolerance, `3` usage error. Logic in `src/TheRisingEraSpread.ts`. |
| `prepare:portraits` | `tsx scripts/portraits/prepare-portraits.ts` | Regenerates the deterministic in-house SVG emblems and validates every manifest entry (`src/data/portraits.json`): 140×190 assets, complete provenance, every id resolved. `--check` validates without writing, `--json` is machine-readable; non-zero on any failed check. |
| `balance-cards` | `tsx ../tce-main-street/src/scripts/run-balance-cards.ts` | The shared engine card-balance report (sibling main-street script). |
| `balance:drift-report` | `vite-node ../tce-main-street/src/scripts/balance/drift-report.ts` | The shared engine balance drift report (sibling main-street script). |
| `monte-carlo` | `vite-node ../tce-main-street/src/scripts/monte-carlo.ts …` | Seeded Monte-Carlo match simulation, greedy strategy, 200 seeds, JSON + CSV output into `results/`. |
| `monte-carlo-sweep` | `vite-node ../tce-main-street/src/scripts/monte-carlo.ts --sweep …` | The sweep variant: 100 seeded matches across the configured arms. |
| `save-load-smoke` | `vite-node ../tce-main-street/src/scripts/save-load-smoke.ts` | The shared save/load smoke script (sibling main-street script). |

## Packaging, distribution and build modes

| Script | Runs | Contract |
| --- | --- | --- |
| `build:electron` | `tsc --noEmit && vite build --mode electron` | Electron-mode renderer bundle. |
| `build:electron-main` | `node scripts/build-electron-main.mjs` | Electron main-process bundle. Engine implementation lives at `core/scripts/build-electron-main.mjs`; the repo-root `scripts/` path is not shipped here. |
| `start:electron` | `npm run build:electron && npm run build:electron-main && electron .` | Builds both Electron bundles and launches the app. |
| `package` | `generate:icons`, `build:electron`, `build:electron-main`, then `electron-builder --publish never` | The generic desktop package. |
| `package:win` | Same chain with `electron-builder --win --publish never` | Windows package. |
| `package:linux` | Same chain with `electron-builder --linux --publish never` | Linux package. |
| `package:mac` | Same chain with `electron-builder --mac --publish never` | macOS package. |
| `package:steam` | `check-steamworks`, `check-steam-friends`, `generate:icons`, Electron builds, then `electron-builder --win --publish never` | Steam package; both Steam checks must pass first. |
| `generate:icons` | `tsx scripts/generate-app-icons.ts` | Rasterises the app icons from `public/favicon.svg`. Engine implementation at `core/scripts/generate-app-icons.ts`. |
| `build:steam-friends` | `node scripts/build-steam-friends.mjs` | Steam friends build. Engine implementation at `core/scripts/build-steam-friends.mjs`. |

## Game-artifact, replay and transcripts

| Script | Runs | Contract |
| --- | --- | --- |
| `build:game-artifact` | `tsx scripts/build-game-artifact.mjs` | Builds the game artifact. Engine implementation at `core/scripts/build-game-artifact.mjs`. |
| `build:card-pack` | `tsx scripts/build-card-pack.mjs` | Builds the card pack. Engine implementation at `core/scripts/build-card-pack.mjs`. |
| `verify:runtime-plugin` | `node scripts/verify-runtime-plugin-e2e.mjs` | End-to-end check of the runtime-plugin wiring. Engine implementation at `core/scripts/verify-runtime-plugin-e2e.mjs`. |
| `replay` | `tsx scripts/replay.ts` | Replays a recorded session. Engine implementation at `core/scripts/replay.ts`. |
| `transcripts:export` | `tsx scripts/export-transcripts.ts` | Exports match transcripts. Engine implementation at `core/scripts/export-transcripts.ts`. |
| `tf:generate` | `scripts/tf-generate-synths.sh` | Transcription-factor synth generation. Engine implementation at `core/scripts/tf-generate-synths.sh`. |

## Context, scaffolding and repository setup

| Script | Runs | Contract |
| --- | --- | --- |
| `context:check` | `bash scripts/refresh-context-thresholds.sh --check` | Checks the context-budget thresholds without writing. Engine implementation at `core/scripts/refresh-context-thresholds.sh`. |
| `context:refresh` | `bash scripts/refresh-context-thresholds.sh` | Refreshes the recorded context-budget thresholds. Engine implementation at `core/scripts/refresh-context-thresholds.sh`. |
| `scaffold` | `tsx ./core/scripts/game-repo-scaffold.ts --game the-rising --game-repo-root . --core-root ./core` | The engine's game-repo scaffolder invoked for this repository. |
| `scaffold:game` | `tsx scripts/game-repo-scaffold.ts` | Scaffolds a single game repo. Engine implementation at `core/scripts/game-repo-scaffold.ts`. |
| `scaffold:games` | `tsx scripts/game-repo-scaffold.ts --all --core-root . --repos-dir ..` | Scaffolds every game repo beside the engine. Engine implementation at `core/scripts/game-repo-scaffold.ts`. |
| `publish:repos` | `tsx scripts/publish-repos.ts` | Publishes the sibling game repositories. Engine implementation at `core/scripts/publish-repos.ts`. |
| `setup:distribution` | `tsx scripts/setup-distribution.ts` | Sets up the distribution artefacts. Engine implementation at `core/scripts/setup-distribution.ts`. |

## Notes and failure modes

- Nothing here runs an install on your behalf: the install is `npm install`,
  and `core:deps` (`bootstrap-core-deps`) only repairs a broken engine
  dependency tree from an install that already exists.
- Engine-shipped scripts are invoked through the `./core` submodule; a
  repository without an initialised `./core` (`git submodule update --init
  --recursive`) fails those entries until the submodule is populated.
- The `npm test` / `test:unit` / `test:dev` profiles all exit non-zero on any
  failing test; only `--scope full --type full` through `/skill:test` is
  release evidence (see
  [pre-push-hook.md](pre-push-hook.md#cache-evidence-push-cache-summaryaudit)).
