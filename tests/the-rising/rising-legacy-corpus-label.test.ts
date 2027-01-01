/**
 * The historical sweep corpus is labelled with the opponent that measured it
 * (RISE-0MW3N3KUR003RUD6; parent RISE-0MW3GUJUA000XKGB AC4, label half).
 *
 * The reference player became strategic (RISE-0MW3N3JJL007L46P) after the
 * historical corpus was measured with the constructive `'legacy-single'`
 * opponent. The figures themselves are history — annotated, never rewritten —
 * so a reader must be able to tell which opponent produced a committed figure
 * without guessing from its date. This file makes that labelling executable:
 *
 * - **Every** committed sweep artefact carries a machine-readable label
 *   (`<dir>/opponent.json`, or `<basename>.opponent.json` for a loose report
 *   pair) naming the reference player that measured it (AC4). A new, unlabelled
 *   pre-change sweep directory fails here rather than slipping into the corpus
 *   silently.
 * - The label is **derived from the payload, not asserted**: a report that
 *   records `player.policy` must be labelled with exactly that policy, and the
 *   pre-seam corpus — which predates the seam and records no policy — must be
 *   labelled `'legacy-single'`. Hand-editing a label away from its measurement
 *   fails here.
 * - The label names a profile the sweep CLI accepts, so the annotation points
 *   at a reproduction that actually runs (AC1).
 * - Every markdown twin states in prose which opponent measured its figures and
 *   the `--player-policy` that reproduces them (AC2).
 * - `'legacy-single'` is the profile the legacy reproduction spec pins, so the
 *   label and the executable proof cannot drift apart (AC1).
 * - **No measured figure moved** (AC3): every committed payload is pinned to
 *   the sha256 it held before the annotation, so the annotation is provably
 *   additive — labels and prose only.
 *
 * The annotation itself is applied by `scripts/label-historical-sweeps.ts`,
 * committed so the corpus can be re-labelled reproducibly. This file reads the
 * committed tree only; it never regenerates a sweep.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parseArgs } from '../../scripts/rising-cadence-report';

const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));
const LEGACY_SPEC = fileURLToPath(
  new URL('./TheRisingLegacyPlayer.test.ts', import.meta.url),
);

/** The constructive opponent the pre-seam corpus was measured with. */
const LEGACY_OPPONENT = 'legacy-single';

/** The prose line the annotation writes into each markdown twin (AC2). */
const PROSE_LINE = /^> This sweep was measured with the \*\*([^*]+)\*\* reference player[^\n]*$/m;

/** One committed sweep artefact — a directory, or a loose `<name>.md`/`.json` pair. */
interface SweepArtefact {
  /** The directory name, or the loose pair's basename. */
  readonly name: string;
  /** Whether the artefact is a directory (the corpus's normal shape). */
  readonly isDirectory: boolean;
  /** The machine-readable label sidecar. */
  readonly labelPath: string;
  /** The generated payload the label is derived from, when one is committed. */
  readonly payloadPath: string | null;
  /** The markdown twins that must carry the prose line. */
  readonly markdownPaths: readonly string[];
}

/** A committed payload's reference-player block (absent before the policy seam). */
interface PayloadPlayer {
  readonly policy?: string;
}

/** Whether a JSON file is an annotation sidecar rather than a generated payload. */
function isLabelFile(file: string): boolean {
  return file === 'opponent.json' || file.endsWith('.opponent.json');
}

/** The generated payload of a sweep directory (the headline report preferred). */
function payloadIn(dir: string): string | null {
  const payloads = readdirSync(dir)
    .filter((file) => file.endsWith('.json') && !isLabelFile(file))
    .sort();
  const headline = payloads.find((file) => file === 'confirmed-clock-cadence.json');
  const chosen = headline ?? payloads[0];
  return chosen === undefined ? null : join(dir, chosen);
}

/** Enumerate every committed sweep artefact under `docs/balance/`. */
function sweepArtefacts(): SweepArtefact[] {
  const entries = readdirSync(BALANCE_DIR).sort();
  const artefacts: SweepArtefact[] = [];

  for (const name of entries) {
    const fullPath = join(BALANCE_DIR, name);
    if (!statSync(fullPath).isDirectory()) {
      continue;
    }
    // A sweep directory is defined by the generated payload it carries, not by
    // its name: the corpus grew a second family (`rising-moment-adversary-*`)
    // beside the `rising-sweep-*` one, and a name-prefix filter silently left
    // it unannotated (RISE-0MWT9SM3M0003GC3 AC4).
    if (payloadIn(fullPath) === null) {
      continue;
    }
    artefacts.push({
      name,
      isDirectory: true,
      labelPath: join(fullPath, 'opponent.json'),
      payloadPath: payloadIn(fullPath),
      markdownPaths: readdirSync(fullPath)
        .filter((file) => file.endsWith('.md'))
        .sort()
        .map((file) => join(fullPath, file)),
    });
  }

  for (const name of entries) {
    if (!name.endsWith('.md') || statSync(join(BALANCE_DIR, name)).isDirectory()) {
      continue;
    }
    // Loose report pairs keep the historical `rising-sweep-` convention: every
    // other markdown file directly under `docs/balance/` is prose (the README
    // and the decision records), so a filename rule that accepted any pair
    // would label the documentation itself.
    if (!name.startsWith('rising-sweep-')) {
      continue;
    }
    // A `*-decision.md` under docs/balance is a decision record, not a sweep
    // twin: it has no payload and names no reference player, so it is not part
    // of the labelled sweep corpus (RISE-0MW3GUBZA009EKRE).
    if (name.endsWith('-decision.md')) {
      continue;
    }
    const basename = name.slice(0, -'.md'.length);
    const payloadPath = join(BALANCE_DIR, `${basename}.json`);
    artefacts.push({
      name: basename,
      isDirectory: false,
      labelPath: join(BALANCE_DIR, `${basename}.opponent.json`),
      payloadPath: existsSync(payloadPath) ? payloadPath : null,
      markdownPaths: [join(BALANCE_DIR, name)],
    });
  }

  return artefacts;
}

const ARTEFACTS = sweepArtefacts();
const DIRECTORIES = ARTEFACTS.filter((artefact) => artefact.isDirectory);

/** The opponent a committed payload records, or the pre-seam default. */
function measuredOpponent(payloadPath: string | null): string {
  if (payloadPath === null) {
    return LEGACY_OPPONENT;
  }
  const payload = JSON.parse(readFileSync(payloadPath, 'utf8')) as {
    readonly player?: PayloadPlayer;
    readonly playerPolicy?: string;
  };
  // Two payload shapes record the measuring policy: the cadence report's
  // `player` block (the post-seam baselines) and the weight-sensitivity
  // table's top-level `playerPolicy`. Anything older records neither - that
  // corpus predates the seam and was measured with the constructive player.
  return payload.player?.policy ?? payload.playerPolicy ?? LEGACY_OPPONENT;
}

/** Read an artefact's machine-readable label. */
function readLabel(artefact: SweepArtefact): { readonly opponent: string } {
  expect(
    existsSync(artefact.labelPath),
    `${artefact.name} carries no opponent label (${artefact.labelPath})`,
  ).toBe(true);
  return JSON.parse(readFileSync(artefact.labelPath, 'utf8')) as { readonly opponent: string };
}

/** The pre-annotation sha256 of every committed payload (AC3). */
const PRE_ANNOTATION_FIGURES: Readonly<Record<string, string>> = {
  'docs/balance/rising-sweep-1000-contested-slot-gate/confirmed-clock-cadence.json':
    '61c85e3bad8a2517e77b1fb3ffe3c52be39ff75912cca8cbab88b1b7a6dabcc2',
  'docs/balance/rising-sweep-1000-post-coexistence/confirmed-clock-cadence.json':
    '0fec434c33814fdd27864379129e036b310464813df3b53858a6a974b7a99eea',
  'docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.json':
    'f00e93925f07d18b4547f973b97a7031e905d5373198a10b6d6fdbfab4c3b364',
  'docs/balance/rising-sweep-1000/confirmed-clock-cadence.json':
    '52a5246197b04292495f03d11a18409a46b7796324daeb7bf32a995ea90ff46b',
  // RISE-0MWO54L3Z008CRAN: the AI-strength "before" baseline — the unchanged
  // one-ply policy re-measured on the search-cost instrument, for the shipped
  // `progressiveFaceOff` mechanic. Deliberate corpus growth (a new payload),
  // not a rewrite of a historical figure.
  'docs/balance/rising-sweep-250-ai-before/confirmed-clock-cadence.json':
    '3ff7fc7577069da7f32ee4f2a5b303568ebea14a2151901303ea48c3eac27eb2',
  // RISE-0MWO54MO6002FTJP: the accepted AI-strength retune sweep — the
  // draw-while-legal precedence restored and the search cost recorded.
  // Deliberate corpus growth (a new payload), not a rewrite of history.
  'docs/balance/rising-sweep-250-ai-retune/confirmed-clock-cadence.json':
    '32d04981ff88e468a4c349e179a130b8cc36d20ba0fa9d2548df75f2300ebba4',
  // RISE-0MWNER7RZ0052BCO (2026-12-19 audit revision): the accepted epoch-
  // alignment and stack-strength sweep — deliberate corpus growth (a new
  // payload), not a rewrite of a historical figure.
  'docs/balance/rising-sweep-250-ai-epoch/confirmed-clock-cadence.json':
    '302a0704e90a7f5f3829f33f234176a375e4cdcfe4ad36f636cc9bc9c149c000',
  'docs/balance/rising-sweep-250-attrition-first-occupied-shift/confirmed-clock-cadence.json':
    '2e8e6539aa27cbfa23850cf60e6585e541ff20e0e4159797d1c1c11ddd3c2a83',
  'docs/balance/rising-sweep-250-attrition/confirmed-clock-cadence.json':
    '8e1d4750e6be276f9322a12330d51b5dba2477333cf0454a6392baf5070581da',
  'docs/balance/rising-sweep-250-clock-support/confirmed-clock-cadence.json':
    'fa559d2d63dec28e719edd519dc81ad52d1aefd170c0bf8f1843a597209c6723',
  'docs/balance/rising-sweep-250-clock/confirmed-clock-cadence.json':
    'e0941b6d77a22c63878e5263c9b1db0411b6295c7ebcc3709418e9fa21a8d081',
  'docs/balance/rising-sweep-250-contested-slot-gate/confirmed-clock-cadence.json':
    '4e6392a7a0f7437d4840109550adb229c82abfae5748134b5952b072323c1937',
  'docs/balance/rising-sweep-250-instantFaceOff-ai-contest/confirmed-clock-cadence.json':
    'a06b469a6820a3652682262dbe28f0f9c136bdbb9f62cb05f384237e052be819',
  'docs/balance/rising-sweep-250-instantFaceOff-ai-contest/pre-change-baseline-4476026.json':
    '66958e62f3ce3a438d750ff17f2d7c12a9f82b4afd78eca90b7a7e048c6edd4f',
  'docs/balance/rising-sweep-250-instantFaceOff-final-tree/confirmed-clock-cadence.json':
    'a1db65cea6d2f0108a14fcd9c840a3b796916047d68e5b0d565bcb2c08b23c66',
  // RISE-0MWY6L29O008OJ8P: the legacy-single instantFaceOff validation payload
  // was regenerated from the shipped tree. It was measured before the shipped
  // support/damage/tie ruleset (RISE-0MWKP0SOS003607R), so it recorded zero
  // deck-bottom re-entries; re-running the 250-seed `legacy-single` batch under
  // the shipped ruleset replays 2,053 winners across 157 seeds. Deliberate
  // re-record of an in-use legacy payload (the sibling `-ai-contest`,
  // `-final-tree` and `-retire-parity` instantFaceOff payloads keep their own
  // historical pins).
  'docs/balance/rising-sweep-250-instantFaceOff/confirmed-clock-cadence.json':
    '4feca23c8d96c4cadf1e4712d55bd908c273ddd7ed49b39755b295e6748d89ed',
  'docs/balance/rising-sweep-250-progressiveFaceOff-ai-contest/confirmed-clock-cadence.json':
    'a01023ebb4a8888e21d7c2dd0b4089c0f7e9bf0bf734dce270650a32d75dd6c7',
  'docs/balance/rising-sweep-250-progressiveFaceOff-ai-contest/pre-change-baseline-4476026.json':
    '3d07fa8dff8d3361c8db39fc4e97a7cd58acc7625777d90f6ca5061146caca76',
  'docs/balance/rising-sweep-250-progressiveFaceOff-batch-fix/confirmed-clock-cadence.json':
    '0f9c3bee93ff848e485588cc2f3fa0cd33ab9aa1d2f42be9b938f377a2e5f865',
  'docs/balance/rising-sweep-250-progressiveFaceOff-contested-slot-gate/confirmed-clock-cadence.json':
    '5c3d1af80d70218a050466ef89b274db47ab3733afc84532fb8ba21ace838901',
  'docs/balance/rising-sweep-250-progressiveFaceOff-final-tree/confirmed-clock-cadence.json':
    '0c7330af12ec7f170bc1bfd3e1cd2244255a639c8ee56226ab34a33ad7eed7cc',
  'docs/balance/rising-sweep-250-progressiveFaceOff-first-occupied-shift/confirmed-clock-cadence.json':
    'd64f7543c16d754265ceafade14ea30ade49c3d60ef2f92138a6eec704919595',
  'docs/balance/rising-sweep-250-progressiveFaceOff-support-tuned/confirmed-clock-cadence.json':
    '83e3a87982f1b821a20830cbed0ff007ba392bd16227dbaf86da268805bfd281',
  'docs/balance/rising-sweep-250-progressiveFaceOff-support/confirmed-clock-cadence.json':
    '8e3e67eb9986fa4d2b36a253581c4be0bc0ca9ea89d2e58a8b8f0c5f8a419c7e',
  'docs/balance/rising-sweep-250-progressiveFaceOff-unplayable-discard/confirmed-clock-cadence.json':
    '0596124996f355372ff2cbd362f7fa0b82ce7bc2e6c6a2abb1e268ba32273107',
  'docs/balance/rising-sweep-250-progressiveFaceOff-unplayable-discard/pre-trigger-baseline-6247cbd.json':
    'be4981c32fbf1793504fae6b78e359f0f0e4b0ff7ac14ea647b6fe38bf5c8b6a',
  'docs/balance/rising-sweep-250-progressiveFaceOff/confirmed-clock-cadence.json':
    '730c29ab42897d7e14f663ca001a877b14676a2884bc20481974210b58bd49a8',
  'docs/balance/rising-sweep-250-strategic-player-sensitivity/weight-sensitivity.json':
    // RISE-0MX4ITRMY009I1GH: the recorded `baseCommit` label was orphaned by a
    // rebase and re-pinned to the reachable `7ca89ea0`. Only the base-commit
    // metadata moved; the measured figures are unchanged, so this is a
    // deliberate label correction, not a re-record.
    '60e5bfb96a4e416daf8672c6b3842ae24d34ed0d9a2ea70325ee397135c01621',
  // RISE-0MW9NLYJV00113AC: the two strategic baselines were re-recorded at a
  // clean commit under the shipped default (loser attenuation on), growing the
  // structured `generation.ruleset` block with the flag they measured. The
  // measured figures are unchanged; the pins track the deliberate re-record.
  //
  // RISE-0MW7VGD1X0024R2X: a wiped winner now applies loser attenuation to the
  // losing side (instead of destroying every participating card), a genuine
  // rules change that moves the strategic cadence and weight-sensitivity
  // figures. All four strategic evidence payloads were re-recorded under the
  // new ruleset; these pins track that deliberate re-record.
  //
  // RISE-0MWT9SM3M0003GC3: the symmetric damage-exchange rules replacement
  // (RISE-0MWKP0SOS003607R) retired the passive capped support and winner-pays
  // attrition in favour of full-strength support and a simultaneous damage
  // exchange. All four strategic evidence payloads were re-recorded under the
  // shipped ruleset and the key-moments sweep re-run; these pins track that
  // deliberate re-record (history is annotated, never rewritten — the
  // pre-change digests above are the historical record, not this one).
  // RISE-0MY7JYPLR007U5Y6: the widened contested gate (RISE-0MY67343I006PUSX)
  // refuses contests it used to admit, so every corpus pin was re-measured on a
  // clean base commit carrying the gate. All nine affected payloads (strategic
  // cadence, cadence pin, retire-advantage and its sensitivity grid, key
  // moments, and the four final-chance arms) were regenerated; these pins
  // track that deliberate re-record, recorded in
  // `docs/balance/contested-slot-gate-widened-cadence-decision.md`.
  'docs/balance/rising-sweep-250-strategic-player/confirmed-clock-cadence.json':
    '06279d415d3ec75d5566e32a2ec7493d6d9e9e55242d4a8180c1c6efce32fe1c',
  // RISE-0MWAVDPYP009O77V: the current-configuration non-stacking sweep, added
  // as deliberate corpus growth (a payload added is pinned here per the AC3
  // note above), not a rewrite of a historical figure.
  'docs/balance/rising-sweep-250-legacy-single/confirmed-clock-cadence.json':
    '38e9b2f6456b5f015714ba2c72844740985be9410b19c550fa1b922bfb3830e0',
  // RISE-0MWCQ6KJ7006S5Y1: the retune's own "before" sweeps — the shipped
  // configuration re-measured on the retune's implementation base for the
  // strategic and the non-stacking player. Deliberate corpus growth (new
  // payloads), not a rewrite of a historical figure.
  'docs/balance/rising-sweep-250-retune-before/confirmed-clock-cadence.json':
    '6b63e0ff5ccf19e84d27798f12bc6480a6d4fa5223518a51298fefd27fb21548',
  'docs/balance/rising-sweep-250-retune-before-legacy-single/confirmed-clock-cadence.json':
    '36fec7ba83dc6cf120a1f56a7e160f35764bc5c09f73891d2bb6b2dcf81e8671',
  'docs/balance/rising-sweep-250-strategic-player-calibrated/confirmed-clock-cadence.json':
    'c54b19df1e82c888f11fb0c870a27b49e50dc38a9fd81f257ec436b35e6cf059',
  // RISE-0MX4ITRMY009I1GH: the two strategic-player instantFaceOff payloads
  // were removed by commit 52bd8a0b and restored as annotated history on the
  // producer's 2026-12-06 decision. Their measured figures are byte-identical
  // to the historical commit; the live reproduction pin was retired, not the
  // payloads.
  'docs/balance/rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.json':
    'baa2f9e1c3c5361269b30324509e9c68d1b08ea9ce73526d336cb3834dafe6cf',
  'docs/balance/rising-sweep-250-strategic-player-sensitivity-instantFaceOff/weight-sensitivity.json':
    '8d4059c2f13cb0626fe687872a44e4982cae2b3c45324e2400f270848586d484',
  'docs/balance/rising-sweep-250-strategic-baseline/confirmed-clock-cadence.json':
    '02628aa805a18b8900d02fff5f0b7912a2d3b104076b5566b3cb76c2de5044ab',
  'docs/balance/rising-sweep-250-strength-pass/confirmed-clock-cadence.json':
    'f3c841e62c08824aff4c0ce0ee40257684150e102e762d6af816e4d30af7dd6b',
  'docs/balance/rising-sweep-250-strength-pass/pre-balance-baseline-45dd97d.json':
    '3a642e525b6d6f372cb528d6602f78d2fee5a95a6df8fcd8a6a8b9a60089b170',
  'docs/balance/rising-sweep-250/confirmed-clock-cadence.json':
    '602159efc382771101950b0070acc7288296981db28893b2791f5e2cb6836697',
  // RISE-0MWKLL5IN007W3M1: the retire-parity re-baseline. The harness now
  // models the retire action for both sides, so the strategic cadence moved;
  // the before/after figures and the accepted re-baseline are recorded in
  // `docs/balance/retire-cadence-decision.md`. Deliberate corpus growth (two
  // new payloads), not a rewrite of a historical figure — the pre-retire
  // strategic payloads above keep their pinned digests.
  'docs/balance/rising-sweep-250-retire-parity/confirmed-clock-cadence.json':
    '20d70f2b5a0a0e6a857fb0448284459f108f16af2b887173a12d7357f3c61358',
  'docs/balance/rising-sweep-250-retire-parity-instantFaceOff/confirmed-clock-cadence.json':
    '396edce8b6f81834caf0a9afe1199aa5ff606526b562ddb2ff3bbae31e72070a',
  // RISE-0MWJ74OJI001RR53: the key-moments 1-2 balance sweep — a new
  // same-seed A/B evidence payload, added as deliberate corpus growth (pinned
  // here per the AC3 note above), not a rewrite of a historical figure.
  // Re-recorded under the symmetric damage-exchange ruleset
  // (RISE-0MWT9SM3M0003GC3), then re-recorded again to add each side's own
  // moment-target breakdown (RISE-0MWJ74OJI001RR53) — deliberate evidence
  // growth, not a rewrite of a historical figure; every previously accepted
  // figure stays byte-identical inside the new payload.
  //
  // RISE-0MX0J5RV4003ZQDF: the slot-bound moment ruleset (a moment is placed on
  // a timeline slot under the character gate and lifts every allied character
  // there) is a genuine rules change that moves the measured figures; both
  // moment evidence payloads were re-measured on the clean base commit
  // `c2ade411` / `81c8195d` and these pins track that deliberate re-record.
  // Re-recorded again for RISE-0MX0J5T04005WR00: the key figure doubles its
  // printed strength in place of the bonus and the named enemy loses `value`,
  // moving the measured figures once more. Re-recorded again for
  // RISE-0MX0J5U5Y001ZI8G: an undefended slot-bound moment is swept to its
  // owner's discard pile when the enemy takes the slot, with no face-off.
  // Re-recorded again for the slot-targeted adversary moment pricing and its
  // re-tuned threshold (RISE-0MX0J5VB7006NJHW), which moves the measured
  // adversary moment figures.
  // Re-recorded again for the widened contested gate
  // (RISE-0MY7JYPLR007U5Y6), and again for the concession polarity and the
  // `moment-peel-emancipation` re-cast (RISE-0MY9CVSG3001I9Y5), which move the
  // measured figures on the concession deck.
  // Re-recorded again for the emptied-slot moment purge
  // (RISE-0MYABD5X4008O9P0): a moment is purged to its owner's discard pile
  // when its slot loses its last character, moving the measured moment figures.
  'docs/balance/rising-sweep-250-key-moments/key-moments.json':
    '1498a3a93e6891b24d2b954d926ac692a8aef00d2a54e3ec70247db0404c7cda',
  // Re-recorded under the symmetric damage-exchange ruleset and now part of
  // the labelled corpus: the directory has no `rising-sweep-` prefix, so the
  // name-based enumeration used to skip it entirely (RISE-0MWT9SM3M0003GC3).
  // Re-recorded for the slot-bound moment ruleset (RISE-0MX0J5RV4003ZQDF), again
  // for key-figure doubling / named-enemy debuff (RISE-0MX0J5T04005WR00), and
  // again for the no-battle sweep rule (RISE-0MX0J5U5Y001ZI8G), and again for
  // the slot-targeted adversary pricing / re-tuned threshold
  // (RISE-0MX0J5VB7006NJHW), and again for the concession polarity and the
  // `moment-peel-emancipation` re-cast (RISE-0MY9CVSG3001I9Y5), and again for
  // the emptied-slot moment purge (RISE-0MYABD5X4008O9P0).
  'docs/balance/rising-moment-adversary-250/moment-adversary.json':
    'c702f119a42b385ca5fedb10eb5d44717b118eca96c2c6fb8528a4403aab094b',
  // RISE-0MWX1XQJH001NUUY: the fresh 250-seed sweep the restored cadence bands
  // are derived from — deliberate corpus growth (a new payload, pinned here per
  // the AC3 note above), not a rewrite of a historical figure.
  // Re-recorded for the widened contested gate (RISE-0MY7JYPLR007U5Y6).
  'docs/balance/rising-sweep-250-progressiveFaceOff-cadence-pin/confirmed-clock-cadence.json':
    '7816bd7bacdfa8465c294d2785d415fc2103a70831e7e368c86e02622bd7acb3',
  // RISE-0MWXJ8YGF0045T5H: the instantFaceOff retune's own clean-base "before"
  // sweeps — the shipped configuration re-measured on the retune's base for
  // both shipped mechanics. Deliberate corpus growth (new payloads), not a
  // rewrite of a historical figure.
  'docs/balance/rising-sweep-250-instantFaceOff-retune-before/confirmed-clock-cadence.json':
    '5895362e91339c50d89a6ddb5c3a9f4bb8f0b737be414df842c3fb77ba3ff8b5',
  'docs/balance/rising-sweep-250-progressiveFaceOff-retune-before/confirmed-clock-cadence.json':
    '9c823237e9fb3e1618d863833e8031c2d6440d1165e466e9f9bfdfbc5190f77b',
  // RISE-0MX0IGODG009WP74: the retire-advantage re-baseline's fresh twins —
  // the shipped `progressiveFaceOff` cadence and its weight-sensitivity grid,
  // re-measured with the retire advantage gate on. Deliberate corpus growth
  // (new payloads), not a rewrite of a historical figure.
  // Re-recorded for the widened contested gate (RISE-0MY7JYPLR007U5Y6).
  'docs/balance/rising-sweep-250-retire-advantage/confirmed-clock-cadence.json':
    '12f64246017e101d522fd0fd03f629b8a6928d90cf86d5c733eec5c15fa74195',
  'docs/balance/rising-sweep-250-retire-advantage-sensitivity/weight-sensitivity.json':
    '7bee2791850c83ee36b675c318550ada63e1c6c5ece52f70fffb0019e35527a8',
  // RISE-0MVXY5DBT008L75K: the contested-stack rule balance sweep — three
  // fresh same-seed payloads (the post-rule `legacy-single` twin, its pre-rule
  // `-batch-fix` replay on `ad4e0d7b`, and the stacking `strategic` profile
  // that actually exercises the rule). Deliberate corpus growth, not a rewrite
  // of a historical figure.
  'docs/balance/rising-sweep-250-contested-stack-rule/confirmed-clock-cadence.json':
    'ddf5f7c68efe0be414f207a8972b3fc2062729dec56296fc7691ac4974b33720',
  'docs/balance/rising-sweep-250-contested-stack-rule-batch-fix/confirmed-clock-cadence.json':
    '0ee99e307917d8179a670b199db342d4a4dd0b8244b32057015643da0e63bf91',
  'docs/balance/rising-sweep-250-contested-stack-rule-strategic/confirmed-clock-cadence.json':
    '01db20b71b748675fa57141c26ddc40beacc700ed9b93b979d577f07235a6edb',
  // RISE-0MXDQLJRM005PFF3: the final-chance wall survival/break measurement —
  // four fresh same-seed payloads (250/1,000 × armed/wall-off) recording the
  // granted/broken/survived counters and rates. Deliberate corpus growth (new
  // payloads, pinned here per the AC3 note above), not a rewrite of a
  // historical figure.
  // Re-recorded for the widened contested gate (RISE-0MY7JYPLR007U5Y6).
  'docs/balance/rising-sweep-250-final-chance/confirmed-clock-cadence.json':
    '05c1d7b23bb6943367ae77683ed469aa985782f2b079201eb904162f77cf08e6',
  'docs/balance/rising-sweep-250-final-chance-wall-off/confirmed-clock-cadence.json':
    '38acb902320c03f4ef496e394308de02dceefdf6f9b7e504177991a7464e22af',
  'docs/balance/rising-sweep-1000-final-chance/confirmed-clock-cadence.json':
    '7d9eace12824e54ae3e66bf66062b383a48415ebb87ac9bbb73849bccc30b503',
  'docs/balance/rising-sweep-1000-final-chance-wall-off/confirmed-clock-cadence.json':
    '9f9d16b8c7d1bcdb7fdc10beb191a11aad7758f2171df671a64f5aae25857dee',
  // RISE-0MXVURZJ8006UWA7: the shipped reply-aware AI reading on the
  // retuned 68-card deck — deliberate corpus growth (a new payload), not a
  // rewrite of a historical figure.
  'docs/balance/rising-sweep-250-ai-epoch-deck-68/confirmed-clock-cadence.json':
    '697a10cc8e6738a83d41032059d8e79af75c8d95166248a70595ac2e357aaa9d',
};

/** The committed payload paths of every artefact (labelled or not). */
function committedPayloads(): string[] {
  const paths: string[] = [];
  for (const artefact of ARTEFACTS) {
    if (artefact.payloadPath !== null) {
      paths.push(artefact.payloadPath);
    }
    if (artefact.isDirectory) {
      for (const file of readdirSync(join(BALANCE_DIR, artefact.name))) {
        if (!file.endsWith('.json') || isLabelFile(file)) {
          continue;
        }
        const path = join(BALANCE_DIR, artefact.name, file);
        if (path !== artefact.payloadPath) {
          paths.push(path);
        }
      }
    }
  }
  return paths;
}

/** A path relative to `docs/balance/`, the form the pins are recorded in. */
function relativeToBalance(path: string): string {
  return `docs/balance/${path.slice(BALANCE_DIR.length)}`;
}

describe('the historical sweep corpus is labelled with its measuring opponent (AC4)', () => {
  it('enumerates the committed corpus', () => {
    // A guard against an empty or broken enumeration: the corpus is large and
    // the pinned pre-change batches below are all present in it.
    expect(DIRECTORIES.length).toBeGreaterThan(20);
    for (const name of [
      'rising-sweep-250-progressiveFaceOff-final-tree',
      'rising-sweep-250-instantFaceOff-final-tree',
      'rising-sweep-250-progressiveFaceOff-ai-contest',
      'rising-sweep-250-instantFaceOff-ai-contest',
      'rising-sweep-250-progressiveFaceOff-first-occupied-shift',
    ]) {
      expect(DIRECTORIES.map((artefact) => artefact.name)).toContain(name);
    }
    // The loose report pair is part of the corpus too, not a stray file.
    expect(ARTEFACTS.map((artefact) => artefact.name)).toContain(
      'rising-sweep-1000-progressiveFaceOff-tie-neutral',
    );
    // The moment-adversary family is a sweep family in its own right: its
    // directory carries a generated payload, so it is labelled even though its
    // name has no `rising-sweep-` prefix (RISE-0MWT9SM3M0003GC3 AC4).
    expect(DIRECTORIES.map((artefact) => artefact.name)).toContain(
      'rising-moment-adversary-250',
    );
  });

  it('gives every sweep artefact a machine-readable label naming an opponent', () => {
    for (const artefact of ARTEFACTS) {
      const label = readLabel(artefact);
      // The sidecar is an annotation, so it carries exactly one fact.
      expect(Object.keys(label), `${artefact.name} label keys`).toEqual(['opponent']);
      expect(typeof label.opponent, `${artefact.name} opponent type`).toBe('string');
      expect(label.opponent.trim(), `${artefact.name} opponent`).not.toBe('');
    }
  });

  it('labels each sweep with the opponent its own payload records', () => {
    for (const artefact of ARTEFACTS) {
      const label = readLabel(artefact);
      expect(label.opponent, `${artefact.name} label vs its payload`).toBe(
        measuredOpponent(artefact.payloadPath),
      );
    }
    // Both eras are represented: the corpus is the pre-seam one, and the
    // strategic baselines that followed the seam are labelled as measured.
    const labels = ARTEFACTS.map((artefact) => readLabel(artefact).opponent);
    expect(labels.filter((label) => label === LEGACY_OPPONENT).length).toBeGreaterThan(20);
    expect(labels).toContain('strategic');
  });

  it('names a player policy the sweep CLI can reproduce the figures with', () => {
    for (const artefact of ARTEFACTS) {
      const { opponent } = readLabel(artefact);
      const options = parseArgs([
        '--seeds',
        '1',
        '--player-policy',
        opponent,
      ]);
      expect(options.playerPolicy, `${artefact.name} reproduce profile`).toBe(opponent);
    }
  });
});

describe('every labelled sweep states in prose which opponent measured it (AC2)', () => {
  it('names the labelled opponent and its --player-policy in every markdown twin', () => {
    for (const artefact of ARTEFACTS) {
      const { opponent } = readLabel(artefact);
      expect(artefact.markdownPaths.length, `${artefact.name} has no markdown twin`).toBeGreaterThan(0);
      // A weight-sensitivity table is reproduced with `--weight-sensitivity`; a
      // cadence report is not. The prose command must match the payload it sits
      // beside (RISE-0MWACBH110093ACD).
      const isWeightSensitivity =
        artefact.payloadPath !== null && basename(artefact.payloadPath) === 'weight-sensitivity.json';
      for (const markdownPath of artefact.markdownPaths) {
        const markdown = readFileSync(markdownPath, 'utf8');
        const prose = PROSE_LINE.exec(markdown);
        if (prose) {
          expect(
            prose[1],
            `${relativeToBalance(markdownPath)} names the wrong opponent`,
          ).toBe(opponent);
          // The line points at the reproduction profile, not just the name.
          expect(
            prose[0],
            `${relativeToBalance(markdownPath)} names no reproduce profile`,
          ).toContain(`--player-policy ${opponent}`);
          // The reproduce command names the right report mode: a sensitivity
          // table needs `--weight-sensitivity`, a cadence report must not
          // carry it.
          if (isWeightSensitivity) {
            expect(
              prose[0],
              `${relativeToBalance(markdownPath)} reproduce command omits --weight-sensitivity`,
            ).toContain('--weight-sensitivity');
          } else {
            expect(
              prose[0],
              `${relativeToBalance(markdownPath)} repeats --weight-sensitivity on a cadence report`,
            ).not.toContain('--weight-sensitivity');
          }
          continue;
        }
        // Reports the CLI generates outside cadence mode (the
        // weight-sensitivity table) state the same two facts as structured
        // bullets: the measuring policy, and the `--player-policy` that
        // reproduces the table.
        const statesOpponent = new RegExp(
          `^- Player policy: \\*\\*${opponent}\\*\\*`,
          'm',
        ).test(markdown);
        const namesReproduction = new RegExp(
          `^- Reproduce: .*--player-policy ${opponent}(?:\\s|$)`,
          'm',
        ).test(markdown);
        expect(
          statesOpponent,
          `${relativeToBalance(markdownPath)} states no measuring opponent`,
        ).toBe(true);
        expect(
          namesReproduction,
          `${relativeToBalance(markdownPath)} names no reproduce profile`,
        ).toBe(true);
      }
    }
  });
});

describe('the prose points at the script that generated the payload (AC4)', () => {
  /** The generator script a committed payload records, when it records one. */
  function recordedScript(payloadPath: string | null): string | null {
    if (payloadPath === null) {
      return null;
    }
    const payload = JSON.parse(readFileSync(payloadPath, 'utf8')) as {
      readonly generation?: { readonly script?: string };
    };
    const script = payload.generation?.script;
    return typeof script === 'string' && script.length > 0 ? script : null;
  }

  it('names the generator the payload records, not the cadence report by default', () => {
    // A moments or moment-adversary payload replayed with the cadence report is
    // not its reproduce command: the prose must cite the script that wrote the
    // figures beside it (RISE-0MWT9SM3M0003GC3 AC4). Payloads that predate the
    // `generation` block record no script, so the cadence default stands for
    // them.
    let scripted = 0;
    const scripts = new Set<string>();
    for (const artefact of ARTEFACTS) {
      const script = recordedScript(artefact.payloadPath);
      if (script === null) {
        continue;
      }
      scripted += 1;
      scripts.add(script);
      for (const markdownPath of artefact.markdownPaths) {
        const markdown = readFileSync(markdownPath, 'utf8');
        const prose = PROSE_LINE.exec(markdown);
        if (prose === null) {
          // Non-cadence reports state the same facts as structured bullets.
          continue;
        }
        expect(
          prose[0],
          `${relativeToBalance(markdownPath)} cites the wrong generator script`,
        ).toContain(`--script ${script}`);
      }
    }
    // Both non-cadence generators are represented, so the assertion is not
    // vacuous on a corpus of cadence reports alone.
    expect(scripted).toBeGreaterThan(10);
    expect([...scripts]).toContain('scripts/rising-moments-sweep.ts');
    expect([...scripts]).toContain('scripts/rising-moment-adversary-report.ts');
  });
});

describe("'legacy-single' is the profile the reproduction spec proves (AC1)", () => {
  it('pins the same profile and labels every batch it reproduces', () => {
    const spec = readFileSync(LEGACY_SPEC, 'utf8');
    // The reproduction spec names the profile explicitly, so the label and the
    // executable proof cannot drift apart.
    expect(spec).toMatch(/playerPolicy: 'legacy-single'/);

    const reproduced = [
      'rising-sweep-250-progressiveFaceOff-final-tree',
      'rising-sweep-250-instantFaceOff-final-tree',
      'rising-sweep-250-progressiveFaceOff-ai-contest',
      'rising-sweep-250-instantFaceOff-ai-contest',
      'rising-sweep-250-progressiveFaceOff-first-occupied-shift',
    ];
    for (const name of reproduced) {
      // The spec reads these committed payloads by name…
      expect(spec, `${name} is not reproduced by the legacy spec`).toContain(name);
      // …and each one is labelled with the profile the spec reproduces it with.
      const artefact = ARTEFACTS.find((candidate) => candidate.name === name);
      expect(artefact, `${name} is not in the labelled corpus`).toBeDefined();
      expect(readLabel(artefact!).opponent, `${name} label`).toBe(LEGACY_OPPONENT);
    }
  });
});

describe('decision records that quote the pre-change corpus name the opponent (AC5)', () => {
  /**
   * The records whose figures are the pre-seam corpus's. Each one must say
   * **who measured** those figures, not merely cite them: the label on the
   * sweep and the label in the record have to agree.
   */
  const RECORDS = [
    'ai-contest-stacking-decision.md',
    'support-bonus-retune-decision.md',
    'contested-slot-gate-cadence-decision.md',
    'coexistence-discard-cadence-decision.md',
    'tie-neutral-disposal-decision.md',
    'shared-timeline-cadence-decision.md',
    'confirmed-clock-cadence-decision.md',
    'unplayable-discard-cadence-decision.md',
  ] as const;

  it('names legacy-single as the measuring opponent of the pre-change figures', () => {
    for (const record of RECORDS) {
      const markdown = readFileSync(join(BALANCE_DIR, record), 'utf8');
      // Whitespace is collapsed first: the sentence wraps differently in each
      // record, but it must always say the pre-change sweep figures were
      // measured with `legacy-single`.
      const collapsed = markdown.replace(/\s+/g, ' ');
      expect(collapsed, record).toMatch(
        /pre-change sweep figures[^.]{0,60} measured with the \*\*`legacy-single`\*\*/,
      );
    }
  });
});

describe('the annotation changed no measured figure (AC3)', () => {
  it('keeps every committed payload byte-identical to its pre-annotation value', () => {
    const payloads = committedPayloads();
    const pinned = Object.keys(PRE_ANNOTATION_FIGURES);
    // The pin covers the corpus exactly: a payload added or removed is a
    // deliberate corpus change that must update this list (and its figures).
    expect(payloads.map(relativeToBalance).sort()).toEqual([...pinned].sort());

    for (const payloadPath of payloads) {
      const digest = createHash('sha256').update(readFileSync(payloadPath)).digest('hex');
      expect(digest, `${relativeToBalance(payloadPath)} no longer holds its committed figures`).toBe(
        PRE_ANNOTATION_FIGURES[relativeToBalance(payloadPath)],
      );
    }
  });

  it('keeps the annotation out of the generated payloads', () => {
    // The label lives in a sidecar precisely so the payload stays untouched;
    // an opponent field inside a payload would be a rewrite, not an annotation.
    for (const payloadPath of committedPayloads()) {
      const payload = JSON.parse(readFileSync(payloadPath, 'utf8')) as Record<string, unknown>;
      expect(payload, `${relativeToBalance(payloadPath)} carries an opponent annotation`).not.toHaveProperty(
        'opponent',
      );
    }
  });
});

describe('every payload is labelled history or cleanly generated evidence (release verification)', () => {
  /** Dataset-carrying JSON files inside one labelled artefact. */
  function payloadsOf(artefact: SweepArtefact): string[] {
    if (!artefact.isDirectory) {
      return artefact.payloadPath === null ? [] : [artefact.payloadPath];
    }
    return readdirSync(join(BALANCE_DIR, artefact.name))
      .filter((file) => file.endsWith('.json') && !isLabelFile(file))
      .map((file) => join(BALANCE_DIR, artefact.name, file));
  }

  it('keeps legacy payloads byte-identical to their pinned history', () => {
    let legacyPayloads = 0;
    for (const artefact of ARTEFACTS) {
      if (readLabel(artefact).opponent !== LEGACY_OPPONENT) {
        continue;
      }
      for (const payloadPath of payloadsOf(artefact)) {
        legacyPayloads += 1;
        const digest = createHash('sha256').update(readFileSync(payloadPath)).digest('hex');
        expect(
          PRE_ANNOTATION_FIGURES[relativeToBalance(payloadPath)],
          `${relativeToBalance(payloadPath)} is not pinned history`,
        ).toBe(digest);
      }
    }
    // The annotation's whole premise: history is annotated, never rewritten.
    expect(legacyPayloads).toBeGreaterThan(20);
  });

  it('records a clean (non-dirty) base commit for every non-legacy baseline', () => {
    let generatedPayloads = 0;
    for (const artefact of ARTEFACTS) {
      if (readLabel(artefact).opponent === LEGACY_OPPONENT) {
        continue;
      }
      for (const payloadPath of payloadsOf(artefact)) {
        generatedPayloads += 1;
        const payload = JSON.parse(readFileSync(payloadPath, 'utf8')) as {
          readonly baseCommit?: unknown;
        };
        expect(
          typeof payload.baseCommit,
          `${relativeToBalance(payloadPath)} records no base commit`,
        ).toBe('string');
        // A payload generated on a dirty tree cannot be reproduced from any
        // commit, so the release evidence may never carry the `-dirty` suffix.
        expect(
          String(payload.baseCommit),
          `${relativeToBalance(payloadPath)} was generated on a dirty tree`,
        ).not.toMatch(/-dirty$/);
      }
    }
    // The strategic baseline, its armed/disarmed comparison and both weight
    // sensitivity tables — the evidence this epic exists to produce.
    expect(generatedPayloads).toBeGreaterThanOrEqual(4);
  });
});
