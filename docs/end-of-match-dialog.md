# End-of-match dialog (centred presentation)

Design record for the centred, actionable end-of-match dialog in
*1916: The Rising* (RISE-0MVOHMQZX0070RPQ). The game's end-state feedback
modal previously rendered from its container at the scene origin `(0, 0)`, so
it sat in the top-left quadrant of the viewport with its title off-screen and
no visible action. It now renders through the shared engine overlay
`createGameOverOverlay` (`core/src/ui/GameOverOverlay.ts`), centred on the
1280×720 logical viewport, with `[ Play Again ]` and `[ Menu ]` actions.

## When it appears

The dialog is shown by `TheRisingScene.handleGameOver` only after the final
beat of the gated end-of-round sequence releases (RISE-0MVCRIAP3004RQF8): the
rules state settles immediately (`risingState.gameOver === true`,
`phase === 'game-over'`), but the modal waits until the face-off reveal and VP
flight complete, so the deciding presentation stays readable first. A match
ends when the shared end condition holds: one side occupies the last
(rightmost) slot and the opponent can neither draw nor play (the "the
adversary could neither draw nor play" dead end). The retired death-date
clock (whose end of the match was "The Rising reaches <year>") was removed
with the retired clock mechanic (RISE-0MVRZKAKN002SFWM), so no mechanic words
that clock end anymore.

Replay mode shows the same centred dialog when a saved match ends. Replay never
loads or clears the player's checkpoint, and the dialog does not change that.

## Layout

All geometry comes from the shared overlay component — no game-local layout:

- **Backdrop** — full-viewport rectangle (input-blocking), the game's dark
  tone (`0x0a0d14`, alpha 0.78), centred on `GAME_W/2, GAME_H/2`.
- **Box** — 540×420 rectangle centred horizontally and vertically
  (`boxCenterX = GAME_W/2`, `boxTop = GAME_H/2 − 210`, same tone, alpha 0.9),
  so the box centre equals `GAME_W/2, GAME_H/2`.
- **Title** — **Victory** (green `#88ff88`) or **Defeat** (red `#ff8888`),
  centred above the summary.
- **Summary** — the settled end-state copy (`risingEndStateCopy`, see
  `src/scenes/TheRisingRenderer.ts`) followed by both sides' final victory
  totals ("Player `N` VP — Adversary `M` VP"), auto-scaled to fit the box.
- **Actions** — `[ Play Again ]` and `[ Menu ]` in a row at the bottom of the
  box, interactive overlay buttons (hand cursor, hover styling), fully inside
  the viewport.

Every element (title, detail, VP totals, buttons) lies within the visible
`0–1280 × 0–720` area; the whole dialog is mounted under the scene's HUD
container, so it renders above the board and HUD controls and is dismissed as
one unit.

## Actions

| Action | Behaviour |
|--------|-----------|
| `[ Play Again ]` | Starts a fresh match immediately (`startSession` with a fresh state) — in every mode, including from a replay-mode end-of-match dialog (producer decision, 2026-10-26). |
| `[ Menu ]` | Returns to the game selector (`GameSelectorScene`). |

The finished session's checkpoint is cleared when the dialog is shown, so a new
match is never offered a resume of the game that just ended.

## Behavioural guarantees

- **Presentation-only** — no rules, scoring or game-state changes; the copy and
  totals remain sourced from `risingEndStateCopy` and the settled state.
- **No new SFX or animation variants** — the shared overlay is static, so
  reduced-motion play is unaffected.
- **Public surface** — the scene's `gameOverOverlay` container (the HUD-parented
  root holding every dialog object) stays the observability surface tests and
  other scenes use, and `dismissGameOverOverlay` tears the dialog down as a unit.

## Verification

`tests/the-rising/the-rising-interaction.browser.test.ts` (RISE-0MVOIYA7M005Q5VK)
drives the real gated end-of-round sequence and asserts:

- the backdrop and box centres equal `GAME_W/2, GAME_H/2` and every text
  element's bounds lie inside the viewport;
- the end-state copy and both VP totals are shown;
- at least one action is present, on-screen and hit-testable — a dispatched
  pointer event on `[ Play Again ]` reaches its handler, dismisses the dialog
  and starts a fresh match (`risingState.gameOver === false`);
- the existing game-over visibility and gating specs (modal hidden until the
  final beat, then visible) continue to pass.

## Related work

- RISE-0MVCRIAP3004RQF8 — scene gating: adversary turn hold and delayed
  game-over modal (the gating this dialog preserves).
- RISE-0MVM8CS9S004ADDS — shift and VP presentation surface (`risingEndStateCopy`).
- RISE-0MVOIYA7M005Q5VK / RISE-0MVOIYNGK007FGO8 — acceptance specs and the
  shared-overlay implementation.
