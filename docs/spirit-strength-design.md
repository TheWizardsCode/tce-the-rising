# Spirit strength values and the canonical layout

Part of the core-loop redesign (RISE-0MV75X0CS0059QL1). This document records
the authored spirit strength values (1–3, mirroring the adversary scale) and
the canonical-layout derivation used by the placement bonus tiers, in UK
English, so content authors can tune the battle model with a named, single
source of truth.

## Strength values (1–3)

Each spirit carries an explicit `strength` in the validated range 1–3
(`MIN_SPIRIT_STRENGTH`–`MAX_SPIRIT_STRENGTH` in `src/TheRisingContent.ts`).
The values are chosen so that face-offs are *non-trivial* — the placement
bonus must meaningfully change who wins at a shared position — while a card
placed in its exact canonical slot can still be beaten by a stronger
adversary or a strong rival.

| Era | Spirit | Strength | Rationale |
|-----|--------|----------|-----------|
| norman-lordship | Diarmait Mac Murchada | 2 | The appeal that began the invasion; a king, not a warrior |
| norman-lordship | Ruaidrí Ua Conchobair | 3 | Last effective High King; the strongest claim to the whole island |
| norman-lordship | Aoife Mac Murrough | 1 | A bridge between worlds; power held through marriage |
| gaelic-resurgence | Art Mac Murrough Kavanagh | 2 | Harried the Pale for years; enduring but outlasted |
| gaelic-resurgence | Grace O'Malley | 3 | Commanded a fleet on her own terms |
| gaelic-resurgence | Hugh O'Neill | 3 | The last great Gaelic lord to challenge a conquest |
| plantation-cromwell | Rory O'Donnell | 1 | The exile; his lordship slipped away |
| plantation-cromwell | Owen Roe O'Neill | 3 | Never beaten in battle (Benburb 1646) |
| plantation-cromwell | Patrick Sarsfield | 2 | Bold commander; the cause was lost anyway |
| penal-united-irishmen | Jonathan Swift | 1 | A pen, not a sword |
| penal-united-irishmen | Lord Edward FitzGerald | 2 | Died for the rising; organisation failed |
| penal-united-irishmen | Wolfe Tone | 3 | The founding father of the republican cause |
| union-emancipation-famine | Daniel O'Connell | 2 | Unmatched mass politics; refused the sword |
| union-emancipation-famine | Asenath Nicholson | 1 | A witness who recorded the famine |
| union-emancipation-famine | Thomas Davis | 1 | Young Ireland's poet, dead at thirty |
| fenians-land-war-home-rule | James Stephens | 2 | Founded the secret brotherhood |
| fenians-land-war-home-rule | Michael Davitt | 2 | Broke the landlord's power through the Land League |
| fenians-land-war-home-rule | Charles Stewart Parnell | 3 | Constitutional nationalism at its height |
| fenians-land-war-home-rule | Maud Gonne | 2 | Agitator, actress and organiser |
| road-to-the-rising | James Connolly | 3 | Commanded the Dublin rising |
| road-to-the-rising | Constance Markievicz | 2 | Second-in-command at St Stephen's Green |
| road-to-the-rising | Patrick Pearse | 3 | The Rising's declared voice and leader |

The 22-spirit roster and 7-era structure are unchanged by this addition: only
the `strength` field and its 1–3 validation were added to the content contract.
`validateRoster` emits `invalid-spirit-strength` when a value falls outside the
range.

## Canonical layout derivation

The canonical layout is derived entirely from the era chapters' `spiritIds`
order (`src/TheRisingContent.ts` → `buildCanonicalLayout`): the era chapters
are concatenated in order and each spirit is assigned the index of its position
in that combined list. The era ('epoch') boundaries are the era chapter
boundaries exactly as authored.

The placement bonus tiers compare a played card's slot to this layout:

- exact canonical slot → **+2** (`PLACEMENT_BONUS_EXACT`);
- correct era, wrong position within the era → **+1** (`PLACEMENT_BONUS_ERA`);
- wrong era → **+0** (`PLACEMENT_BONUS_NONE`).

Because the layout is derived from the authored roster, an era restructure is a
content change, not a rules change.
