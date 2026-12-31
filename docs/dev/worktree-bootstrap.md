# Worktree bootstrap and the expected-dirty declaration

`implement.py start` materialises a few framework paths inside a linked
worktree so it can build and test without a full second install. In this
repository the `core` directory is a submodule (`Tableau-Card-Engine`) and the
bootstrap links each worktree's `core/node_modules` to the main checkout's
copy. The inner submodule git does not ignore that path, so the *outer* repo
reports the submodule as modified (` M core`) in **every** worktree.

The placement guard classifies a dirty submodule by what changed *inside* it,
then matches the inner paths against the project's own expected-dirty
declaration. This repository therefore declares:

```json
{ "ignoreDirtyPaths": ["core/node_modules"] }
```

in `.pi/skills_extensions/implement/extension.json`. With that declaration the
`core/node_modules` link farm is never a change surface, so driving an epic no
longer aborts on ` M core`; for the placement guard's pre-existing-dirt clause
— that ` M core` is expected quiet noise and is not a change surface for a
driven child — see [worktree-isolation.md](../dev/worktree-isolation.md).

## What may and may not be declared

- **Allowed:** framework-materialised noise — a path the worktree bootstrap
  itself creates (a `node_modules` link farm, a generated registry file). It
  must actually exist once the bootstrap has run, or the declaration is stale.
- **Never allowed:** another item's in-flight work, a blanket directory, or a
  real source path. The declaration is additive: only the listed paths are
  exempt; undeclared dirt in the same tree is still reported.

### Bootstrap-dependent vs unconditional declared paths

The declared paths split into two classes, and the rot-check spec
(`tests/infra/implement_extension_declaration.test.ts`) treats them
differently depending on whether the checkout has been bootstrapped:

- **Bootstrap-dependent** — a path only created by the worktree bootstrap
  (here only `core/node_modules`). Its absence in an *unbootstrapped* checkout
  (a fresh `git worktree add`, a clean clone, an audit F3 worktree) is
  expected, not a stale declaration, so the spec does not fail on it and says
  so explicitly. Once the checkout *is* bootstrapped, the path must exist and
  absence fails.
- **Unconditional** — any declared path that is not bootstrap-dependent. Its
  absence is a stale declaration in every premise and always fails.

The spec keys the split on the documented bootstrap proxy (`core/node_modules`)
and pins the teeth with an injection case that adds a temporary
non-bootstrap-dependent entry resolving to a non-existent path — so the check
cannot become vacuous even when the unbootstrapped shortcut fires. Keep
`BOOTSTRAP_DEPENDENT_PATHS` in the spec in sync with this list.

The committed declaration is pinned by
`tests/infra/implement_extension_declaration.test.ts`, which fails if a
declared path is no longer materialised (so the list cannot silently rot).

## `core/node_modules` corruption and repair (`npm run core:deps`)

The bootstrap links `<worktree>/core/node_modules` to the **main checkout's**
`core/node_modules`. If that main-checkout tree is broken, every worktree
inherits the breakage, and anything run with `cwd=core` fails to resolve core's
own install (`vitest binary not found under .../core/node_modules`).

### Corruption mode: `npm install` in a worktree's `core`

**Never run `npm install` / `npm ci` inside a worktree's `core` directory.**
The corruption it produces is a `core/node_modules` that holds only `.vite/`,
`.vite-temp/` and a self-referential
`node_modules -> <repo>/core/node_modules` symlink. The worktree bootstrap then
propagates that broken tree to every worktree through the nested symlink.

### The repair command

From the **main checkout**:

```bash
npm run core:deps
# equivalent to: node scripts/bootstrap-core-deps.mjs
```

The command (`scripts/bootstrap-core-deps.mjs`):

- **detects** the broken shapes (self-referential `core/node_modules` symlink,
the inner `node_modules/node_modules` self-link, an absent or incomplete
tree) and **rebuilds** a per-entry link farm inside `<repo>/core/node_modules`;
- **verifies** every dependency declared in `core/package.json` (dependencies,
devDependencies and optionalDependencies) resolves afterwards and **fails
closed** if any is missing;
- is **idempotent**: a healthy tree is a no-op (exit 0, nothing touched);
- **refuses to build inside a linked worktree**: the target is classified via
`git rev-parse --git-common-dir`, and a worktree target exits non-zero with an
actionable message naming the main-checkout command
(`cd <main-checkout> && npm run core:deps`) without creating a `node_modules`
there.

The repair requires no network in the happy path and never runs an install
itself. If no usable engine install is discoverable it exits non-zero with an
actionable message naming the manual fallback: run `npm ci` in the main
checkout's `core` directory (never in a worktree).

### Engine-install discovery order

1. **`CORE_DEPS_SOURCE`** environment variable (an engine checkout containing
`node_modules`, or a `node_modules` directory directly). Explicit and
authoritative: an incomplete explicit source fails closed instead of silently
borrowing a different install.
2. **`core`'s `origin` remote** when it is a `file://` URL (this machine:
`file:///home/rgardler/projects/Tableau-Card-Engine`).
3. **Sibling checkout** `<repo>/../Tableau-Card-Engine`.

A candidate is accepted only when every declared dependency resolves in its
`node_modules`.

### Why the farm is per-entry (cache locality)

The tree is materialised as individual entry symlinks (`.bin` linked as a
whole directory, `@scope` directories created locally with per-package
symlinks) rather than one whole-directory symlink to the engine's
`node_modules`. That keeps the volatile cache directories (`core/node_modules/.vite`,
`.vite-temp`) **local to this checkout**, so concurrent core runs in different
worktrees never share a cache directory; cache directories are preserved
across a repair. Because the entries are symlinks to the engine install, no
second 800 MB dependency copy is needed (matching this checkout's existing
root `node_modules` convention). A future `core` pin that adds a dependency is
surfaced immediately by the fail-closed verification instead of at test time.

The behaviour is pinned by `tests/infra/core-deps-bootstrap.test.ts` with
temp-directory fixtures (broken self-link detection and repair, healthy no-op,
worktree refusal, missing-dependency fail-closed, and all three discovery
sources) — no real engine install or network is required.

## Manual verification

Confirm the expected-dirty declaration works end-to-end:

1. Create a worktree (or use an existing one) and run
   `git status --porcelain` — the submodule will show as modified
   (` M core`) because `core/node_modules` is a linked path inside it.
2. Run the placement guard (e.g. `implement.py start` or a fresh drive);
   the guard should report **no violation** — the `core/node_modules`
   prefix in `ignoreDirtyPaths` exempts it.
3. Run `npm test -- tests/infra/implement_extension_declaration.test.ts`
   — the rot-check test must pass, confirming the declared path is still
   materialised by the bootstrap. On an unbootstrapped checkout the same spec
   must also pass: it reports the *unbootstrapped checkout* premise and only
   the injection case asserts the stale-entry teeth.
