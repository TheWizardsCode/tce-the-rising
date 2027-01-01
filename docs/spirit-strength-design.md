# Spirit strength values (canonical layout retired)

Part of the core-loop redesign (RISE-0MV75X0CS0059QL1). This document records
in UK English the authored spirit strength values (1–3, mirroring the
adversary scale), which are kept unchanged by the confirmed design. It also
records that the canonical-layout derivation and its placement bonus tiers are
**retired**: the shared 5-slot board has no canonical position model, and
face-offs compare card strength (summed base + the full base strength of
contributing supporters; the retired chronological +1 bonus is gone,
RISE-0MVTU0HG7002DZWM).

## Strength values (1–3)

Each spirit carries an explicit `strength` in the validated range 1–3
(`MIN_SPIRIT_STRENGTH`–`MAX_SPIRIT_STRENGTH` in `src/TheRisingContent.ts`).
Since the strength data refactor (RISE-0MVPZ300R005GL6G) these values are
**authored in `src/data/spirit-strengths.json`** — a flat `id → strength` map
with one entry per roster spirit — and no longer appear inline in the
TypeScript roster. `src/TheRisingContent.ts` imports the file, exposes it as
`SPIRIT_STRENGTHS`, and merges it into each spirit of the shipped `SPIRITS`,
so `Spirit.strength` stays a required field on the public roster shape. The
balance tool rewrites the data file (plus `src/data/adversaries.json`) when a
re-assignment lands, never the TypeScript source.

The values are authored so that face-offs are *non-trivial* — a strong card
can still be beaten by a stronger adversary or a strong rival, and a
well-ordered, well-supported run can reward adjacency next to raw
strength.

Victory points come only from **won face-offs**: a card left alone in its slot
scores nothing, so a strong card pays off when it contests a slot, not merely by
being played. (The side-full end-of-round auto-win, RISE-0MVCG55LR0095AJJ, was
retired with the end-of-board pipeline.)

### Committed strengths — all 68 spirits

This table is the committed assignment: it matches `src/data/spirit-strengths.json`
exactly (guarded by `tests/the-rising/TheRisingBalanceGuard.test.ts`), and its
era labels, card order and strengths are checked against the live `ERAS` /
`SPIRITS` exports by `tests/the-rising/the-rising-docs.test.ts`. Era ids and
card order come from `ERAS` / `ROSTER` in `src/TheRisingContent.ts`; the
player-facing naming of the seven chapters is owned by **RISE-0MVPX73RX000VYE9**
rather than restated here.

| Era chapter | Spirit | Strength |
|---|---|---|
| `norman-lordship` | Diarmait Mac Murchada | 2 |
| `norman-lordship` | Ruaidrí Ua Conchobair | 1 |
| `norman-lordship` | Richard de Clare, Strongbow | 3 |
| `norman-lordship` | Aoife Mac Murrough | 1 |
| `norman-lordship` | John de Courcy | 3 |
| `norman-lordship` | Cathal Crobhdearg Ua Conchobair | 2 |
| `norman-lordship` | Hugh de Lacy, Earl of Ulster | 2 |
| `norman-lordship` | Finghin Mac Carthaigh | 2 |
| `norman-lordship` | Richard de Burgh, 2nd Earl of Ulster | 3 |
| `gaelic-resurgence` | Edward Bruce | 1 |
| `gaelic-resurgence` | Art Mac Murrough Kavanagh | 2 |
| `gaelic-resurgence` | James Butler, 3rd Earl of Ormond | 2 |
| `gaelic-resurgence` | Gearóid Mór FitzGerald | 1 |
| `gaelic-resurgence` | Sorley Boy MacDonnell | 2 |
| `gaelic-resurgence` | Silken Thomas, Lord Offaly | 2 |
| `gaelic-resurgence` | Gráinne Ní Mháille | 3 |
| `gaelic-resurgence` | Shane O'Neill | 2 |
| `gaelic-resurgence` | Fiach McHugh O'Byrne | 2 |
| `gaelic-resurgence` | Hugh Roe O'Donnell | 3 |
| `plantation-cromwell` | Aodh Mór Ó Néill | 3 |
| `plantation-cromwell` | Geoffrey Keating | 1 |
| `plantation-cromwell` | Rudhraighe Ó Domhnaill | 1 |
| `plantation-cromwell` | Eoghan Rua Ó Néill | 3 |
| `plantation-cromwell` | Felim O'Neill of Kinard | 3 |
| `plantation-cromwell` | Máire Rua O'Brien, Lady Inchiquin | 2 |
| `plantation-cromwell` | Dubhaltach Mac Fhirbhisigh | 2 |
| `plantation-cromwell` | Daibhidh Ó Bruadair | 1 |
| `plantation-cromwell` | Richard Talbot, 1st Earl of Tyrconnell | 2 |
| `plantation-cromwell` | Pádraig Sáirséal | 2 |
| `penal-united-irishmen` | Jonathan Swift | 1 |
| `penal-united-irishmen` | Aogán Ó Rathaille | 1 |
| `penal-united-irishmen` | Turlough O'Carolan | 2 |
| `penal-united-irishmen` | Eibhlín Dubh Ní Chonaill | 3 |
| `penal-united-irishmen` | Art Ó Laoghaire | 2 |
| `penal-united-irishmen` | Brian Merriman | 3 |
| `penal-united-irishmen` | Father John Murphy | 2 |
| `penal-united-irishmen` | Lord Edward FitzGerald | 2 |
| `penal-united-irishmen` | Theobald Wolfe Tone | 3 |
| `union-emancipation-famine` | Michael Dwyer | 2 |
| `union-emancipation-famine` | Dónall Ó Conaill | 2 |
| `union-emancipation-famine` | Anne Devlin | 3 |
| `union-emancipation-famine` | Robert Emmet | 2 |
| `union-emancipation-famine` | Asenath Nicholson | 3 |
| `union-emancipation-famine` | William Smith O'Brien | 2 |
| `union-emancipation-famine` | James Fintan Lalor | 1 |
| `union-emancipation-famine` | Margaret Aylward | 3 |
| `union-emancipation-famine` | Thomas Davis | 1 |
| `union-emancipation-famine` | John Mitchel | 2 |
| `fenians-land-war-home-rule` | John O'Mahony | 1 |
| `fenians-land-war-home-rule` | Thomas Francis Meagher | 3 |
| `fenians-land-war-home-rule` | James Stephens | 2 |
| `fenians-land-war-home-rule` | Jeremiah O'Donovan Rossa | 3 |
| `fenians-land-war-home-rule` | John Devoy | 2 |
| `fenians-land-war-home-rule` | Charles Stewart Parnell | 2 |
| `fenians-land-war-home-rule` | Michael Davitt | 2 |
| `fenians-land-war-home-rule` | Fanny Parnell | 1 |
| `fenians-land-war-home-rule` | Anna Parnell | 2 |
| `fenians-land-war-home-rule` | Pat Nally | 3 |
| `fenians-land-war-home-rule` | Maud Gonne | 2 |
| `road-to-the-rising` | Lady Augusta Gregory | 3 |
| `road-to-the-rising` | Tom Clarke | 2 |
| `road-to-the-rising` | Roger Casement | 2 |
| `road-to-the-rising` | W. B. Yeats | 1 |
| `road-to-the-rising` | Constance Markievicz | 2 |
| `road-to-the-rising` | James Connolly | 2 |
| `road-to-the-rising` | Eva Gore-Booth | 2 |
| `road-to-the-rising` | James Larkin | 2 |
| `road-to-the-rising` | Pádraig Mac Piarais | 2 |

### Per-era chapters (both decks)

Every chapter is bell-shaped on **both** sides (`count(2) >= count(1)`,
`count(2) >= count(3)`, `|count(1) - count(3)| <= 1`), and both decks total the
same **140** points (the 68-card target preserving the shipped 136/66 density;
`targetTotalForDeckSize(68)` = 140).

| Era chapter | Spirits | Spirit 1/2/3 | Spirit points |
|---|---|---|---|
| `norman-lordship` | 9 | 2 / 4 / 3 | 19 |
| `gaelic-resurgence` | 10 | 2 / 6 / 2 | 20 |
| `plantation-cromwell` | 10 | 3 / 4 / 3 | 20 |
| `penal-united-irishmen` | 9 | 2 / 4 / 3 | 19 |
| `union-emancipation-famine` | 10 | 2 / 5 / 3 | 21 |
| `fenians-land-war-home-rule` | 11 | 2 / 6 / 3 | 23 |
| `road-to-the-rising` | 9 | 1 / 7 / 1 | 18 |

| Era chapter | Adversaries | Adversary 1/2/3 | Adversary points |
|---|---|---|---|
| `norman-lordship` | 9 | 2 / 4 / 3 | 19 |
| `gaelic-resurgence` | 10 | 2 / 6 / 2 | 20 |
| `plantation-cromwell` | 10 | 2 / 5 / 3 | 21 |
| `penal-united-irishmen` | 9 | 2 / 5 / 2 | 18 |
| `union-emancipation-famine` | 10 | 3 / 4 / 3 | 20 |
| `fenians-land-war-home-rule` | 11 | 2 / 6 / 3 | 23 |
| `road-to-the-rising` | 9 | 1 / 6 / 2 | 19 |

Totals: **spirits 140** (68 cards) and **adversaries 140** (68 cards).

### Per-era Spirit-vs-Adversary parity

A hard constraint keeps every chapter a fair fight: within each era chapter the
Spirit point total and the Adversary point total differ by at most **1** point
(`|spiritPoints(era) - adversaryPoints(era)| <= 1`). It is the `era-parity`
invariant in `src/TheRisingBalance.ts`, with its threshold exported as
`ERA_PARITY_THRESHOLD`. The guard test
`tests/the-rising/TheRisingBalanceGuard.test.ts` pins the committed data and
rejects an edit that pushes one era to a delta of 2; `npm run balance:strength`
reports the invariant and every era's delta.

| Era chapter | Spirit points | Adversary points | Delta (spirit - adversary) |
|---|---|---|---|
| `norman-lordship` | 19 | 19 | 0 |
| `gaelic-resurgence` | 20 | 20 | 0 |
| `plantation-cromwell` | 20 | 21 | -1 |
| `penal-united-irishmen` | 19 | 18 | +1 |
| `union-emancipation-famine` | 21 | 20 | +1 |
| `fenians-land-war-home-rule` | 23 | 23 | 0 |
| `road-to-the-rising` | 18 | 19 | -1 |

### The mechanical re-assignment rule and its ranked priorities

The strengths are not a hand-tuned list. `npm run balance:strength`
(`scripts/rising-strength-balance.ts`, pure solver in `src/TheRisingBalance.ts`)
computes them from the ranked priorities below, and `--write` persists only the
strength numbers in place. The shipped table is the solver’s **fixed point** — a
`--write` run on it is a no-op — which is what the guard test pins.

Ranked priorities, highest first:

1. **Deck equality** — both decks total the target: **140 points per deck**
   for the 68-card roster (`targetTotalForDeckSize`), preserving the shipped
   136 / 66 density (Q4 option b heritage: the combined total moves with the
   deck at ≈2.06 points per card).
2. **Bell curve per era chapter and per side** — the mid strength must be the
   unique mode and the extremes must sit within one card of each other.
3. **Gender tilt** — the women’s mean strength sits above the men’s by more than
   0 and at most 0.5, measured over **all 136 cards** (Q5 option a). As shipped:
   women **2.308** (13 cards), men **2.033** (123 cards), delta **+0.275**.
4. **Per-era Spirit-vs-Adversary parity** — within each era chapter the Spirit
   and Adversary point totals stay within **1** point of each other, so a
   future edit cannot make one chapter one-sided while both deck totals stay
   equal. This is a hard checker gate (`era-parity`); the solver validates its
   result against it but does not yet optimise for it.
5. **Change direction** — increases land on female cards and decreases on male
   ones. 22 of the 29 changes follow that rule; the 7 male cards that gain
   strength do so because their chapter’s only low-strength cards are male and
   the bell curve outranks the direction rule. The solver **minimises** those
   violations rather than eliminating them, and they are recorded here rather
   than glossed over.
6. **Minimal change** — fewest cards re-assigned, then the smallest total
   absolute deviation from the previous authored values.

The pass (RISE-0MVPZ33MJ002CRJC) re-assigned 26 cards. The content rebalance
(RISE-0MW2VG0CN0065SOT) later added Tom Clarke and Matthew Nathan and re-solved
at the 67-card target, which re-assigned a further 2 adversary cards. The Pat
Nally pair (RISE-0MXVURZJ8006UWA7) then added `pat-nally` and
`william-edward-forster` at strength 2 each into `fenians-land-war-home-rule`:
the 68-card target is 140, both chapter sides move to 2 / 6 / 3 and 23 points,
every era-parity delta is unchanged and the solver leaves the assignment as a
fixed point. The same item then retuned two within-chapter swaps — in
`fenians-land-war-home-rule` Pat Nally 2 → 3 and Charles Stewart Parnell 3 → 2,
and in `plantation-cromwell` Felim O'Neill of Kinard 2 → 3 and Richard Talbot,
1st Earl of Tyrconnell 3 → 2 — because growing the deck to 68 cards had moved
the pinned strategic reading outside the accepted VP-spread ceiling (3.15
against the 2.0 ceiling). The swaps leave every invariant untouched (each
chapter keeps its 2 / 6 / 3 or 2 / 4 / 3 shape and points, both decks still
total 140, the parity deltas and the gender tilt are unchanged) and restore the
reading to 0.564 win rate / 1.37 spread on the pinned one-ply instrument
(0.548 / 1.03 on the shipped reply-aware AI, 0.570 / 1.97 on the 1,000-seed
batch, and 0.472 / 1.25 for the `legacy-single` cadence pin). The retune record is
[`balance/pat-nally-deck-growth-retune-decision.md`](./balance/pat-nally-deck-growth-retune-decision.md).
The
original 16 spirits, each with the design rationale for its new value:

| Spirit | Before | After | Why |
|---|---|---|---|
| Ruaidrí Ua Conchobair (`ruaidri-ua-conchobair`) | 3 | 1 | a great figure, but the Norman chapter needed 3s cut to reach its bell curve, and his claim is the least militarily tested of them |
| Edward Bruce (`edward-bruce`) | 3 | 1 | a brother-king whose Irish campaign collapsed |
| Gearóid Mór FitzGerald (`gearaid-mor-fitzgerald`) | 3 | 1 | power delegated as Lord Deputy rather than won in the field |
| Sorley Boy MacDonnell (`sorley-boy-macdonnell`) | 3 | 2 | a survivor and negotiator rather than a conqueror |
| Shane O’Neill (`shane-oneill`) | 3 | 2 | formidable in Ulster but never held the island |
| Fiach McHugh O’Byrne (`fiach-mchugh-obyrne`) | 3 | 2 | a raider of the Pale, not a national commander |
| Dubhaltach Mac Fhirbhisigh (`dubhaltach-mac-fhirbhisigh`) | 1 | 2 | the last of the hereditary historians: a scholar whose work shaped the record |
| Eibhlín Dubh Ní Chonaill (`eibhlin-dubh-ni-conaill`) | 1 | 3 | her lament for Art Ó Laoghaire is one of the great political poems of the century |
| Brian Merriman (`brian-merriman`) | 1 | 3 | The Midnight Court is a foundational text of the language |
| Anne Devlin (`anne-devlin`) | 1 | 3 | currier and courier for the 1803 rising, who held under interrogation |
| Asenath Nicholson (`asenath-nicholson`) | 1 | 3 | a first-hand witness who documented the Famine for the world |
| Margaret Aylward (`margaret-aylward`) | 1 | 3 | built the children’s relief network the state would not |
| John O’Mahony (`john-omahony`) | 2 | 1 | a scholar-founder whose influence was intellectual rather than martial |
| Roger Casement (`roger-casement`) | 3 | 2 | decisive in the cause, not in the field |
| James Connolly (`james-connolly`) | 3 | 2 | commanded the Dublin rising; the chapter’s bell curve needed a demotion |
| Eva Gore-Booth (`eva-gore-booth`) | 1 | 2 | poet and labour organiser alongside her sister |

The other 10 changes are in `src/data/adversaries.json`: the adversary deck
absorbs the same equality and bell-curve work (see the per-era tables above). A
future re-assignment is produced by the tool and committed together with the
guard’s updated expectations, never hand-edited.

The additional re-assignment from the content rebalance (RISE-0MW2VG0CN0065SOT):

| Card | Side | Before | After | Why |
|---|---|---|---|---|
| Charles Blount, Lord Mountjoy (`charles-blount-mountjoy`) | adversary | 3 | 2 | moved into `plantation-cromwell`; the chapter’s adversary pack needed its 3s cut to stay bell-shaped |
| Arthur Wellesley, Duke of Wellington (`duke-of-wellington`) | adversary | 2 | 3 | raised to keep both decks at the 138-point target |

The additional re-assignments from the 68-card retune (RISE-0MXVURZJ8006UWA7):

| Card | Side | Before | After | Why |
|---|---|---|---|---|
| Pat Nally (`pat-nally`) | spirit | 2 | 3 | takes the Fenians chapter's third strength-3 slot so the pinned strategic reading returns inside the VP-spread ceiling |
| Charles Stewart Parnell (`charles-stewart-parnell`) | spirit | 3 | 2 | gives up that strength-3 slot; the within-chapter swap leaves the chapter's 2 / 6 / 3 shape and 23 points unchanged |
| Felim O'Neill of Kinard (`felim-oneill-kinard`) | spirit | 2 | 3 | takes the Plantation chapter's third strength-3 slot |
| Richard Talbot, 1st Earl of Tyrconnell (`richard-talbot-tyrconnell`) | spirit | 3 | 2 | gives up that strength-3 slot; the chapter's 2 / 4 / 3 shape and 20 points are unchanged |

The Lady Augusta Gregory retune (RISE-0MX4ITRMY009I1GH) raised Gregory and
offset the +2 points by demoting both of the chapter’s remaining male 3s one
point each, keeping the chapter at 18 points and both decks at 138. The chapter’s
bell shape moves from `2 / 5 / 2` to `1 / 7 / 1` (still the unique mid mode with
the extremes equal), and there is no single card cut all the way to strength 1:

| Card | Side | Before | After | Why |
|---|---|---|---|---|
| Lady Augusta Gregory (`lady-augusta-gregory`) | spirit | 1 | 3 | a founder of the Abbey and a central figure of the chapter, raised so her badge reflects her standing |
| James Larkin (`james-larkin`) | spirit | 3 | 2 | one of the two male one-point offsets that keep the chapter at 18 points without demoting a single card to strength 1 |
| Patrick Pearse (`patrick-pearse`) | spirit | 3 | 2 | the second male one-point offset; the tool verifies the result is the solver’s fixed point (a re-run reports no changes) |

Cadence evidence for the pass lives in
[`docs/balance/rising-sweep-250-strength-pass/`](./balance/rising-sweep-250-strength-pass/confirmed-clock-cadence.md).

The authored strength values above are the ones the badge displays. The roster
and its seven era chapters may grow between releases (the deck has since
expanded from 22 to 68 spirits); every card still carries an explicit
`strength` in the validated range 1–3. `validateRoster` emits
`invalid-spirit-strength` when a value falls outside the range, and — since
the data refactor — `missing-spirit-strength` when a roster spirit has no
entry in `src/data/spirit-strengths.json` and `unknown-spirit-strength` when
the file holds an entry for an id that is not a roster spirit (both fail
loudly rather than defaulting to a strength). The death year
of every spirit and adversary is its `dateRange.to` and is exposed by the
`deathYear` helper (`src/TheRisingContent.ts`), which feeds
`BoardCard.deathYear` so the ordering rule and the face-off resolution operate
on the authored dates.

## Strength presentation on the card face

The old `Strength N` text line is gone. Every spirit and adversary card face
now shows strength as a **circular badge in the top-left corner** containing
only the numeral, on a background colour that differs for each value and is
shared by both faces. The top-left corner is the one an overlapping stack
neighbour never covers, so a fanned board stack keeps every member's badge
readable. Every face badges **its own** strength — the top card of a stack
too — and no card face paints a stack total or a `×N` count pill
(`RISE-0MW122SOF006HFB7`); a stack's summed strength and depth read from the
card tooltip's stack summary (the face-off summary card that also printed them
was removed by RISE-0MY645K3P000CRV1).

| Strength | Badge background | Numeral | Contrast ratio |
|----------|------------------|---------|----------------|
| 1 (weak) | green `#3f7d4a` | white `#ffffff` | 4.95:1 |
| 2 (medium) | amber `#b07b1e` | near-black `#1a1200` | 5.04:1 |
| 3 (strong) | crimson `#9e2f2f` | white `#ffffff` | 7.24:1 |

Each numeral/background pair exceeds the 4.5:1 WCAG contrast threshold, so the
value stays legible at card size. The badge geometry and the value-to-colour
mapping live in one pure module, `src/scenes/TheRisingCardFace.ts`
(`BADGE_RADIUS`, `BADGE_CENTRE`, `BADGE_COLOURS`, `BADGE_NUMERAL_COLOURS`), and
are shared by the spirit and adversary renderers — a strength value reads the
same on either side of a face-off. The same module defines the 132×163 face
(widened from the original 96×130, and then from the 114×154 ceiling of that
format, so the text is readable at a glance and the card spends the screen's
unused side margins), its 52.66 × 71.47 portrait region (exactly 140:190,
scaled by the face's vertical ratio so it stays clear of the text bands), and
the proportional name/dates bands and fonts (the description moved to the
card tooltip, RISE-0MVN2CN56000P3BO, freeing its band for an enlarged
single-line dates read-out).

## Card tooltip trigger (whole face)

The description lives in the engine's shared DOM tooltip
(`core/src/ui/Tooltip.ts`), and the **whole face** is its trigger
(RISE-0MVRM9RQA00247DK): resting the pointer anywhere on a spirit or adversary
face — the portrait art, the accent band, the name, the dates, the strength
badge or the border — shows that card's tooltip, and touching and holding a
card shows it while the finger is down.

**Hover intent (RISE-0MWNEACUU009KOTH).** The tooltip does not appear the
instant the pointer crosses a face: it waits for the pointer to **rest** on the
same face, so sweeping the pointer across a fan of faces never flashes tooltip
text for cards the player is merely passing over.

| Input | Dwell before the tooltip appears |
|---|---|
| Mouse hover | **1000 ms** (`RISING_CARD_TOOLTIP_HOVER_DELAY_MS`) |
| Touch press-and-hold | **500 ms** (`RISING_CARD_TOOLTIP_TOUCH_DELAY_MS`) |

Both durations are host configuration handed to the engine manager when the
scene builds it (`new TooltipManager(this, this.settingsPanel, { delayMs,
 touchDelayMs })`); they are **not** a user-facing setting, and the manager's
own defaults stay `0 ms`, so every other TCE game is unaffected. The Settings →
**Tooltips** toggle still suppresses the card tooltip entirely — a suppressed
tooltip never appears, however long the pointer rests.

What the dwell does **not** change:

- The **covered-stack-card hover raise stays immediate** — see
  `docs/card-stacking-design.md`. Only the overlay waits.
- Once shown, moving *within* the face keeps the tooltip up with no hide,
  re-show or re-arm: the dwell is not restarted by movement inside a face, and
  every dismissal path (leaving the face, `GAME_OUT`, `BLUR`, tab hidden, a
  pointer-owning overlay, a play/discard, a repaint, a touch release) cancels a
  **pending** show as well as hiding a shown one, so no tooltip pops up after
  the interaction ended.
- Movement inside the face **after** the tooltip is up moves the overlay with
  the pointer: the delay gates *appearance*, not *following*, so the router
  hands the live pointer to the engine's `TooltipManager.reanchor()` and the
  shown overlay tracks it (no second dwell to wait out, no re-render). A
  further `show()` would instead arm a fresh 1 s dwell and leave the overlay
  frozen where it first appeared.
- The overlay appears at the **live** pointer position at the moment the dwell
  completes, not where the pointer entered the face, and it keeps that live
  anchor for as long as the pointer stays on the face.

**Right-click bypasses the dwell (RISE-0MWO84H4V000ESXO).** A right-click on a
player card opens the right-click menu **immediately** rather than waiting out
the hover-intent dwell: the menu reuses this composition (including the stack
summary block) but paints at the cursor straight away, and while it is open it
supersedes that card's tooltip. Closing the menu clears the tooltip bookkeeping
as well, so no stale overlay reappears. The menu's own dismissal keys, viewport
clamp and action set are documented in `docs/card-stacking-design.md` and the
help panel's *Right-click Menu* section.

**Maintainer note — why the trigger is geometric, and what to keep.** The
region is `risingCardFaceRect()` in `src/scenes/TheRisingRenderer.ts`: a
rectangle of `RISING_CARD_W × RISING_CARD_H` in card-local (centre-relative)
coordinates, tested against the scene pointer's world position transformed
into each face's own space (`getWorldTransformMatrix().applyInverse`). It is
derived from the shared metrics above, so a card resize moves the trigger with
the face — never hard-code a pixel rectangle here. The trigger deliberately does
**not** use Phaser's hit test: `InputPlugin.topOnly` gives the pointer to the
single top-most interactive object, so any interactive object created after a
card (the tiled `board-slot-<n>` drop zones, the draw/discard zones, a card-back
overlay) silently shrank the reachable region, and `setInteractive` only
*queues* an object for hit testing, so the first pointer event after a repaint
was dropped. The card containers stay interactive for the hand gestures
(click-to-select, drag-to-board, drag-to-discard) — the tooltip simply tests the
pointer itself and consumes no event, which is what keeps the gesture and
drop-zone ordering untouched.

Within that router the dwell rule lives in one place,
`src/scenes/TheRisingCardTooltipDwell.ts` (`CardTooltipDwell`, unit-tested
against an injected clock): a **new** face starts a dwell and calls
`TooltipManager.show()`; a move within the same face while the dwell is pending
only re-issues `show()` so the engine refreshes the pending anchor (it does not
restart the timer); once the dwell has elapsed the router stops issuing
`show()` altogether, so an already-visible tooltip is never scheduled again.
Because the engine keeps a pending show's timer across `show()` calls, the
router **cancels** the previous face's show (`hide()`) before starting a new
one — without that, moving between faces would never re-arm the dwell. Every
dismissal path goes through `hideCardTooltip()`, which cancels the pending show
with the raise.

Adversary card **backs** carry no tooltip (`attachCardTooltip` is never called
on them): a back hides information by design, so a tooltip would give it away.
The trigger therefore covers spirit and adversary *faces* in the hand and on the
timeline, and stays silent on backs.

## Canonical layout (retired)

The canonical-layout machinery (`buildCanonicalLayout`, `canonicalSlotCount`,
era-of-slot) and the +2/+1/+0 placement bonus tiers of the original design are
**removed**. Under the confirmed shared 5-slot board there is no canonical
position per spirit: **opening an empty slot** is **ordered** on the **shared
timeline** (a card may only be played there where its death year keeps the whole
board — both sides' cards — non-decreasing left → right, with gaps and equal
death years allowed), a contested slot — one holding the **other side's** cards
— is gated by coexistence against **every member of the opposing stack**, not
only its top card, so an impossible contest can no longer be formed
(RISE-0MY67343I006PUSX), and a slot the placing side **already holds** is a
stack target gated by adult-lifetime overlap alone, so a neighbour's death year
never vetoes a stack addition (RISE-0MW6M3LBD001PDSW). At
face-off a card compares its
base strength (plus the supporting-actors bonus; the chronological +1 is
retired, RISE-0MVTU0HG7002DZWM). An era restructure therefore no longer changes any rules
behaviour — the era chapters remain an authored content grouping only.

## Supporting actors at face-offs (RISE-0MVLHZW7B003XEHV)

A face-off's champion calls on its **immediately adjacent** same-side
neighbours, and each helper whose adult lifetime overlaps the champion's own
adult lifetime (the same `birth + 20` → `death` windows as the contemporary
contest rule, RISE-0MVXW2HRT000GO5E) lends its **full base strength** — no cap,
no halving and no `ceil(sum / 2)` rounding (parent RISE-0MWKP0SOS003607R). A
`3 + 1 + 1` side therefore totals **5**, and a neighbouring stack contributes
**once** with its summed base strength. It is the **only face-off modifier**
(the +1 chronological bonus is retired, RISE-0MVTU0HG7002DZWM), applies
symmetrically to both sides (the adversary policy evaluates the same bonus when
it judges a slot), and never scores VP by itself: a winning side scores the
summed base strength of the opposing cards the resolution removed.

Support is **participation, not rescue**: the credited strength is part of the
side's total **and** of the damage that side deals in the symmetric exchange.
The damage can remove a supporting card individually, and a survivor keeps its
reduced strength. On a defeat the build-time **support sweep** ruleset
(`VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, on by default, slice
RISE-0MW3FPKKY004YDPM) also sweeps the losing side's contributing adjacent-slot
supporter stacks whole; the winning side's supporters are only removed by
damage. The symmetric exchange itself is not a flag — every build plays it.

Worked examples (from the seed, pinned by the rules tests): adversary champion
strength 3 with two strength-1 helpers → `3 + 2 = 5`; player champion strength 2
with one strength-3 helper → `2 + 3 = 5`. A champion of 3 with a single
strength-3 helper totals **6**, not the retired `ceil(3 / 2) = 2`.

**How the read-out names a helper.** The events log names a stacked helper
card by card — `+5 (3+1+1)` for a 3/1/1 helper — matching the arena, which
stages every member of that stack, while the contribution still reads the
stack's summed base strength once and a one-member helper still reads exactly
its own figure. The face-off panel's support line was removed with the summary
card (RISE-0MY645K3P000CRV1); the read-out is presentation only: the totals, the
VP basis and the removal rules are unchanged (RISE-0MWJPCUQY001WV1G, documented
RISE-0MWJP9I3F002SR5B).

**Balance impact.** Full-strength support adds every helper's full base strength
to the totals and to the damage dealt, so the pre-cap tuning evidence no longer
describes the shipped game. The current accepted envelope (player win-rate floor
**0.38**, average VP-spread ceiling **1.9**) and its final-tree evidence are
recorded in
[`balance/contested-slot-gate-cadence-decision.md`](balance/contested-slot-gate-cadence-decision.md);
the ruleset replacement is noted in
[`balance/face-off-damage-exchange-decision.md`](balance/face-off-damage-exchange-decision.md).

## Adversary placement: timeline bands and blocking (RISE-0MVEWCLVV006WN8L)

The adversary places by a timeline-aware policy in `src/TheRisingAdversary.ts`,
built on the authored death dates above:

- **Bands** — the fixed Rising timeline (`RISING_START_YEAR` →
  `RISING_FINAL_YEAR`, 1916) is mapped onto the five slots as five equal,
  half-open bands (`timelineBandIndex` / `slotTimelineBand`), so slot index
  already implies a date range. The bands are anchored at the start year because
  the surviving mechanics carry no moving clock.
- **Date fit** — a card is preferred in the slot whose band contains its death
  year; each band of misfit costs `DATE_FIT_WEIGHT`.
- **Order fit** — an insertion that makes an adjacent pair of the adversary's
  own death years decrease costs `ORDER_VIOLATION_PENALTY` per pair, so a
  date-consistent alternative is preferred (the +1 chronological bonus is
  retired, RISE-0MVTU0HG7002DZWM).
- **Blocking** — a winning placement that beats an earlier-dated player card in
  the contested slot earns `BLOCK_FACEOFF_WEIGHT`, which outranks one band of
  date misfit at the documented defaults. There is no board-wide sweep block:
  that objective belonged to the retired clock mechanic.

The score only ranks inside the unchanged win-first decision; every weight is an
exported constant overridable through `AdversaryTurnOptions`.

## Card stacking

Strength is **summed** when same-side cards share a slot: the card-stacking
epic (RISE-0MVOHRK1Z008MEN2) lets a slot hold a **stack** whose base strength
is the sum of its members' strengths, with the support bonus earned **once per
stack** (the +1 chronological bonus is retired, RISE-0MVTU0HG7002DZWM). The 1–3 authored values above remain
the per-card scale that stack sums are built from. The full rule, the worked
arithmetic examples and the balance consequences (summed-VP inflation and the
adversary's stacking appetite) are recorded in
[`docs/card-stacking-design.md`](card-stacking-design.md).

## Damage exchange and the 1–3 scale

The symmetric damage exchange (parent RISE-0MWKP0SOS003607R) reads the authored
1–3 values unchanged: a card's strength is both its contribution to its side's
total and the damage it can absorb before leaving play. Each side deals its
participating strength — its contested champion stack plus its full-strength
support — and the opposing **contested champion stack absorbs first**, weakest
member first, with any remainder spilling to the contributing supporters. A
survivor keeps the reduced strength the damage left it, so the scale reads as a
card's ability to absorb an exchange as well as the VP it concedes.

The authored strengths, the `1:1` player/adversary mirroring and every committed
sweep baseline are unchanged by the exchange itself; re-tuning the 1–3 values
would be a separate, measured balance item like every other retune. The full
rule, the seeded equal-strength tie-break and the worked arithmetic are recorded
in
[`docs/card-stacking-design.md`](card-stacking-design.md#symmetric-damage-exchange),
the replacement decision in
[`docs/balance/face-off-damage-exchange-decision.md`](balance/face-off-damage-exchange-decision.md),
and the sweep-selection procedure in
[`docs/balance/README.md`](balance/README.md).
