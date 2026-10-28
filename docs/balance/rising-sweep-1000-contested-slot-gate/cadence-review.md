# Cadence review — contested-vs-empty placement split (RISE-0MVPAAGM3008OJAB)

The split makes **contested** placements legal on the coexistence rule alone, so a
legal contemporary face-off is no longer withheld by an unrelated neighbour's death
year. Empty-slot placements stay strictly ordered. Both directions were measured
against the committed baselines with the same harness, decks and seeds:

- `rising-sweep-1000/` — 1,000 seeds, `latestDeath` (the committed clock baseline)
- `rising-sweep-250-progressiveFaceOff-support/` — 250 seeds, `progressiveFaceOff`
  (the shipped default, with the support bonus)

The runs in this directory and `../rising-sweep-250-progressiveFaceOff-contested-slot-gate/`
were generated from the post-change tree by `scripts/rising-cadence-report.ts`.

## `latestDeath`, 1,000 seeds

| Metric | Baseline (`rising-sweep-1000`) | After the split | Drift |
| --- | --- | --- | --- |
| Average boards resolved | 3.58 | 3.20 | −10.6% |
| Ends at the 1916 clock cap | 38.3% | 38.9% | +0.6 pp |
| Ends by deck exhaustion | 61.7% | 61.1% | −0.6 pp |
| Average per-board clock step | 170.29 y | 174.48 y | +2.5% |
| Player win rate (ties count as wins) | 77.6% | 74.2% | −3.4 pp |
| Average VP — player | 8.68 | 8.85 | +2.0% |
| Average VP — adversary | 5.11 | 6.09 | **+19.2%** |
| Average player turns per match | 149.81 | 146.66 | −2.1% |
| Discard escapes — player / adversary | 39,387 / 39,049 | 38,858 / 38,567 | −1.3% / −1.2% |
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

The escapes hold: **zero** `stuck`, **zero** `masked-stall` and **zero** illegal
transitions in both sweeps, so no side is stranded by the new availability — the
discard, grace turn and progressive end-condition still fire when nothing is legal.

The cadence moves in the direction the item predicted, and materially so: contested
placements are now reachable, so the adversary scores more (its win-first ranking
reaches slots it could not previously take), matches on the default mechanic run
longer and both sides bank more VP. **Accepted as a deliberate balance consequence,
not silently:** this item is a rules-correctness change (an entitled face-off was
being refused), so the drift is surfaced for a producer retune decision rather than
compensated inside it. Follow-up: RISE-0MVRN4V5H0015D7M (balance review of the
post-split cadence) — re-measure and, if the producer wants the old cadence, retune
the weights/thresholds there, never by re-tightening the gate.
