/**
 * 1916: The Rising — portrait manifest types and lookup helpers.
 *
 * Every spirit and adversary card face reserves a dedicated portrait region
 * (see {@link ../scenes/TheRisingCardFace} once the layout slice lands). This
 * module is the single, renderer-free source of truth for which artwork each
 * card resolves to and where that artwork came from:
 *
 * - {@link PORTRAIT_MANIFEST} is the committed manifest
 *   (`src/data/portraits.json`).
 * - {@link PORTRAIT_STANDARD} is the canonical 140×190 portrait standard the
 *   game derives every card texture from (`public/assets/CREDITS.md`).
 * - {@link portraitEntry} / {@link portraitAssetPath} / {@link portraitTextureKey}
 *   resolve a card id to its manifest entry, its public-relative asset path
 *   and the per-card Phaser texture key used by the scene preload.
 *
 * Why a manifest and not a `Spirit`/`Adversary` field: the design brief chose
 * *sourced portraits with an emblem fallback* over an optional `art` field, so
 * provenance (source, author, licence, source URL) travels with the asset and
 * never leaks into the rules/content model. `Spirit` and `Adversary` are
 * unchanged.
 *
 * The module is deliberately free of Phaser and of any scene import so unit
 * tests (and the prepare script) can consume it headlessly.
 *
 * @module TheRisingPortraits
 */

import manifest from './data/portraits.json';

/** Which side of the shared board a portrait entry belongs to. */
export type PortraitSide = 'spirit' | 'adversary';

/**
 * How a card's portrait artwork was produced.
 *
 * - `portrait` — a public-domain / CC0 historical likeness sourced from a
 *   verifiable institution or archive and normalised to the portrait standard.
 * - `emblem` — a deterministic in-house SVG emblem, generated when no suitable
 *   public-domain likeness exists (or its provenance cannot be established).
 *   Emblems are original CC0 artwork owned by the project.
 */
export type PortraitKind = 'portrait' | 'emblem';

/**
 * Provenance and path for one card's portrait artwork.
 *
 * Every field is required and non-empty: the prepare script and the unit tests
 * reject an incomplete entry, so no asset can ship without a credit.
 */
export interface PortraitManifestEntry {
  /** The spirit or adversary id this artwork belongs to. */
  readonly cardId: string;
  /** Which deck the card belongs to. */
  readonly side: PortraitSide;
  /** Whether the asset is a sourced likeness or an in-house emblem. */
  readonly kind: PortraitKind;
  /**
   * Asset path relative to `public/` (the Vite public root), e.g.
   * `assets/games/the-rising/portraits/spirit-patrick-pearse.png`.
   */
  readonly asset: string;
  /** Human-readable source (archive/institution or `In-house (CC0)`). */
  readonly source: string;
  /** Author, painter, photographer or `Tableau Card Engine` for emblems. */
  readonly author: string;
  /** Licence statement, e.g. `Public domain` or `CC0-1.0`. */
  readonly licence: string;
  /**
   * Verifiable source URL (the archive record) or, for original in-house
   * emblems, the canonical project repository as a generator reference. The
   * in-game tooltip only ever presents this to the player as the artwork's
   * source for `portrait` entries; emblem credits state that the work is
   * original (see {@link ../TheRisingAttribution}).
   */
  readonly sourceUrl: string;
}

/** The committed portrait manifest document shape. */
export interface PortraitManifest {
  /** The canonical portrait standard every card texture derives from. */
  readonly standard: { readonly width: number; readonly height: number };
  /** Provenance entry per card, one for every spirit and adversary id. */
  readonly entries: readonly PortraitManifestEntry[];
}

/**
 * The canonical card-art portrait standard: 140×190 px, portrait orientation.
 *
 * Mirrors `public/assets/CREDITS.md` ("Canonical card art"). Card faces scale
 * this artwork fit-inside so the 140:190 aspect ratio is never distorted.
 */
export const PORTRAIT_STANDARD = { width: 140, height: 190 } as const;

/** The committed manifest, parsed from `src/data/portraits.json`. */
export const PORTRAIT_MANIFEST: PortraitManifest = manifest as PortraitManifest;

/**
 * The composite key identifying a portrait entry.
 *
 * Card ids are unique across the two decks in shipped content
 * (`validateAdversaries` rejects a spirit/adversary collision as
 * `id-collides-with-spirit`, RISE-0MVMX6BP8003JFMG), but a spirit and an
 * adversary are still separate cards even when they describe the same figure.
 * The portrait manifest is a single global map, so it keys entries by
 * **side + id**, not id alone — the side is part of a card's identity, not a
 * workaround for a collision.
 */
export function portraitEntryKey(side: PortraitSide, cardId: string): string {
  return `${side}:${cardId}`;
}

/** Fast lookup from (side, card id) to manifest entry. */
const ENTRY_BY_KEY: ReadonlyMap<string, PortraitManifestEntry> = new Map(
  PORTRAIT_MANIFEST.entries.map((entry) => [portraitEntryKey(entry.side, entry.cardId), entry]),
);

/**
 * Resolve the manifest entry for a card.
 *
 * @param cardId A spirit or adversary id.
 * @param side Which deck the card belongs to.
 * @returns The entry, or `undefined` when the manifest has no artwork for it.
 */
export function portraitEntry(
  cardId: string,
  side: PortraitSide,
): PortraitManifestEntry | undefined {
  return ENTRY_BY_KEY.get(portraitEntryKey(side, cardId));
}

/**
 * Resolve the public-relative path of a card's portrait artwork.
 *
 * The path is relative to Vite's public root (it has no leading slash), so the
 * scene preload can prepend the correct base for every target — the dev
 * server, the production Pages sub-path, or Electron's relative base — with
 * `import.meta.env.BASE_URL + portraitAssetPath(cardId, side)`.
 *
 * @param cardId A spirit or adversary id.
 * @param side Which deck the card belongs to.
 * @returns The public-relative asset path, or `undefined` when unmapped.
 */
export function portraitAssetPath(
  cardId: string,
  side: PortraitSide,
): string | undefined {
  return portraitEntry(cardId, side)?.asset;
}

/** Prefix identifying a per-card portrait texture in Phaser's texture cache. */
export const PORTRAIT_TEXTURE_PREFIX = 'portrait-';

/**
 * The deterministic, side-qualified Phaser texture key for a card's portrait.
 *
 * The scene preload loads each card under this key and the card-face renderer
 * reads it back, so a missing source asset can be detected by its key rather
 * than by scraping the canvas. The side prefix keeps the two decks' cards
 * independent in the global texture cache: a spirit and an adversary are
 * distinct cards (each id identifies one figure, so shipped ids never collide)
 * and the cache key mirrors the side-scoped identity.
 *
 * @param cardId A spirit or adversary id.
 * @param side Which deck the card belongs to.
 */
export function portraitTextureKey(cardId: string, side: PortraitSide): string {
  return `${PORTRAIT_TEXTURE_PREFIX}${side}-${cardId}`;
}

/**
 * Resolve a card id to its manifest entry **without knowing its side**.
 *
 * A moment names its participants as figure ids only (`MomentCard.figures`), so
 * the face must resolve a portrait from the id alone. That is unambiguous
 * because the two decks share one id namespace and `validateAdversaries`
 * rejects a cross-deck collision (`id-collides-with-spirit`), so every card id
 * identifies exactly one figure and therefore exactly one manifest entry.
 *
 * This is the lookup the moment face uses for its participant portraits
 * (`RISE-0MWJ74HD700475S1` AC3). Unlike {@link portraitEntry} it does not
 * require the caller to already know which deck the figure belongs to.
 *
 * @param cardId A spirit or adversary id.
 * @returns The entry, or `undefined` when the manifest has no artwork for it.
 */
export function portraitEntryForCardId(cardId: string): PortraitManifestEntry | undefined {
  return PORTRAIT_MANIFEST.entries.find((entry) => entry.cardId === cardId);
}

/**
 * The side-qualified Phaser texture key for a card id, resolved without knowing
 * its side.
 *
 * Returns `undefined` when the card id has no manifest entry, so a caller can
 * paint its asset-less placeholder rather than a missing texture.
 *
 * @param cardId A spirit or adversary id.
 */
export function portraitTextureKeyForCardId(cardId: string): string | undefined {
  const entry = portraitEntryForCardId(cardId);
  return entry ? portraitTextureKey(entry.cardId, entry.side) : undefined;
}

/**
 * One participant's resolved portrait, as a moment face paints it.
 *
 * Both manifest kinds resolve — a sourced `portrait` and an in-house `emblem`
 * (the fallback for a figure with no suitable public-domain likeness) — because
 * both are preloaded under their per-card texture key. A truly missing manifest
 * entry yields `hasArtwork: false` and no texture key, so the renderer paints
 * its neutral placeholder instead of a missing texture.
 */
export interface MomentParticipantPortrait {
  /** The figure id the moment named. */
  readonly cardId: string;
  /** The manifest entry, or `undefined` when the id is unmapped. */
  readonly entry: PortraitManifestEntry | undefined;
  /** The side-qualified texture key, or `undefined` when the id is unmapped. */
  readonly textureKey: string | undefined;
  /** Whether a portrait or emblem manifest entry was found. */
  readonly hasArtwork: boolean;
}

/**
 * Resolve one moment participant's portrait by figure id.
 *
 * @param cardId A spirit or adversary id named by a moment.
 */
export function momentParticipantPortrait(cardId: string): MomentParticipantPortrait {
  const entry = portraitEntryForCardId(cardId);
  return {
    cardId,
    entry,
    textureKey: entry ? portraitTextureKey(entry.cardId, entry.side) : undefined,
    hasArtwork: entry !== undefined,
  };
}

/**
 * Resolve every participant of a moment to its portrait, in the moment's
 * declared order.
 *
 * @param cardIds The participant figure ids named by a moment.
 */
export function momentParticipantPortraits(
  cardIds: readonly string[],
): readonly MomentParticipantPortrait[] {
  return cardIds.map(momentParticipantPortrait);
}
