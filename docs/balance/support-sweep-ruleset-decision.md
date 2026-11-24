# Support-sweep ruleset — build-time flag and the amended parent invariant

> **Amended (RISE-0MWKP0SOS003607R).** The loser-attenuation ruleset described
> below was retired with the symmetric damage exchange. The support sweep now
> applies on a defeat and on a tie in every build (the flag's default, on, is
> unchanged), and there is no loser-attenuation flag. See
> [`face-off-damage-exchange-decision.md`](./face-off-damage-exchange-decision.md).

**Decision (RISE-0MW3FPNK60006WMY, producer decision D5, 2026-11-05).**
A build may sweep a defeated side's supporting characters instead of keeping
them. This note records the ruleset, its default and the parent-AC amendment it
introduces.

## The ruleset

Parent feature **Defeat both face-off target and their supporters
(RISE-0MW0VQ6NL0017E5T)** widens a face-off defeat from *"only
the contested slot leaves"* to *"every contributing card of the defeated side
leaves"*: the champions in the contested slot **and** the adjacent-slot
supporting characters that contributed the support bonus. On an exact tie, both
sides' supporters are swept; the winning side's supporters always survive.

- Behaviour slices: RISE-0MW3FPLAN003MJ3P (end-of-board path), RISE-0MW3FPM1C000N7T6
  (immediate path), RISE-0MW3FPMTK004KAT5 (rising state folding).
- Removal scope reads once from the shared helper

  `src/TheRisingSupportSweep.ts` (`getFaceOffSupportSweep`) — the single read
  point every resolution path uses.

## The flag and its default

The ruleset is selected at **build time only**:

```bash
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=false npm run build   # legacy: helpers never removed
npm run build                                            # default: supporters swept
```

- **Default: on** — `VITE_RISING_FACE_OFF_SUPPORT_SWEEP` unset, blank or
  unaccepted resolves to `DEFAULT_FACE_OFF_SUPPORT_SWEEP = true`, so a build
  that says nothing sweeps the defeated side's contributors.
- No in-game switch and no saved preference: two players of the same build play
  the same ruleset.
- The flag is orthogonal to the progression mechanic and timeline victory
  (`VITE_RISING_TIMELINE_VICTORY`); the symmetric damage exchange is
  unconditional. Only `src/TheRisingSupportSweep.ts` interprets it.

## Parent-AC amendment

The invariant **"helpers are never removed"**, originally recorded as
unconditional on the supporting-actors feature (RISE-0MVLHZW7B003XEHV, AC4), is
now **conditional on the flag**:

- **AC4** — "helper cards are never removed" is amended: under the default
  (flag on) the losing/tieing side's contributing adjacent-slot supporters are
  swept; the flag-off legacy ruleset keeps them.
- **AC6** — the presentation claim "helpers are not removed when the face-off
  is lost" is amended to match the ruleset (the sweep owns the removal scope;
  the tuck-and-return beat is unchanged).
- **AC9** — the test-coverage invariant "helpers never removed" is amended:
  both flag states are covered, with the legacy removal scope pinned under the
  flag-off override.

Cross-referenced from the README, the strength design doc, the balance evidence
README and the support-bonus-retune decision, so a written rules statement can
never contradict what the code enforces.

## Loser-attenuation amendment (RISE-0MW7VGD1X0024R2X) — historical

> Retired by the symmetric damage exchange; retained as the historical record
> of the superseded ruleset.

The loser-attenuation ruleset (`VITE_RISING_FACE_OFF_LOSER_ATTENUATION`, default
**on**) supersedes this decision's removal scope for a **lost** face-off: the
losing side's participating cards — the contested stack first, then its
contributing supporters in seeded-random order — are **reduced** by the winning
side's summed base strength, and only cards taken to zero leave play. The
support-sweep removal therefore applies only when loser attenuation is **off**
(the legacy ruleset), and a supporting character is no longer unconditionally
swept on a loss. An exact tie still removes both champions and both sides'
contributing supporters. The same holds for an **attrition wipe** (the winning
stack destroyed by the damage it paid): under loser attenuation the wiped
winner's whole stack leaves and the losing side is reduced rather than swept, so
a strength-retaining supporter survives; with the flag off the wipe is the
legacy mutual destruction. With both flags off, the original removal scope in
this document holds unchanged.
