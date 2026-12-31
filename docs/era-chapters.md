# The seven era chapters

The shared board spans seven **era chapters**, played in chronological order
(oldest first). This page is the canonical, human-readable list of those
chapters: their ids, titles, timeline spans, a short description, and how many
spirits and adversaries each chapter ships. Player-facing help, content work
and the era colour-coding pass (RISE-0MVPX79RN004Y01L) all reference these
names rather than reading them out of source.

## Source of truth

The **canonical source of truth is the `ERAS` array in
`src/TheRisingContent.ts`**. Each entry's `id`, `title`, `from`, `to` and
`description` are transcribed from that array, and its `spiritIds` give the
per-chapter **spirit count**. Adversary counts come from the `eraId` field of
each figure in `src/data/adversaries.json`. If an era changes, change it in
`ERAS` (and the matching records in `adversaries.json`) and update this page to
match — never introduce an era id or title here that does not exist in source.

The roster ships **68 spirits and 68 adversaries** in total, split across the
seven chapters. The Fenians chapter holds 11 cards per side — one more than the
base ±1 era-spread band at this deck size — under the authored one-card
allowance documented in `src/TheRisingEraSpread.ts` (`ERA_SPREAD_ALLOWANCE`). Two adjacent chapters can overlap in time by design (for
example, *Fenians, the Land War & Home Rule* begins in 1825 while *Union,
Emancipation & the Famine* runs to 1870); the spans below are exactly as
authored rather than a partitioned, non-overlapping timeline.

## Summary

| # | Id | Title | Timeline span | Spirits | Adversaries |
|---|----|-------|---------------|---------|-------------|
| 1 | `norman-lordship` | The Norman Landing & the Lordship | 1169–1300 | 9 | 9 |
| 2 | `gaelic-resurgence` | Gaelic Resurgence & the Tudor Conquest | 1357–1603 | 10 | 10 |
| 3 | `plantation-cromwell` | Plantation, Rebellion & Cromwell | 1603–1691 | 10 | 10 |
| 4 | `penal-united-irishmen` | Penal Laws & the United Irishmen | 1691–1798 | 9 | 9 |
| 5 | `union-emancipation-famine` | Union, Emancipation & the Famine | 1801–1870 | 10 | 10 |
| 6 | `fenians-land-war-home-rule` | Fenians, the Land War & Home Rule | 1825–1913 | 11 | 11 |
| 7 | `road-to-the-rising` | The Road to the Rising | 1868–1916 | 9 | 9 |
| | | **Total** | 1169–1916 | **68** | **68** |

## Chapters

### 1. The Norman Landing & the Lordship (`norman-lordship`)

- **Timeline span:** 1169–1300
- **Spirits:** 9 · **Adversaries:** 9
- **Description:** From the first Norman landings in Wexford to the
  consolidation of the English lordship of Ireland.

### 2. Gaelic Resurgence & the Tudor Conquest (`gaelic-resurgence`)

- **Timeline span:** 1357–1603
- **Spirits:** 10 · **Adversaries:** 10
- **Description:** The late-medieval Gaelic recovery and the long Tudor attempt
  to complete the conquest.

### 3. Plantation, Rebellion & Cromwell (`plantation-cromwell`)

- **Timeline span:** 1603–1691
- **Spirits:** 10 · **Adversaries:** 10
- **Description:** The Flight of the Earls, the Plantation of Ulster, the 1641
  rebellion and the wars of the 1640s, ending at Limerick.

### 4. Penal Laws & the United Irishmen (`penal-united-irishmen`)

- **Timeline span:** 1691–1798
- **Spirits:** 9 · **Adversaries:** 9
- **Description:** The penal era and the rise of the United Irishmen,
  culminating in the rebellion of 1798.

### 5. Union, Emancipation & the Famine (`union-emancipation-famine`)

- **Timeline span:** 1801–1870
- **Spirits:** 10 · **Adversaries:** 10
- **Description:** The Act of Union, Catholic Emancipation, the Great Famine and
  the Young Ireland movement.

### 6. Fenians, the Land War & Home Rule (`fenians-land-war-home-rule`)

- **Timeline span:** 1825–1913
- **Spirits:** 11 · **Adversaries:** 11
- **Description:** The Fenian brotherhood, the Land War and the constitutional
  struggle for Home Rule.

### 7. The Road to the Rising (`road-to-the-rising`)

- **Timeline span:** 1868–1916
- **Spirits:** 9 · **Adversaries:** 9
- **Description:** From the Dublin Lockout and the Irish Volunteers to the
  Easter Rising of 1916.

## Related documents

- [`spirit-strength-design.md`](./spirit-strength-design.md) — the committed
  per-spirit strength values, grouped by the same era chapters.
- [`key-moments-design.md`](./key-moments-design.md) — the moment card type
  that carries a figure's history.
- [`story-arc-design.md`](./story-arc-design.md) — the story-arc mechanic that
  turns a story-bearing moment into a branching narrative and a second victory
  point source.
- [`balance/README.md`](./balance/README.md) — the balance evidence index.
