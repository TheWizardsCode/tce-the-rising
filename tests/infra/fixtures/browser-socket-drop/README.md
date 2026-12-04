# Browser socket drop — recorded stage output (verbatim)

These three files are byte-for-byte copies of a real failing full-suite browser
stage, kept unedited as evidence for work item **RISE-0MX4QPZJN0053X0S**
("Full-suite browser project drops its browser socket on concurrent dev-push
gates").

| Field | Value |
| --- | --- |
| Source cache entry | `.worklog/cache/3945fcc58062dc3202d9b2b5ec423fc2/` |
| Source work tree | `wl-RISE-0MX4JCQJO0000ZM6-pin-face-off-badge-and-hit-attribution-r` |
| Would-be-commit tree | `082912b6f9ad59e0bed90f2cbcc810be5f1fd564` |
| Command | `npx vitest run --project browser tests/the-rising/the-rising-interaction.browser.test.ts tests/the-rising/the-rising-smoke.browser.test.ts` |
| Stage outcome | exit 1, 9.91 s, `Test Files   (2)` / `Tests  1 passed (237)` / `Errors  1 error` |

`stdout.txt` and `stderr.txt` are the recorded streams; `metadata.json` is the
cache entry's own metadata, carried so the provenance (command, fingerprint,
git state) travels with the fixture. Nothing here is synthesised — see
`tests/infra/browser-suite-retry-routing.test.ts` and
`tests/infra/vitest-retry-runner-shape.test.ts`, which feed these bytes to the
shipped retry runner, the suite parser and the gate classifier.

The drop is a **transport** close, not a port collision: Vitest had already
incremented the browser API port (`63315 → 63316 → 63317`) before the socket
closed 9.9 s into the run. Do not "fix" these files to look tidier — they are
the regression's ground truth.
