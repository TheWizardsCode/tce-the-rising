# AI strength retune — the reply-aware search re-measured

Work item: **RISE-0MWO54MO6002FTJP** — *Strength retune to 40–60% on both
mechanics* (parent RISE-0MWNER7RZ0052BCO AC4/AC6).

This is the retune child's record: it re-measures the search's weights and the
retired thresholds on the committed 250-seed batch, states the accepted value
or retirement for each lever, and records the fix the re-measurement demanded.
It is **measurement-first**: every figure below is a generated payload or a
recorded candidate run, never a hand-written claim.

## The shipped target

Parent Q1 = A: "more challenging" means the player's win rate lands in **40–60%**
against the calibrated `strategic` reference opponent, on the committed 250-seed
batch. `instantFaceOff` is retired (RISE-0MWZC2BGA003NWKR), so per the design
record's recorded limit 1 (`docs/ai-adversary-design.md`) the **shipped
mechanic, `progressiveFaceOff`, is the acceptance target**; the retired
mechanic's evidence is history and cannot be regenerated.

## The regression the re-measurement caught

The integration child (RISE-0MWO54MAC008SIJ7) retired the **draw-while-legal
precedence** on the theory that the search would value drawing as a candidate.
The search does **not** model the draw — it enumerates placements only — so the
retirement removed a load-bearing rung with nothing replacing it. The result on
the committed instrument (`drawWhileLegal` retired, search on, the default):

| Configuration | Win rate | Player / adversary VP | Verdict |
| --- | --- | --- | --- |
| `drawWhileLegal` retired (integration default) | **0.983** | 19.61 / 4.63 | breach — the adversary collapses |
| `drawWhileLegal` restored + search on | **0.540** | 18.12 / 17.79 | inside the 40–60% band |

A legal draw must outrank a fallback placement again: drawing is how the
adversary builds a hand with a winning play, and the search does not replace it.
The retune restores the precedence (`drawWhileLegal` now defaults to `true`) and
keeps the retired place-first switch behind `drawWhileLegal: false` as the
documented opt-out.

## Lever re-measurement (one lever at a time)

| Lever | Before | After | Disposition |
| --- | --- | --- | --- |
| Search position weights (`VP_MARGIN_WEIGHT` 1, `WALL_WEIGHT` 2, `SLOT_FORCE_WEIGHT` 0.5, `SUPPORT_WEIGHT` 0.25) | 0.544 / 0.36 spread | 0.540 / 0.33 spread | **retained** — the defaults are already in band; no change is justified |
| Reply-model weights (`REPLY_PLAYER_WEIGHTS`) | 0.544 / 0.36 spread | 0.540 / 0.33 spread | **retained** — same reason |
| Draw-while-legal precedence | retired (`false`) → **0.983** | restored (`true`) → **0.540** | **restored** — the retirement is the breach |

The search is **strength-neutral** for `progressiveFaceOff`: the fallback rung
it replaces is rarely reached once the draw-while-legal precedence is restored
(the adversary draws instead of placing its no-win fallback). Its value for the
shipped mechanic is the reply-aware judgement it provides when a placement *is*
forced; it does not move the win rate on its own.

## Accepted evidence

- **Before** — [`rising-sweep-250-ai-before/`](./rising-sweep-250-ai-before/confirmed-clock-cadence.md)
  (base `740074ec`): strategic `progressiveFaceOff` **0.544** win rate, search
  cost **zero** (one-ply policy).
- **After** — [`rising-sweep-250-ai-retune/`](./rising-sweep-250-ai-retune/confirmed-clock-cadence.md)
  (this branch): strategic `progressiveFaceOff` **0.540** win
  rate (135 wins / 15 ties), **18.12 / 17.79** VP (spread **0.33**), search
  configured with **5,616** searched decisions across 250 matches, mean **18.68**
  visits per decision, max **240**, `atBudget` **0** (the hard 512-visit budget
  holds), sweep wall-clock recorded on the named machine.

Reproduce the accepted sweep:

```bash
npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic \
  --write docs/balance/rising-sweep-250-ai-retune
```

## Verdict

The shipped mechanic is inside the 40–60% band (**0.540**) after the
draw-while-legal precedence is restored, and the per-decision search budget
holds (max 240 visits < 512, never at the cap). The search weights and the
reply-model weights are retained at their declared defaults — each is measured,
and no measurement justifies moving one. `instantFaceOff` is retired and is not
an acceptance target; its 0.908/13.44 breach is the retired mechanic's recorded
history, not a current shipped baseline.

## Impact

A competent player no longer wins by default: the shipped mechanic is a match in
doubt (player 54%), and the reply-aware search runs inside its measured budget.
