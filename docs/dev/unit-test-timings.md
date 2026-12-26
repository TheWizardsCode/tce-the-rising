# Unit-suite per-file timings and the fast-profile exclude list

Measured evidence behind the **fast** test profile (RISE-0MX1XWSN8006SR3A,
parent RISE-0MX1X62320018RM8). The numbers below are measured on this tree, not
assumed: every unit test file was timed with vitest's JSON reporter through
`run_tests.py`, and the exclude list is derived from those timings.

Machine-readable copy of the same data: [`unit-test-timings.json`](./unit-test-timings.json)
(per-file seconds, test counts, suite totals, the exclude list).

## Why this exists

The unit project's `testTimeout: 2_400_000` and its comments describe seeded
sweep suites that take tens of seconds each — one adversary batch was recorded
at ~932 s (RISE-0MW7V58ZP0058NMI). Those sweeps are release evidence and must
keep running at 250 seeds; what has to change is **where and when** they run.
They must not run in the fast feedback profile an agent uses between edits.

Which files are heavy is a measurement, not an intuition: this document records
the measurement, the threshold it justifies, and the exclude list the fast
profile consumes.

## Method (reproducible)

1. Add a temporary `measure` type to
   `.pi/skills_extensions/test/extension.json` (the typed-run mechanism from
   `/skill:test`); the vitest JSON reporter writes machine-readable per-file
   timings:

   ```json
   {
     "types": {
       "unit": ["npm --silent test"],
       "smoke": [
         "npx vitest run --project browser tests/the-rising/the-rising-interaction.browser.test.ts tests/the-rising/the-rising-smoke.browser.test.ts"
       ],
       "measure": [
         "node_modules/.bin/vitest run --project unit --reporter=json --outputFile=/tmp/rise-unit-timings.json"
       ]
     }
   }
   ```

   A present extension must define the minimum types (`unit`, `smoke`) as well,
   otherwise `--type unit` fails loudly while the extension is in place.

2. Run it through the runner (test execution policy — never vitest directly):

   ```bash
   python3 ~/.pi/agent/skills/test/scripts/run_tests.py --type measure --json --no-cache
   ```

3. Rank the report's per-file durations. A file's duration is the JSON
   reporter's `endTime - startTime` (wall clock inside the run, i.e. **under the
   same 4-fork parallelism the suite actually uses**), which is what a suite run
   pays; summing `assertionResults[].duration` would understate a file that
   waits on a worker slot.

4. Measure the candidate fast subset the same way, selecting the remaining files
   by name (vitest filters are inclusive positional substrings — see the
   `--exclude` caveat below).

5. Delete the temporary extension type; the permanent `fast` type and the
   `fast` vitest project belong to RISE-0MX1XYZ2W0095J91.

**Environment for the recorded run:** 16 vCPU / 29 GiB host, load average 3.9
at the full-suite run, `VITEST_MAX_WORKERS=4` (the runner's per-suite worker
cap) and the unit project's own `maxWorkers: 4`, file parallelism on, 2026-11-29.
Absolute durations move with host load (they rise with other sessions'
concurrent suites); the ranking is stable because the heavy files are an order
of magnitude above the rest.

## Results — full unit project

| Metric | Value |
| --- | --- |
| Files | 91 (the two `*.browser.test.ts` files are the `browser` project) |
| Tests | 2072 — all passed |
| Suite wall clock | **501.9 s** (8 min 22 s) |
| Summed per-file duration | 1926.7 s (files run 4 at a time) |

Top of the ranked table (`the-rising/` prefix omitted):

| Per-file seconds | Tests | File |
| ---: | ---: | --- |
| 470.2 | 4 | `TheRisingMechanicCadence.test.ts` |
| 420.8 | 7 | `TheRisingLegacyPlayer.test.ts` |
| 394.4 | 6 | `TheRisingDeepStackTrigger.test.ts` |
| 220.8 | 9 | `TheRisingCadenceBands.test.ts` |
| 189.7 | 2 | `TheRisingInstantFaceOffReentry.test.ts` |
| 94.5 | 17 | `rising-weight-sensitivity-evidence.test.ts` |
| 51.5 | 32 | `rising-cadence-report-cli.test.ts` |
| 36.2 | 16 | `rising-weight-sensitivity.test.ts` |
| 12.7 | 38 | `rising-cadence-evidence.test.ts` |
| 7.7 | 9 | `rising-strength-balance-cli.test.ts` |
| 5.5 | 10 | `rising-key-moments-sweep-evidence.test.ts` |
| 4.0 | 25 | `TheRisingAdversaryTimeline.test.ts` |

The remaining 79 files are all below 3.5 s; 72 of them are below 1 s.

## Threshold — 30 s per file

The measured distribution has an unambiguous gap between **36.2 s** and
**12.7 s**. The documented threshold is therefore:

> A file belongs in the fast-profile exclude list when its measured per-file
> duration is **≥ 30 s** — i.e. when a single file costs more than ~6 % of the
> whole suite's wall clock.

Eight files clear it. They account for **1878.1 s of the 1926.7 s** summed
per-file time (**97.5 %**), while the other 83 files sum to 48.6 s.

## Per-test sweep overrides must not undercut the unit ceiling

A file-local per-test timeout **replaces** the unit project's `testTimeout` for
that spec; it does not supplement it. A lower override therefore reintroduces
the host-contention failure the ceiling exists to prevent: a contended host
aborts a green sweep on a timeout artifact.

> **Rule:** a per-test sweep override must never be below the unit project's
> `testTimeout`. Prefer inheriting the ceiling — delete the override — rather
> than restating a smaller number.

Evidence (RISE-0MXHND0V5004I7CN, parent RISE-0MXHIA20S0055DO7): the legacy
constructive player's whole-batch spec inherits `testTimeout` now; its stale
`BATCH_SWEEP_TIMEOUT = 1_500_000` aborted a contended unit run that needed
**2,214,187 ms** (the same spec measured 1,281.9 s on a quieter host), and
`TheRisingMechanicCadence.test.ts`'s `SWEEP_TIMEOUT = 1_200_000` undercut the
same ceiling despite a comment claiming to match it. Both overrides were
removed so the specs inherit the 2,400,000 ms ceiling.
`tests/the-rising/test-sweep-timeout-ceiling.test.ts` pins the rule: it reads
the config and the specs as text and fails on any per-test timeout below the
ceiling.

## CLI subprocess spawn budget (RISE-0MY3YV32Q003FFE9, parent RISE-0MY3W6C0B00759L2)

> **Rule:** every CLI spec that spawns a transpiling child (`tsx` / a script
> through `node`) routes the spawn through the shared bounded helper
> `tests/the-rising/cliSpawn.ts` (`spawnCli`). A bare `spawnSync` with no
> `timeout` must never be the shape of a CLI spec's invocation: a starved or
> wedged child then burns the unit project's whole **2,400,000 ms**
> `testTimeout` ceiling and fails the spec with the unattributable
> `Error: Test timed out in 2400000ms`.

**Measurements behind the rule.** The balance CLI spec
(`tests/the-rising/rising-strength-balance-cli.test.ts`) runs nominally in
**7.7 s** for its 9 specs — ~**0.86 s per spec**. Under host contention the
same work degrades sharply: one CLI invocation measured **2.6 s** on a host
at load average ~25 (RISE-0MY3YUWFF003YPYZ, verification verdict), and a
triage timeout originally misattributed the degradation to the product. The
helper's per-invocation budget is **`CLI_SPAWN_TIMEOUT_MS = 120_000`** —
~46× the measured contention figure — and stays well below the unit ceiling:
even ten timed-out invocations cost 1,200,000 ms, half the 2,400,000 ms
ceiling, and the **first** one already fails diagnosably (command, arguments,
budget, captured stderr) instead of letting vitest kill the test.

Fast pure-git/shell/python spawns are exempt by measurement, not by habit:
`pre-push-hook`, `engine-sync-dev`, `test-extension-profiles` and
`test-config-changed-scope` spawn local git plumbing, `sh` hooks over
throwaway repos and `python3 -c` selector snippets — no transpiling child, no
tsx startup tax — and stay bounded by their own nature (the audit is recorded
as a comment on RISE-0MY3YV32Q003FFE9).

The contract is pinned by `tests/the-rising/cli-spawn-budget.test.ts`
(RISE-0MY3YV1HT002103U): the helper declares a budget strictly below the unit
ceiling parsed from `vite.config.ts`, `runCli` in the balance CLI spec routes
through the helper, and a deliberately hung child fails within ~2× its
budget with the budget named in the error.

### Committed-batch budget: one batch per test, measured (RISE-0MXIX7D8K002QF65, 2026-12-11)

The two specs that re-drive the committed 250-seed batch exhausted the
2,400,000 ms ceiling in a full-suite gate run. Measured **in isolation** through
the test skill on the `dev` tree at `1c59f440` (a marker comment in the spec
made it the only changed file, so `run_tests.py --type full --scope changed`
selected exactly that file):

| Spec | Wall clock | Tests | Host load at launch |
| --- | ---: | ---: | --- |
| `the-rising/TheRisingLegacyPlayer.test.ts` (two batches) | **1,720.8 s** | 7 passed | ~15–22 (1m/5m/15m) |
| `the-rising/TheRisingCadenceBands.test.ts` (one batch) | **744.5 s** | 9 passed | ~19–20 |

Both are genuinely slow, not hung: every seed reached a terminal end and every
assertion passed. That is ~3.0–3.4 s/seed per 250-seed batch on a contended
host, and the whole unit project still ran green in 1,522 s at load 15–18 — so
the ceiling holds at moderate load and is exhausted only at far higher
contention.

The structural finding is why the legacy spec failed first: its whole-batch
proof paid for **both** batches inside a single test (1,720.8 s = 0.72 of the
ceiling), while the cadence spec paid for one (0.31 of the ceiling). That test
now runs **one test per mechanic** — the per-mechanic cache means the file's
total cost is unchanged, but each test holds ~860 s.

Both committed-batch specs also carry an explicit per-test budget rather than
inheriting the ceiling:

> **Rule:** a committed-batch sweep test that pays for a 250-seed batch declares
> `SWEEP_BUDGET_MS = 3_600_000` — above the unit ceiling (never an undercutting
> override) at **4.2×** the measured single-batch cost and **two thirds** of the
> suite's 5,400 s command cap (`.pi/test-config.json` `timeoutPerCommand`), which
> is the real backstop at extreme contention. A per-test budget above that cap
> would buy nothing.

`test-sweep-timeout-ceiling.test.ts` pins both halves: every per-test override
stays at or above the ceiling, the two committed-batch specs pass
`SWEEP_BUDGET_MS` to their sweep test at or above the measured floor, and the
legacy spec generates one whole-batch test per mechanic rather than bundling
them.

### Measured contention evidence (RISE-0MXHPHO4T00641J8, 2026-12-10)

The 250-seed `progressiveFaceOff` sweep was measured on the current `dev` tree
(`860007dd`) through the test skill, with a temporary project-local `measure`
type (`vitest run --project unit --reporter=json …
TheRisingMechanicCadence.test.ts`). All 250 seeds passed — every match reached a
terminal end, with no illegal transition and no masked stall — so the recorded
`Test timed out in 1200000ms` was a timeout artifact, not a deadlock.

| Figure | Measured | Comparator | Multiple |
| --- | --- | --- | --- |
| 250-seed sweep | **434,738 ms** (1.74 s/seed) | retired `SWEEP_TIMEOUT` 1,200,000 ms | 0.36x (2.8x inside) |
| 250-seed sweep | **434,738 ms** | inherited ceiling 2,400,000 ms | 0.18x (5.5x inside) |
| 250-seed sweep | **434,738 ms** | `rising-sweep-250-ai-before` payload wall-clock, 226,831 ms (907.3 ms/match, pre-retune ruleset) | 1.92x |
| whole file | 495.9 s | 2026-11-29 table above: 470.2 s for **4** tests (two 250-seed sweeps plus two determinism tests) | 2.11x per test |

Host context: 16 vCPU, load average 5.95 / 7.18 / 10.20 at launch, with a
sibling session's full unit suite (its own four workers) running for the first
~4 minutes. The file now holds two tests, so its 495.9 s against the earlier
470.2 s for four tests is ~2.11x per test — the same order as the ~2x load
ratio, i.e. host contention rather than a slower match (normalised per sweep,
the earlier run implies ~206 s for a 250-seed sweep, i.e. ~0.82 s/seed).
Extrapolated to the recorded failure's load of 31.4, the same per-seed cost
lands at ~2,290 s — above the retired 1,200,000 ms budget and inside the
inherited 2,400,000 ms ceiling, which is exactly the observed failure and its
fix. The spec's earlier `~0.4–0.5 s/seed` estimate was stale (the measured
figure is 1.74 s/seed under contention, ~0.82 s/seed inferred from the quieter
2026-11-29 run); the comment beside the sweep now cites the measured figure.

## Exclude list (the `fast` project in `vite.config.ts`)

The canonical copy of this list is the `fast` project's `exclude` array in
`vite.config.ts` — one reviewed place, beside its measurement comment. This
table is the measured evidence behind it.

Paths are relative to `tests/`; the JSON twin records them under `the-rising/`.

| File | Measured | Why it is heavy |
| --- | ---: | --- |
| `the-rising/TheRisingMechanicCadence.test.ts` | 470.2 s | 250-seed whole-match sweep per surviving mechanic (`progressiveFaceOff` and the retired instant face-off mechanic, measurement-only) — the ~932 s adversary batch from RISE-0MW7V58ZP0058NMI now measures ~470 s for 4 tests |
| `the-rising/TheRisingLegacyPlayer.test.ts` | 420.8 s | 250-seed legacy-constructive baseline, two whole-match batches plus named-seed replays |
| `the-rising/TheRisingDeepStackTrigger.test.ts` | 394.4 s | 250-seed strategic deep-stack trigger evidence |
| `the-rising/TheRisingCadenceBands.test.ts` | 220.8 s | re-drives `rising-sweep-0` … `rising-sweep-249` to assert the pinned cadence bands |
| `the-rising/TheRisingInstantFaceOffReentry.test.ts` | 189.7 s | 250-seed winner-re-entry proof, measurement-only coverage of the retired instant face-off mechanic |
| `the-rising/rising-weight-sensitivity-evidence.test.ts` | 94.5 s | re-runs every weight-sensitivity cell's named sub-batch (grid × sub-batch) to prove the committed 250-seed reports reproduce |
| `the-rising/rising-cadence-report-cli.test.ts` | 51.5 s | sweep-driven report/CLI contract: several in-process sweeps of a handful of seeds (not 250-seed, but sweep-bound) |
| `the-rising/rising-weight-sensitivity.test.ts` | 36.2 s | sweep-driven sensitivity grid of 2-seed runs (not 250-seed, but a whole grid) |

Five of the eight are 250-seed evidence files; the last three are sweep-driven
report/sensitivity contracts that cost the same order of magnitude. They stay
in the **full** profile — the dev-push gate is unchanged — and are dropped only
from the fast feedback profile.

## Results — fast subset (measured)

| Metric | Full unit project | Fast subset | Saving |
| --- | ---: | ---: | --- |
| Files | 91 | 83 | |
| Tests | 2072 | 1979 (all passed) | |
| Wall clock | 501.9 s | **23.2 s** | **~21.6× faster** |

The fast-subset run was taken on the same day at a **higher** load average
(8.2, other sessions' suites running) and still finished in 23.2 s, so the
saving is not an artefact of a quiet host. Its slowest files are
`rising-cadence-evidence.test.ts` (13.7 s), `rising-strength-balance-cli.test.ts`
(8.4 s) and `rising-key-moments-sweep-evidence.test.ts` (6.2 s); everything else
is below 4.5 s.

## Entry points and release evidence

- `npm run test:dev` — the package script, `vitest run --project fast`.
- `run_tests.py --type fast` — the typed-run route (`/skill:test`); the
  `fast` type in `.pi/skills_extensions/test/extension.json` maps to the same
  command.

Neither is release evidence. Only `--scope full --type full` — the command
list the dev-push gate runs from `.pi/test-config.json`'s `suiteCommands` —
is release evidence, and only that run populates the full-suite cache.
Non-`full` types (`unit`, `smoke`, `fast`) **never populate the full-suite
cache**, so `--summary` and the audit skill cannot mistake a fast run for a
green gate verdict.

## Scaffold relationship (accepted drift)

`vite.config.ts` is auto-generated by `core/scripts/game-repo-scaffold.ts`
(`renderViteConfig`, a cross-repo engine script). The template emits only a
bare `unit` project, so the `fast` project is **accepted local drift** — like
the `unit` project's raised `testTimeout` and the whole `browser` project. The
scaffold classifies a diverged generated file as `skip-local`, so a
re-scaffold leaves the local `fast` project in place rather than clobbering
it. The drift is deliberate and documented in the config comment and in
[docs/dev/pre-push-hook.md](pre-push-hook.md); if the template ever gains a
`fast` project, mirror it there instead of keeping a silent fork (parent risk
R3).

## Caveats and re-measurement

- **Concurrent, not isolated, timings.** A per-file duration is the wall time
  the file took while sharing the pool with up to three other files. A file
  measured alone is faster; the numbers here are what a suite run pays, which is
  what the fast profile is optimising. Do not compare them with a single-file
  run's duration.
- **Noise.** Host load moves absolute numbers (the same full suite measured
  501.9 s at load 3.9 and 641.8 s at load 10.8). The ≥ 30 s threshold sits in a
  23 s-wide gap, so normal load variation cannot silently reclassify a file.
  Re-measure before moving the threshold.
- **CLI `--exclude` does not work in projects mode.** Verified on vitest 4.1.11:
  `--exclude <glob>` is ignored when the config declares `test.projects`
  (a probe running one selected file with `--exclude` of that same file still
  executed it). The fast profile must therefore express the list as the `fast`
  project's **config-level `exclude`** — which is also the parent item's
  preferred shape, because the list then lives in reviewed config beside this
  measurement.
- **Re-measure when heavy tests land.** A new 250-seed sweep added to the unit
  project will not be in this list. Re-run the method above and add any file
  that measures ≥ 30 s; keep the list in one reviewed place (the `fast`
  project's `exclude` in `vite.config.ts`) with a pointer to this document.
- **`rising-*` evidence files that are cheap stay in.** `rising-cadence-evidence.test.ts`
  (12.7 s) and `rising-key-moments-sweep-evidence.test.ts` (5.5 s) are evidence
  files but far cheaper than the excluded eight, so the fast profile keeps them:
  the threshold, not the filename, decides.

## Browser-suite pointer drags

The browser project's `testTimeout` is **240 s** (`vite.config.ts`). Its
`hookTimeout` is **300 s** — above the test budget, with contention headroom
(RISE-0MY3ZVNVW0073CWU raised both; RISE-0MY3O155B0092G6O, parent
RISE-0MY3LB4K9005BH84, introduced the explicit hook budget).

The rules (RISE-0MY3ZVNVW0073CWU):

- **Every bounded wait — including the scene-boot bound plus its guard margin
  — sits below the project `testTimeout`.** The AC8 disposal-flight spec
  declares a 90 000 ms boot bound and `tests/helpers/sceneBootGuard.ts` adds a
  5 000 ms margin (95 000 ms); under the old 60 000 ms scaffold budget a
  contended host (load average 77–86) killed the test with an opaque `Error:
  Test timed out in 60000ms` before the bound could settle and report its
  retryable `did not become active within` diagnostic. The ordering is pinned
  by `tests/the-rising/test-browser-wait-budget.test.ts`.
- **Browser hooks declare `hookTimeout` ≥ the browser `testTimeout`; the 30 s
  browser-mode default is not a budget.** Without an explicit `hookTimeout`,
  the project's teardown hooks (`afterEach` → `destroyPhaserGame` +
  `await clearTurnCheckpoint`) inherit Vitest's browser-mode default of
  30 000 ms — half the test budget of the day — and host contention failed
  them with `Error: Hook timed out in 30000ms` in the pre-push full suite
  (load average 26–60), manufacturing critical test-failure work items out of
  a ten-second teardown overrun. The shape is pinned by
  `tests/the-rising/test-browser-hook-budget.test.ts`. A hook still
  overrunning 300 s is a real teardown hang, not contention.

A browser
spec that simulates a pointer drag cannot pace itself by wall clock: a drag's
observable progress is driven by the Phaser **frame loop** — `dragstart` only
fires once a move passes the drag manager's 5 px threshold
(`HandView.DRAG_THRESHOLD`), a refused drop's reason is reported from the
snap-back tween's completion (`DEFAULT_SNAP_BACK_DURATION`, 200 ms of *tween*
time) and a hand reorder settles over `REORDER_ANIMATION_MS` (240 ms). On a
CPU-starved host a fixed `setTimeout` per beat races the loop, so the same spec
passes on an idle machine and fails (or hangs) on a loaded one
(RISE-0MX7G1GXA002U2BI, RISE-0MXHG3T32005V1FY, RISE-0MX7O0XGD004UTIA).

Every simulated drag therefore goes through the one shared
completion-driven helper `tests/the-rising/dragGestures.ts`
(`dragGesture` / `startDragGesture` / `moveDragPointer` / `releaseDragGesture`):

- **No fixed-sleep beat.** The helper waits for the gesture's own observable
  progress — `TheRisingTurnController.isCardDragInFlight` (set for every
  payload kind: hand card and board stack) before the release, then the drag's
  end and the pressed hand card's tweens after it. `setTimeout` survives only
  as the poll interval inside a bounded wait.
- **Loud failure on a no-start.** A gesture that never reaches in-flight state
  throws, so a coalesced press + move can never leave a spec asserting on a
  board that never saw a drag.
- **One budget per gesture.** `DRAG_SETTLE_LIMIT_MS = 30_000` is the ceiling
  for the **whole** gesture, not per beat: a start, a drag end and a tween
  settle that never arrive fail once, 30 s < the configured `testTimeout`
  (240 s). Paying a
  fresh ceiling per beat (3 × 30 s) would outgrow the timeout and turn a stuck
  wait into a vitest kill rather than the helper's assertion.

The adoption and budget contracts are pinned by unit specs
(`tests/the-rising/drag-gestures-adoption.test.ts`,
`tests/the-rising/drag-gestures-budget.test.ts`), and the failure path by the
browser spec `tests/the-rising/the-rising-drag-gestures.browser.test.ts`.
