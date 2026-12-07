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
ends on either of the two shared ends: **a side can make no legal action at
all** — no card to place, no card to draw and no card to discard, so its hand
and its deck are both empty — or **a completed whole-timeline
wall**, which no longer ends the match on the action that builds it: the
opponent is granted **exactly one final turn** to break it (RISE-0MX1TBYQ4005NWI3).
A face-off **win or an exact tie** into a wall slot breaks the wall and play
continues; a turn that leaves the wall standing settles the match at its end,
on timeline control when `VITE_RISING_TIMELINE_VICTORY` is on (superseding the
immediate-wall decision Q2=A of RISE-0MW7V58ZP0058NMI). The retired
last-slot trigger (one side on the rightmost slot, the opponent unable to draw
or play) no longer ends a match, and the retired death-date clock (whose end of
the match was "The Rising reaches <year>") was removed with the retired clock
mechanic (RISE-0MVRZKAKN002SFWM), so no mechanic words that clock end either.

Replay mode shows the same centred dialog when a saved match ends. Replay never
loads or clears the player's checkpoint, and the dialog does not change that.

## Why the match was decided (timeline control)

When the build plays the **timeline-victory** ruleset
(`VITE_RISING_TIMELINE_VICTORY`, on by default — see
[Build-time gameplay configuration](../README.md#build-time-gameplay-configuration)),
the summary names the rule that settled the match. If a side holds **at least
one of its own characters in every slot** when the match ends — either the
wall survived the opponent's single final turn or immobility ended it while
the wall stood —
`risingEndStateCopy` names that side ("You hold every slot of the timeline —
the match is yours." / "The adversary holds every slot of the timeline — the
match is theirs.", and, when a final chance was granted and survived, "Your
whole-timeline wall survived the adversary’s final chance — the match is
yours." / "The adversary’s whole-timeline wall survived your final chance —
the match is theirs."), and the title is a decisive **Victory** / **Defeat** even
when the victory-point totals are level — a timeline-control ("wall") win is
not a VP tie. When neither side holds every slot, or both do, the established
victory-point rule decides and the copy names the immobile side and the VP
rule (decision Q1=B).

The wall condition is itself an **end trigger**, but it now grants one final
chance (RISE-0MX1TBYQ4005NWI3, superseding the immediate-wall decision Q2=A of
RISE-0MW7V58ZP0058NMI): a single side completing the whole-timeline wall grants
the opponent **one** turn to break it, and only an unanswered wall settles the
match — before the next full turn, but not on the completing action. A build
with the flag off keeps the
victory-point-only copy, because with the ruleset off the composed outcome is
always `victory-points` and the wall is never an end trigger. Both the title
and the summary read the one composed outcome (`evaluateMatchOutcome`), so the
dialog can never disagree with the `game-end` event or the transcript, which
carry the same `decidedBy` reason.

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
- **The deciding rule is named** — the title and summary read the composed
  match outcome (`evaluateMatchOutcome`); when `decidedBy` is `timeline-control`
  the copy names the side holding every timeline slot, so a timeline-control
  result is never mistaken for a VP race or a tie.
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
- when the composed outcome reports `decidedBy: 'timeline-control'`, the copy
  names the side holding every slot and the title is a decisive `Victory` /
  `Defeat`, never a VP tie (`TheRisingRules.timeline-victory` and
  `TheRisingTimelineVictoryIntegration` — the latter on synthetic boards — pin
  the outcome and copy);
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
- RISE-0MW2AYXJZ005NT97 — documentation and help content for the second win
  condition, including this record's timeline-control copy.
