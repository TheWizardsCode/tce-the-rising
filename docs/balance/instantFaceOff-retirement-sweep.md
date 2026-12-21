# `instantFaceOff` retirement — repository sweep report

Work item: **RISE-0MWZC2GPP0092ANH** (*Green gate and documentation sweep*),
final child of **RISE-0MWZ7P7WC006JTFE** (*Retire `instantFaceOff` as a shipped
ruleset*). This report is the executable evidence for the parent's AC7/AC8: the
whole suite is green **and** no remaining document presents the retired mechanic
as selectable or current.

## What "the sweep" is

The literal is counted across every tracked text file of this repo (the `core/`
submodule is a separate repository and is excluded; generated/build output and
tool state are excluded too):

```bash
grep -rlI \
  --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist \
  --exclude-dir=.worklog --exclude-dir=.vitest-attachments \
  --exclude-dir=core --exclude-dir=coverage \
  instantFaceOff .
```

At the time of writing that finds **945 occurrences in 151 files**. They fall
into five classes, and only the first class is *prose that must not call the
mechanic current*. The scan is a snapshot; the table below is the **executable
inventory** the spec pins, and it is re-scanned on every suite run. A re-scan at
the reply-aware planner's design record (RISE-0MWO54KBZ0042Y50) finds **972
occurrences in 163 files** — the two files that record cites the retired
mechanic as history are listed below.

| Class | Where | Rule |
| --- | --- | --- |
| Current-facing documentation | `README.md`, `docs/balance/README.md`, `src/help-content.json`, `src/TheRisingHelpContent.ts` | names the **retirement** and the measurement-only path; never presents the value as selectable |
| Historical records and decision records | `docs/balance/*-decision.md`, `docs/*-design.md` | figures kept unchanged; framing annotated as its own era's history or superseded by retirement |
| Generated evidence payloads | `docs/balance/rising-sweep-*/` | committed as-is, never regenerated (the value is not selectable, so they cannot be) |
| Retained internal code and coverage | `src/`, `scripts/`, `tests/` | measurement-only; not reachable from a shipped build |
| Logs and config types | `standups/`, `env.d.ts` | history not rewritten; the type marks the value retired and documents the fallback |

The table below lists **every** file in the sweep with its occurrence count and
historical justification. It is pinned by
`tests/the-rising/instantFaceOff-retirement-sweep.test.ts`: a new occurrence in
an unlisted file, or a listed file that is no longer found, fails the suite. The
regenerated payload directories keep their own figures — this report changes no
measurement.

## Every remaining occurrence

| File | Occurrences | Historical justification |
| --- | ---: | --- |
| `docs/ai-adversary-design.md` | 21 | Design record for the reply-aware planner (RISE-0MWNER7RZ0052BCO) — names the retired mechanic only as measurement-only history and as the priced split the plan stays mechanic-aware for; never as selectable. |
| `docs/balance/ai-contest-stacking-decision.md` | 44 | Historical decision record of its own era — figures kept; framing annotated. |
| `docs/balance/ai-strength-retune-decision.md` | 2 | AI-strength retune decision record (RISE-0MWO54MO6002FTJP) — names the retired mechanic only as the superseded acceptance target and its recorded breach, never as selectable. |
| `docs/balance/ai-strength-2026-12-17.md` | 5 | AI-strength re-baseline decision note (RISE-0MWO54N2P001MV2D) — records the retired mechanic as retired history (not a re-baseline) and never as selectable. |
| `docs/balance/ai-strength-2026-12-19.md` | 1 | AI-strength audit revision decision note (RISE-0MWNER7RZ0052BCO) — records the retired mechanic as history, never re-baselined and never selectable. |
| `docs/balance/coexistence-discard-cadence-decision.md` | 4 | Historical decision record of its own era — figures kept; framing annotated. |
| `docs/balance/contested-slot-gate-cadence-decision.md` | 20 | Historical decision record of its own era — figures kept; framing annotated. |
| `docs/balance/face-off-damage-exchange-decision.md` | 4 | Historical decision record of its own era — figures kept; framing annotated. |
| `docs/balance/instantFaceOff-retirement-decision.md` | 31 | Retirement decision record — names the retired mechanic by design; links this sweep. |
| `docs/balance/instantFaceOff-retune-candidates.md` | 18 | Measurement-only lever frontier — history showing why retuning was abandoned. |
| `docs/balance/README.md` | 70 | Balance index — quotes the breach as retired history; states the value is not selectable. |
| `docs/balance/retire-cadence-decision.md` | 15 | Historical decision record of its own era — figures kept; framing annotated. |
| `docs/balance/retire-advantage-decision.md` | 5 | Retire-advantage decision record — names the retired mechanic only to state that its evidence was removed as retired history (RISE-0MX0IGODG009WP74). |
| `docs/dev/unit-test-timings.json` | 2 | Per-file unit-suite timing measurement (RISE-0MX1XWSN8006SR3A) — the literal appears only inside the two measured test-file paths in the file list; measurement-only, never a selectable mechanic. |
| `docs/balance/rising-sweep-1000-final-chance/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable (final-chance measurement, RISE-0MXDQLJRM005PFF3). |
| `docs/balance/rising-sweep-1000-final-chance/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable (final-chance measurement, RISE-0MXDQLJRM005PFF3). |
| `docs/balance/rising-sweep-1000-final-chance-wall-off/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable (final-chance wall-free baseline, RISE-0MXDQLJRM005PFF3). |
| `docs/balance/rising-sweep-1000-final-chance-wall-off/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable (final-chance wall-free baseline, RISE-0MXDQLJRM005PFF3). |
| `docs/balance/rising-sweep-1000-post-coexistence/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-1000-post-coexistence/confirmed-clock-cadence.md` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-ai-before/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the shipped `progressiveFaceOff` AI-strength "before" baseline (RISE-0MWO54L3Z008CRAN); the literal appears only in the shipped `instantFaceOffContestLossWeight` weight name and the report's fixed traceability list. |
| `docs/balance/rising-sweep-250-ai-before/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the shipped `progressiveFaceOff` AI-strength "before" baseline (RISE-0MWO54L3Z008CRAN); the literal appears only in the report's fixed traceability list. |
| `docs/balance/rising-sweep-250-ai-retune/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the accepted `progressiveFaceOff` AI-strength retune sweep (RISE-0MWO54MO6002FTJP); the literal appears only in the shipped `instantFaceOffContestLossWeight` weight name and the report's fixed traceability list. |
| `docs/balance/rising-sweep-250-ai-retune/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the accepted `progressiveFaceOff` AI-strength retune sweep (RISE-0MWO54MO6002FTJP); the literal appears only in the report's fixed traceability list. |
| `docs/balance/rising-sweep-250-ai-epoch/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the accepted `progressiveFaceOff` epoch-alignment and stack-strength sweep (RISE-0MWNER7RZ0052BCO); the literal appears only in the shipped `instantFaceOffContestLossWeight` weight name and the report's fixed traceability list. |
| `docs/balance/rising-sweep-250-ai-epoch/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the accepted `progressiveFaceOff` epoch-alignment and stack-strength sweep (RISE-0MWNER7RZ0052BCO); the literal appears only in the report's fixed traceability list. |
| `docs/balance/rising-sweep-250-ai-epoch-deck-68/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the shipped reply-aware AI reading on the retuned 68-card deck (RISE-0MXVURZJ8006UWA7); the literal appears only in the shipped `instantFaceOffContestLossWeight` weight name and the report's fixed traceability list. |
| `docs/balance/rising-sweep-250-ai-epoch-deck-68/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the shipped reply-aware AI reading on the retuned 68-card deck (RISE-0MXVURZJ8006UWA7); the literal appears only in the report's fixed traceability list. |
| `docs/balance/rising-sweep-250-attrition/confirmed-clock-cadence.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-attrition/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-attrition-first-occupied-shift/confirmed-clock-cadence.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-attrition-first-occupied-shift/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-final-chance/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable (final-chance measurement, RISE-0MXDQLJRM005PFF3). |
| `docs/balance/rising-sweep-250-final-chance/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable (final-chance measurement, RISE-0MXDQLJRM005PFF3). |
| `docs/balance/rising-sweep-250-final-chance-wall-off/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable (final-chance wall-free baseline, RISE-0MXDQLJRM005PFF3). |
| `docs/balance/rising-sweep-250-final-chance-wall-off/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable (final-chance wall-free baseline, RISE-0MXDQLJRM005PFF3). |
| `docs/balance/rising-sweep-250-contested-stack-rule/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the literal appears only in the shipped `instantFaceOffContestLossWeight` weight name and the report's fixed traceability list; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-contested-stack-rule/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-contested-stack-rule-batch-fix/confirmed-clock-cadence.json` | 2 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-contested-stack-rule-batch-fix/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-contested-stack-rule-strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — the literal appears only in the shipped `instantFaceOffContestLossWeight` weight name and the report's fixed traceability list; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-contested-stack-rule-strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — the literal appears only in the report's fixed traceability list; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff-ai-contest/confirmed-clock-cadence.json` | 5 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff-ai-contest/confirmed-clock-cadence.md` | 5 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff-ai-contest/pre-change-baseline-4476026.json` | 5 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff/confirmed-clock-cadence.json` | 9 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff/confirmed-clock-cadence.md` | 7 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff-final-tree/confirmed-clock-cadence.json` | 5 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff-final-tree/confirmed-clock-cadence.md` | 5 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff-retune-before/confirmed-clock-cadence.json` | 9 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-instantFaceOff-retune-before/confirmed-clock-cadence.md` | 7 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-label-decision.md` | 9 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-ai-contest/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-ai-contest/confirmed-clock-cadence.md` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-ai-contest/pre-change-baseline-4476026.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-batch-fix/confirmed-clock-cadence.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-batch-fix/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-final-tree/confirmed-clock-cadence.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-final-tree/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-first-occupied-shift/confirmed-clock-cadence.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-first-occupied-shift/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-retune-before/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-retune-before/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-progressiveFaceOff-unplayable-discard/pre-trigger-baseline-6247cbd.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retire-parity/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retire-parity/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retire-parity-instantFaceOff/confirmed-clock-cadence.json` | 9 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retire-parity-instantFaceOff/confirmed-clock-cadence.md` | 7 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-before/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-before/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-before-legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-before-legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy15/legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy15/legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy15_pDenial15_vp05/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy15_pDenial15_vp05/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy25/legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy25/legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy25_pDenial1/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy25_pDenial1/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy25/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy25/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy3/legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy3/legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy3_pDenial1/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy3_pDenial1/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy3/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/denEnemy3/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/dst1/legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/dst1/legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/dst1/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/dst1/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial15_claim05_vp05/legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial15_claim05_vp05/legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial15_claim05_vp05/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial15_claim05_vp05/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial1/legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial1/legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial1/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial1/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial2_vp025_hold05/legacy-single/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial2_vp025_hold05/legacy-single/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial2_vp025_hold05/strategic/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retune-candidates/pDenial2_vp025_hold05/strategic/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strategic-baseline/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strategic-baseline/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strategic-player-calibrated/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strategic-player-calibrated/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.json` | 9 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. Restored as annotated history by RISE-0MX4ITRMY009I1GH. |
| `docs/balance/rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.md` | 7 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. Restored as annotated history by RISE-0MX4ITRMY009I1GH. |
| `docs/balance/rising-sweep-250-strategic-player-sensitivity-instantFaceOff/weight-sensitivity.json` | 5 | Generated weight-sensitivity payload — that mechanic's era history; committed as-is, not regenerable. Restored as annotated history by RISE-0MX4ITRMY009I1GH. |
| `docs/balance/rising-sweep-250-strategic-player-sensitivity-instantFaceOff/weight-sensitivity.md` | 5 | Generated weight-sensitivity payload — that mechanic's era history; committed as-is, not regenerable. Restored as annotated history by RISE-0MX4ITRMY009I1GH. |
| `docs/balance/rising-sweep-250-strategic-player/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strategic-player/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retire-advantage/confirmed-clock-cadence.json` | 3 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-retire-advantage/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strength-pass/confirmed-clock-cadence.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strength-pass/confirmed-clock-cadence.md` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/rising-sweep-250-strength-pass/pre-balance-baseline-45dd97d.json` | 2 | Generated cadence payload — that mechanic's era history; committed as-is, not regenerable. |
| `docs/balance/support-bonus-retune-decision.md` | 6 | Historical decision record of its own era — figures kept; framing annotated. |
| `docs/balance/tie-neutral-disposal-decision.md` | 1 | Historical decision record of its own era — figures kept; framing annotated. |
| `docs/balance/unplayable-discard-cadence-decision.md` | 1 | Historical decision record of its own era — figures kept; framing annotated. |
| `docs/card-stacking-design.md` | 10 | Design arithmetic — annotated as the retired mechanic's measurement-only path. |
| `docs/story-arc-design.md` | 10 | Design proposal — reproduction command and follow-up annotated as retired history. |
| `env.d.ts` | 1 | Build-config type — marks the value retired and documents the fallback to the default. |
| `README.md` | 14 | Player/build documentation — names the retirement and the measurement-only path. |
| `scripts/rising-cadence-report.ts` | 17 | Measurement tooling — can still measure the retained disposal path for evidence. |
| `src/scenes/TheRisingAnimator.ts` | 6 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/scenes/TheRisingRenderer.ts` | 4 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/scenes/TheRisingTurnController.ts` | 18 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingAdversary.ts` | 66 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingBalanceEnvelope.ts` | 1 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingDamageReadout.ts` | 1 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingEvents.ts` | 1 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingHelpContent.ts` | 2 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingProgression.ts` | 10 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingRules.ts` | 14 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingState.ts` | 4 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `src/TheRisingTranscript.ts` | 8 | Retained internal measurement-only code — not reachable from a shipped build (module docs + decision record). |
| `standups/2026_10_28.md` | 3 | Historical standup log — not rewritten. |
| `standups/2026_11_02.md` | 4 | Historical standup log — not rewritten. |
| `tests/the-rising/ai-adversary-design-docs.test.ts` | 3 | Pins the reply-aware planner's design record to the committed evidence — names the retired mechanic only by its committed history payload, never as shipped. |
| `tests/the-rising/contested-slot-gate-decision-docs.test.ts` | 2 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/end-of-match-docs.test.ts` | 9 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/instantFaceOff-retirement-decision-docs.test.ts` | 6 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/instantFaceOff-retirement-sweep.test.ts` | 13 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/rising-cadence-evidence.test.ts` | 9 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/retire-advantage-decision-docs.test.ts` | 1 | Test coverage of the retire-advantage decision record — names the retired mechanic only in provenance comments, never as shipped. |
| `tests/the-rising/rising-cadence-readiness.test.ts` | 8 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/rising-cadence-report-cli.test.ts` | 7 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/rising-cadence-report-reentry-narrative.test.ts` | 10 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/rising-envelope-guard.test.ts` | 5 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/rising-legacy-corpus-label.test.ts` | 15 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/risingMatchHarness.ts` | 18 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/rising-progressive-face-off-invariance.test.ts` | 1 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/rising-weight-sensitivity-evidence.test.ts` | 5 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingAnimator.test.ts` | 9 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingAttrition.test.ts` | 4 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingDeepStackTrigger.test.ts` | 3 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingFaceOffPathChart.test.ts` | 2 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingImmediateResolution.test.ts` | 5 | Initiator parity matrix — crosses both resolution policies against one shared resolver; measurement-only coverage of the retained path, never a selectable value. |
| `tests/the-rising/TheRisingInstantFaceOffReentry.test.ts` | 12 | Measurement-only re-entry proof of the retained disposal path; its live reproduction pin was retired by RISE-0MX4ITRMY009I1GH (payloads retained as history). |
| `tests/the-rising/the-rising-interaction.browser.test.ts` | 9 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingLegacyPlayer.test.ts` | 9 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingMechanicCadence.test.ts` | 15 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingPresentationParity.test.ts` | 2 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingProgression.test.ts` | 31 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingResolutionParity.test.ts` | 6 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingRules.face-off-support.test.ts` | 1 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingRules.test.ts` | 1 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `tests/the-rising/TheRisingState.test.ts` | 2 | Test coverage of the retirement gate and the retained measurement-only path — no test asserts it as shipped. |
| `docs/balance/instantFaceOff-retirement-sweep.md` | — | This sweep report — names the literal by design. |

## Measurement-only reachability

Retained `instantFaceOff` code is **not reachable from a shipped build**:

- **Selection gate.** `PROGRESSION_MECHANICS` in `src/TheRisingProgression.ts`
  lists only `progressiveFaceOff`, and `parseProgressionMechanic` resolves the
  retired literal to `progressiveFaceOff` with a diagnostic that names the
  retirement (pinned by `tests/the-rising/TheRisingProgression.test.ts`).
- **Internal path.** The union member, the rules disposal path, the adversary
  rungs, the animator/renderer presentation and the measurement switches are
  retained for measurement and for the deferred purge
  (RISE-0MWZ7OWW8005UJ7Z). The module documentation and the
  [retirement decision record](./instantFaceOff-retirement-decision.md) mark
  every one of them **measurement-only**; the override hook
  (`setProgressionMechanicOverride`) is the documented internal entry point.
- **Envelope guard.** `src/TheRisingBalanceEnvelope.ts` keeps only the accepted
  envelope (floor 0.38, spread ceiling 1.9); the `INSTANT_FACE_OFF_*` retune band
  is gone and the guard's perturbation teeth run on the accepted envelope
  (`tests/the-rising/rising-envelope-guard.test.ts`).
- **Tests.** Coverage of the retained path is explicitly measurement-only in
  each spec's documentation; no test asserts the mechanic as shipped
  (`tests/the-rising/rising-cadence-readiness.test.ts` asserts the single-value
  list, and `tests/the-rising/rising-cadence-evidence.test.ts` records the
  breach as history).

## Historical-artefact discipline

Committed sweep payloads, the lever frontier
([`instantFaceOff-retune-candidates.md`](./instantFaceOff-retune-candidates.md)),
the decision records and `standups/` keep their figures. Only their framing as a
current baseline changed: the balance index opens with the retirement, the
record documents that no figure from the retired mechanic is presented as a
current shipped baseline, and the specs read the payloads as history. Nothing
here hand-edits a generated payload.

## Related

- [`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md)
  — the ruling, the evidence that retuning was not viable, the removal and the
  reversal path.
- [`README.md`](./README.md) — the balance index and the retired-mechanic
  section.
- `README.md` (repository root) — player/build documentation.
