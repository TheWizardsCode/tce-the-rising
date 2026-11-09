# Cadence review — contested-vs-empty placement split (RISE-0MVPAAGM3008OJAB)

> **Historical — recorded under the removed mechanic; retained as removal evidence.** The figures in this report were measured while the death-date clock mechanic was still in the tree (removed by RISE-0MVRZKAKN002SFWM). No build can play that mechanic any more; the report is kept as the evidence that motivated its removal.


The split makes **contested** placements legal on the coexistence rule alone, so a
legal contemporary face-off is no longer withheld by an unrelated neighbour's death
year. Empty-slot placements stay strictly ordered. Both directions were measured
with the same harness, decks and seeds against the **currently committed**
baselines (the shared-timeline re-baseline of RISE-0MVP7W0ZZ000PM3I, delivered by
RISE-0MVPXMKZI001I8E8):

- `../rising-sweep-1000/` — 1,000 seeds, `latestDeath` (the accepted clock baseline)
- `../rising-sweep-250-progressiveFaceOff-support/` — 250 seeds,
  `progressiveFaceOff` (the shipped default, with the support bonus)

The reports in this directory and in
`../rising-sweep-250-progressiveFaceOff-contested-slot-gate/` were generated from the
post-split tree by `scripts/rising-cadence-report.ts`; each states the commit it
measured.

> This sweep was measured with the **legacy-single** reference player — the constructive pre-seam opponent that never stacked contest cards.  Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy legacy-single --seeds <count> --write docs/balance/<directory>`.

## `latestDeath`, 1,000 seeds

| Metric | Baseline (`rising-sweep-1000`) | After the split | Drift |
| --- | --- | --- | --- |
| Average boards resolved | 3.57 | 3.20 | −10.4% |
| Median boards resolved | 3 | 3 | — |
| Single-board matches | 7.5% | 4.1% | −3.4 pp |
| Ends at the 1916 clock cap | 37.9% | 38.9% | +1.0 pp |
| Ends by deck exhaustion | 62.1% | 61.1% | −1.0 pp |
| Average per-board clock step | 168.65 y | 174.48 y | +3.5% |
| Player win rate (ties count as wins) | 73.4% | 74.2% | +0.8 pp |
| Average VP — player | 9.68 | 8.85 | −8.6% |
| Average VP — adversary | 6.45 | 6.09 | −5.6% |
| Average player turns per match | 150.57 | 146.66 | −2.6% |
| Discard escapes — player / adversary | 39,778 / 39,680 | 38,858 / 38,567 | −2.3% / −2.8% |
| `stuck` / `masked-stall` / illegal transitions | 0 / 0 / 0 | 0 / 0 / 0 | unchanged |

## `progressiveFaceOff`, 250 seeds (shipped default, support bonus on)

| Metric | Baseline (`…-support`) | After the split | Drift |
| --- | --- | --- | --- |
| End reasons (last-slot / deck-exhausted) | 249 / 1 | 243 / 7 | −6 / +6 |
| Player win rate (ties count as wins) | 50.0% | 51.6% | +1.6 pp |
| Average VP — player | 7.61 | 8.72 | **+14.6%** |
| Average VP — adversary | 7.65 | 8.04 | +5.1% |
| Average player turns per match | 35.86 | 41.61 | **+16.0%** |
| Discard escapes — player / adversary | 578 / 693 | 939 / 905 | +62.5% / +30.6% |
| `stuck` / `masked-stall` / illegal transitions | 0 / 0 / 0 | 0 / 0 / 0 | unchanged |

## Review

**The escapes hold.** Both sweeps record **zero** `stuck`, **zero** `masked-stall`
and **zero** illegal transitions, so no side is stranded by the new availability:
the discard, the grace turn and the progressive end-condition still fire when
nothing is legal.

**The cadence moves, and the two mechanics move differently.**

- Under `latestDeath` (the accepted clock baseline) the split is close to
  cadence-neutral: boards per match and turns per match fall by ~10% and ~3%, the
  clock-cap/deck-exhaustion split moves by one point, and **both** sides' VP fall
  slightly (−8.6% player, −5.6% adversary) with the player win rate up 0.8 pp. More
  legal face-offs mean fewer forced discards (−2.5%) and slightly shorter matches.
- Under `progressiveFaceOff` (the shipped default) the split is a **material change**:
  matches run ~16% longer, both sides bank more VP (+14.6% / +5.1%), six matches that
  used to end on the last-slot trigger now end by deck exhaustion, and discards rise
  sharply (+62.5% / +30.6%) because more contests leave the hand cap unable to draw.
  The win rate is essentially unchanged (50.0% → 51.6%), so this is a longer, more
  contested game rather than a side-biased one.

**Accepted as a deliberate consequence, not silently.** This item is a
rules-correctness change — an entitled contemporary face-off was being refused — so
the drift is surfaced for a producer retune decision rather than compensated inside
it. Follow-up: **RISE-0MVRN4V5H0015D7M** (balance review of the post-split cadence) —
re-measure on the released tree and, if the producer wants the previous cadence,
retune the weights/thresholds there, **never** by re-tightening the gate.
