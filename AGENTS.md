## Global agent guidance

Read the global agent instructions at `~/.pi/agent/AGENTS.md` — they define the core principles, the Worklog (wl) work-item workflow, and the coding disciplines that apply to every project.

## Project-specific guidance

(project-specific rules are added by the project owner here, never by copying the global file)

## Worktrees and the expected-dirty declaration

Worktrees created by the implement skill link `core/node_modules` to the main
checkout, which makes the `core` submodule show as modified (` M core`). The
placement guard would otherwise treat that as a change surface. This repository
declares the framework-materialised path in
`.pi/skills_extensions/implement/extension.json`
(`ignoreDirtyPaths: ["core/node_modules"]`) so it is never reported. The
declaration is limited to framework-materialised noise, never another item's
work — see `docs/dev/worktree-bootstrap.md`.
