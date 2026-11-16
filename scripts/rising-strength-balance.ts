/**
 * 1916: The Rising — strength balance CLI (RISE-0MVPZ32R1001LWWX).
 *
 * Designer-facing entry point for the balance pass: it reports the current
 * strength assignment and the solver's re-assignment, and with an explicit
 * `--write` it persists that re-assignment to the two data files it owns.
 *
 * Usage:
 *
 *   npm run balance:strength                       # dry run: report only
 *   npm run balance:strength -- --json             # machine-readable report
 *   npm run balance:strength -- --write            # persist the re-assignment
 *   npm run balance:strength -- --target-total 136 # override the per-deck target
 *   npm run balance:strength -- --data-dir DIR     # read/write another data dir
 *
 * The report always carries the per-card before/after diff, the per-era
 * summary (both sides: 1/2/3 counts, points, delta, bell-curve pass/fail and
 * each era's Spirit-vs-Adversary point delta), the deck totals and the gender
 * tilt. `--write` rewrites only the strength
 * numbers via `src/TheRisingBalanceToolkit.ts`, so key order, formatting and
 * every other field are preserved (a minimal textual diff). On data that is
 * already balanced the command prints "No changes needed" and writes nothing,
 * which keeps a repeated run idempotent (stable content and mtime).
 *
 * Exit codes (also documented in the README):
 *
 * - `0` — the decks are already balanced, or `--write` persisted the fix.
 * - `1` — the dry run found an out-of-balance deck (a CI-usable gate).
 * - `2` — the solver reports the target infeasible; the report names the first
 *   unsatisfiable priority rank.
 * - `3` — a usage or input error (bad flag, unreadable or malformed data).
 *
 * The pure input assembly, report shaping and in-place rewriting live in
 * `src/TheRisingBalanceToolkit.ts`; this script only does argument parsing,
 * file I/O and exit-code mapping.
 *
 * @module risingStrengthBalance
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TARGET_TOTAL, type BalanceStrength } from '../src/TheRisingBalance';
import { ERAS, SPIRITS } from '../src/TheRisingContent';
import { GENDERS } from '../src/TheRisingGenders';
import {
  BALANCE_EXIT_CODES,
  buildBalanceView,
  renderBalanceReport,
  rewriteAdversaryStrengths,
  rewriteSpiritStrengths,
  type BalanceDeckCard,
} from '../src/TheRisingBalanceToolkit';

/** The repository root (this script lives in `scripts/`). */
const REPOSITORY_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** The directory that owns the two authored strength files, by default. */
const DEFAULT_DATA_DIR_LABEL = 'src/data';

const USAGE = `Usage: npm run balance:strength -- [options]

Reports the current spirit/adversary strength balance and the solver's
re-assignment. Prints only; add --write to persist the re-assignment.

Options:
  --write               persist the re-assignment to spirit-strengths.json and
                        adversaries.json (default is a dry run)
  --target-total <n>    target strength points per deck (default ${DEFAULT_TARGET_TOTAL})
  --json                print the report as JSON
  --data-dir <dir>      read and write the strength files in <dir>
                        (default ${DEFAULT_DATA_DIR_LABEL})
  -h, --help            show this help

Exit codes:
  0  the decks are already balanced, or --write persisted the fix
  1  the dry run found an out-of-balance deck
  2  the solver reports the target infeasible (names the first failing rank)
  3  usage or input error`;

/** A usage or input error, mapped to {@link BALANCE_EXIT_CODES.usage}. */
class BalanceCliError extends Error {}

/** Parsed command-line options. */
interface CliOptions {
  readonly write: boolean;
  readonly json: boolean;
  readonly targetTotal: number;
  /** The resolved directory that holds the two data files. */
  readonly dataDir: string;
  /** The directory as the operator spelled it, for human-readable output. */
  readonly dataDirLabel: string;
}

/** One adversary record as the authored data file stores it. */
interface ParsedAdversary {
  readonly id: string;
  readonly name: string;
  readonly eraId: string;
  readonly strength: BalanceStrength;
}

function parseArgs(argv: readonly string[]): CliOptions | 'help' {
  let write = false;
  let json = false;
  let targetTotal = DEFAULT_TARGET_TOTAL;
  let dataDir = join(REPOSITORY_ROOT, 'src', 'data');
  let dataDirLabel = DEFAULT_DATA_DIR_LABEL;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (argument === '--write') {
      write = true;
    } else if (argument === '--json') {
      json = true;
    } else if (argument === '--help' || argument === '-h') {
      return 'help';
    } else if (argument === '--target-total') {
      const raw = argv[index + 1];
      index += 1;
      const value = Number(raw);
      if (raw === undefined || !Number.isInteger(value) || value <= 0) {
        throw new BalanceCliError(`--target-total expects a positive integer, got "${raw}".`);
      }
      targetTotal = value;
    } else if (argument === '--data-dir') {
      const raw = argv[index + 1];
      index += 1;
      if (raw === undefined || raw.trim() === '') {
        throw new BalanceCliError('--data-dir expects a directory path.');
      }
      dataDir = isAbsolute(raw) ? raw : resolve(raw);
      dataDirLabel = raw;
    } else {
      throw new BalanceCliError(`Unknown argument "${argument}".`);
    }
  }

  return { write, json, targetTotal, dataDir, dataDirLabel };
}

/** Read a data file, turning a filesystem failure into an actionable error. */
function readDataFile(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new BalanceCliError(`cannot read ${path}: ${reason}`);
  }
}

/** Parse and validate the spirit-strength table. */
function readSpiritStrengths(text: string, path: string): Record<string, BalanceStrength> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new BalanceCliError(`${path} is not valid JSON: ${reason}`);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BalanceCliError(`${path} must be a JSON object keyed by spirit id.`);
  }

  const strengths: Record<string, BalanceStrength> = {};
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (value !== 1 && value !== 2 && value !== 3) {
      throw new BalanceCliError(
        `${path} has an invalid strength for "${id}" (${String(value)}); strengths must be 1, 2 or 3.`,
      );
    }
    strengths[id] = value;
  }
  return strengths;
}

/** Parse and validate the adversary deck. */
function readAdversaries(text: string, path: string): ParsedAdversary[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new BalanceCliError(`${path} is not valid JSON: ${reason}`);
  }
  if (!Array.isArray(parsed)) {
    throw new BalanceCliError(`${path} must be a JSON array of adversary records.`);
  }

  return parsed.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new BalanceCliError(`${path} entry ${index} must be an object.`);
    }
    const record = entry as Record<string, unknown>;
    const { id, name, eraId, strength } = record;
    if (typeof id !== 'string' || typeof name !== 'string' || typeof eraId !== 'string') {
      throw new BalanceCliError(
        `${path} entry ${index} must carry string "id", "name" and "eraId" fields.`,
      );
    }
    if (strength !== 1 && strength !== 2 && strength !== 3) {
      throw new BalanceCliError(
        `${path} has an invalid strength for "${id}" (${String(strength)}); strengths must be 1, 2 or 3.`,
      );
    }
    return { id, name, eraId, strength };
  });
}

/**
 * Assemble the card list in era order: each era's spirits first, then its
 * adversaries. Every shipped spirit and adversary must be placed in exactly
 * one era chapter, so a roster that drifts from the authored eras fails loudly
 * instead of silently dropping a card from the balance.
 */
function collectCards(
  spiritStrengths: Readonly<Record<string, BalanceStrength>>,
  adversaries: readonly ParsedAdversary[],
): BalanceDeckCard[] {
  const spiritById = new Map(SPIRITS.map((spirit) => [spirit.id, spirit]));
  const eraIds = new Set(ERAS.map((era) => era.id));
  const cards: BalanceDeckCard[] = [];
  const placedSpirits = new Set<string>();

  for (const era of ERAS) {
    for (const spiritId of era.spiritIds) {
      const spirit = spiritById.get(spiritId);
      if (spirit === undefined) {
        throw new BalanceCliError(`Era "${era.id}" names unknown spirit "${spiritId}".`);
      }
      const strength = spiritStrengths[spiritId];
      if (strength === undefined) {
        throw new BalanceCliError(
          `The spirit-strength table has no entry for "${spiritId}"; add it before balancing.`,
        );
      }
      const gender = GENDERS[spiritId];
      if (gender === undefined) {
        throw new BalanceCliError(
          `The gender table has no entry for "${spiritId}"; add it before balancing.`,
        );
      }
      placedSpirits.add(spiritId);
      cards.push({
        id: spiritId,
        name: spirit.name,
        side: 'spirit',
        eraId: era.id,
        eraTitle: era.title,
        gender,
        strength,
      });
    }

    for (const adversary of adversaries) {
      if (adversary.eraId !== era.id) {
        continue;
      }
      const gender = GENDERS[adversary.id];
      if (gender === undefined) {
        throw new BalanceCliError(
          `The gender table has no entry for adversary "${adversary.id}"; add it before balancing.`,
        );
      }
      cards.push({
        id: adversary.id,
        name: adversary.name,
        side: 'adversary',
        eraId: era.id,
        eraTitle: era.title,
        gender,
        strength: adversary.strength,
      });
    }
  }

  for (const spirit of SPIRITS) {
    if (!placedSpirits.has(spirit.id)) {
      throw new BalanceCliError(
        `Spirit "${spirit.id}" is not a member of any era chapter; add it to ERAS before balancing.`,
      );
    }
  }
  for (const adversary of adversaries) {
    if (!eraIds.has(adversary.eraId)) {
      throw new BalanceCliError(
        `Adversary "${adversary.id}" names unknown era "${adversary.eraId}".`,
      );
    }
  }

  return cards;
}

/**
 * Run the CLI.
 *
 * @returns The documented exit code.
 */
function main(): number {
  const options = parseArgs(process.argv.slice(2));
  if (options === 'help') {
    console.log(USAGE);
    return BALANCE_EXIT_CODES.balanced;
  }

  const spiritPath = join(options.dataDir, 'spirit-strengths.json');
  const adversaryPath = join(options.dataDir, 'adversaries.json');
  const spiritText = readDataFile(spiritPath);
  const adversaryText = readDataFile(adversaryPath);
  const spiritStrengths = readSpiritStrengths(spiritText, spiritPath);
  const adversaries = readAdversaries(adversaryText, adversaryPath);
  const cards = collectCards(spiritStrengths, adversaries);

  const view = buildBalanceView(cards, { targetTotal: options.targetTotal });
  const written: string[] = [];

  if (options.write && view.feasible && view.strengthsAfter !== null) {
    // Compute both rewritten texts before writing either one, so a validation
    // error can never leave the pair half-updated.
    const nextSpiritText = rewriteSpiritStrengths(spiritText, view.strengthsAfter);
    const nextAdversaryText = rewriteAdversaryStrengths(adversaryText, view.strengthsAfter);
    if (nextSpiritText !== spiritText) {
      writeFileSync(spiritPath, nextSpiritText, 'utf8');
      written.push(`${options.dataDirLabel}/spirit-strengths.json`);
    }
    if (nextAdversaryText !== adversaryText) {
      writeFileSync(adversaryPath, nextAdversaryText, 'utf8');
      written.push(`${options.dataDirLabel}/adversaries.json`);
    }
  }

  if (options.json) {
    console.log(JSON.stringify({ ...view, written }, null, 2));
  } else {
    console.log(
      renderBalanceReport(view, {
        mode: options.write ? 'write' : 'dry-run',
        written,
      }),
    );
  }

  if (!view.feasible) {
    return BALANCE_EXIT_CODES.infeasible;
  }
  if (!options.write && view.diffs.length > 0) {
    return BALANCE_EXIT_CODES.outOfBalance;
  }
  return BALANCE_EXIT_CODES.balanced;
}

try {
  process.exitCode = main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`balance:strength error: ${message}`);
  if (error instanceof BalanceCliError) {
    console.error('\nRun with --help for the command usage.');
  }
  process.exitCode = BALANCE_EXIT_CODES.usage;
}
