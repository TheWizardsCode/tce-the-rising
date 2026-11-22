# Balance evidence

Measurement reports for **1916: The Rising**. The seven era chapters these
reports are grouped by are documented in
[`../era-chapters.md`](../era-chapters.md). Every document here is
*evidence*: it records seeded, reproducible figures from the headless match
harness (`tests/the-rising/risingMatchHarness.ts`) via
`scripts/rising-cadence-report.ts`. No document here changes a rule — a retune
decision is a separate, linked work item.

Reproduce a sweep on the current tree. The report always measures the
**build-resolved** mechanic and names it in its metadata — the per-run
`--mechanic` flag was removed with the retired clock mechanic, so passing it is
a usage error:

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --json
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --write docs/balance/rising-sweep-250-instantFaceOff
```

> `--script` is required: without it `vite-node` consumes the script path and
> puts its own binary at `argv[1]`, so the report's "run only when executed"
> guard never fires and the command exits **silently with no output**. `tsx`
> (used by the 1,000-seed command below) needs no flag, but it cannot read
> `import.meta.env`, so a flag-on sweep must go through `vite-node`.

Add `--compare` to sweep every shipped mechanic on the same batch and record the
like-for-like per-mechanic comparison table in one report.

### Reference opponent and the deep-stack threshold

The report names and measures the **reference opponent** the sweep played
(RISE-0MW3N3K65002K7EB):

- `--player-policy <strategic|legacy-single|stack-max>` — default `strategic`,
the harness's per-turn scoring opponent. `legacy-single` is the constructive
pre-seam player and is what every historical sweep below was measured with;
`stack-max` is the declared largest-legal-stack bracket, used only to bound an
effect, never as a headline. Both values are echoed in the report metadata and
markdown.
- `--deep-stack-threshold <n>` — default the shipped `DEEP_STACK_THRESHOLD`
(`2`). It forwards the adversary's deep-stack contest lever, so a threshold
above the batch's `maxStackDepth` measures the trigger **disarmed** on the same
seeds.
- `--trigger-companion` — measures the **same** batch a second time with the
  trigger **disarmed** and records both readings in one payload: the armed
  reading is the headline, and the disarm threshold is derived as the deepest
  *reachable* player stack + 1 (the 67-spirit roster + 1 = `68`), so the trigger
  provably cannot fire there. The payload's `player.trigger` block carries both
  thresholds with their stacking and hit counts, so the measured difference is
  attributable to the trigger rather than to the changed opponent.

Every report states the player's **stacking rate** (share of multi-card plays),
the **mean stack depth it leaves behind** and the trigger's hit counts —
`contestStacks` (adversary multi-card plays into a player-held slot) and
`deepContestPlacements` (those against a player stack at least the threshold
deep) — per mechanic. The figures are folded from the harness's per-match
records, so the report aggregates the measurement rather than re-deriving it.

Reproduce a historical (constructive-opponent) sweep explicitly:

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy legacy-single --json
```

### Strategic-opponent baseline — armed vs disarmed trigger (RISE-0MW3N3LMI0081XZ7)

The reference opponent is the seeded **strategic** player, and it *does* stack:
multi-card plays are 6.8% of its `progressiveFaceOff` plays and 13.8% of its
`instantFaceOff` plays, leaving stacks up to 8 / 6 deep. The figures are
re-measured under the immobility end and the whole-timeline wall end
(RISE-0MW7V58ZP0058NMI; the wall has been an end trigger since 2026-11-12,
Q2=A) with the shipped face-off loser attenuation on
(RISE-0MW7VGD1X0024R2X). That makes the
deep-stack contest trigger measurable for the first time — the constructive
player never stacked, so the trigger had nothing to fire on
(RISE-0MW3GUJUA000XKGB).

Both baselines are committed as generated evidence (never hand-edited), each
recording an **armed** reading at the shipped threshold
(`DEEP_STACK_THRESHOLD` = 2) and a **disarmed** reading at **68** (above every
reachable player stack) on the **same** 250 seeds, in one payload:

- [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)
  — `progressiveFaceOff`.
- [`rising-sweep-250-strategic-player-instantFaceOff/`](./rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.md)
  — `instantFaceOff`.

| Metric (250 seeds, strategic player) | progressiveFaceOff armed | progressiveFaceOff disarmed | instantFaceOff armed | instantFaceOff disarmed |
| --- | --- | --- | --- | --- |
| Deep-stack threshold | 2 | 68 | 2 | 68 |
| Stacking rate (multi-card plays) | 6.7% | 6.8% | 13.8% | 13.9% |
| Mean / max player stack depth | 1.43 / 8 | 1.52 / 9 | 0.85 / 6 | 0.81 / 6 |
| Contest stacks | 320 | 62 | 312 | 2 |
| Deep-contest placements (trigger hits) | **317** | **0** | **312** | **0** |
| Player win rate (ties count as wins) | 74.4% | 97.6% | 94.8% | 98.8% |
| Average victory points (player / adversary) | 21.69 / 14.57 | 23.69 / 8.40 | 48.52 / 26.12 | 49.59 / 20.68 |

The comparison is attributable to the trigger alone: the same seeds, the same
strategic player and the same ruleset, with the trigger provably unable to fire
in the disarmed column. The measured effect is material and **favours the
adversary** — arming the trigger costs the player roughly 23.2
(`progressiveFaceOff`) / 4.0 (`instantFaceOff`) win-rate points and 6.2 / 5.4
adversary victory points. These figures were re-measured at the calibrated
`hold: 0.25` reference-player weight (RISE-0MW3GUBZA009EKRE). Recording that
effect is this baseline's job; whether the trigger keeps its shipped threshold
is the decision record's call (RISE-0MW3N3NX4003B5TM), and no rule or weight
was tuned here.

Reproduce both mechanics, armed and disarmed, in one run each (the disarmed
reading is the `--trigger-companion` sweep):

```bash
# progressiveFaceOff — armed (default threshold) + disarmed on the same batch
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-strategic-player

# instantFaceOff — the same, under the disposal mechanic
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-strategic-player-instantFaceOff
```

Each payload records the player policy, both thresholds, the weight set, the
measured mechanic, the seed prefix/count, the ruleset flags it ran under — in
the exact command **and** in the structured `generation.ruleset` block
(progression mechanic, attrition, support sweep, timeline victory and face-off
loser attenuation) — plus a named in-process reproduction sub-batch
(`reproduction`) that the evidence suite replays seed for seed
(`tests/the-rising/rising-cadence-evidence.test.ts`). A baseline is therefore
readable without interpreting a command string: the block names the ruleset the
figures belong to.

### Reference-player calibration, the calibration ruleset and the shipped-configuration verdict (RISE-0MW3GUBZA009EKRE / RISE-0MWAVDPYP009O77V)

The reference player is a *measuring instrument* for a plausible human, not a
near-optimal solver. The calibration **`hold: 1 → 0.25`** was measured on a
**non-shipped calibration ruleset** — attrition **off**, loser attenuation
**off** — chosen so the batch matched the original 6.66 premise. On that ruleset
the 250-seed `progressiveFaceOff` batch records **0.552 win rate / spread 5.81**
(player 12.88 / adversary 7.07); the `hold: 1` baseline recorded 0.564 / 6.66.

**That 5.81 is not the shipped game.** On the **current feature-flag
configuration** (all defaults on, including the immobility end and the
whole-timeline wall end from RISE-0MW7V58ZP0058NMI — a completed wall now ends
the match, Q2=A — plus the face-off loser attenuation from
RISE-0MW7VGD1X0024R2X and the later ordering change) the committed 250-seed
sweeps record:

| Player | Win rate | Player / adversary VP | VP spread | Verdict vs current 1.9 ceiling |
| --- | --- | --- | --- | --- |
| strategic (calibrated, `hold: 0.25`) | **0.744** | **21.69 / 14.57** | **7.12** | **BREACH** |
| legacy-single (non-stacking) | **0.472** | **15.73 / 16.57** | **0.84** | met |

The immobility end and the wall end raised the VP totals and let the strategic
instrument run away (a multi-point spread), while the non-stacking player is
inside the envelope. **The ceiling is scoped to the configuration it was measured on.** The
**≤ 6.0** re-baselined ceiling is **retired as a shipped-game ceiling** (it is the
non-shipped calibration ruleset's historical bar; the shipped config now exceeds
even it). The **current accepted** ceiling is a win-rate floor **0.38** and a
VP-spread ceiling **1.9** (producer ruling A, RISE-0MVZEOVQG0075XSU), which
supersedes the 0.40–0.60 / ≤ 1 retune envelope. On the shipped configuration the
strategic spread **breaches 1.9**, so a deck-neutral, policy-first retune is
**required** and is carried by **RISE-0MWC9J1OD001CT26** (the producer directed
a new rebalance item; no tuning lever ships in this record-correction slice). The
figures above track the committed payloads — those are authoritative if a later
re-record moves them; the breach verdict is what this record corrects.

### Retune attempt and park decision (RISE-0MWC9J1OD001CT26)

The retune item re-baselined this reading on its own implementation base
(`rising-sweep-250-retune-before/`, strategic 0.744 / 21.69 / 14.57 → spread
**7.12**; `rising-sweep-250-retune-before-legacy-single/`, 0.520 / 11.86 /
12.46 → spread **0.60**) and then searched the authorised deck-neutral levers —
shipped adversary appetite first, then reference-player instrument weights —
on the same 250 seeds and default ruleset. **No candidate reached spread ≤ 1.9
with both win rates ≥ 0.38**: best legacy-safe spread **5.96**
(`player-weight denial=1`), best combined **5.29** (`denial-enemy 3` +
`denial=1`, legacy 0.304), and the strong-appetite `deepStackThreshold=1` row
(3.87) collapses the non-stacking player to **0.092** — the exact `dst=1`
precedent. The producer **parked the retune** (decision C, 2026-11-14): the
frontier archive and the residual gap are recorded under
[`rising-sweep-250-retune-candidates/`](./rising-sweep-250-retune-candidates/candidates.md)
and in the decision record; **no lever ships**. The strategic **breach verdict
stands** (7.12 vs the 1.9 ceiling).

Committed evidence:

- [`rising-sweep-250-strategic-baseline/`](./rising-sweep-250-strategic-baseline/confirmed-clock-cadence.md)
  — pre-calibration baseline on the calibration ruleset (`hold: 1`, base
  `69cebd9`): 56.4% win rate, spread 6.66.
- [`rising-sweep-250-strategic-player-calibrated/`](./rising-sweep-250-strategic-player-calibrated/confirmed-clock-cadence.md)
  — calibrated sweep on the calibration ruleset (`hold: 0.25`): 55.2% win rate,
  spread 5.81.
- [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)
  — the **current-configuration** strategic sweep (base `de13142`): 0.744 win
  rate, VP 21.69 / 14.57, spread **7.12** (breach).
- [`rising-sweep-250-legacy-single/`](./rising-sweep-250-legacy-single/confirmed-clock-cadence.md)
  — the **current-configuration** non-stacking sweep (base `6dc17bf`): 0.472 win
  rate, VP 15.73 / 16.57, spread **0.84** (met).
- [`rising-sweep-250-retune-before/`](./rising-sweep-250-retune-before/confirmed-clock-cadence.md)
  — the retune's fresh same-base strategic before-reading (base `2cc50c4`):
  0.744 win rate, VP 21.69 / 14.57, spread **7.12** (breach reproduced).
- [`rising-sweep-250-retune-before-legacy-single/`](./rising-sweep-250-retune-before-legacy-single/confirmed-clock-cadence.md)
  — the retune's same-base non-stacking before-reading (base `2cc50c4`):
  0.520 win rate, VP 11.86 / 12.46, spread **0.60** (met).
- [`rising-sweep-250-retune-candidates/`](./rising-sweep-250-retune-candidates/candidates.md)
  — the authorised-lever candidate frontier (appetite first, then instrument;
  all rows on the same 250 seeds): no candidate reached spread ≤ 1.9 with both
  win rates ≥ 0.38 — the retune was parked by producer decision C (2026-11-14).

Reproduce the calibration-ruleset sweeps (attrition and loser attenuation off,
so the 6.66 / 5.81 figures are reproducible):

```bash
# baseline (pre-calibration) — measured at base 69cebd9 with hold: 1
VITE_RISING_FACE_OFF_ATTRITION=false VITE_RISING_FACE_OFF_LOSER_ATTENUATION=false \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic \
  --write docs/balance/rising-sweep-250-strategic-baseline

# calibrated — the calibrated hold: 0.25 weight
VITE_RISING_FACE_OFF_ATTRITION=false VITE_RISING_FACE_OFF_LOSER_ATTENUATION=false \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic \
  --write docs/balance/rising-sweep-250-strategic-player-calibrated
```

Reproduce the **current-configuration** sweeps (all default flags on — the game
that ships):

```bash
# strategic — the shipped measuring instrument (payload base de13142)
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_ATTRITION=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --trigger-companion --write docs/balance/rising-sweep-250-strategic-player

# non-stacking floor (payload base 6dc17bf)
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_ATTRITION=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy legacy-single \
  --trigger-companion --write docs/balance/rising-sweep-250-legacy-single
```

### Retire parity re-baseline (RISE-0MWKLL5IN007W3M1)

The retiring action now exists for both sides, so the headless match harness
models it for both sides too: the adversary's `retire` rung arrives through
`playAdversaryRound`, and the player proxy takes the symmetric unblocking retire
in the branch where it previously discarded (no legal ordered placement and no
legal draw). A harness that ignored the action would overstate both the dead-end
pressure and the player's edge. `'legacy-single'` and `retire: false` stay
byte-for-byte reproducible, so the pre-retire payloads above remain history.

- [`rising-sweep-250-retire-parity/`](./rising-sweep-250-retire-parity/confirmed-clock-cadence.md)
  — the `progressiveFaceOff` re-baseline (base `959c84a`): 0.528 win rate, VP
  16.54 / 16.18, ends split 72 immobility / 178 completed wall, **1 687 / 1 200
  retires** and 3 494 / 4 595 discard-pile cards.
- [`rising-sweep-250-retire-parity-instantFaceOff/`](./rising-sweep-250-retire-parity-instantFaceOff/confirmed-clock-cadence.md)
  — the `instantFaceOff` re-baseline (base `959c84a`): 0.948 win rate, VP 51.72 /
  26.00, ends split 101 / 149, **1 044 / 2 186 retires**.
- [`retire-cadence-decision.md`](./retire-cadence-decision.md) — the accepted
  decision, the before/after table, the rejected alternatives and the residual
  risks.

Reproduce (the committed payloads pin the legacy slot-0 shift the historical
strategic baselines were measured under):

```bash
VITE_RISING_SLOT0_SHIFT=true VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_ATTRITION=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --trigger-companion --write docs/balance/rising-sweep-250-retire-parity

VITE_RISING_SLOT0_SHIFT=true VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
VITE_RISING_FACE_OFF_ATTRITION=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --trigger-companion --write docs/balance/rising-sweep-250-retire-parity-instantFaceOff
```

### Weight sensitivity of the strategic scorer (RISE-0MW3N3N95008SJ0O)

The strategic player's weights are **declared, not tuned to produce hits** — so
the finding the baseline above measures must not depend on one hand-picked
vector. `scripts/rising-cadence-report.ts --weight-sensitivity` therefore sweeps
every weight **one at a time** over a declared grid (each weight varied by a
declared factor around its default, all other weights at their declared
defaults) on the **same** 250-seed batch, and reports each cell's stacking rate,
mean/max player stack depth and the trigger's `contestStacks` /
`deepContestPlacements`.

Both mechanics are committed as generated evidence (never hand-edited), beside
the baseline they sweep:

- [`rising-sweep-250-strategic-player-sensitivity/`](./rising-sweep-250-strategic-player-sensitivity/weight-sensitivity.md)
  — `progressiveFaceOff`.
- [`rising-sweep-250-strategic-player-sensitivity-instantFaceOff/`](./rising-sweep-250-strategic-player-sensitivity-instantFaceOff/weight-sensitivity.md)
  — `instantFaceOff`.

```bash
# progressiveFaceOff — the declared default vector plus every weight at x0.5/x2
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --weight-sensitivity \
  --write docs/balance/rising-sweep-250-strategic-player-sensitivity

# instantFaceOff — the same grid under the disposal mechanic
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --weight-sensitivity \
  --write docs/balance/rising-sweep-250-strategic-player-sensitivity-instantFaceOff
```

The grid is declared in the script (`STRATEGIC_WEIGHT_NAMES` /
`STRATEGIC_WEIGHT_SENSITIVITY_FACTORS`), never in `src/`. Each payload identifies
the declared default vector, reports **every** cell, and carries a computed
weight-robustness verdict for the stacking/trigger finding. **No cell is
selected from the grid, no weight is chosen because it produces trigger hits,
and no default changes here** — the table exists to show whether the finding is a
property of the game's arithmetic or of one vector (RISE-0MW3N3N95008SJ0O AC4).

**Finding — existence is weight-robust, magnitude is not.** Every one of the 17
cells per mechanic forms player stacks and produces deep-contest hits, so the
stacking behaviour and the trigger's exposure are properties of the game's
arithmetic rather than of the shipped vector. The *size* of that exposure does
move with the weights: `progressiveFaceOff` spans a 3.7–7.1% stacking rate and
259–326 deep-contest placements (default cell 6.7% / 317), and `instantFaceOff`
spans 3.8–14.5% and 101–336 (default cell 13.8% / 312). Under `instantFaceOff`
`tempox0.5` and `handScarcityx2` fall below the declared parity band (half the
default cell's stacking rate and hits) — halving the per-extra-card reward and
doubling the per-card cost suppress the same stacking trade-off from opposite
sides. The other weights move the figures only slightly, and the two `hold` cells
are identical under `instantFaceOff` because the durability term is published as
`0` there. The verdict is therefore "the finding exists everywhere; its magnitude
is materially weight-dependent", and the baseline above should be quoted as a
range, not a point, until the `tempo`/`handScarcity` balance is itself re-derived.

### Ruleset selection (attrition build flag)

A sweep always measures the **build-resolved** ruleset: there is no `--ruleset`
flag, just as there is no `--mechanic` flag. The optional **attrition**
aftermath (parent RISE-0MVWWBT8Y009FMZ6) is selected the same way the
progression mechanic is — by the build-time
`VITE_RISING_FACE_OFF_ATTRITION` variable, which
`getFaceOffAttrition()` in `src/TheRisingAttrition.ts` reads once and every
face-off resolution consults by default:

```bash
# Flag off (explicit opt-out): the established ruleset — the existing baseline.
VITE_RISING_FACE_OFF_ATTRITION=false \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --json

# Flag on (the default): a won face-off damages the winning stack.
VITE_RISING_FACE_OFF_ATTRITION=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --write docs/balance/rising-sweep-250-attrition
```

Flag-off output is the **existing baseline**: every committed sweep in this
directory was measured with the flag off, bar the explicitly labelled flag-on
`rising-sweep-250-attrition/` sweep below, so none of their figures change, and a
flag-off re-run reproduces them (a flag-off `--compare` is likewise unchanged).
The two switches **compose** — set both `VITE_RISING_FACE_OFF_ATTRITION=true`
and `VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff` to measure attrition under
the disposal mechanic. The report's metadata names the **progression mechanic**
it measured; it does not yet echo the attrition flag, so a saved flag-on report
is named for the flag and its `VITE_RISING_FACE_OFF_ATTRITION` value recorded
beside it (as below).

**Flag-off parity is evidence, not a test constant**
(RISE-0MVXY8MJB002LFJ8). The field-for-field report-parity assertion that
re-measured the committed current-tree baseline —
[`rising-sweep-250-progressiveFaceOff-first-occupied-shift/`](./rising-sweep-250-progressiveFaceOff-first-occupied-shift/confirmed-clock-cadence.json)
— and asserted the whole measured payload matched it field for field, generation
metadata aside, was **removed (RISE-0MW4XICXH006AEVS)**: a seeded sweep's
measured payload only reproduces while the adversary policy is frozen, so the
assertion tripped on any AI change instead of guarding the flag. The committed
baselines remain the recorded evidence, reproduced on demand by
`scripts/rising-cadence-report.ts`. The suite still plays a flag-on headless
batch to a rule-driven end with no illegal transition, round-trips any damaged
board through the save/load seam mid-match (returning the state untouched,
damage included), asserts a damaged card fights again at its reduced,
authored-minus-reduction strength, and asserts the flag-off build damages
nothing. (The older `rising-sweep-250-progressiveFaceOff-unplayable-discard/`
re-baseline and the 1,000-seed
`rising-sweep-1000-progressiveFaceOff-tie-neutral` twin are not the parity
target either: they predate the first-occupied-slot compaction
(RISE-0MW0VSK2Z0082YMF) and the report schema's clock-field removal, so they are
history rather than a description of what today's flag-off build plays.)

### Attrition sweep evidence — committed flag-on baseline (RISE-0MVXY8MJB002LFJ8)

- [`rising-sweep-250-attrition-first-occupied-shift/`](./rising-sweep-250-attrition-first-occupied-shift/confirmed-clock-cadence.md)
  — the 250-seed flag-on sweep (`progressiveFaceOff`, the shipped default), the
  comparable counterpart of the flag-off baseline above. Every match ends on a
  rule-driven end, with **0** masked stalls, **0** illegal transitions and **0**
  `stuck`/`turn-cap` ends; the report names its base commit as
  `fee408e-dirty` because it was generated on the implementation tree for the
  first-occupied-slot compaction (RISE-0MW0VSK2Z0082YMF) with those
  code/documentation changes in progress (those changes are a pure board move —
  the arithmetic is untouched — so the figures are exactly what the flag-on
  build plays). The previous flag-on report
  ([`rising-sweep-250-attrition/`](./rising-sweep-250-attrition/confirmed-clock-cadence.md))
  is the pre-compaction evidence and remains committed as history.
- Headline, same 250 seeds, flag off → flag on: player win rate **0.34 → 0.36**,
  average victory points player / adversary **10.74 /
  8.79 → 3.74 / 5.76**, average player turns **68.20 → 52.82**, resolved
  face-offs **3080 → 2818**, duel-level tie rate **24.9% → 45.6%**, `last-slot`
  ends **217 → 248**, deck-exhaustion ends **33 → 2**.
- The attrition ruleset is measured, not merely switched on: the winner now
  absorbs the loser's strength, so the duel-tie rate rises from 24.9% to 45.6%
  (×1.83) and the player's average VP falls from 10.74 to 3.74, while every
  match still terminates on a rule-driven end.

### First-occupied-slot compaction — measured and re-baselined (RISE-0MW0VSK2Z0082YMF)

The conveyor now compacts the surviving row to the **first occupied slot** —
closing the whole leading gap instead of a fixed one slot — so the resolved
board the cascade hands on differs from the one-slot rule, and the committed
cadence evidence is re-measured and re-baselined:

- [`rising-sweep-250-progressiveFaceOff-first-occupied-shift/`](./rising-sweep-250-progressiveFaceOff-first-occupied-shift/confirmed-clock-cadence.md)
  — the **flag-off** parity target (same 250 seeds, `progressiveFaceOff`):
  average player turns **69.46 → 68.20**, resolved face-offs **3130 → 3080**, player
  wins **86 → 84**, duel-level tie rate **24.3% → 24.9%** against the predecessor
  `rising-sweep-250-progressiveFaceOff-unplayable-discard/` report.
- [`rising-sweep-250-attrition-first-occupied-shift/`](./rising-sweep-250-attrition-first-occupied-shift/confirmed-clock-cadence.md)
  — the **flag-on** counterpart: average player turns **53.98 → 52.82**, resolved
  face-offs **2870 → 2818**, player wins **92 → 90**, duel-level tie rate
  **45.4% → 45.6%** against the predecessor `rising-sweep-250-attrition/` report.

The compaction is deterministic (a pure board move over the existing slot
array) and no rule was tuned here: both directions resolve slightly fewer
face-offs per match because the compacted cascade revisits a contested slot 0
less often, and no base rule is re-derived.

The `rising-sweep-250-clock/`, `rising-sweep-250-clock-support/`,
`rising-sweep-250/` and `rising-sweep-1000/` directories are **historical —
recorded under the removed mechanic; retained as removal evidence**. They are
deliberately never regenerated: their figures are the record of the dead-end
measurements that motivated the removal, not a description of the game that
ships.

## Clock cadence and the confirmed loop (historical)

The death-date clock and its confirmed loop were removed by
RISE-0MVRZKAKN002SFWM. Everything in this section is **historical — recorded
under the removed mechanic; retained as removal evidence**; no build can play it
any more.

- [`confirmed-clock-cadence-decision.md`](./confirmed-clock-cadence-decision.md) —
  the accepted decision: per-board clock step cap + `1916` clamp, with the
  pre-retune baseline it replaced.
- [`confirmed-clock-cadence.md`](./confirmed-clock-cadence.md) /
  [`confirmed-clock-cadence.json`](./confirmed-clock-cadence.json) — the
  headline cadence report at the decision's base commit.
- [`shared-timeline-cadence-decision.md`](./shared-timeline-cadence-decision.md) —
  the accepted decision (2026-10-26, RISE-0MVP7W0ZZ000PM3I): **accept and
  re-baseline** after the shared-timeline ordering rule. The accepted
  post-rule figures now **supersede `ff55ab4` as the reference baseline**;
  `ff55ab4` survives only as attribution history. The coexistence drift it left
  open is now **resolved and re-baselined** by
  [`coexistence-discard-cadence-decision.md`](./coexistence-discard-cadence-decision.md)
  (RISE-0MVMX5GFK000AFFQ), on a fresh 1,000-seed sweep — the path that decision's
  "what would overturn this decision" clause requires.

## Coexistence discard grind — resolved and re-baselined (RISE-0MVMX5GFK000AFFQ)

- [`coexistence-discard-cadence-decision.md`](./coexistence-discard-cadence-decision.md)
  — the accepted decision. The observation (the committed 250-seed clock-era twin
  ended 211/250 by deck exhaustion with ~52 discards per side per match and only
  39 at the `1916` cap) was a property of the **retired clock loop**: the conveyor
  mechanics that ship end the same batch on the `last-slot` rule (250/250 before
  support, 249/250 after, 243/250 post-tune), and the clock mechanic itself was
  retired (RISE-0MVRZKAKN002SFWM), so the `1916` end no longer exists. The
  support cap (RISE-0MVRN69VD006HXYF) and the adversary stacking fix
  (RISE-0MVUWCAMF006KGWH) are the balance half — win rate 0.308 → 0.516 inside the
  accepted envelope — and the discard escape (RISE-0MVLJDZ3H008G5VY) is what
  keeps a side-full turn legal. On the fresh 1,000-seed sweep the shipped default
  now ends **975/1,000 on the `last-slot` rule** and **25/1,000 by deck
  exhaustion (2.5%)**, with **0** illegal transitions, masked stalls, `stuck` or
  `turn-cap` ends, **3.07 / 3.12 discards per match**, and an average of **38.50**
  player turns.
- [`rising-sweep-1000-post-coexistence/`](./rising-sweep-1000-post-coexistence/confirmed-clock-cadence.md)
  — the evidence: the committed 1,000-seed report and its JSON twin, generated at
  base commit `255132a` with `--compare` so `instantFaceOff` is measured on the
  same batch.
- The **accepted cadence targets** the unit suite pins are recorded in the
  decision and asserted in `tests/the-rising/the-rising-match.test.ts`: on the
  committed 250-seed batch, `last-slot` ≥ 90% (measured 97.2%), deck exhaustion
  ≤ 10% (measured 2.8%), **zero** `clock-1916` ends, ≤ 8 discards per side per
  match (measured 3.76 / 3.62) and ≤ 60 average player turns (measured 42.09).
  **These bands were re-baselined for the current tree** by the
  [unplayable-discard policy](#unplayable-discard-policy--measured-re-baselined-and-envelope-accepted-rise-0mvttts5l0089fbm--rise-0mvwie76a007sc4k--rise-0mvzeovqg0075xsu)
  — `last-slot` ≥ 85%, deck exhaustion ≤ 15%, ≤ 14 discards per side per match
  and ≤ 85 average player turns — so the figures above are the coexistence-era
  record, not today's targets.

## Unplayable-discard policy — measured, re-baselined and envelope-accepted (RISE-0MVTTTS5L0089FBM / RISE-0MVWIE76A007SC4K / RISE-0MVZEOVQG0075XSU)

- [`unplayable-discard-cadence-decision.md`](./unplayable-discard-cadence-decision.md)
  — the **recorded re-baseline** (producer answer Q3 = b) and, since the
  **producer ruling A** of 2026-11-02 (RISE-0MVZEOVQG0075XSU), the **accepted
  balance position** for the current game. The adversary now discards an
  **unplayable** card first (lowest strength as the tie-break) and takes that
  discard in a wider branch, when the best legal play would lose its face-off.
  The record carries the measured before/after, the lookahead's runtime cost,
  the re-baselined cadence bands, the rejected alternatives and the accepted
  envelope.
- **Accepted envelope (ruling A, 2026-11-02).** The player win rate moved
  **0.464 → 0.380** and the average VP spread **2.33 → 1.87**. Ruling A
  re-baselines the envelope to a player win-rate (ties count as wins) floor
  **0.38** and an average VP-spread ceiling **1.9** — both measured values meet
  them exactly, and both replace the **0.40–0.60** / **≤ 1** retune envelope of
  RISE-0MVR5OPTK006V05H, which is **superseded for the current game** (it stays
  the envelope of its own era's measurement). No figure in this directory
  claims the 0.40 floor or the ≤ 1 spread still applies to today's build.
- **Band the suite should pin (follow-up test item).** The record names a
  recommended win-rate band **0.30 ≤ win rate ≤ 0.48** (measured 0.380) and a
  VP-spread ceiling **≤ 2.6** (measured 1.87) as `ACCEPTED_CADENCE_TARGETS`
  additions, using the same headroom convention as the pinned cadence bands.
  They are **not pinned yet** — that is a test change, carried as a follow-up
  item rather than bundled into the measurement-and-decision item.
- [`rising-sweep-250-progressiveFaceOff-unplayable-discard/`](./rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.md)
  — the evidence: the committed 250-seed sweep at base commit `a6dc832`, with
  its JSON twin and the like-for-like pre-trigger baseline
  (`pre-trigger-baseline-6247cbd.json`) measured at `6247cbd`, the commit
  before the trigger slice.
- Headline before → after (same 250 seeds, `progressiveFaceOff`): `last-slot`
  ends **247 → 218** (98.8% → 87.2%), deck-exhaustion ends **3 → 32** (1.2% →
  12.8%), discards per side **1.58 / 2.67 → 9.36 / 8.56**, average player turns
  **38.69 → 68.35**, player win rate (ties count as wins) **0.464 → 0.380**,
  average VP spread **2.33 → 1.87**. Zero masked stalls, illegal transitions,
  `stuck` or `turn-cap` ends on either side.

## Contested-slot gate cadence — post-split re-measurement and decision (RISE-0MVRN4V5H0015D7M)

- [`contested-slot-gate-cadence-decision.md`](./contested-slot-gate-cadence-decision.md)
  — the **recorded decision** (producer **Q1 = C, Q2 = A, Q3 = A**, 2026-10-28):
  the contested-vs-empty placement split **stands**, no compensating retune is
  taken, and the evidence is committed last on the final tree. It records the
  final-tree **envelope verdict per shipped mechanic**, the **pacing verdict**,
  the committed reference sweeps, the exact reproduction commands, the standing
  rule that the gate is **never re-tightened** to move these numbers, and the
  extension path if a later producer decision converts the accept into a retune.
- **The producer-facing finding.** The shipped default, `progressiveFaceOff`,
  measures a player win rate of **0.348** on the final tree — **below the current
  accepted floor 0.38** (producer ruling A, RISE-0MVZEOVQG0075XSU), which
  explicitly says any further slip fails the envelope. `instantFaceOff` measures
  **0.580** (inside). The split is **not** the cause: its own measured step is
  win 0.500 → 0.516 (+1.6 pp); the final-tree fall belongs to the unplayable-
  discard policy (RISE-0MVWIE76A007SC4K, 0.516 → 0.380) and the widened adult
  window (RISE-0MVXW2HRT000GO5E, 0.380 → 0.348).
- [`rising-sweep-250-progressiveFaceOff-final-tree/`](./rising-sweep-250-progressiveFaceOff-final-tree/confirmed-clock-cadence.md)
  — the accepted final-tree 250-seed `progressiveFaceOff` sweep (base commit
  `fc36b55`): win rate **0.348**, VP **9.64 / 8.94**, **67.97** player turns,
  **9.04 / 8.71** discards per match, zero `stuck`/`masked-stall`/illegal
  transitions.
- [`rising-sweep-250-instantFaceOff-final-tree/`](./rising-sweep-250-instantFaceOff-final-tree/confirmed-clock-cadence.md)
  — the accepted final-tree 250-seed `instantFaceOff` sweep (base commit
  `fc36b55`): win rate **0.580**, VP **10.26 / 9.92**, **69.50** player turns,
  zero dead-ends.
- **Pacing re-baseline after the widened immediate objectives.** Both figures
  above are the `fc36b55` snapshot. Widening `instantFaceOff`'s adversary
  objective set to the slot-0 contest and the last-slot push
  (RISE-0MVYA85LY0090EBA) re-orders the pair: a fresh 250-seed `--compare` run
  at `3745c46` measures **67.97** player turns for `progressiveFaceOff` and
  **65.35** for `instantFaceOff` (immediate face-offs 11.98 / 13.15, timeline
  shifts 1.16 / 2.63, win rate 0.348 / 0.508). The disposal mechanic is
  therefore the *shorter* of the two on the current tree — the direction is a
  measured record, kept here; the cadence test no longer asserts it as a
  constant (RISE-0MW4XICXH006AEVS removed the AI-dependent AC2 ordering pin).

Reproduce each mechanic per build (there is no `--mechanic` flag; the build
variable selects the mechanic):

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --write docs/balance/rising-sweep-250-progressiveFaceOff-final-tree
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --write docs/balance/rising-sweep-250-instantFaceOff-final-tree
```

The pre-split `-support/` and post-tune `-support-tuned/` directories remain
**attribution history** for this decision, not comparison points; the
`latestDeath` continuity evidence is the retained historical
[`rising-sweep-1000/`](./rising-sweep-1000/confirmed-clock-cadence.md) (evidence
only — the mechanic is deleted, so it is not re-measured or gated).

## AI contest stacking — measured, recorded and accepted (RISE-0MW18TL9N000NHS2 / RISE-0MW2RRJL50034CUP)

- [`ai-contest-stacking-decision.md`](./ai-contest-stacking-decision.md) — the
  decision record (producer **Q2 = B**: ship, record, follow up) for the
  adversary's **deep-stack contest trigger**: a multi-card play into a
  player-held slot is eligible only when the player's stack there is **deep**
  (≥ `DEEP_STACK_THRESHOLD` = 2 cards) **and** the combined play **wins** that
  face-off. A one-card occupant keeps the retune of RISE-0MVUWCAMF006KGWH
  (blanket contest stacking measured 0.308 / 6.95 and was banned). The record
  also documents the **denial price and follow-up gate** (net-priced, gated on a
  held card or a deterministic deck expectation), the **denial rung** that now
  admits it at any player stack depth (RISE-0MW3GUQKX004W74K) with the retuned
  `DENIAL_NET_THRESHOLD = 4` that restores baseline parity, and the
  **`instantFaceOff` whole-play pricing**, together with the limits it still
  carries as linked work: the seeded batch cannot exercise the deep-stack trigger
  at all, and the absolute envelope verdict is deferred (RISE-0MW3GUBZA009EKRE).
- [`rising-sweep-250-progressiveFaceOff-ai-contest/`](./rising-sweep-250-progressiveFaceOff-ai-contest/confirmed-clock-cadence.md)
  — the post-change 250-seed sweep (`progressiveFaceOff`, measured with
  `--compare` so `instantFaceOff` is on the same batch) plus
  `pre-change-baseline-4476026.json`, the same batch measured on the tree before
  the epic's first slice.
- [`rising-sweep-250-instantFaceOff-ai-contest/`](./rising-sweep-250-instantFaceOff-ai-contest/confirmed-clock-cadence.md)
  — the same pair for `instantFaceOff`.
- **Headline, before → after (same 250 seeds).** `progressiveFaceOff` is
  **unchanged** — win rate (ties count as wins) **0.348 → 0.348**, average VP
  **9.64 / 8.94** both sides of the change, discards per side **9.04 / 8.71 →
  9.04 / 8.71**, average player turns **67.97 → 67.97**, end mix **217 `last-slot`
  / 33 deck-exhaustion → the same** — because the trigger fires **zero** times on
  the batch (the harness's reference player never stacks). `instantFaceOff`
  moves **0.508 → 0.484** win rate, VP **9.38 / 9.64 → 9.36 / 9.80** (spread
  0.26 → 0.44), discards **9.70 / 10.48 → 9.82 / 10.50**, turns **65.35 → 65.62**,
  end mix **250 `last-slot` / 0 → the same**; that movement belongs to the
  **whole-play contest pricing** of single-card contests, not to the trigger.
- **Envelope.** The item's **0.40–0.60** / **≤ 1** envelope is met by
  `instantFaceOff` (0.484 / 0.44) and **breached on the win-rate floor by
  `progressiveFaceOff` (0.348 / 0.70) — a pre-existing breach, unchanged by this
  change and already recorded at `fc36b55`**, and also below the producer's
  superseding ruling-A floor of **0.38**. Follow-ups opened and linked:
  **RISE-0MW3GUBZA009EKRE** (balance), **RISE-0MW3GUJUA000XKGB** (the reference
  player never stacks, so the trigger is unmeasurable) and
  **RISE-0MW3GUQKX004W74K** (wire the denial branch into the ladder).

## Dead ends

- [`dead-end-baseline.md`](./dead-end-baseline.md) — the pre-change baseline
  (RISE-0MVLJDRFV009EQO7): how often a side had no legal action at all, with the
  taxonomy and the named masked-stall seeds.
- [`dead-end-elimination.md`](./dead-end-elimination.md) — the closing
  verification (RISE-0MVLJDZ3H008G5VY): **zero** masked stalls after the
  discard replaced the pass, with the before/after balance comparison and the
  drift verdict.

## Strength balance pass (RISE-0MVPZ33MJ002CRJC)

- [`rising-sweep-250-strength-pass/`](./rising-sweep-250-strength-pass/confirmed-clock-cadence.md)
  — the **current** 250-seed sweep, measured on the balance-pass tree (base commit
  `e62feb3`) with the shipped `progressiveFaceOff` mechanic:
  `npx tsx scripts/rising-cadence-report.ts --seeds 250 --write docs/balance/rising-sweep-250-strength-pass`.
  Its JSON twin sits beside it, and
  [`pre-balance-baseline-45dd97d.json`](./rising-sweep-250-strength-pass/pre-balance-baseline-45dd97d.json)
  is the same batch measured on the commit immediately before the pass, so the
  before/after delta is reproducible from committed evidence.
- Headline before → after (250 seeds): player win rate **0.396 → 0.408** (99 → 102
  wins, 12 → 10 ties), average player VP **5.89 → 6.55**, average adversary VP
  **9.37 → 9.44**, average player turns **38.02 → 39.72**, face-offs per match
  **8.54 → 8.90**, per-face-off tie rate **0.161 → 0.175**, `last-slot` ends
  **249 → 247**, deck-exhaustion ends **1 → 3**. **No retune decision is taken
  here** (scope guard): the drift is a ~1.2-point win-rate move inside the
  then-accepted 0.40–0.60 envelope and the shipped strengths are the solver's
  fixed point, so a retune would need its own linked work item. That envelope is
  **superseded for the current game** — see the accepted envelope in
  [Unplayable-discard policy](#unplayable-discard-policy--measured-re-baselined-and-envelope-accepted-rise-0mvttts5l0089fbm--rise-0mvwie76a007sc4k--rise-0mvzeovqg0075xsu);
  the figures here are the strength-pass era's own record.
- The strengths themselves, the ranked priorities and the per-era tables are
  documented in [`../spirit-strength-design.md`](../spirit-strength-design.md).

## Raw sweep reports

- [`rising-sweep-250/`](./rising-sweep-250/confirmed-clock-cadence.md) — **historical
  — recorded under the removed mechanic; retained as removal evidence.** The
  retained 250-seed committed clock-era sweep (the batch the unit suite runs),
  re-baselined on the post-shared-timeline tree by RISE-0MVPXMKZI001I8E8.
- [`rising-sweep-1000/`](./rising-sweep-1000/confirmed-clock-cadence.md) — **historical
  — recorded under the removed mechanic; retained as removal evidence.** The
  1,000-seed clock-era sweep required by the dead-end elimination acceptance
  criteria, regenerated on the post-shared-timeline re-baseline tree as the
  accepted reference.
- [`rising-sweep-1000-post-coexistence/`](./rising-sweep-1000-post-coexistence/confirmed-clock-cadence.md)
  — the **current** 1,000-seed sweep (RISE-0MVMX5GFK000AFFQ): the same batch on
  the shipping tree, measured with `--compare`, that re-baselines the cadence
  after the coexistence discard grind was mitigated. Details in
  ["Coexistence discard grind"](#coexistence-discard-grind--resolved-and-re-baselined-rise-0mvmx5gfk000affq)
  above.
- [`rising-sweep-1000/shared-timeline-drift.md`](./rising-sweep-1000/shared-timeline-drift.md)
  — the shared-timeline rule's 1,000-seed cadence drift (RISE-0MVO0UT10002J78S):
  the committed-baseline comparison, the like-for-like attribution against the
  parent epic's base commit, and the balance follow-up (RISE-0MVP7W0ZZ000PM3I),
  whose accept-and-re-baseline outcome is recorded in
  [`shared-timeline-cadence-decision.md`](./shared-timeline-cadence-decision.md).
- [`rising-sweep-250-key-moments/`](./rising-sweep-250-key-moments/key-moments.md)
  — the **key-moments 1–2 strength-range** balance sweep
  (RISE-0MWJ74OJI001RR53): a same-seed A/B of a figure-only **baseline arm**
  against a **moments arm** (both sides' composed decks, the shipped
  moment-aware adversary and the reference player's own moments) that measures
  the five documented considerations — tie / mutual-destruction interaction,
  attrition and attenuation, VP inflation and removal rate for `−N`
  reductions, and adversary fairness. Generated by
  [`scripts/rising-moments-sweep.ts`](../../scripts/rising-moments-sweep.ts);
  the decision note is recorded on the work item.
- [`rising-moment-adversary-250/`](./rising-moment-adversary-250/moment-adversary.md)
  — the moment-aware adversary's win-rate fairness and moment-play frequency
  (RISE-0MWJHR520002TK0S, parent RISE-0MWJ74NH1007PB8W).

Both directories hold a generated Markdown report and its machine-readable
JSON twin (`confirmed-clock-cadence.md` / `.json`).

## Per-mechanic comparison

- [`rising-sweep-250-clock/`](./rising-sweep-250-clock/confirmed-clock-cadence.md)
  — **historical — recorded under the removed mechanic; retained as removal
  evidence** (formerly `rising-sweep-250-latestDeath/`; history preserved by
  `git mv`). The 250-seed batch played under the removed clock mechanic.
- [`rising-sweep-250-progressiveFaceOff/`](./rising-sweep-250-progressiveFaceOff/confirmed-clock-cadence.md)
  — the shipped default, measured on the same committed 250-seed batch
  (RISE-0MVM8CV06006B3AW), with every match reaching a terminal end and no
  deadlock, illegal transition or masked stall. Under `progressiveFaceOff` the
  clock-cadence fields are inert by design, so its cadence is read from turns to
  end, the `last-slot` end-reason split, immediate face-offs and timeline shifts.

  **These two reports are the pre-support baseline** (generated before the
  supporting-actors slices landed). The support trees' like-for-like
  re-measurements are the `-support` directories below.

  The clock-era figures here reproduce the post-coexistence baseline recorded by
  the unit suite; the delta against the older `confirmed-clock-cadence.json`
  headline is the ordered-placement / symmetric-coexistence drift recorded by
  RISE-0MVMX5GFK000AFFQ (now resolved and re-baselined in
  [`coexistence-discard-cadence-decision.md`](./coexistence-discard-cadence-decision.md)),
  not a regression from the new mechanic.

The second shipped mechanic, `instantFaceOff` (RISE-0MVN2V6YO002AHL4), reuses
the immediate cadence and the `progressiveFaceOff` end condition, so its cadence
is read the same way — turns to end, the `last-slot` end-reason split, immediate
face-offs, timeline shifts and the resolved face-off count — with its
disposal rule (every resolved card leaves the board: the loser to its owner's
discard pile, the winner to the bottom of its owner's draw deck) recorded
separately, alongside the adversary's deliberate sacrifices.

### `instantFaceOff` — 250-seed validation sweep (RISE-0MVPXOHUW0084KDL)

- [`rising-sweep-250-instantFaceOff/`](./rising-sweep-250-instantFaceOff/confirmed-clock-cadence.md)
  — the validation sweep: the same committed 250-seed batch under
  `instantFaceOff`, every match terminating by the `last-slot` rule with no
  deadlock, illegal transition or masked stall, and the same table measuring
  every mechanic available at the time in one run (`--compare`) for the
  like-for-like pacing decision.

Reproduce it with (the build variable selects the mechanic; there is no
`--mechanic` flag):

```bash
VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --compare --write docs/balance/rising-sweep-250-instantFaceOff
```

The report names its base commit as `daab826-dirty`: it was generated on the
validation-sweep tree with that slice's test, script and documentation changes
in progress. Those changes touch no rule, so the figures are exactly what the
committed tree plays.

> **Historical column.** The `latestDeath` column below is historical — recorded
> under the removed mechanic; retained as removal evidence — and is shown only
> for the like-for-like pacing comparison. No build can play it any more
> (removed by RISE-0MVRZKAKN002SFWM).

| Metric (same 250 seeds) | `latestDeath` | `progressiveFaceOff` | `instantFaceOff` |
| --- | --- | --- | --- |
| Average player turns per match | 147.10 | 35.86 | 60.43 |
| Average immediate face-offs per match | 0.00 | 8.24 | 11.84 |
| Average timeline shifts per match | 0.00 | 1.03 | 2.28 |
| Ends on the `last-slot` rule | 0 | 249 | 250 |
| Ends by deck exhaustion | 146 | 1 | 0 |
| Ends at the 1916 clock cap | 104 | 0 | 0 |
| Player win rate (ties count as wins) | 68.4% | 50.0% | 68.4% |
| Average victory points: player / adversary | 9.36 / 7.35 | 7.61 / 7.65 | 12.31 / 8.48 |
| Winners replayed from the deck bottom | 0 | 0 | 0 |
| Deliberate adversary sacrifices | 0 | 0 | 1127 |

**Observed pacing.** At this base the disposal version was the longer of the
two: it lasted ~1.7× as long as `progressiveFaceOff` (60.4 vs 35.9 player
turns) because every resolved slot empties and must be refought, which also
raised its conflict density (11.8 vs 8.2 immediate face-offs and 2.3 vs 1.0
timeline shifts per match). Its end mix was the most uniform of the two — every
match ended on the `last-slot` condition. The face-off figures here predate the
retirement of the `+1` chronological placement bonus (RISE-0MVTU0HG7002DZWM),
so no figure above measures it.

> **The ordering has since reversed — re-measured on the current tree.** Giving
> `instantFaceOff` the shared immediate objectives (the slot-0 contest and the
> last-slot end-condition push, RISE-0MVYA85LY0090EBA) makes its adversary drive
> the shared `last-slot` end directly, so the disposal mechanic now ends in
> **fewer** player turns than the winner-stays mechanic: on the committed
> 250-seed batch at `3745c46`, `progressiveFaceOff` measures **67.97** and
> `instantFaceOff` **65.35** player turns, while the disposal still re-contests
> more face-offs (13.15 vs 11.98) and shifts more (2.63 vs 1.16). Both mechanics
> stay end-clean (zero `stuck`, `masked-stall`, `turn-cap` and illegal
> transitions). The AI-dependent cadence ordering is recorded here rather than
> asserted as a test constant: the AC2 assertion in
> `tests/the-rising/TheRisingMechanicCadence.test.ts` was removed with
> RISE-0MW4XICXH006AEVS, which keeps only the suite's AI-invariant clean-sweep
> and determinism checks.

**Two producer questions, recorded not tuned:**

1. **Winner recycling is effectively invisible on the shipped 66-card roster.**
   A winner is appended to the *bottom* of its owner's deck (drawn last), and a
   full-roster match ends before the deck is exhausted, so **none** of the 250
   committed seeds replays a returned winner. The mechanism is proven end to end
   by the shallow-deck seeded fixture in
   `tests/the-rising/the-rising-match.test.ts` (a winner returns within the match
   and is replayed), and it is not a stall — but if the recycling is meant to be
   a *felt* mechanic, its draw-last position makes it near-unobservable.
2. **The disposal favours the player.** The player win rate (68.4%, ties counted
   as wins) matches the historical clock-era figure and is materially above
   `progressiveFaceOff` (50.0%), and the victory-point totals (12.31 / 8.48) are
   the widest of the shipped mechanics. Whether that is acceptable pacing, or wants a tuning
   follow-up, is a producer decision.

The adversary's strategic sacrifice is **exercised**, not dormant: 1,127
deliberate sacrifices across 227 of the 250 seeds, each a losing, coexisting
contest the policy chose because the removal was worth more than the card given
up — and zero such placements under the two shipped mechanics, whose policies
have no sacrifice objective.

## Supporting-actors bonus — pre-support, post-support and post-tune evidence

The supporting-actors rule (RISE-0MVLHZW7B003XEHV) adds a per-slot face-off
bonus of `ceil(sum of the adjacent same-side helpers' base strengths / 2)`,
capped at **+2 per side per slot**
(RISE-0MVRN69VD006HXYF), and it never scores VP (the winner's side scores the
loser's base strength). It is the **only** face-off modifier — the +1
chronological bonus was retired (RISE-0MVTU0HG7002DZWM). Whether a defeat also
**removes** the supporters is the separate build-time **support sweep** ruleset
(`VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, on by default; see
[`support-sweep-ruleset-decision.md`](./support-sweep-ruleset-decision.md)): with
it on a losing or tieing side's contributing adjacent-slot supporters are swept
with the champion, and with it off the legacy ruleset keeps them. The winning
side's supporters always survive. The accepted retune
and its evidence are recorded in
[`support-bonus-retune-decision.md`](./support-bonus-retune-decision.md), and the
tuned sweep is committed in
[`rising-sweep-250-progressiveFaceOff-support-tuned/`](./rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md). The
bonus never gates a placement — the dead-end elimination conclusions hold
structurally — but it changes face-off totals and shifts the adversary's
placement choices, so cadence moves on the support tree.

The post-support re-measurement (RISE-0MVPWP59I0039SCW) replays the **same**
250-seed committed batch through the same report script:

- [`rising-sweep-250-clock-support/`](./rising-sweep-250-clock-support/confirmed-clock-cadence.md)
  — **historical — recorded under the removed mechanic; retained as removal
  evidence** (formerly `rising-sweep-250-latestDeath-support/`)
- [`rising-sweep-250-progressiveFaceOff-support/`](./rising-sweep-250-progressiveFaceOff-support/confirmed-clock-cadence.md)

The reports name their base commit as `54c1625-dirty` because they were
generated on the support tree (`54c1625`) with that slice's test/documentation
changes in progress; those changes touch no rule, so the figures are exactly
what the committed support tree plays.

### Observed swing (250-seed batch, pre-support → post-support)

> The clock-mechanic columns are **historical — recorded under the removed
> mechanic; retained as removal evidence**; the `progressiveFaceOff` columns are
> the shipped default.

| Metric | `latestDeath` pre | `latestDeath` post | `progressiveFaceOff` pre | `progressiveFaceOff` post |
| --- | --- | --- | --- | --- |
| Average boards resolved | 1.37 | 3.65 | 0 | 0 |
| Ends at the 1916 clock cap | 39 (15.6%) | 104 (41.6%) | 0 | 0 |
| Ends by deck exhaustion | 211 (84.4%) | 146 (58.4%) | 0 | 1 |
| Ends on the `last-slot` rule | 0 | 0 | 250 | 249 |
| Player wins (ties count as wins) / ties | 208 / 117 | 171 / 27 | 119 / 20 | 125 / 18 |
| Player win rate | 0.832 | 0.684 | 0.476 | 0.500 |
| Average VP: player / adversary | 2.90 / 2.02 | 9.36 / 7.35 | 4.50 / 4.95 | 7.61 / 7.65 |
| Average immediate face-offs per match | — | — | 5.35 | 8.24 |
| Average timeline shifts per match | — | — | 0.68 | 1.03 |
| Average player turns per match | 172.84 | 147.10 | 26.05 | 35.86 |

**Verdict — material.** Support raises the recorded score spread substantially
(average victory points roughly triple under the historical clock-era mechanic
and rise ~70% under `progressiveFaceOff`) and shifts the match mix: the
clock-era matches now last more boards and end at the 1916 cap far more often,
while ties collapse (117 → 27) and the player's win rate falls 0.83 → 0.68 as the
adversary's supported totals hold more slots. `progressiveFaceOff` resolves
more contests per match (immediate face-offs 5.35 → 8.24) and splits the wins
almost evenly (0.50). This is the expected consequence of an **uncapped**
bonus that could add up to +3 per side per slot, not a bug; the tuning
follow-up (RISE-0MVR5OPTK006V05H) retuned the magnitude to the **+2 cap**
(RISE-0MVRN69VD006HXYF) and the post-tune re-measurement is committed as
RISE-0MVRN6FNO0072D44 — the figures above are therefore **pre-tune** evidence,
kept for the before/after comparison.

No dead-ends, illegal transitions, `masked-stall` or `turn-cap` ends appear in
either post-support sweep — the discard escape still keeps every match moving.

### Accepted tune — pre-support → post-support → post-tune (same 250 seeds)

The tuned tree replays the **same** committed 250-seed batch, so the three
`progressiveFaceOff` columns below are like-for-like. The post-tune column is
read from the committed JSON twin in
[`rising-sweep-250-progressiveFaceOff-support-tuned/`](./rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.json)
(base commit `59b83bb`), and the envelope is the accepted one recorded in
[`support-bonus-retune-decision.md`](./support-bonus-retune-decision.md):
player win rate (ties count as wins) **0.40–0.60** and `|avg VP player − avg VP
adversary| ≤ 1`. The pre-support and post-support columns are unchanged history.

| Metric (same 250 seeds) | Pre-support | Post-support | **Post-tune (accepted)** | Envelope |
| --- | --- | --- | --- | --- |
| Player wins (ties count as wins) / ties | 119 / 20 | 125 / 18 | **129 / 12** | — |
| Player win rate | 0.476 | 0.500 | **0.516** | 0.40–0.60 — **met** |
| Average VP: player / adversary | 4.50 / 4.95 | 7.61 / 7.65 | **8.72 / 8.04** | — |
| Average VP spread (\|player − adversary\|) | 0.45 | 0.04 | **0.68** | ≤ 1 — **met** |
| Average immediate face-offs per match | 5.35 | 8.24 | **9.332** | — |
| Average timeline shifts per match | 0.68 | 1.03 | **1.072** | — |
| Average player turns per match | 26.05 | 35.86 | **42.09** | — |
| Ends on the `last-slot` rule / deck exhaustion | 250 / 0 | 249 / 1 | **243 / 7** | — |
| Masked stalls / illegal transitions / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | **0 / 0 / 0 / 0** | — |

**Verdict — the accepted tune meets the envelope on both bounds.** On the same
seeds as the observation that triggered the retune, the capped `+2` rule
measures a player win rate of **0.516** inside **0.40–0.60** and an average VP
spread of **0.68** inside the **≤ 1** ceiling, with cadence intact (average
player turns 35.86 → 42.09) and every match ending on a rule-driven end.
Comparing post-support with post-tune, the cap changes the recorded score spread
by well under one point — the envelope restoration itself belongs to the
adversary stacking-policy fix (RISE-0MVUWCAMF006KGWH), as the decision record
attributes.

### Post-tune re-measurement and the accepted decision

- [`support-bonus-retune-decision.md`](./support-bonus-retune-decision.md) — the
  accepted decision (**tune**, magnitude only): the `+2` per-slot cap with its
  exact rule and constant, the intake answers and envelope it is measured
  against, the rejected alternatives, the fallback step, and the attribution of
  the residual miss.
- [`rising-sweep-250-progressiveFaceOff-support-tuned/`](./rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md)
  — the accepted post-tune re-measurement (the third column of the comparison
table above) on the **same** committed 250-seed batch,
  regenerated at base commit `59b83bb` (the tuned tree after the adversary
  stacking fix, RISE-0MVUWCAMF006KGWH). The sweep is clean (every match ends on
  a rule-driven end, zero masked stalls, illegal transitions, `stuck` or
  `turn-cap` ends) and it **meets the agreed envelope**: player win rate
  **0.516** (ties as wins, envelope 0.40–0.60) and average VP **8.72 / 8.04**
  (spread **0.68**, envelope ≤ 1), against the pre-tune post-support baseline
  `0.500` / `7.61 / 7.65`. The decision record keeps the superseded pre-fix twin
  (`01bbb37`, `0.308` / `6.96`) as evidence that the support cap is
  balance-neutral and that the drift was the adversary's contested-slot
  stacking, filed as RISE-0MVUWCAMF006KGWH and since fixed.

## Face-off tie rule — neutral ties and the re-derived slot-0 weight (RISE-0MVRMIF0T008A72W)

- [`tie-neutral-disposal-decision.md`](./tie-neutral-disposal-decision.md) —
  the **balance note** for the delivered rule (RISE-0MVRMIGXS0073HDX): a drawn
  face-off destroys **both** cards, scores nothing and feeds no winning death
  year, while a level **match-level** victory-point standing remains a player win
  (decision D2). It records the expected effect — **board thinning** and the
  removal of the **player-favoured stalemate** — against the committed sweep
  below.
- [`rising-sweep-1000-progressiveFaceOff-tie-neutral.md`](./rising-sweep-1000-progressiveFaceOff-tie-neutral.md)
  — the 1,000-seed sweep that re-derives `SLOT_ZERO_CONTEST_WEIGHT` under the
  neutral-tie rule (decision D4 of RISE-0MVPAGZP0003EKZU): a drawn face-off now
  destroys **both** cards and scores nothing, so a tied slot 0 is priced at `0`
  instead of the denial cost it carried while the resolver called a tie a
  player win. The report also carries its machine-readable twin
  (`rising-sweep-1000-progressiveFaceOff-tie-neutral.json`).

  The candidate table (`W = 0…6`) is flat: player win rate 36.8–37.3% and the
  VP spread −3.44…−3.37, both inside the batch's ±1.5-point win-rate standard
  error, so no candidate is distinguishable and **`W = 3` is retained** rather
  than moved to chase noise. The material shift in this report is the rule
  change itself (a drawn duel now removes the player's card too, and 16.1% of
  resolved face-offs tie), which belongs to the balance pass
  (RISE-0MVP9ZBRV0054KC4), not to a weight tune in this item.

Reproduce it with:

```bash
npx tsx scripts/rising-cadence-report.ts --seeds 1000 \
  --slot-zero-weights 0,1,2,3,4,5,6 \
  --write docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.md
```
