# Moment-aware adversary measurement

Generated 2027-01-01T18:58:22.500Z from base commit `cd4deb73` by `scripts/rising-moment-adversary-report.ts`.

## Sample

- Seeds: **250** (`rising-moment-adversary-0` … `rising-moment-adversary-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved)
- Player policy: **strategic** (the reference opponent)
- Adversary moments deck: **11** shipped `side: 'adversary'` cards, composed into the draw stream
- Moment weight terms: verdict flip 2, strength delta 1, denial value 1, threshold 1
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moment-adversary-report.ts --seeds 250 --seed-prefix rising-moment-adversary --player-policy strategic --one-ply --write docs/balance/rising-moment-adversary-250`
- Reproduction sub-batch: `rising-moment-adversary-0`, `rising-moment-adversary-1`, `rising-moment-adversary-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Win-rate fairness

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 89.6% — 224 wins, 15 match-level ties
- Adversary win rate: 10.4% — 26 wins
- Average victory points: player 20.316, adversary 10.348 (spread 9.968)

## Moment-play frequency

- Moment-rung fires: **154** across 109 seeds
- Single-person (positive-only) fires: 150
- Two-person (mirrored-polarity) fires: 4

## Dead-ends and legality

- Matches with at least one masked stall: 0
- Stuck outcomes: 0
- Turn-cap outcomes: 0
- Seeds with illegal transitions: —

MEASUREMENT-ONLY: this report changes no rule; the 1–2 strength-range sweeps are RISE-0MWJ74OJI001RR53.
