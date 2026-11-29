# Face-off ruleset replacement: full-strength support and the symmetric damage exchange

**Decision record (parent RISE-0MWJO7YPR008DITC, 2026-11-24).** This note records
what replaced what, so a future balance reader knows which committed sweep
evidence describes the shipped game and which is history. It changes no rule: the
ruleset below is the one the code already enforces.

## What replaced what

The retired ruleset treated support as a passive modifier and combat as a
winner-pays aftermath:

| Retired | Shipped |
|---|---|
| Support was `ceil(sum of helpers' base strengths / 2)` and capped at `+2` per side per slot (RISE-0MVRN69VD006HXYF). | Support credits every contributing helper's **full base strength** — no cap, no halving (parent AC1, RISE-0MWKP0SOS003607R). |
| Only the **winner** paid attrition damage (RISE-0MVWWBT8Y009FMZ6). | **Both** sides deal damage equal to their participating strength, win or lose. |
| The **losing** side was attenuated by the winning side's strength (RISE-0MW7VGD1X0024R2X). | Incoming damage is absorbed **champion-first**, then by the contributing supporters, on both sides. |
| Victory points were the losing stack's summed base strength, with a slot-0 own-stack both-card award. | Victory points are the summed base strength of the **opposing cards the resolution removed**; slot 0 scores identically (RISE-0MWKP0U1U008KN6T, Q9). |

The two retired build flags, `VITE_RISING_FACE_OFF_ATTRITION` and
`VITE_RISING_FACE_OFF_LOSER_ATTENUATION`, no longer exist in the code. The
symmetric exchange is not a flag: every build plays it.

## The shipped ruleset, in one paragraph

A contested slot is one **simultaneous exchange**. Each side's total is its
contested champion stack's summed base strength plus the full base strength of
every contributing adjacent same-side supporter, and each side deals that total
as damage to the other, **whether it won or lost**. Incoming damage is absorbed
by the opposing contested **champion stack first** (weakest member first); only
once that stack is exhausted does the remainder spill to the opposing
**contributing supporters** (weakest first). A member reduced to zero leaves play
(a supporter individually); a survivor keeps the strength the damage left it, so
later face-offs, the board, the tooltip and a save/load round trip read the
reduced figure. Equal-strength choices use a seeded RNG, so a match replays
identically.

The higher total wins and its side scores the summed base strength of the
opposing cards the resolution removed, at one victory point per point. The losing
side scores nothing; a **mutual wipe** (the exchange also destroyed the winning
side's own contested stack) scores nothing; an **exact tie** is a mutual
destruction, removing both contested stacks and scoring nobody. On a defeat the
build-time support-sweep ruleset (`VITE_RISING_FACE_OFF_SUPPORT_SWEEP`, on by
default) additionally sweeps the losing side's contributing supporter stacks
whole.

Worked example: a champion of strength 3 with two strength-1 supporters totals 5
and deals 5 damage; an adversary of strength 4 with a strength-3 supporter totals
7 and deals 7 damage back. A `3 + 1 + 1` side totals **5**, not the retired 4.

## Live rules versus evidence

The live build flags are the progression mechanic, the support sweep, the
timeline victory and the slot-0 shift. No sweep reports a "ruleset of attrition".
Committed reports measured before this replacement — including the
`rising-sweep-250-attrition*` batches and the support-cap tuning in
`support-bonus-retune-decision.md` — are **historical evidence** for the retired
ruleset and are deliberately not regenerated. Current-tree figures are the
`-final-tree` and post-exchange batches described in
[`README.md`](./README.md).

## Measured consequences (RISE-0MWT9SM3M0003GC3)

The committed evidence was regenerated on a clean commit of the shipped tree
(the 250-seed `rising-sweep` batch, `--player-policy strategic`). The move is
material — the retired arithmetic is quoted for comparison:

| Mechanic | Win rate (was → now) | Player / adversary VP (now) | VP spread (was → now) | Envelope (≥ 0.38 / ≤ 1.9) |
| --- | --- | --- | --- | --- |
| `progressiveFaceOff` | 0.744 → **0.524** | 15.92 / 14.52 | 7.12 → **1.40** | **met** |
| `instantFaceOff` | 0.948 → **0.908** | 32.84 / 19.40 | 22.40 → **13.44** | **breached (VP spread)** |

`progressiveFaceOff` now sits inside the accepted envelope (win rate ≥ 0.38,
VP spread ≤ 1.9). At the time of this record `instantFaceOff` still breached the
VP-spread ceiling — a pre-existing residual breach the rules change reduced
(22.40 → 13.44) but did not clear. That breach is now **closed by retirement**
(RISE-0MWZC2GPP0092ANH, not retuned): the value is no longer selectable and the
row above is that mechanic's era history, so it is not a current baseline. See
[`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md)
for the ruling, the evidence that retuning was not viable and the reversal path.

## Related records

- [`support-bonus-retune-decision.md`](./support-bonus-retune-decision.md) —
  the retired `+2` cap (superseded).
- [`support-sweep-ruleset-decision.md`](./support-sweep-ruleset-decision.md) —
  the support sweep, still shipped.
- [`contested-slot-gate-cadence-decision.md`](./contested-slot-gate-cadence-decision.md) —
  the current accepted balance envelope.
- [`../card-stacking-design.md`](../card-stacking-design.md#symmetric-damage-exchange) —
  the full rule and worked arithmetic.
- [`../spirit-strength-design.md`](../spirit-strength-design.md) —
  how the 1–3 strength scale reads under the exchange.
