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
longer aborts on ` M core`.

## What may and may not be declared

- **Allowed:** framework-materialised noise — a path the worktree bootstrap
  itself creates (a `node_modules` link farm, a generated registry file). It
  must actually exist, or the declaration is stale.
- **Never allowed:** another item's in-flight work, a blanket directory, or a
  real source path. The declaration is additive: only the listed paths are
  exempt; undeclared dirt in the same tree is still reported.

The committed declaration is pinned by
`tests/infra/implement_extension_declaration.test.ts`, which fails if a
declared path is no longer materialised (so the list cannot silently rot).
