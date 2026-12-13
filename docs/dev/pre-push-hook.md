# Dev-push pre-push hook: full-suite gate and cache evidence

`implement.py finish` validates **changed scope** so feature work stays fast; the
**full suite first runs at the dev-push integration gate**, which is this
repository's tracked `.githooks/pre-push` hook (RISE-0MVSS1KVV002TJUL, realising
the framework contract SA-0MVECQUGF0064U81). A push that targets `dev` or
`main` runs the whole suite and is refused unless it is green, and the run
leaves the full-suite cache entry that post-push verification and the audit
skill read read-only.

## Installing the hook

The hook only runs when git is told to use the tracked directory:

```bash
git config core.hooksPath .githooks     # canonical, self-updating per checkout
```

`core.hooksPath` is a repository config value, not a tracked file, so it is set
once per clone (and applies to every linked worktree of that clone). The legacy
alternative is to copy the file into the default hook directory — it works but
goes stale, and each worktree would need its own copy:

```bash
cp .githooks/pre-push .git/hooks/pre-push && chmod +x .git/hooks/pre-push
```

Verify which hook git will run with `git config --get core.hooksPath` (empty ⇒
`.git/hooks`). Note that `.git/hooks` contains a historical copy of this hook;
with `core.hooksPath` set it is never executed.

## Order of gates

`git push` feeds one line per pushed ref on stdin:

```
<local_ref> <local_sha> <remote_ref> <remote_sha>
```

The hook runs its gates in this order and **reads stdin exactly once, at the
very top**, before any exit path (stdin is consumed by the first reader, so a
later `read` would see EOF and silently skip the gate):

1. **stdin capture** — resolves, in one pass, whether a full-suite run is
   needed and whether the push carries Worklog data.
2. **Author identity** — refuses a dev/main push when the resolved `user.name`
   is empty or begins with `-` (see [Author-identity gate](#author-identity-gate);
   no bypass).
3. **Branch policy** — refuses when the *current branch* is `main`, `master`
   or `HEAD` (`BRANCH_POLICY_SKIP=1` bypasses; not recommended).
4. **Context budget** — the startup context surface must stay under
   `docs/dev/context-budget.thresholds.json` (`CONTEXT_BUDGET_SKIP=1`
   bypasses; fail-open when the tooling or thresholds file is absent).
5. **Full-suite gate** — the subject of this document; see below.
6. **Worklog sync** — unchanged: skipped inside a linked worktree (no local
   store) and for a `refs/worklog/data`-only push, otherwise `wl sync`
   (`WORKLOG_SKIP_PRE_PUSH=1` bypasses).

The full-suite gate deliberately sits **before** the worktree and Worklog-sync
early exits. A dev push usually comes from an implement worktree (which exits
the hook before the sync), and `WORKLOG_SKIP_PRE_PUSH=1` is a documented
worktree convenience — neither may skip the suite.

## Which pushes are gated

| Pushed refs | Full suite |
| --- | --- |
| any ref → `refs/heads/dev` | **yes** |
| any ref → `refs/heads/main` | **yes** |
| multi-ref push containing `dev`/`main` | **yes**, once for the push |
| feature branch only (`refs/heads/wl-…`) | no |
| `refs/worklog/data` only | no (the Worklog data branch has no game tree) |
| a ref **deletion** (all-zero local sha) | no (there is no tree to test) |
| empty stdin | no |

A feature-branch push is never tested here: its tree was already validated at
changed scope by `implement.py finish`, and the full suite runs when that work
reaches `dev`.

## Author-identity gate

Before any suite run, a dev/main push is refused when the identity the commit
would record is not attributable. The gate reads the resolved `user.name`:

- empty or unset → refused;
- a value beginning with `-` → refused (the incident's literal `--global`, the
  residue of a mis-parsed `git config --global …`).

The refusal names the key (`user.name`), its current value and the exact
remedy:

```bash
git config --local user.name "<your name>"
```

Non-gated refs (feature branches, `refs/worklog/data`) are unaffected, and the
identity check runs **first**, so a misconfigured identity can never burn a
full-suite run. There is deliberately **no bypass env var**: an unattributable
identity is a configuration defect, and the documented remedy is one command.

## What the gate runs

```sh
python3 "<runner>" --scope full --strict-git-env --project-root "<pushed tree>" --json
```

- **`--scope full`** — only a full run is full-suite evidence; a partial run is
  never accepted as one.
- **`--strict-git-env`** — release-gate mode: the runner refuses to start when
  repository-override environment variables are present, so the verdict cannot
  describe a different repository. A worktree-managed `GIT_DIR` (which git sets
  for a pre-push hook in a linked worktree) is exempt, so the flag is safe here.
- **`--project-root`** — pinned to `git rev-parse --show-toplevel` of the
  pushed tree, so the run (and its cache) describes that checkout rather than
  wherever the runner happens to be installed.
- **No timeout and no concurrency mechanism of our own.** `run_tests.py`
  applies `.pi/test-config.json`'s `timeoutPerCommand` (9000 s in this
  repository) to each command and takes the shared host `test` semaphore, so a
  gate run serialises with other agent test runs instead of saturating the
  host. Do not add a shorter cap to the hook.

### Runner resolution

1. `<pushed tree>/skill/test/scripts/run_tests.py` — a repository that vendors
   the framework skills.
2. `$HOME/.pi/agent/skills/test/scripts/run_tests.py` — the global runner
   installed by the framework's `install_pi.sh`; this repository's layout.

When neither exists the gate **fails closed**: a dev/main push is refused with
an actionable remedy, because silently skipping the gate is exactly the
unverified-push failure this hook exists to prevent. Do **not** copy skill
scripts into this repository — install the framework skills instead.

## Changed-scope selection (`implement.py finish`)

`finish` validates only the changed scope for fast iteration; the **full suite
first runs here at the dev-push integration gate** (SA-0MVECQUGF0064U81). The
changed-scope subset is chosen by the same `run_tests.py` selector, which
consults the `groups` declared in `.pi/test-config.json` first
(RISE-0MVZINRVC002TSWW):

- `browser` — `paths: tests/the-rising/*.browser.test.ts`, command
  `npx tsx core/scripts/vitest-run-with-retry.ts --project browser --timeout-ms 4800000`.
  This repository's browser suite is a
  vitest **project** (`--project browser` in `vite.config.ts`), so a bare
  `vitest run <file>` convention command started the wrong project and died
  with a browser RPC error before any test result (the `unparsed` gate
  failure this item fixes). The command runs through the core retry runner
  (RISE-0MX4QPZJN0053X0S) — see [Browser stage retry](#browser-stage-retry)
  below.
- `suiteCommands` keeps its two stages — the unit suite and the browser
  project — and the browser stage is routed through the same retry runner. The
  `full` group (the dev-push gate) resolves to `suiteCommands` verbatim.

There is deliberately **no `unit` group** (RISE-0MX1XYZYP007FYTU). Group
`commands` are static strings, so a `unit` group could only resolve a changed
unit test to the whole-suite `npm --silent test`; dropping it means a
**changed unit test file selects only that file**
(`node_modules/.bin/vitest run <file>`, `group: null`) through the runner's
convention mapping, instead of re-running the whole unit suite for a one-file
edit.

Mixed changes now **union** rather than swallow: a changed browser test plus a
changed unit test selects the `browser` project command **and** the per-file
unit command, so neither changed file is dropped (parent risk R2). A changed
browser test plus a non-test source keeps the `browser` group and additionally
selects the changed source's unit-test importers through the runner's AST
import-graph expansion (parent criterion C2).

The convention command runs the changed file under every vitest project whose
`include` matches it — `unit`, plus `fast` when the file is not on the heavy
exclude list — while the `browser` project never instantiates because its
`include` is `*.browser.test.ts` only. Risk R1 (a bare `vitest run <file>`
starting the browser project) was proven not to occur with
`run_tests.py --scope changed` (RISE-0MX1XYZYP007FYTU). The regression pin
lives in `tests/the-rising/test-config-changed-scope.test.ts`.

## Browser stage retry

The browser stage runs through `core/scripts/vitest-run-with-retry.ts`, the same
attribution-aware retry-once runner core's own `run-ci-tests.sh` uses
(RISE-0MX4QPZJN0053X0S). Both this repository's browser commands — the
`suiteCommands` browser stage, the `browser` group command and the `smoke` typed
profile — invoke it directly; a bare `npx vitest run --project browser` skips
the retry entirely, which is what made a dropped WebSocket fail an otherwise
green tree.

When several agent sessions run suites on one host, Vitest's browser mode can
close the browser RPC WebSocket mid-run. Vitest 4 reports that as an
**unhandled error** that aborts the run before any per-file result exists:

```
 Test Files   (2)          <- empty passed count, total in parentheses
      Tests  1 passed (237)
     Errors  1 error
```

The runner attributes every error block to a known transient signature
(`[vitest] Browser connection was closed while running tests`) and

- **retries once**, and
- **accepts the run as green** when the retry drops too, because there is no
test failure to mask.

**Stage bound.** The runner replaces the old unbounded `npx vitest run` with a
wall-clock bound, so the value matters: this repository's browser stage measured
**774 s** green under load, and an earlier `--timeout-ms 1200000` bound aborted
it at 1200 s *while it was still working* (load 10.3, after the 98-file unit
suite). The whole `--project browser` suite has since grown (three files,
279 tests) and measures **~1,650 s** green when it has the machine — so the
previous `--timeout-ms 2400000` bound (only ~1.5x that runtime) aborted a
contended-but-progressing run at 2,400 s (`[hang-timeout]`, exit 124) and made
the gate unreachable on a shared host (RISE-0MX0HVOMS0079JFA). The browser
commands therefore pin `--timeout-ms 4800000` (~2.9x the measured green stage)
for the whole `--project browser` suite and `--timeout-ms 1200000` for the
single-file `smoke` profile — both inside the gate's `timeoutPerCommand` budget.
A `[hang-timeout]` abort is never retried (it is reported as a hang), so the
bound must be sized for contention, not for an idle host.

What the gate then reports:

- **Recovered drop (green).** The stage prints
  `[vitest-runner] attempts=2 status=0 outcome=retry-clean|accepted-transient`
  and the suite parser moves the drop's records to `discarded_failures` with the
  stable `retry_discarded_failures` notice. The gate verdict is **green**; the
  records are diagnostics, never `test_failure`.
- **Genuine failure.** Any error block that is not attributable — an
  `AssertionError:`, a real `Error:` — keeps the masking guard closed: no retry,
  `outcome=failed`/`retry-failed`, and the gate reports `test_failure` with the
  real test name.

The recorded incident (`3945fcc58062…`) is committed verbatim under
`tests/infra/fixtures/browser-socket-drop/` and pinned by
`tests/infra/browser-suite-retry-routing.test.ts` (routing + parser/classifier)
and `tests/infra/vitest-retry-runner-shape.test.ts` (recovery shape + masking
guard).

## Fast feedback profile and typed runs

The dev-push gate above is deliberately slow — it is the only release
evidence. For the loop **between** edits there is a `fast` vitest project
(`npm run test:dev`, i.e. `vitest run --project fast`) and the corresponding
`run_tests.py --type fast`, mapped in `.pi/skills_extensions/test/extension.json`.
It runs the unit suite **minus the measured heavy files** — the 250-seed
evidence/sweep tests whose per-file duration is 30 s or more — so a ~8-minute
unit suite becomes a ~25-second loop while every sweep stays in the full
suite and therefore in the dev-push gate.

The exclude list is **measured, not assumed**: the per-file timings, the
threshold, the rationale per file and the re-measurement method live in
[docs/dev/unit-test-timings.md](unit-test-timings.md). The canonical list is
the `fast` project's `exclude` array in `vite.config.ts` — one reviewed place
beside its measurement comment. A **new 250-seed evidence file must be added
there** (parent risk R4): re-measure with the documented method and add any
file at or above 30 s, or the fast profile silently absorbs it.

Only `--scope full --type full` (the command the gate runs) is release
evidence. Non-`full` types — `unit`, `smoke`, `fast` — **never populate the
full-suite cache**, so a cheap run can never be mistaken for a green gate
verdict by `--summary` or the audit skill.

`vite.config.ts` is auto-generated by `core/scripts/game-repo-scaffold.ts`
(`renderViteConfig`, a cross-repo engine script); the template emits only a
bare `unit` project, so the whole `fast` project is **accepted local drift**,
documented in its config comment (parent risk R3). The scaffold classifies a
diverged generated file as `skip-local`, so a re-scaffold leaves the fast
project in place instead of clobbering it — the drift is intentional and
visible, never silent.

## Cache evidence: push → cache → `--summary`/audit

The green gate run populates the per-repo test cache
(`test_cache.py`), keyed by *normalized command + git state* (HEAD plus the
content of every dirty path) with a 2-hour TTL. Consumers:

```bash
python3 ~/.pi/agent/skills/test/scripts/run_tests.py --summary --suite all --json
```

`--summary` reads the cache without executing anything; the audit skill reads
the same entry read-only (its F3 auto-execution path) instead of re-running the
suite or downgrading execution-dependent acceptance criteria to `partial`.

### The worktree cache namespace and the bridge

`test_cache.cache_dir()` resolves `<checkout>/.worklog/cache` (else
`<git-dir>/test-cache`), so a run inside an implement worktree writes into
**that worktree's** cache, while the post-push verification and the audit read
the **main checkout's** `<main>/.worklog/cache`. After a successful gate the
hook therefore **mirrors** cache entries the main checkout lacks:

- the worktree cache is `<worktree>/.worklog/cache` (or `<git-dir>/test-cache`);
- the main checkout is derived from `git rev-parse --git-common-dir`;
- each entry is copied only when the main cache does not already have it —
  an existing entry is **never** overwritten (keys are content-addressed, so an
  identical key is an identical run);
- a main-checkout push (same checkout) mirrors nothing;
- every failure in the mirror is a warning: cache plumbing must never decide a
  push.

This bridge is a stopgap. The durable fix is the framework item
SA-0MVEJIRZ60017H4V (unify the cache namespace across worktrees and the main
checkout); retire the bridge when it lands.

### Evidence limits

- **The main checkout must be at the pushed commit with the same dirty set.**
  The cache key includes the working-tree content hash, so untracked or
  modified files in the main checkout make its fingerprint differ from the
  worktree's and the entry is (correctly) not served. Push-time quiescence of
  the main checkout is the operator's responsibility; `implement.py finish`
  fast-forwards the main checkout's local `dev` to the pushed tip afterwards.
- **The gate tests the checked-out tree.** When the ref being pushed is not the
  checked-out `HEAD` (e.g. `git push origin other-branch:dev`), the hook warns
  loudly: the push is still gated, but the verdict — and the cache evidence it
  mirrors — describe the checked-out tree. Check out the pushed commit to
  produce evidence for that commit.
- **Live-repo guard churn.** `run_tests.py` refuses to report a green suite
  when the guarded checkouts mutate *during* the run. Pre-existing local edits
  are the baseline and are fine; a concurrent session writing to the main
  checkout while the gate runs can fail the gate. Retry once the other session
  is idle.
- **Push timeout.** `implement.py` sizes the `git push` timeout from the same
  `timeoutPerCommand` (9000 s). The suite has two commands, so a slow run can
  outlast the push timeout even though each command is within its own limit. If
  that is observed repeatedly, raise the push-timeout headroom in a follow-up
  rather than weakening the gate.

## Bypasses

| Variable | Scope |
| --- | --- |
| `TEST_SCOPE_SKIP=1` | Skips **only** the full-suite gate. The only way to skip it; not recommended. |
| *(author identity)* | **No bypass.** Fix the identity: `git config --local user.name "<name>"`. |
| `WORKLOG_SKIP_PRE_PUSH=1` | Skips **only** the Worklog sync. Never skips the suite. |
| `BRANCH_POLICY_SKIP=1` | Skips the protected-branch check. Not recommended. |
| `CONTEXT_BUDGET_SKIP=1` | Skips the context-budget gate. Not recommended. |

## Failure output

A red suite fails the push with the reason, the tail of the runner's JSON
output (so the failing tests are visible without re-running), and the remedy:

```
ERROR: Full test suite failed — pushes to dev/main require a green suite.
--- run_tests.py output (tail) ---
…
  Run: python3 "$runner" --scope full  (or implement.py finish) and fix the failures.
  Set TEST_SCOPE_SKIP=1 to bypass (not recommended).
```

Fix the failures in the worktree, then re-run `implement.py finish` (or push
again): a repeated run at the same git state is served from the cache, so
retries are cheap.

## Tests

`tests/the-rising/pre-push-hook.test.ts` executes the real hook inside
throwaway git repositories (plain and linked-worktree) with a fake
`skill/test/scripts/run_tests.py`, asserting observable behaviour:

- `dev`, `main` and multi-ref pushes containing `dev` run `--scope full` (once);
- a failing or erroring runner blocks the push;
- feature-branch, `refs/worklog/data`-only, ref-deletion and empty-stdin pushes
  do not invoke the runner;
- `TEST_SCOPE_SKIP=1` bypasses; `WORKLOG_SKIP_PRE_PUSH=1` does not;
- the worktree path still gates (ordering) and skips only the Worklog sync;
- a missing runner fails closed, and the installed global runner is the
  fallback;
- the author-identity gate refuses a dev push when `user.name` starts with `-`
  or is empty/unset, before the suite runs, and leaves non-gated refs alone;
- `--project-root` is pinned to the pushed tree and no `--timeout` is passed;
- the gate's cache entry is mirrored into the main checkout, and an existing
  main-checkout entry is never overwritten.
