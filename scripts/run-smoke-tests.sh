#!/usr/bin/env bash
# 1916: The Rising — smoke test runner (`npm run test:smoke`).
#
# Runs the browser smoke spec under the `browser` vitest project through the
# core retry runner, so a dropped browser WebSocket is retried once instead of
# failing the run.
#
# This is deliberately a thin *repo-local* wrapper, not a copy of the engine's
# run-smoke-tests.sh: the engine script drives `--project smoke` plus the
# repo-local `scripts/check-browser-test-env.ts` and
# `scripts/vitest-run-with-retry.ts`, none of which this repository has —
# `vite.config.ts` declares only the `unit`, `browser` and `fast` projects, and
# both helpers live under `core/scripts/`.
#
# The command below MUST stay identical to the `smoke` type in
# `.pi/skills_extensions/test/extension.json`, so `npm run test:smoke` and
# `/skill:test --type smoke` run the same thing;
# tests/the-rising/smoke-script-wiring.test.ts pins the two together
# (RISE-0MX1XGL5H007UG73).
#
# Usage:
#   npm run test:smoke
#   bash scripts/run-smoke-tests.sh
set -euo pipefail

cd "$(dirname "$0")/.."

npx tsx core/scripts/vitest-run-with-retry.ts --project browser --timeout-ms 1200000 tests/the-rising/the-rising-smoke.browser.test.ts
