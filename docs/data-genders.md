# Card genders: the authored `female|male` mapping

Part of the balance pass (RISE-0MVP9ZBRV0054KC4, data slice
RISE-0MVPZ30W4001TUDL). The re-assignment rule — *women favoured on increases,
men on decreases* — needs one authored fact the roster does not carry: whether
a card depicts a woman or a man. Q2 option a keeps the core interfaces
untouched, so the classification is authored data, not a `Spirit`/`Adversary`
field and not something derived from names at runtime.

## The data

[`src/data/genders.json`](../src/data/genders.json) maps every shipped card id
to `female` or `male`. It is mirrored verbatim as `GENDERS` by
[`src/TheRisingGenders.ts`](../src/TheRisingGenders.ts), which also exports the
`genderOf(cardId)` lookup and the `validateGenders(genders, cardIds)` guard.

**Strict `female|male`.** Only those two values are admissible; there is
deliberately no `unknown`/`other` state in this pass, so the tilt rule can
assume every card has exactly one of the two (see *Feasibility* below). A card
that cannot be classified with confidence is raised as an open question on the
work item rather than being given a third value.

**One id per figure.** Every figure id names exactly one figure across both
decks: the 14th-century spirit (James Butler, 3rd Earl of Ormond, 1359–1405)
keeps `james-butler-ormond`, while the 17th-century adversary (James Butler,
1st Duke of Ormond, 1610–1688) is `james-butler-1st-duke-ormond`
(RISE-0MVMX6BP8003JFMG). `validateAdversaries` enforces that rule with the
`id-collides-with-spirit` code, so an adversary can never re-use a spirit id
and an id-keyed lookup can never return a namesake. Both Ormond figures are
men: **132 shipped cards resolve through 132 distinct ids.**

## Coverage guard

`validateGenders` compares a candidate table against the shipped card ids and
reports, naming the offending id:

| code | meaning |
|------|---------|
| `missing-gender` | a shipped card id with no entry |
| `unknown-card-id` | an entry for an id that is not a shipped card |
| `invalid-gender` | a value outside `female`/`male` |

`tests/the-rising/TheRisingGenders.test.ts` runs the guard over the shipped
roster and deck, so a card added without a classification fails the suite
instead of silently reaching the tilt rule. The same guard is the intended hook
for the apply-data slice (RISE-0MVPZ33MJ002CRJC), which must not ship a strength
assignment for an unclassified card.

## The female list and the tilt

Thirteen shipped cards are women — all of them spirits; all 67 adversaries are
men (`F = 13`):

| Era | Female spirits | Strength |
|-----|----------------|----------|
| norman-lordship | Aoife Mac Murrough | 1 |
| gaelic-resurgence | Gráinne Ní Mháille (Grace O'Malley) | 3 |
| plantation-cromwell | Máire Rua O'Brien, Lady Inchiquin | 2 |
| penal-united-irishmen | Eibhlín Dubh Ní Chonaill | 1 |
| union-emancipation-famine | Anne Devlin | 1 |
| union-emancipation-famine | Asenath Nicholson | 1 |
| union-emancipation-famine | Margaret Aylward | 1 |
| fenians-land-war-home-rule | Fanny Parnell | 1 |
| fenians-land-war-home-rule | Anna Parnell | 2 |
| fenians-land-war-home-rule | Maud Gonne | 2 |
| road-to-the-rising | Lady Augusta Gregory | 1 |
| road-to-the-rising | Constance Markievicz | 2 |
| road-to-the-rising | Eva Gore-Booth | 1 |

Per-era female distribution (women per era / spirits in the era):
`norman-lordship 1/9`, `gaelic-resurgence 1/11`, `plantation-cromwell 1/9`,
`penal-united-irishmen 1/9`, `union-emancipation-famine 3/10`,
`fenians-land-war-home-rule 3/10`, `road-to-the-rising 3/8`. The later and
better-documented eras carry most of the women, which is a property of the
authored roster rather than of this mapping.

**Feasibility of the tilt.** The target is `0 < women's mean − men's mean ≤ 0.5`
across all 132 cards with each deck totalling 136 points (272 overall, an
overall mean of `272/132 ≈ 2.061`). Writing `d` for the difference of means,

```
women's mean = 2.061 + (119/132)·d
```

so a positive `d` requires women to average **2.06–2.51** — exactly the
2.07–2.50 band the planner's probe found, and `F = 13` sits comfortably inside
its `F ≈ 4–24` feasible range. In whole points the female cards must total
**27–32** points (mean 2.08–2.46), i.e. a sum of `s − 1` between 14 and 19 over
13 cards, which is easily reachable within the 1–3 range. The tilt is therefore
**reachable** at the authored `F = 13`. Enforcement is not this slice's job: the
solver (RISE-0MVPZ31UJ000BC33) computes the assignment and the apply slice
(RISE-0MVPZ33MJ002CRJC) writes it back.

The freshly authored strengths do **not** yet satisfy it — women currently
average 1.46 against men's 2.12 (`d = −0.66`), which is precisely the imbalance
the solver is asked to correct.
