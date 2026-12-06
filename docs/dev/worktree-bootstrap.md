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
