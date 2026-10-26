/**
 * 1916: The Rising — deterministic in-house portrait emblems.
 *
 * When no suitable public-domain likeness of a figure can be sourced (or a
 * sourced file cannot be vouched for), the portrait pipeline falls back to an
 * **in-house SVG emblem**: era-coloured artwork carrying a figure-specific
 * monogram and a small heraldic device. Emblems are original CC0 artwork owned
 * by the project, so they carry no licensing risk at all.
 *
 * The generator is deliberately pure and deterministic: its output depends
 * only on the card id, the figure's display name and the figure's era, so
 * re-running the prepare script reproduces byte-identical files (and never
 * churns the committed assets). It has no Phaser, DOM or Node dependency, so
 * unit tests and the prepare script can both call it directly.
 *
 * The emblem is authored at the canonical 140×190 portrait standard
 * ({@link PORTRAIT_STANDARD}) with an explicit `viewBox`, so it scales
 * fit-inside the card's portrait region without distortion.
 *
 * @module TheRisingEmblem
 */

/** The canonical emblem canvas: the project's 140×190 portrait standard. */
export const EMBLEM_WIDTH = 140;
/** Height of the emblem canvas (portrait orientation). */
export const EMBLEM_HEIGHT = 190;

/**
 * Era accent colours used by the emblem background, keyed by era id.
 *
 * These mirror the seven `RISING_ERA_COLORS` accent colours the renderer paints
 * the card's era band with, kept as CSS hex strings so the generator stays
 * independent of Phaser's numeric colour constants. Keep them in step.
 */
export const EMBLEM_ERA_COLOURS: Readonly<Record<string, { light: string; dark: string }>> = {
  'norman-lordship': { light: '#6d8fb0', dark: '#2c4257' },
  'gaelic-resurgence': { light: '#4f9d6b', dark: '#254a34' },
  'plantation-cromwell': { light: '#b07b52', dark: '#543a27' },
  'penal-united-irishmen': { light: '#8f6db0', dark: '#453257' },
  'union-emancipation-famine': { light: '#b05a5a', dark: '#552a2a' },
  'fenians-land-war-home-rule': { light: '#b0984f', dark: '#544827' },
  'road-to-the-rising': { light: '#4fa8b0', dark: '#254f53' },
};

/** Fallback accent for an unknown era id (a neutral slate). */
const FALLBACK_ERA = { light: '#8899aa', dark: '#414a55' } as const;

/** Gold used for borders and ornaments across every emblem. */
const GOLD = '#d9c07a';

/** Parchment colour used for the monogram letters. */
const PARCHMENT = '#f2ecd9';

/** Words skipped when deriving a figure's monogram initials. */
const NAME_PARTICLES = new Set([
  'of',
  'the',
  'and',
  'de',
  'van',
  'von',
  'der',
  'la',
  'le',
  'du',
  'di',
  'da',
  'y',
]);

/**
 * A small, stable 32-bit hash of a string (FNV-1a).
 *
 * Used only to vary the emblem's ornament count deterministically per figure;
 * it is not security-sensitive.
 */
function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Derive a figure's monogram from their display name.
 *
 * Takes the first letter of up to three significant words, skipping lower-case
 * particles such as "of" and "the", and upper-cases the result. The output is
 * deterministic, so the same name always yields the same monogram.
 *
 * @param name The figure's display name (e.g. `Art Mac Murrough Kavanagh`).
 * @returns One to three upper-case letters (e.g. `AMK`).
 */
export function emblemInitials(name: string): string {
  const words = name
    .split(/[\s'’\u2010-\u2015-]+/u)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
  const significant = words.filter((word) => !NAME_PARTICLES.has(word.toLowerCase()));
  // Drop ordinals/numbers (e.g. "2nd", "1st") so they never become initials.
  const letters = significant.filter((word) => !/^\d/.test(word));
  const chosen = (letters.length > 0 ? letters : significant.length > 0 ? significant : words).slice(
    0,
    3,
  );
  const initials = chosen.map((word) => word[0]?.toUpperCase() ?? '').join('');
  return initials.length > 0 ? initials : '?';
}

/** The inputs the emblem generator needs for one card. */
export interface EmblemSpec {
  /** The stable spirit/adversary id (drives the per-figure ornament count). */
  readonly cardId: string;
  /** The figure's display name (drives the monogram). */
  readonly name: string;
  /** The era id (drives the background palette). */
  readonly eraId: string;
}

/**
 * Render the deterministic, figure-specific SVG emblem for one card.
 *
 * The emblem is era-coloured, carries the figure's monogram in a heraldic
 * shield and a small hashed ornament, and is authored at 140×190. Identical
 * inputs always produce a byte-identical document.
 *
 * @param spec The card id, display name and era id.
 * @returns A complete, standalone SVG document as a string.
 */
export function generateEmblemSvg(spec: EmblemSpec): string {
  const palette = EMBLEM_ERA_COLOURS[spec.eraId] ?? FALLBACK_ERA;
  const initials = emblemInitials(spec.name);
  const hash = hashString(spec.cardId);
  // 1–3 chevrons below the shield, varied deterministically per figure.
  const chevrons = 1 + (hash % 3);
  // Slight, deterministic rotation of the sunburst so adjacent cards differ.
  const rayOffset = hash % 15;
  const gradientId = `emblem-bg-${spec.cardId}`;

  const rays: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const angle = (i * 30 + rayOffset) % 360;
    rays.push(
      `<rect x="68" y="20" width="4" height="60" fill="${PARCHMENT}" ` +
        `transform="rotate(${angle} 70 95)" />`,
    );
  }

  const chevronMarkup: string[] = [];
  for (let i = 0; i < chevrons; i += 1) {
    const y = 158 + i * 9;
    chevronMarkup.push(
      `<path d="M44 ${y} L70 ${y - 8} L96 ${y}" fill="none" ` +
        `stroke="${GOLD}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${EMBLEM_WIDTH}" height="${EMBLEM_HEIGHT}"`,
    ` viewBox="0 0 ${EMBLEM_WIDTH} ${EMBLEM_HEIGHT}" role="img"`,
    ` aria-label="${escapeXml(spec.name)} emblem">`,
    `<defs>`,
    `<linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0" stop-color="${palette.light}" />`,
    `<stop offset="1" stop-color="${palette.dark}" />`,
    `</linearGradient>`,
    `</defs>`,
    `<rect width="${EMBLEM_WIDTH}" height="${EMBLEM_HEIGHT}" fill="url(#${gradientId})" />`,
    `<g opacity="0.16">${rays.join('')}</g>`,
    `<rect x="5" y="5" width="${EMBLEM_WIDTH - 10}" height="${EMBLEM_HEIGHT - 10}" rx="7"`,
    ` fill="none" stroke="${GOLD}" stroke-width="2" />`,
    `<path d="M70 40 L104 56 L104 108 Q104 138 70 152 Q36 138 36 108 L36 56 Z"`,
    ` fill="${palette.dark}" stroke="${GOLD}" stroke-width="2" />`,
    `<text x="70" y="118" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif"`,
    ` font-size="34" font-weight="bold" fill="${PARCHMENT}">${escapeXml(initials)}</text>`,
    chevronMarkup.join(''),
    `</svg>`,
    ``,
  ].join('\n');
}

/** Escape the five XML metacharacters so a name can sit safely in markup. */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
