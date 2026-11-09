/**
 * One-off script: annotate pre-change sweep directories with the opponent that
 * measured them (RISE-0MW3N3KUR003RUD6).
 *
 * Writes `opponent.json` sidecars and prose lines into every
 * `docs/balance/rising-sweep-*` directory.  Never rewrites measured figures —
 * only additive annotation.
 *
 * Usage: `npx tsx scripts/label-historical-sweeps.ts`
 */

import { writeFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const BALANCE_DIR = resolve('docs/balance');
const OPPONENT = 'legacy-single';
const PROSE = `> This sweep was measured with the **${OPPONENT}** reference player — the constructive pre-seam opponent that never stacked contest cards.  Reproduce: \`npx vite-node --script scripts/rising-cadence-report.ts --player-policy ${OPPONENT} --seeds <count> --write docs/balance/<directory>\`.`;
const SIDEcars: Record<string, unknown> = { opponent: OPPONENT };

/** All rising-sweep directories (sub-dirs of docs/balance). */
function sweepDirs(): string[] {
  return readdirSync(BALANCE_DIR)
    .filter((name) => {
      const fullPath = join(BALANCE_DIR, name);
      return name.startsWith('rising-sweep-') && statSync(fullPath).isDirectory();
    })
    .map((name) => join(BALANCE_DIR, name));
}

/** Insert PROSE after the "Generated ..." line in a markdown file. */
function annotateMarkdown(mdPath: string): void {
  const content = readFileSync(mdPath, 'utf-8');
  const generatedRe = /^(Generated .* by `scripts\/rising-cadence-report\.ts`\.)$/m;
  const match = generatedRe.exec(content);
  if (!match) {
    console.warn(`[WARN] No Generated line found in ${mdPath} — appending prose before first ## heading`);
    // Fallback: insert before first ## heading
    const headingRe = /^(##)/m;
    const headingMatch = headingRe.exec(content);
    if (headingMatch) {
      const insertPos = headingMatch.index;
      const newContent =
        content.slice(0, insertPos) + PROSE + '\n\n' + content.slice(insertPos);
      writeFileSync(mdPath, newContent, 'utf-8');
    } else {
      console.warn(`[WARN] No ## heading found in ${mdPath} — skipping`);
    }
    return;
  }

  const insertPos = match.index + match[0].length;
  const newContent =
    content.slice(0, insertPos) + '\n\n' + PROSE + content.slice(insertPos);
  writeFileSync(mdPath, newContent, 'utf-8');
  console.log(`  Annotated: ${mdPath}`);
}

// ── Main ──────────────────────────────────────────────────────────────────────

const dirs = sweepDirs();
console.log(`Found ${dirs.length} sweep directories`);

for (const dir of dirs) {
  // Write opponent.json sidecar
  const sidecarPath = join(dir, 'opponent.json');
  writeFileSync(sidecarPath, JSON.stringify(SIDEcars, null, 2) + '\n');
  console.log(`  Sidecar: ${sidecarPath}`);

  // Annotate all markdown files in the directory
  const files = readdirSync(dir).filter((f) => f.endsWith('.md'));
  for (const file of files) {
    annotateMarkdown(join(dir, file));
  }
}

console.log(`Done — annotated ${dirs.length} directories, ${dirs.reduce(
  (count, dir) => count + readdirSync(dir).filter((f) => f.endsWith('.md')).length,
  0,
)} markdown files`);
