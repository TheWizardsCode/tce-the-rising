/**
 * 1916: The Rising — moment participant portrait resolution
 * (RISE-0MWJ74HD700475S1 AC3, AC4).
 *
 * A moment names its participants as figure ids only (`MomentCard.figures`), so
 * the moment face must resolve each portrait from the id alone, through the
 * same `src/data/portraits.json` manifest the figure faces use. These tests pin
 * that lookup headlessly:
 *
 *   - a single-person moment resolves its one participant's portrait;
 *   - a two-person moment resolves both participants, one spirit and one
 *     adversary, in spirit-left / adversary-right order so the `+N` / `−N`
 *     polarity attaches to the correct side;
 *   - an emblem-kind participant (the in-house fallback for a figure with no
 *     suitable sourced likeness) resolves exactly like a sourced portrait;
 *   - an unmapped participant id degrades gracefully to `hasArtwork: false`
 *     rather than throwing, so the renderer paints its placeholder.
 */
import { describe, expect, it } from 'vitest';
import {
  MOMENT_CARDS,
  ROSTER,
  ADVERSARIES,
  figureSideById,
  type MomentCard,
} from '../../src/TheRisingContent';
import {
  PORTRAIT_MANIFEST,
  momentParticipantPortrait,
  momentParticipantPortraits,
  portraitEntry,
  portraitEntryForCardId,
  portraitTextureKey,
  portraitTextureKeyForCardId,
} from '../../src/TheRisingPortraits';

/** Every moment in the shipped deck. */
const MOMENTS: readonly MomentCard[] = MOMENT_CARDS;

/** Every distinct participant figure id named by any moment. */
const PARTICIPANTS: readonly string[] = [
  ...new Set(MOMENTS.flatMap((moment) => moment.figures)),
];

describe('moment participant portrait resolution (RISE-0MWJ74HD700475S1)', () => {
  it('resolves every shipped moment participant through the manifest', () => {
    expect(PARTICIPANTS.length).toBeGreaterThan(0);
    for (const figureId of PARTICIPANTS) {
      const portrait = momentParticipantPortrait(figureId);
      expect(portrait.hasArtwork, `${figureId} has no manifest entry`).toBe(true);
      expect(portrait.entry, `${figureId} has no manifest entry`).toBeDefined();
      expect(portrait.textureKey).toBe(
        portraitTextureKey(figureId, portrait.entry!.side),
      );
    }
  });

  it('resolves a single-person moment to one participant portrait', () => {
    const single = MOMENTS.find((moment) => moment.polarity === 'single');
    expect(single).toBeDefined();
    const portraits = momentParticipantPortraits(single!.figures);
    expect(portraits).toHaveLength(1);
    expect(portraits[0].hasArtwork).toBe(true);
    expect(portraits[0].cardId).toBe(single!.figures[0]);
  });

  it('resolves a two-person moment to both participants — one spirit, one adversary', () => {
    const twoPerson = MOMENTS.filter((moment) => moment.polarity === 'two-person');
    expect(twoPerson.length).toBeGreaterThan(0);
    for (const moment of twoPerson) {
      const portraits = momentParticipantPortraits(moment.figures);
      expect(portraits).toHaveLength(2);
      const sides = portraits.map((portrait) => portrait.entry!.side).sort();
      expect(sides).toEqual(['adversary', 'spirit']);
      // The shipped moments list the spirit participant first; the renderer
      // orders by side so the `+N` side paints left regardless.
      expect(figureSideById(moment.figures[0])).toBe('spirit');
      expect(figureSideById(moment.figures[1])).toBe('adversary');
    }
  });

  it('resolves an emblem-kind participant as artwork (the fallback, not a miss)', () => {
    const emblem = PORTRAIT_MANIFEST.entries.find((entry) => entry.kind === 'emblem');
    expect(emblem).toBeDefined();
    const portrait = momentParticipantPortrait(emblem!.cardId);
    expect(portrait.entry?.kind).toBe('emblem');
    expect(portrait.hasArtwork).toBe(true);
    expect(portrait.textureKey).toBeDefined();
  });

  it('resolves a moment participant that ships as an emblem', () => {
    const emblemParticipant = PARTICIPANTS.find(
      (figureId) => portraitEntryForCardId(figureId)?.kind === 'emblem',
    );
    expect(emblemParticipant, 'expected a shipped moment participant with emblem art').toBeDefined();
    const portrait = momentParticipantPortrait(emblemParticipant!);
    expect(portrait.hasArtwork).toBe(true);
    expect(portrait.entry?.kind).toBe('emblem');
  });

  it('degrades gracefully for an unmapped participant id', () => {
    const portrait = momentParticipantPortrait('not-a-real-figure');
    expect(portrait.hasArtwork).toBe(false);
    expect(portrait.entry).toBeUndefined();
    expect(portrait.textureKey).toBeUndefined();
  });

  it('resolves a card id without being told its side', () => {
    // Every manifest entry resolves from the id alone to the same data the
    // side-aware lookup returns.
    for (const entry of PORTRAIT_MANIFEST.entries) {
      expect(portraitEntryForCardId(entry.cardId)).toEqual(
        portraitEntry(entry.cardId, entry.side),
      );
      expect(portraitTextureKeyForCardId(entry.cardId)).toBe(
        portraitTextureKey(entry.cardId, entry.side),
      );
    }
    // Both decks are represented in the manifest.
    const sides = new Set(PORTRAIT_MANIFEST.entries.map((entry) => entry.side));
    expect(sides).toEqual(new Set(['spirit', 'adversary']));
    // Sanity: the two content decks are non-empty and their ids resolve.
    expect(ROSTER.spirits.length).toBeGreaterThan(0);
    expect(ADVERSARIES.length).toBeGreaterThan(0);
  });
});
