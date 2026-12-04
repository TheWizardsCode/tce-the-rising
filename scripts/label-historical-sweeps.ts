/**
 * One-off annotation script: label the historical sweep corpus with the
 * opponent that measured it (RISE-0MW3N3KUR003RUD6; parent
 * RISE-0MW3GUJUA000XKGB AC4, label half).
 *
 * The corpus predates the reference-player seam (RISE-0MW3N3JJL007L46P): its
 * figures were measured with the constructive `'legacy-single'` opponent, while
 * the baselines committed afterwards were measured with the `'strategic'` one.
 * History is **annotated, never rewritten**, so the annotation is additive:
 *
 * - a machine-readable sidecar names the measuring opponent — `<dir>/opponent.json`
 *   for a sweep directory, `<basename>.opponent.json` for a loose report pair;
 * - one prose line in every markdown twin names that opponent and the
 *   `--player-policy` value that reproduces the figures.
 *
 * No generated payload is ever written, so every measured figure stays
 * byte-identical (pinned by `tests/the-rising/rising-legacy-corpus-label.test.ts`).
 *
 * The label is **derived from the committed payload, never hand-assigned**: a
 * report that records `player.policy` is labelled with exactly that policy, and
 * a pre-seam report — which records none — is labelled `'legacy-single'`.
 *
 * The corpus is the set of committed sweep directories — defined by the
 * generated payload each one carries, so a second family
 * (`rising-moment-adversary-*`) is annotated without a code change.
 *
 * Re-runnable and idempotent: a second run changes nothing.
 *
 * Usage: `npx tsx scripts/label-historical-sweeps.ts`
 */

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const BALANCE_DIR = resolve('docs/balance');

/** The constructive opponent the pre-seam corpus was measured with. */
const LEGACY_OPPONENT = 'legacy-single';

/** The generator that writes a cadence report (the default reproduce script). */
const CADENCE_REPORT_SCRIPT = 'scripts/rising-cadence-report.ts';

/** One prose description per reference player the corpus can be labelled with. */
const OPPONENT_PROSE: Readonly<Record<string, string>> = {
  'legacy-single': 'the constructive pre-seam opponent that never stacked contest cards',
  strategic: 'the scoring opponent that stacks when stacking pays',
  'stack-max': 'the declared largest-stack bracket opponent',
};

/** The machine-readable label written beside each sweep artefact. */
interface OpponentLabel {
  readonly opponent: string;
}

/** One committed sweep artefact — a directory, or a loose `<name>.md`/`.json` pair. */
interface SweepArtefact {
  /** The directory name, or the loose pair's basename. */
  readonly name: string;
  /** The machine-readable label sidecar. */
  readonly labelPath: string;
  /** The generated payload the label is derived from, when one is committed. */
  readonly payloadPath: string | null;
  /** The markdown twins that gain the prose line. */
  readonly markdownPaths: readonly string[];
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
    // its name. The corpus has more than one family (`rising-sweep-*` and
    // `rising-moment-adversary-*`), and a name-prefix filter left the second
    // family unannotated (RISE-0MWT9SM3M0003GC3 AC4).
    const payloadPath = payloadIn(fullPath);
    if (payloadPath === null) {
      continue;
    }
    artefacts.push({
      name,
      labelPath: join(fullPath, 'opponent.json'),
      payloadPath,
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
    // and the decision records), so accepting any `.md`/`.json` pair would
    // annotate the documentation itself.
    if (!name.startsWith('rising-sweep-')) {
      continue;
    }
    // Decision records are not sweep twins (RISE-0MW3GUBZA009EKRE).
    if (name.endsWith('-decision.md')) {
      continue;
    }
    const basename = name.slice(0, -'.md'.length);
    const payloadPath = join(BALANCE_DIR, `${basename}.json`);
    artefacts.push({
      name: basename,
      labelPath: join(BALANCE_DIR, `${basename}.opponent.json`),
      payloadPath: existsSync(payloadPath) ? payloadPath : null,
      markdownPaths: [join(BALANCE_DIR, name)],
    });
  }

  return artefacts;
}

/**
 * The reference player a committed payload records (absent before the seam).
 *
 * Two payload shapes name the reference player:
 *
 * - a cadence report records it nested as `player.policy`;
 * - a `weight-sensitivity.json` report records it at the **top level** as
 *   `playerPolicy`.
 *
 * Both are read here (top level first, then nested) so a strategic sweep is
 * labelled with its real measuring opponent rather than defaulting to
 * `legacy-single` because the shape was not recognised
 * (RISE-0MWACBH110093ACD).
 */
function measuredOpponent(payloadPath: string | null): string {
  if (payloadPath === null) {
    return LEGACY_OPPONENT;
  }
  const payload = JSON.parse(readFileSync(payloadPath, 'utf8')) as {
    readonly player?: { readonly policy?: string };
    readonly playerPolicy?: string;
  };
  return payload.playerPolicy ?? payload.player?.policy ?? LEGACY_OPPONENT;
}

/**
 * Whether the artefact's payload is a weight-sensitivity table rather than a
 * cadence report.
 *
 * A `weight-sensitivity.json` report needs `--weight-sensitivity` appended to
 * its reproduce command: without it the cited command reproduces a *cadence*
 * report, not the sensitivity table the reader is looking at
 * (RISE-0MWACBH110093ACD).
 */
function isWeightSensitivityPayload(payloadPath: string | null): boolean {
  return payloadPath !== null && basename(payloadPath) === 'weight-sensitivity.json';
}

/**
 * The generator script a payload records, when it records one.
 *
 * A moments or moment-adversary sweep is not reproduced by the cadence report:
 * citing it would name a command that writes a different artefact than the
 * figures the prose sits beside (RISE-0MWT9SM3M0003GC3 AC4). Payloads that
 * record no generator (the pre-seam corpus) keep the cadence default.
 */
function recordedScript(payloadPath: string | null): string {
  if (payloadPath === null) {
    return CADENCE_REPORT_SCRIPT;
  }
  const payload = JSON.parse(readFileSync(payloadPath, 'utf8')) as {
    readonly generation?: { readonly script?: string };
  };
  const script = payload.generation?.script;
  return typeof script === 'string' && script.length > 0 ? script : CADENCE_REPORT_SCRIPT;
}

/** The prose line the annotation writes into a markdown twin. */
function proseFor(opponent: string, payloadPath: string | null): string {
  const description =
    OPPONENT_PROSE[opponent] ?? 'the reference player that measured these figures';
  const mode = isWeightSensitivityPayload(payloadPath) ? ' --weight-sensitivity' : '';
  return (
    `> This sweep was measured with the **${opponent}** reference player — ${description}. ` +
    `Reproduce: \`npx vite-node --script ${recordedScript(payloadPath)} ` +
    `--player-policy ${opponent} --seeds <count>${mode} --write docs/balance/<directory>\`.`
  );
}

/** The already-written annotation line, if the markdown carries one. */
const ANNOTATION_LINE = /^> This sweep was measured with the \*\*[^*]+\*\* reference player[^\n]*$/m;

/**
 * Write the prose line into a markdown twin, replacing an earlier annotation in
 * place so a re-run never duplicates it.
 *
 * @returns Whether the file changed.
 */
function annotateMarkdown(markdownPath: string, prose: string): boolean {
  const content = readFileSync(markdownPath, 'utf8');
  const existing = ANNOTATION_LINE.exec(content);
  if (existing !== null) {
    if (existing[0] === prose) {
      return false;
    }
    writeFileSync(
      markdownPath,
      content.slice(0, existing.index) +
        prose +
        content.slice(existing.index + existing[0].length),
      'utf8',
    );
    return true;
  }

  // A generated report anchors the line after its "Generated …" provenance
  // line; anything else (a hand-written review) gets it before its first
  // section heading.
  const generated = /^Generated .* by `scripts\/rising-cadence-report\.ts`\.$/m.exec(content);
  const heading = /^##/m.exec(content);
  if (generated === null && heading === null) {
    console.warn(`[WARN] ${markdownPath}: no provenance line or heading — skipping`);
    return false;
  }
  if (generated !== null) {
    const insertAt = generated.index + generated[0].length;
    writeFileSync(
      markdownPath,
      `${content.slice(0, insertAt)}\n\n${prose}${content.slice(insertAt)}`,
      'utf8',
    );
    return true;
  }
  const insertAt = heading!.index;
  writeFileSync(
    markdownPath,
    `${content.slice(0, insertAt)}${prose}\n\n${content.slice(insertAt)}`,
    'utf8',
  );
  return true;
}

/** Write the sidecar label, leaving an already-correct one untouched. */
function writeLabel(labelPath: string, label: OpponentLabel): boolean {
  const serialised = `${JSON.stringify(label, null, 2)}\n`;
  if (existsSync(labelPath) && readFileSync(labelPath, 'utf8') === serialised) {
    return false;
  }
  writeFileSync(labelPath, serialised, 'utf8');
  return true;
}

const artefacts = sweepArtefacts();
let labelsWritten = 0;
let markdownsWritten = 0;

for (const artefact of artefacts) {
  const opponent = measuredOpponent(artefact.payloadPath);
  if (writeLabel(artefact.labelPath, { opponent })) {
    labelsWritten += 1;
  }
  const prose = proseFor(opponent, artefact.payloadPath);
  for (const markdownPath of artefact.markdownPaths) {
    if (annotateMarkdown(markdownPath, prose)) {
      markdownsWritten += 1;
    }
  }
}

console.log(
  `Labelled ${artefacts.length} sweep artefacts ` +
    `(${labelsWritten} sidecars and ${markdownsWritten} markdown files written).`,
);
