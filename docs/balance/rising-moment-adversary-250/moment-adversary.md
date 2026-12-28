# Moment-aware adversary measurement

Generated 2026-12-28T16:46:12.753Z from base commit `8f84c91e` by `scripts/rising-moment-adversary-report.ts`.

## Sample

- Seeds: **250** (`rising-moment-adversary-0` … `rising-moment-adversary-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved)
- Player policy: **strategic** (the reference opponent)
- Adversary moments deck: **12** shipped `side: 'adversary'` cards, composed into the draw stream
- Moment weight terms: verdict flip 2, strength delta 1, denial value 1, threshold 0
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moment-adversary-report.ts --seeds 250 --seed-prefix rising-moment-adversary --player-policy strategic --one-ply --write docs/balance/rising-moment-adversary-250`
- Reproduction sub-batch: `rising-moment-adversary-0`, `rising-moment-adversary-1`, `rising-moment-adversary-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Win-rate fairness

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 88.8% — 222 wins, 7 match-level ties
- Adversary win rate: 11.2% — 28 wins
- Average victory points: player 19.868, adversary 9.712 (spread 10.156)

## Moment-play frequency

- Moment-rung fires: **74** across 62 seeds
- Single-person (positive-only) fires: 71
- Two-person (mirrored-polarity) fires: 3

## Dead-ends and legality

- Matches with at least one masked stall: 0
- Stuck outcomes: 0
- Turn-cap outcomes: 0
- Seeds with illegal transitions: —

MEASUREMENT-ONLY: this report changes no rule; the 1–2 strength-range sweeps are RISE-0MWJ74OJI001RR53.
