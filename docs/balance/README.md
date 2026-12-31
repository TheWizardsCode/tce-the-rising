# Balance evidence

Measurement reports for **1916: The Rising**. The seven era chapters these
reports are grouped by are documented in
[`../era-chapters.md`](../era-chapters.md). Every document here is
*evidence*: it records seeded, reproducible figures from the headless match
harness (`tests/the-rising/risingMatchHarness.ts`) via
`scripts/rising-cadence-report.ts`. No document here changes a rule — a retune
decision is a separate, linked work item. The ruleset replacement that retired
the attrition and loser-attenuation flags is recorded in
[`face-off-damage-exchange-decision.md`](./face-off-damage-exchange-decision.md).
The second mechanic's retirement is recorded in
[`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md);
its committed sweeps below are that mechanic's era history, never a shipped
baseline.

Reproduce a sweep on the current tree. The report always measures the
**build-resolved** mechanic and names it in its metadata — the per-run
`--mechanic` flag was removed with the retired clock mechanic, so passing it is
a usage error:

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --json
```

The retired `instantFaceOff` value is **not selectable**: setting
`VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff` now builds
`progressiveFaceOff` with a retirement diagnostic, so its payloads cannot be
regenerated and stay as committed history.

> `--script` is required: without it `vite-node` consumes the script path and
> puts its own binary at `argv[1]`, so the report's "run only when executed"
> guard never fires and the command exits **silently with no output**. `tsx`
> (used by the 1,000-seed command below) needs no flag, but it cannot read
> `import.meta.env`, so a flag-on sweep must go through `vite-node`.

Add `--compare` to record the per-mechanic comparison table in one report; now
that the selector lists only the shipped mechanic, such a run reports that one
mechanic, and the retired mechanic's committed reports stay as history.

## The retired mechanic — breach resolved by retirement

`instantFaceOff` measured a **0.908** player win rate and a **13.44** VP spread
at its own base `9bda8dba` — a breach of both accepted-envelope axes (win-rate
floor **0.38**, VP-spread ceiling **1.9**). That breach is **resolved by
retirement**, not re-baselined: the mechanic is no longer selectable, and
today's shipped reading is the only selectable mechanic's **0.524 / 1.40**, in
envelope.

The retune epic's lever search
([`instantFaceOff-retune-candidates.md`](./instantFaceOff-retune-candidates.md))
showed that no authorised lever reaches the 0.40–0.60 band without collapsing
the victory-point economy, so the producer ruled the mechanic **retired, not
retuned**. The ruling, the removal, the retained historical evidence and the
reversal path are one narrative in
[`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md).
No figure from the retired mechanic is presented below as a current shipped
baseline; the figures it does record are its own era's history. The repository
sweep that verified no remaining document calls it current — and the historical
justification for every remaining literal — is
[`instantFaceOff-retirement-sweep.md`](./instantFaceOff-retirement-sweep.md).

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
`instantFaceOff` plays (the retired mechanic's era, retained here as history),
leaving stacks up to 8 / 6 deep. The figures are
re-measured under the immobility end and the whole-timeline wall end
(RISE-0MW7V58ZP0058NMI; the wall has been an end trigger since 2026-11-12,
Q2=A) with the shipped symmetric damage exchange
(RISE-0MWKP0SOS003607R). That makes the
deep-stack contest trigger measurable for the first time — the constructive
player never stacked, so the trigger had nothing to fire on
(RISE-0MW3GUJUA000XKGB).

Both committed baselines are generated evidence (never hand-edited), each
recording an **armed** reading at the shipped threshold
(`DEEP_STACK_THRESHOLD` = 2) and a **disarmed** reading at **68** (above every
reachable player stack) on the **same** 250 seeds, in one payload. The
`instantFaceOff` payload is the retired mechanic's era history:

- [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)
  — `progressiveFaceOff`, the shipped mechanic.
- [`rising-sweep-250-strategic-player-instantFaceOff/`](./rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.md)
  — `instantFaceOff` (retired; historical payload).

| Metric (250 seeds, strategic player) | progressiveFaceOff armed | progressiveFaceOff disarmed | instantFaceOff armed | instantFaceOff disarmed |
| --- | --- | --- | --- | --- |
| Deep-stack threshold | 2 | 68 | 2 | 68 |
| Stacking rate (multi-card plays) | 6.7% | 6.8% | 13.8% | 13.9% |
| Mean / max player stack depth | 1.43 / 8 | 1.52 / 9 | 0.85 / 6 | 0.81 / 6 |
| Contest stacks | 320 | 62 | 312 | 2 |
| Deep-contest placements (trigger hits) | **317** | **0** | **312** | **0** |
| Player win rate (ties count as wins) | 74.4% | 97.6% | 94.8% | 98.8% |
| Average victory points (player / adversary) | 21.69 / 14.57 | 23.69 / 8.40 | 48.52 / 26.12 | 49.59 / 20.68 |

> **Pre-exchange arithmetic (`de13142`).** The table above is the historical
> record of the deep-stack trigger comparison as it was measured under the
> passive capped support and winner-pays attrition that
> RISE-0MWKP0SOS003607R retired. The `instantFaceOff` columns are the retired
> mechanic's era and can no longer be measured (the value is not selectable).
> The table is kept unedited as history and is **not** the shipped baseline;
> the shipped figures are the *shipped-configuration verdict* table further
> below (re-recorded at base `f243089`, RISE-0MWT9SM3M0003GC3).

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

Reproduce the shipped mechanic's armed and disarmed reading in one run (the
disarmed reading is the `--trigger-companion` sweep). The `instantFaceOff`
payload is history and cannot be regenerated: the build gate now resolves that
value to `progressiveFaceOff` with a retirement diagnostic.

```bash
# progressiveFaceOff — armed (default threshold) + disarmed on the same batch
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --trigger-companion \
  --write docs/balance/rising-sweep-250-strategic-player
```

Each payload records the player policy, both thresholds, the weight set, the
measured mechanic, the seed prefix/count, the ruleset flags it ran under — in
the exact command **and** in the structured `generation.ruleset` block
(progression mechanic, support sweep, timeline victory and slot-0 shift) — plus a named in-process reproduction sub-batch
(`reproduction`) that the evidence suite replays seed for seed
(`tests/the-rising/rising-cadence-evidence.test.ts`). A baseline is therefore
readable without interpreting a command string: the block names the ruleset the
figures belong to.

### Reference-player calibration, the calibration ruleset and the shipped-configuration verdict (RISE-0MW3GUBZA009EKRE / RISE-0MWAVDPYP009O77V)

The reference player is a *measuring instrument* for a plausible human, not a
near-optimal solver. The calibration **`hold: 1 → 0.25`** was measured on a
**non-shipped calibration ruleset** — measured when the now-retired
attrition and loser-attenuation flags were both off — chosen so the batch
matched the original 6.66 premise. On that ruleset
the 250-seed `progressiveFaceOff` batch records **0.552 win rate / spread 5.81**
(player 12.88 / adversary 7.07); the `hold: 1` baseline recorded 0.564 / 6.66.

**That 5.81 is not the shipped game.** On the **current feature-flag
configuration** (all defaults on, including the immobility end and the
whole-timeline wall end from RISE-0MW7V58ZP0058NMI — a completed wall now ends
the match, Q2=A — plus the symmetric damage exchange
(RISE-0MWKP0SOS003607R) and the later ordering change) the committed 250-seed
sweeps record:

| Player | Win rate | Player / adversary VP | VP spread | Verdict vs current 1.9 ceiling |
| --- | --- | --- | --- | --- |
| strategic (calibrated, `hold: 0.25`), symmetric damage-exchange + widened contested gate | **0.528** | **17.70 / 16.82** | **0.88** | met |
| legacy-single (non-stacking) | **0.472** | **15.73 / 16.57** | **0.84** | met |

The strategic row was re-measured for the widened contested gate
(RISE-0MY7JYPLR007U5Y6, clean base `2e0bb1e4`); the pre-gate reading of the
same payload was **0.564 / 18.22 / 16.85 / spread 1.37**, and the earlier
damage-exchange re-record (base `f243089`) was 0.524 / 15.92 / 14.52 / 1.40.

The retired arithmetic measured the strategic instrument at **0.744 / 21.69 /
14.57 / spread 7.12** — a breach. The **symmetric damage-exchange ruleset**
(RISE-0MWKP0SOS003607R) re-recorded that sweep
(`docs/balance/rising-sweep-250-strategic-player/`, base `f243089`) at
**0.524 / 15.92 / 14.52 / spread 1.40**, now **inside** the accepted envelope
(win rate ≥ 0.38, VP spread ≤ 1.9 — RISE-0MWT9SM3M0003GC3 AC7). The
**retired** `instantFaceOff` strategic configuration breached on both axes
(**0.908 / 32.84 / 19.40 / spread 13.44**) at its own base `9bda8dba`. That
breach is **resolved by retirement**, not re-baselined: the mechanic is no
longer selectable, so today's shipped reading is the `0.524 / 1.40` row above.
The lever frontier that showed retuning was not viable is
[`instantFaceOff-retune-candidates.md`](./instantFaceOff-retune-candidates.md)
and the ruling is
[`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md)
(RISE-0MWXFK94X0035KEA; no envelope constant relaxed).

The immobility end and the wall end raised the VP totals; on the retired
arithmetic they let the strategic instrument run away (a 7.12 spread). The
**≤ 6.0** re-baselined ceiling is **retired as a shipped-game ceiling** (it is the
non-shipped calibration ruleset's historical bar). The **current accepted**
ceiling remains a win-rate floor **0.38** and a VP-spread ceiling **1.9**
(producer ruling A, RISE-0MVZEOVQG0075XSU), which supersedes the 0.40–0.60 /
≤ 1 retune envelope. On the shipped configuration the strategic `progressiveFaceOff`
spread is now inside 1.9; the `instantFaceOff` breach is **closed by
retirement** (see
[`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md)).
The legacy rebalance item
**RISE-0MWC9J1OD001CT26** is retained for the historical record; its
`progressiveFaceOff` concern is resolved by the rules change. The figures above
track the committed payloads — those are authoritative if a later re-record
moves them.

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
and in the decision record; **no lever ships**. At the time of that park decision
(2026-11-14, retired arithmetic) the strategic spread was **7.12** against the
1.9 ceiling; the shipped symmetric damage-exchange ruleset later re-recorded it
at **1.40 (met)** — see the *shipped-configuration verdict* table above
(RISE-0MWT9SM3M0003GC3).

Committed evidence:

- [`rising-sweep-250-strategic-baseline/`](./rising-sweep-250-strategic-baseline/confirmed-clock-cadence.md)
  — pre-calibration baseline on the calibration ruleset (`hold: 1`, base
  `69cebd9`): 56.4% win rate, spread 6.66.
- [`rising-sweep-250-strategic-player-calibrated/`](./rising-sweep-250-strategic-player-calibrated/confirmed-clock-cadence.md)
  — calibrated sweep on the calibration ruleset (`hold: 0.25`): 55.2% win rate,
  spread 5.81.
- [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)
  — the **current-configuration** strategic sweep. The pre-exchange payload
  (base `de13142`) measured 0.744 win rate, VP 21.69 / 14.57, spread **7.12**
  (breach); the **regenerated** payload under the symmetric damage-exchange
  ruleset (base `f243089`) measured **0.524**, VP **15.92 / 14.52**, spread
  **1.40** (met — RISE-0MWT9SM3M0003GC3). It was re-measured again after the
  68-card retune (`f0f1966b`: 0.564 / 1.37) and for the **widened contested
  gate** (RISE-0MY7JYPLR007U5Y6, base `2e0bb1e4`): the current reading is
  **0.528**, VP **17.70 / 16.82**, spread **0.88** (met).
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

The calibration-ruleset figures (6.66 / 5.81) were measured on the historical
tree with the now-retired `VITE_RISING_FACE_OFF_ATTRITION` and
`VITE_RISING_FACE_OFF_LOSER_ATTENUATION` flags off. Those flags no longer exist,
so the exact batch cannot be re-run on the current tree; the committed
`rising-sweep-250-strategic-baseline/` and
`rising-sweep-250-strategic-player-calibrated/` reports are the record of it.
The current-configuration sweeps below are the reproducible ones.

Reproduce the **current-configuration** sweeps (all default flags on — the game
that ships). Each command is copied verbatim from the payload's
`generation.command`, so replaying it rewrites the figures the tables above
quote:

```bash
# strategic — the shipped measuring instrument (payload base f243089)
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --trigger-companion --write docs/balance/rising-sweep-250-strategic-player
```

The non-stacking floor (`rising-sweep-250-legacy-single/`) is a **historical**
payload: it was measured at base `6dc17bf` on a dirty tree, before the exchange,
and its own `generation.command` cites the retired
`VITE_RISING_FACE_OFF_ATTRITION` / `VITE_RISING_FACE_OFF_LOSER_ATTENUATION`
flags, so that exact batch cannot be replayed on the current tree. The committed
payload is the record of it (see the note above).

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
  — the **retired** `instantFaceOff` re-baseline (base `959c84a`, that
  mechanic's era history): 0.948 win rate, VP 51.72 /
  26.00, ends split 101 / 149, **1 044 / 2 186 retires**.
- [`retire-cadence-decision.md`](./retire-cadence-decision.md) — the accepted
  decision, the before/after table, the rejected alternatives and the residual
  risks.

Reproduce the shipped mechanic's payload (the committed payloads pin the legacy
slot-0 shift the historical strategic baselines were measured under). The
`instantFaceOff` twin is history: its build value is retired and cannot be
regenerated, and both commands also cite the retired attrition flags.

```bash
VITE_RISING_SLOT0_SHIFT=true VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_ATTRITION=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --trigger-companion --write docs/balance/rising-sweep-250-retire-parity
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

The shipped mechanic and the retired one are both committed as generated
evidence (never hand-edited), beside the baseline they sweep. The
`instantFaceOff` payload is history and cannot be regenerated:

- [`rising-sweep-250-strategic-player-sensitivity/`](./rising-sweep-250-strategic-player-sensitivity/weight-sensitivity.md)
  — `progressiveFaceOff`.
- [`rising-sweep-250-strategic-player-sensitivity-instantFaceOff/`](./rising-sweep-250-strategic-player-sensitivity-instantFaceOff/weight-sensitivity.md)
  — `instantFaceOff` (retired; historical payload).

```bash
# progressiveFaceOff — the declared default vector plus every weight at x0.5/x2
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic --weight-sensitivity \
  --write docs/balance/rising-sweep-250-strategic-player-sensitivity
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
259–326 deep-contest placements (default cell 6.7% / 317), and the retired
`instantFaceOff` (its own era's payload) spans 3.8–14.5% and 101–336 (default
cell 13.8% / 312). Under `instantFaceOff`
`tempox0.5` and `handScarcityx2` fall below the declared parity band (half the
default cell's stacking rate and hits) — halving the per-extra-card reward and
doubling the per-card cost suppress the same stacking trade-off from opposite
sides. The other weights move the figures only slightly, and the two `hold` cells
are identical under `instantFaceOff` because the durability term is published as
`0` there. The verdict is therefore "the finding exists everywhere; its magnitude
is materially weight-dependent", and the baseline above should be quoted as a
range, not a point, until the `tempo`/`handScarcity` balance is itself re-derived.

### Ruleset selection

A sweep always measures the **build-resolved** ruleset: there is no `--ruleset`
flag, just as there is no `--mechanic` flag. The symmetric damage exchange is
part of the shipped rules and is **not** a build flag, so every sweep — old or
new — plays it. The retired `VITE_RISING_FACE_OFF_ATTRITION` and
`VITE_RISING_FACE_OFF_LOSER_ATTENUATION` flags no longer exist in the code;
setting either is ignored, and a committed report that records one is
historical evidence, not a description of the current build. The replacement
decision is recorded in
[`face-off-damage-exchange-decision.md`](./face-off-damage-exchange-decision.md).
The live build flags a sweep still resolves are the progression mechanic, the
support sweep, the timeline victory and the slot-0 shift.

### Attrition sweep evidence — historical flag-on baseline (RISE-0MVXY8MJB002LFJ8)

> Historical evidence: this batch was measured under the retired attrition
> flag, before the symmetric damage exchange replaced it. The figures are
> retained as history; the flag no longer exists and the current build plays
> the exchange described in
> [`face-off-damage-exchange-decision.md`](./face-off-damage-exchange-decision.md).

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
  base commit `255132a` with `--compare` so the then-selectable `instantFaceOff`
  was measured on the same batch (retained history).
- The **accepted cadence targets** the unit suite pins are recorded in the
  decision and asserted in the restored cadence-bands spec
  (`tests/the-rising/TheRisingCadenceBands.test.ts`, RISE-0MWX1XQJH001NUUY — see
  ["Cadence bands — restored and pinned by the suite"](#cadence-bands--restored-and-pinned-by-the-suite-rise-0mwx1xqjh001nuuy)).
  On the
  committed 250-seed batch, `last-slot` ≥ 90% (measured 97.2%), deck exhaustion
  ≤ 10% (measured 2.8%), **zero** `clock-1916` ends, ≤ 8 discards per side per
  match (measured 3.76 / 3.62) and ≤ 60 average player turns (measured 42.09).
  **The `last-slot` end itself is retired** (RISE-0MW7V58ZP0058NMI): a completed
  whole-timeline wall or full immobility now ends a match, so every `last-slot`
  share quoted in this record is historical.
  **These bands were re-baselined for the current tree** by the
  [unplayable-discard policy](#unplayable-discard-policy--measured-re-baselined-and-envelope-accepted-rise-0mvttts5l0089fbm--rise-0mvwie76a007sc4k--rise-0mvzeovqg0075xsu)
  — `last-slot` ≥ 85%, deck exhaustion ≤ 15%, ≤ 14 discards per side per match
  and ≤ 85 average player turns — so the figures above are the coexistence-era
  record, not today's targets. **Those bands are themselves superseded history**
  (the `last-slot` end was retired and the 250-seed batch re-measured); today's
  pins are in
  ["Cadence bands — restored and pinned by the suite"](#cadence-bands--restored-and-pinned-by-the-suite-rise-0mwx1xqjh001nuuy)
  below.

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
- **Win-rate and VP-spread bounds — now pinned** (RISE-0MWX1XQJH001NUUY). The
  record proposed a win-rate band **0.30 ≤ win rate ≤ 0.48** (measured 0.380) and
  a VP-spread ceiling **≤ 2.6** (measured 1.87); both figures were re-measured on
  the post-purge tree, so the pinned bands are **0.44 ≤ win rate ≤ 0.64**
  (measured **0.540**) and an absolute VP-spread ceiling **≤ 1.3** (measured
  **0.58**, the player 10.86 against the adversary 11.44). The proposed band is
  kept above as history; the derivation, headroom and provenance are in
  ["Cadence bands — restored and pinned by the suite"](#cadence-bands--restored-and-pinned-by-the-suite-rise-0mwx1xqjh001nuuy).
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

## Cadence bands — restored and pinned by the suite (RISE-0MWX1XQJH001NUUY)

The accepted cadence of the committed 250-seed batch is a **test again, not a
note.** The RISE-0MWKP0SOS003607R test purge deleted the two suites that
re-drove the batch, so the envelope this directory describes as "pinned by the
suite" stopped being enforced. It is restored in
[`tests/the-rising/TheRisingCadenceBands.test.ts`](../../tests/the-rising/TheRisingCadenceBands.test.ts),
which re-drives the batch once per file on the recorded provenance
(`progressiveFaceOff`, `--player-policy legacy-single`) and fails the dev-push
gate when the end mix, the discard volume, the match length, the win rate or the
VP spread leaves its band.

- **Evidence:**
  [`rising-sweep-250-progressiveFaceOff-cadence-pin/`](./rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.md)
  — the fresh measurement the bands are derived from, re-measured at base commit
  `2e0bb1e4` by `scripts/rising-cadence-report.ts` (the widened contested-gate
  re-measurement also left the figures byte-identical), with its JSON twin. Like
  every sweep in this directory it is generated, never hand-edited.
- **Post-moment re-measurement (RISE-0MX0J5XKM009W3CA):** the batch is
  **figure-only** (no moments composed), so the moment rules are inert in it and
  every measured figure is byte-identical to the pre-change baseline (`f0f1966b`).
  No band moved, was widened or narrowed; the moment-driven movement is recorded
  by the moment-aware sweeps in
  [`moment-cadence-rebaseline-observation.md`](./moment-cadence-rebaseline-observation.md).
- **Reproduce** (one batch, ~7 minutes on a quiet host — the length the
  immobility end implies; the `vite.config.ts` timeout already covers it) — the
  payload's recorded command:

  ```bash
  VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
  VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
    npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
    --seed-prefix rising-sweep --player-policy legacy-single --one-ply \
    --write docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin
  ```

- **What the fresh measurement records** (250 seeds, `progressiveFaceOff`,
  `legacy-single`, base commit `2e0bb1e4`): **142** matches end by immobility
  (`deck-exhausted`, 56.8%) and **108** on the completed wall
  (`timeline-control`, 43.2%); **0** `masked-stall`, `stuck`, `turn-cap` or
  illegal-transition outcomes; **24.19 / 26.28** discards per side per match
  (6047 / 6569); **183.42** average player turns (p50 222, p90 237, max 250);
  player win rate **0.472** (118 wins, 34 of them level match-level standings —
  ties count as wins, decision D2); average VP **12.10** player against
  **13.35** adversary, a spread of **−1.25**.
- **The pinned bands** (`ACCEPTED_CADENCE_TARGETS`, one documented constant per
  band):

  | Pinned target | Band | Measured `2e0bb1e4` | Headroom |
  | --- | --- | --- | --- |
  | `minDeckExhaustedShare` | ≥ 0.45 | 0.568 | −0.12 |
  | `maxDeckExhaustedShare` | ≤ 0.70 | 0.568 | +0.13 |
  | `maxDiscardsPerSidePerMatch` | ≤ 35 | 24.19 / 26.28 | ≈1.3× |
  | `maxAverageTurns` | ≤ 230 | 183.42 | ≈1.2× |
  | `minWinRate` / `maxWinRate` | 0.44 ≤ win rate ≤ 0.64 | 0.472 | −0.03 / +0.17 |
  | `maxAverageVpSpread` (absolute) | ≤ 1.8 | 1.25 | +0.55 |

  The deck-exhaustion band is two-sided because the two rule-driven ends sum to
  the whole batch: a ceiling on the immobility share pins the completed-wall
  remainder at the same time. `maxAverageVpSpread` bounds the **absolute**
  player−adversary gap because the fresh measurement has the player *behind*, so
  a signed one-sided ceiling would not catch a drift the other way.
- **What this is not:** a balance position. The accepted envelope stays the
  producer's (ruling A, RISE-0MVZEOVQG0075XSU — win-rate floor **0.38**,
  VP-spread ceiling **1.9**), and the fresh measurement lands inside it
  (0.472 ≥ 0.38; |−1.25| ≤ 1.9), so this re-baseline carries **no** producer
  decision. The test bands are deliberately wider than the measurement so
  ordinary content and strength changes do not churn the suite; a measurement
  outside a band is a new balance item and a fresh sweep, never a band widened
  inside the suite.
- **Configuration caveat (coverage gap, recorded).** The pin measures the
  `legacy-single` reference player — the configuration every cadence figure in
  this directory was measured with, so the figures stay comparable. The shipped
  `strategic` opponent is **not** guarded by a cadence band: pinning it is a
  second 250-seed batch and a second band set, carried as a follow-up rather
  than folded silently into this pin.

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
  explicitly says any further slip fails the envelope. The **retired**
  `instantFaceOff` measured **0.580** (inside) in that same era. The split is
  **not** the cause: its own measured step is
  win 0.500 → 0.516 (+1.6 pp); the final-tree fall belongs to the unplayable-
  discard policy (RISE-0MVWIE76A007SC4K, 0.516 → 0.380) and the widened adult
  window (RISE-0MVXW2HRT000GO5E, 0.380 → 0.348).
- [`rising-sweep-250-progressiveFaceOff-final-tree/`](./rising-sweep-250-progressiveFaceOff-final-tree/confirmed-clock-cadence.md)
  — the accepted final-tree 250-seed `progressiveFaceOff` sweep (base commit
  `fc36b55`): win rate **0.348**, VP **9.64 / 8.94**, **67.97** player turns,
  **9.04 / 8.71** discards per match, zero `stuck`/`masked-stall`/illegal
  transitions.
- [`rising-sweep-250-instantFaceOff-final-tree/`](./rising-sweep-250-instantFaceOff-final-tree/confirmed-clock-cadence.md)
  — the **retired** `instantFaceOff` final-tree 250-seed sweep (base commit
  `fc36b55`, that mechanic's era history): win rate **0.580**, VP **10.26 / 9.92**,
  **69.50** player turns, zero dead-ends.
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

Reproduce the shipped mechanic's final-tree payload per build (there is no
`--mechanic` flag). The `instantFaceOff` twin is history: its build value is
retired and cannot be regenerated.

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --write docs/balance/rising-sweep-250-progressiveFaceOff-final-tree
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
  `--compare` so the then-selectable `instantFaceOff` was on the same batch)
  plus
  `pre-change-baseline-4476026.json`, the same batch measured on the tree before
  the epic's first slice.
- [`rising-sweep-250-instantFaceOff-ai-contest/`](./rising-sweep-250-instantFaceOff-ai-contest/confirmed-clock-cadence.md)
  — the same pair for the retired `instantFaceOff` (historical payload).
- **Headline, before → after (same 250 seeds).** `progressiveFaceOff` is
  **unchanged** — win rate (ties count as wins) **0.348 → 0.348**, average VP
  **9.64 / 8.94** both sides of the change, discards per side **9.04 / 8.71 →
  9.04 / 8.71**, average player turns **67.97 → 67.97**, end mix **217 `last-slot`
  / 33 deck-exhaustion → the same** — because the trigger fires **zero** times on
  the batch (the harness's reference player never stacks). The retired
  `instantFaceOff` (its own era's payload) moves **0.508 → 0.484** win rate, VP **9.38 / 9.64 → 9.36 / 9.80** (spread
  0.26 → 0.44), discards **9.70 / 10.48 → 9.82 / 10.50**, turns **65.35 → 65.62**,
  end mix **250 `last-slot` / 0 → the same**; that movement belongs to the
  **whole-play contest pricing** of single-card contests, not to the trigger.
- **Envelope.** The item's **0.40–0.60** / **≤ 1** envelope was met in that era
  by `instantFaceOff` (0.484 / 0.44) and **breached on the win-rate floor by
  `progressiveFaceOff` (0.348 / 0.70) — a pre-existing breach, unchanged by this
  change and already recorded at `fc36b55`**, and also below the producer's
  superseding ruling-A floor of **0.38**. Follow-ups opened and linked:
  **RISE-0MW3GUBZA009EKRE** (balance), **RISE-0MW3GUJUA000XKGB** (the reference
  player never stacks, so the trigger is unmeasurable) and
  **RISE-0MW3GUQKX004W74K** (wire the denial branch into the ladder).

## Adversary design record — the reply-aware planner (RISE-0MWNER7RZ0052BCO)

- [`../ai-adversary-design.md`](../ai-adversary-design.md) — the design record
  for the *Improve AI* epic (child RISE-0MWO54KBZ0042Y50): where victory points
  come from on each progression mechanic and under the wall, the diagnosed
  weaknesses of the shipped one-ply ladder (no opponent model, one-ply horizon,
  draw-while-legal precedence, static weights), and the bounded deterministic
  reply-aware expectimax this epic ships — its depth (3 plies), branching
  (8 / 6 / 8 beams) and per-decision visit budget (512), the leaf evaluator and
  the public-information reply model, the fairness/determinism contract, and the
  recycle boundary. It is a **design** record, not evidence: the figures it
  quotes are the committed sweeps linked below, and it changes no rule until
  the epic's policy slices land.

### AI-strength "before" baseline and the search-cost instrument (RISE-0MWO54L3Z008CRAN)

The epic's strength claim is only credible if the search's cost is measured on
**the same instrument** as its strength, and the "before" numbers are captured
on the current tree. The cadence report now carries a `searchCost` block — nodes
visited per searched decision (mean / p50 / p90 / max), the per-decision visit
budget, and the sweep wall-clock with the machine and seed count it was measured
on — folded from the harness's own per-match records, never timed a second time.
The unchanged one-ply policy takes no searched decision, so the before payload
records **zeros** for the search (never a missing figure) and a real wall-clock.

- [`rising-sweep-250-ai-before/`](./rising-sweep-250-ai-before/confirmed-clock-cadence.md)
  — the shipped `progressiveFaceOff` before baseline (base `740074ec`): **0.544**
  win rate (136/250, a 1.6-point move from the `0.528` retire-parity baseline —
  within the 250-seed batch's sampling noise), search cost **zero** (no searched
  decision today), sweep wall-clock recorded on the named machine over 250 seeds.
- The retired `instantFaceOff` mechanic has **no** before baseline: its committed
  retire-parity payload (`0.948`) stands as frozen history and cannot be
  regenerated (see
  [the retired mechanic](#the-retired-mechanic--breach-resolved-by-retirement)).

### AI-strength retune — draw-while-legal restored, search retained (RISE-0MWO54MO6002FTJP)

- [`ai-strength-retune-decision.md`](./ai-strength-retune-decision.md) — the
  retune child's record: the integration child's draw-while-legal retirement
  collapsed the shipped mechanic to a **0.983** player win rate (the search does
  not model the draw), so the retune **restores** the precedence and retains the
  search and reply-model weights at their measured defaults.
- [`rising-sweep-250-ai-retune/`](./rising-sweep-250-ai-retune/confirmed-clock-cadence.md)
  — the accepted `progressiveFaceOff` sweep (base `a2c47e05`): **0.540** win rate,
  **18.12 / 17.79** VP (spread **0.33**), search configured (5,616 decisions,
  mean 18.68 visits, max 240, never at the 512-visit budget), wall-clock
  recorded.

### AI-strength re-baseline — accepted evidence and handoff (RISE-0MWO54N2P001MV2D)

- [`ai-strength-2026-12-17.md`](./ai-strength-2026-12-17.md) — the epic's final
  decision note: the before/after figures on the shipped mechanic, the numeric
  envelope check (win rate ≥ 0.38, VP spread ≤ 1.9, unchanged), the
  `instantFaceOff` retirement recorded plainly, and the policy-only diff audit
  (the epic's source changes are `TheRisingAdversary.ts`,
  `TheRisingAdversarySearch.ts` and `rising-cadence-report.ts` — no rule,
  resolver, gate, state, progression or card-data edit).

### AI-strength audit revision — epoch alignment and stack strength (RISE-0MWNER7RZ0052BCO, 2026-12-19)

- [`ai-strength-2026-12-19.md`](./ai-strength-2026-12-19.md) — the producer's
  manual-review rejection of the delivered policy (spreading cards thin; recent
  cards parked in early slots) and the policy-only revision that answers it: the
  acting play's placement score at every ply (`REPLY_PLACEMENT_WEIGHT`), the
  asymmetric early-band epoch penalty (`EARLY_DATE_FIT_PENALTY`), and the convex
  force-concentration term (`CONCENTRATION_WEIGHT`). It re-baselines the accepted
  evidence at player win rate **0.520**, VP **18.46 / 17.25** (spread **1.21**),
  inside the unchanged envelope (win rate ≥ 0.38, VP spread ≤ 1.9) and the
  40–60% target band.
- [`rising-sweep-250-ai-epoch/`](./rising-sweep-250-ai-epoch/confirmed-clock-cadence.md)
  — the accepted `progressiveFaceOff` sweep (base `490e636b`): **0.520** win
  rate, search max **255** visits under the 512-visit budget (never at budget),
  sweep wall-clock **828 s** over 250 seeds, plus the placement-quality block
  recording the epoch-band share (0.4722 exact) and own-stack extensions
  (0.1279).

## Contested-stack rule — measured, inert on the accepted cadence, accepted (RISE-0MVXY5DBT008L75K)

- [`contested-stack-rule-balance-decision.md`](./contested-stack-rule-balance-decision.md)
  — the balance sweep and decision for the contested-stack rule
  (`RISE-0MVWXDQ16003427T`, producer decision A), which lets one play into a
  **contested** slot carry cards that never coexisted with each other. **Decision:
  accept, no retune** — the rule only acts on a **multi-card** play into a
  contested slot, and the accepted cadence is measured on the single-card
  `legacy-single` player, which never makes one.
- [`rising-sweep-250-contested-stack-rule/`](./rising-sweep-250-contested-stack-rule/confirmed-clock-cadence.md)
  — the post-rule 250-seed sweep (`legacy-single`, base `59262bec`), which
  reproduces the live-pinned accepted cadence
  (`TheRisingCadenceBands.test.ts`) exactly: win rate **0.496**, absolute VP
  spread **0.54**, average player turns **188.63**, deck-exhaustion share
  **0.608**.
- [`rising-sweep-250-contested-stack-rule-batch-fix/`](./rising-sweep-250-contested-stack-rule-batch-fix/confirmed-clock-cadence.md)
  — the `-batch-fix` twin: the same 250 seeds replayed on the pre-rule commit
  `ad4e0d7b` (`legacy-single`), which reproduces the committed unplayable-discard
  baseline (`0.380 / 1.87 / 68.35`) and shows the movement from the named
  strength-pass baseline (`0.408 / 2.89 / 39.72`) is intervening drift, not the
  rule.
- [`rising-sweep-250-contested-stack-rule-strategic/`](./rising-sweep-250-contested-stack-rule-strategic/confirmed-clock-cadence.md)
  — the stacking (`strategic`) profile, the only configuration that exercises
  the rule (1056 multi-card plays, 356 contest stacks); it reproduces the
  committed `rising-sweep-250-strategic-player` (`c729b297`) exactly
  (**0.544 / 1.91 / 172.94**) and sits inside the accepted win-rate envelope.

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

## The 68-card deck and its retune (RISE-0MXVURZJ8006UWA7)

- [`pat-nally-deck-growth-retune-decision.md`](./pat-nally-deck-growth-retune-decision.md)
  — adding the Pat Nally / W. E. Forster pair grew both decks to 68 cards and
  moved the pinned one-ply strategic reading from 0.544 / 1.91 to 0.600 / 3.15
  (outside the 2.0 VP-spread ceiling). Two within-chapter swaps — Pat Nally
  2 → 3 with Charles Stewart Parnell 3 → 2 in `fenians-land-war-home-rule`,
  and Felim O'Neill of Kinard 2 → 3 with Richard Talbot, 1st Earl of
  Tyrconnell 3 → 2 in `plantation-cromwell` — restore the reading to
  **0.564 / 1.37** on the pinned one-ply instrument (1.97 on the 1,000-seed
  batch), **0.548 / 1.03** on the shipped reply-aware AI, and 0.472 / 1.25 on
  the `legacy-single` cadence pin. The shipped-AI reading for the retuned
  68-card deck is committed in
  [`rising-sweep-250-ai-epoch-deck-68/`](./rising-sweep-250-ai-epoch-deck-68/confirmed-clock-cadence.md);
  no envelope constant changed.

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
- [`rising-sweep-250-progressiveFaceOff-cadence-pin/`](./rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.md)
  — the fresh 250-seed sweep the **restored cadence bands** are derived from
  (RISE-0MWX1XQJH001NUUY), re-measured at base commit `2e0bb1e4` with
  `--player-policy legacy-single`; the post-moment re-measurement
  (RISE-0MX0J5XKM009W3CA) is recorded in
  [`moment-cadence-rebaseline-observation.md`](./moment-cadence-rebaseline-observation.md).
  Details in
  ["Cadence bands — restored and pinned by the suite"](#cadence-bands--restored-and-pinned-by-the-suite-rise-0mwx1xqjh001nuuy)
  above.
- [`rising-sweep-250-key-moments/`](./rising-sweep-250-key-moments/key-moments.md)
  — the **key-moments 1–2 strength-range** balance sweep
  (RISE-0MWJ74OJI001RR53): a same-seed A/B of a figure-only **baseline arm**
  against a **moments arm** (both sides' composed decks, the shipped
  moment-aware adversary and the reference player's own moments) that measures
  the five documented considerations — tie / mutual-destruction interaction,
  the damage exchange, VP inflation and removal rate for `−N` reductions, and
  adversary fairness (including the **adversary's own** moment plays and the
  figures it targeted, split per side rather than aggregated across both sides).
  Generated by
  [`scripts/rising-moments-sweep.ts`](../../scripts/rising-moments-sweep.ts);
  the decision note is recorded on the work item. The committed payload was
  measured before the retire **advantage gate** shipped, so its reproduce
  command pins `--retire-advantage-threshold 0`.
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

The **retired** disposal mechanic, `instantFaceOff` (RISE-0MVN2V6YO002AHL4),
reused the immediate cadence and the `progressiveFaceOff` end condition, so its
cadence is read the same way — turns to end, the end-reason split (deck
exhaustion vs timeline control), immediate face-offs, timeline shifts and the
resolved
face-off count — with its
disposal rule (every resolved card leaves the board: the loser to its owner's
discard pile, the winner to the bottom of its owner's draw deck) recorded
separately, alongside the adversary's deliberate sacrifices. It is no longer
selectable; the payloads below are that mechanic's era history.

### `instantFaceOff` — 250-seed validation sweep (retired; historical evidence)

- [`rising-sweep-250-instantFaceOff/`](./rising-sweep-250-instantFaceOff/confirmed-clock-cadence.md)
  — the validation sweep: the same committed 250-seed batch under the now-retired
  `instantFaceOff`, regenerated under the shipped support/damage/tie ruleset
  (RISE-0MWKP0SOS003607R; regeneration RISE-0MWY6L29O008OJ8P). Every match
  terminated cleanly — no deadlock, illegal transition or masked stall — and the
  same table measured both mechanics in one run (`--compare`) for the
  like-for-like pacing decision of that era.

This payload cannot be regenerated: the build gate now resolves
`VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff` to `progressiveFaceOff` with a
retirement diagnostic, so a re-run would measure the shipped mechanic. The
committed report stays as the mechanic's era history.

The regenerated report names its base commit as `9bda8dba`: it was measured on
the shipped tree after the symmetric damage-exchange rules replacement
(RISE-0MWKP0SOS003607R). The sibling `-ai-contest/`, `-final-tree/` and
`-retire-parity-instantFaceOff/` payloads are historical measurement records at
their own base commits and are not regenerated here.

> **Historical columns.** The `latestDeath` column below is historical — recorded
> under the removed mechanic; retained as removal evidence — and is shown only
> for the like-for-like pacing comparison. No build can play it any more
> (removed by RISE-0MVRZKAKN002SFWM). The `instantFaceOff` column is
> **likewise historical**: that mechanic is retired (not retuned), so no build
> can play it either, and its figures are that era's record. Neither column's
> figures are regenerable.

| Metric (same 250 seeds) | `latestDeath` (historical) | `progressiveFaceOff` | `instantFaceOff` (retired, historical) |
| --- | --- | --- | --- |
| Average player turns per match | 147.10 | 164.32 | 239.61 |
| Average immediate face-offs per match | 0.00 | 30.18 | 43.64 |
| Average timeline shifts per match | 0.00 | 0.00 | 0.00 |
| Ends by deck exhaustion | 146 | 118 | 124 |
| Player win rate (ties count as wins) | 68.4% | 54.0% | 76.0% |
| Average victory points: player / adversary | 9.36 / 7.35 | 10.86 / 11.44 | 22.46 / 19.35 |
| Winners replayed from the deck bottom | 0 | 0 | 2053 |
| Deliberate adversary sacrifices | 0 | 0 | 3311 |

**Observed pacing (that era).** Under the then-shipped ruleset the disposal
version was the longer of the two: 239.6 vs 164.3 player turns (~1.5×) because
every resolved slot emptied and had to be refought, which also raised its
conflict density (43.6 vs 30.2 immediate face-offs per match). Neither mechanic
shifted the timeline on that batch (both 0.00), and both were end-clean. The
disposal's end mix was split between deck exhaustion (124) and a completed
whole-timeline wall (126). The face-off figures here predate the retirement of
the `+1` chronological placement bonus (RISE-0MVTU0HG7002DZWM), so no figure
above measures it.

> **Same-run comparison (that era).** Both then-selectable mechanics were measured
> in this one `--compare` run over the same committed seeds, so the ordering was
> like-for-like at a single base commit (an earlier cross-run figure at
> `3745c46` measured a pre-regeneration tree and is superseded by this batch).
> The `instantFaceOff` half of the comparison is retained history: the mechanic
> is retired and cannot be re-measured.
> The AI-dependent cadence ordering is recorded here rather than asserted as a
> test constant: the AC2 assertion in
> `tests/the-rising/TheRisingMechanicCadence.test.ts` was removed with
> RISE-0MW4XICXH006AEVS, which keeps only the suite's AI-invariant clean-sweep
> and determinism checks. That suite is still live — it was re-pointed to the
> symmetric damage-exchange regeneration (`rising-sweep-250-strategic-player`)
> by RISE-0MWT9SM3M0003GC3 — while the accepted 250-seed `progressiveFaceOff` /
> `legacy-single` cadence bands are pinned separately in
> `tests/the-rising/TheRisingCadenceBands.test.ts` (RISE-0MWX1XQJH001NUUY).

**Two producer questions, recorded not tuned** (the disposal questions are
answered by the retirement — the mechanic is no longer shipped):

1. **Winner recycling is observable on the shipped 66-card roster.**
   A winner is appended to the *bottom* of its owner's deck (drawn last), and
   the committed `rising-sweep-250-instantFaceOff/` report records **2053**
   face-off winners returned and drawn again across **157 of 250** committed
   seeds (18.8% of resolved face-offs; regenerated under the shipped
   support/damage/tie ruleset by RISE-0MWY6L29O008OJ8P, superseding the stale
   pre-ruleset `replayedWinners: 0`). The mechanism is proven end to end by a
   shallow-deck seeded spec,
   [`tests/the-rising/TheRisingInstantFaceOffReentry.test.ts`](../../tests/the-rising/TheRisingInstantFaceOffReentry.test.ts)
   (restored by **RISE-0MWXFYXX90099RYM** after the RISE-0MWKP0SOS003607R test
   purge — the cadence-bands restoration RISE-0MWX1XQJH001NUUY is a different
   item): a winner returned within the match and was replayed, and it is not a
   stall. The recycling is observable wherever a seed draws deep enough to reach
   the appended winner.
2. **The disposal favoured the player** in that era. The player win rate (76.0%,
   match-level ties counted as wins) was materially above `progressiveFaceOff`
   (54.0%), and the victory-point totals (22.46 / 19.35) were the widest of the
   then-measured mechanics. This is part of why the mechanic was retired rather
   than retuned: the ruling is recorded in
   [`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md).

The adversary's strategic sacrifice is **exercised**, not dormant: 3,311
deliberate sacrifices across 249 of the 250 seeds, each a losing, coexisting
contest the policy chose because the removal was worth more than the card given
up — and zero such placements under `progressiveFaceOff`, whose policy has no
sacrifice objective.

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

## Final chance — wall survival and break measurement (RISE-0MXDQLJRM005PFF3)

- [`final-chance-survival-observation.md`](./final-chance-survival-observation.md)
  — the **observation record** for the final-chance rule
  (**RISE-0MX1TBYQ4005NWI3**): a completed whole-timeline wall is a near-win the
  opponent can answer with one final turn. It reports the granted / broken /
  survived counts **and rates** (break rate = broken/granted, survival rate =
  survived/granted) for four committed arms — 250 and 1,000 seeds, armed and
  with the wall off — plus the per-match grant distribution, the
  wall/break/rebuild loop evidence and the VP-spread stability verdict against
  the re-baselined **2.0** ceiling. **No rule, VP value, face-off or wall value
  is retuned in that item.**
- [`rising-sweep-250-final-chance/`](./rising-sweep-250-final-chance/confirmed-clock-cadence.md)
  — 250-seed armed sweep: **264** chances granted, **113** broken (**42.8%**),
  **151** survived (**57.2%**); 63 matches granted more than one (max 6); VP
  17.70 / 16.82 (**spread 0.88**, inside 2.0).
- [`rising-sweep-250-final-chance-wall-off/`](./rising-sweep-250-final-chance-wall-off/confirmed-clock-cadence.md)
  — 250-seed wall-free baseline (`VITE_RISING_TIMELINE_VICTORY=false`): zero
  final chances by construction, all 250 matches end on deck exhaustion; VP
  26.14 / 22.97 (**spread 3.17**, the baseline without the rule, not the shipped
  game).
- [`rising-sweep-1000-final-chance/`](./rising-sweep-1000-final-chance/confirmed-clock-cadence.md)
  — 1,000-seed armed sweep: **1125** chances granted, **518** broken
  (**46.0%**), **607** survived (**54.0%**); 258 matches granted more than one
  (max 8); VP 17.85 / 16.57 (**spread 1.28**, inside 2.0).
- [`rising-sweep-1000-final-chance-wall-off/`](./rising-sweep-1000-final-chance-wall-off/confirmed-clock-cadence.md)
  — 1,000-seed wall-free baseline: zero final chances by construction, all 1,000
  matches end on deck exhaustion; VP 26.75 / 22.65 (**spread 4.10**).

**Verdict.** A completed wall is answered roughly **one time in two**
(42.8% at 250 seeds, 46.0% at 1,000 — the rate is stable with batch size), and
the wall/break/rebuild loop is present but bounded (max 8 grants in a match,
every match ending on deck exhaustion or a surviving wall, zero masked stalls,
`stuck` or `turn-cap`). The armed configuration stays **inside the 2.0
VP-spread ceiling** at both 250 (0.88) and 1,000 (1.28) seeds, so the
re-baseline is stable; the wall-off arms breach it because matches run to deck
exhaustion without the wall, which is what the rule changes rather than a
shipped-game verdict. This section is **measurement only** — a retune remains a
separate decision.

The four arms were re-measured for the widened contested gate
(RISE-0MY7JYPLR007U5Y6, base `2e0bb1e4`); the pre-gate reading was 41.9% /
43.3% break at 250 / 1,000 seeds, and the full before/after is in
[`contested-slot-gate-widened-cadence-decision.md`](./contested-slot-gate-widened-cadence-decision.md).

Reproduce any arm from its record; the 250-seed armed arm is:

```bash
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true \
VITE_RISING_TIMELINE_VICTORY=true \
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --write docs/balance/rising-sweep-250-final-chance
```

## Widened contested gate — corpus re-measurement (RISE-0MY7JYPLR007U5Y6)

- [`contested-slot-gate-widened-cadence-decision.md`](./contested-slot-gate-widened-cadence-decision.md)
  — the **decision record** for the re-measured corpus: the widened contested
  gate (**RISE-0MY67343I006PUSX**) requires every card of a contested play to
  coexist with **every** member of the opposing stack, so contests the gate used
  to admit are now refused and the committed evidence sweeps play differently.
  The full before/after figures (nine payloads, clean base commit `2e0bb1e4`) are
  recorded there.
- **Headline movement** (same 250 seeds, `progressiveFaceOff`, strategic
  player): win rate **0.564 → 0.528**, VP **18.22 / 16.85 → 17.70 / 16.82**
  (spread **1.37 → 0.88**), turns **170.65 → 174.74**, deck-exhaustion ends
  **92 → 99**; the final-chance arms move from **41.9% / 43.3%** to
  **42.8% / 46.0%** break rate at 250 / 1,000 seeds. The `legacy-single`
  cadence pin is unchanged (it never stacks), so the pinned cadence bands are
  **not** re-tuned and remain satisfied. Every accepted envelope still holds
  (win rate ≥ 0.38; VP spread ≤ 2.0); no rule or weight changed in this item.
- **Re-measured evidence** (each payload regenerated with its recorded command,
  `.json` + `.md` twins together, all recording base commit `2e0bb1e4`):
  [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md),
  [`rising-sweep-250-final-chance/`](./rising-sweep-250-final-chance/confirmed-clock-cadence.md),
  [`rising-sweep-250-final-chance-wall-off/`](./rising-sweep-250-final-chance-wall-off/confirmed-clock-cadence.md),
  [`rising-sweep-1000-final-chance/`](./rising-sweep-1000-final-chance/confirmed-clock-cadence.md),
  [`rising-sweep-1000-final-chance-wall-off/`](./rising-sweep-1000-final-chance-wall-off/confirmed-clock-cadence.md),
  [`rising-sweep-250-retire-advantage/`](./rising-sweep-250-retire-advantage/confirmed-clock-cadence.md),
  [`rising-sweep-250-retire-advantage-sensitivity/`](./rising-sweep-250-retire-advantage-sensitivity/weight-sensitivity.md),
  [`rising-sweep-250-key-moments/`](./rising-sweep-250-key-moments/key-moments.md) and
  [`rising-sweep-250-progressiveFaceOff-cadence-pin/`](./rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.md).
- The pre-gate readings remain recorded in the sections above, in
  [`final-chance-survival-observation.md`](./final-chance-survival-observation.md)
  and in the decision records; this is a new historical entry, never a silent
  overwrite of a prior era's evidence.
