# Portrait sourcing log (RISE-0MVN327BK0037UST)

Per-card outcome of the public-domain portrait sweep over the 91 cards that
shipped as in-house emblem artwork in v0.1.22. Every card below was checked;
none is left unexamined (AC1).

## Method and archives consulted

Each subject was checked against, in order:

1. **Wikimedia Commons** - file-namespace full-text search, the subject's
   Commons category (`P373`), and the files' structured "depicts" (`P180`)
   statements. Commons hosts the digitised public-domain holdings of the
   National Portrait Gallery London, the Library of Congress (Brady-Handy and
   related collections), the National Library of Ireland, the British Library
   and the National Library of Wales, so those institution records surface
   through the same queries. Additional targeted searches (engraving, effigy,
   photograph, portrait) were run for every figure the first pass could not
   resolve.
2. **Wikidata** - the canonical image (`P18`) and image of grave (`P1442`)
   statements for the subject's item, which is where the National Gallery of
   Ireland, Trinity College Dublin and Dictionary of Irish Biography portraits
   linked from encyclopaedia articles surface.
3. **English Wikipedia** - the article lead image (the curated canonical
   likeness) for the subject.

Only **Public domain** and **CC0-1.0** files were eligible (AC5). Every
sourced likeness was normalised to the canonical **140x190** standard by
fit-inside letterboxing on the side's card background (never cropped or
stretched), and its `sourceUrl` is the live archive record retained in
`src/data/portraits.json` and `CREDITS.md` (AC2, AC3).

Where no usable likeness exists, the card keeps its in-house CC0 emblem and
records the reason from the accepted set (AC4): *no PD likeness known*;
*only non-portrait-oriented sources*; *provenance unverifiable*.

**Outcome: 60 cards sourced, 31 keep their emblem.**

## Norman lordship (1169-1300)

| Card | Side | Figure | Outcome | Evidence |
|------|------|--------|---------|----------|
| `richard-de-clare-strongbow` | spirit | Richard de Clare, Strongbow | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/Image_of_Richard_de_Clare.jpg> |
| `john-de-courcy` | spirit | John de Courcy | Sourced | Wikimedia Commons (after a pre-1924 portrait) - Unknown, Public domain; <https://commons.wikimedia.org/wiki/Sir_John_de_Courcy_(1150-1219).jpg> |
| `cathal-crobhdearg` | spirit | Cathal Crobhdearg Ua Conchobair | Emblem (CC0) | No PD likeness known: the only published likeness is a modern CC BY-SA photograph of a possible depiction. |
| `hugh-de-lacy` | spirit | Hugh de Lacy, Earl of Ulster | Emblem (CC0) | Only non-portrait-oriented sources: 13th-century manuscript images are armorial or marginal scenes, not portraits. |
| `finghin-mac-carthaigh` | spirit | Finghin Mac Carthaigh | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness found in Commons/Wikidata/NLI-derived collections. |
| `richard-de-burgh` | spirit | Richard de Burgh, 2nd Earl of Ulster | Emblem (CC0) | No PD likeness known: no contemporary or later portrait located for the 2nd Earl of Ulster. |
| `william-de-burgh` | adversary | William de Burgh | Emblem (CC0) | No PD likeness known: no contemporary or later portrait located for the 1st Earl of Ulster. |
| `king-john` | adversary | John, King of England | Sourced | Wikimedia Commons - HISTORY OF ENGLAND by SAMUEL R. GARDINER, Public domain; <https://commons.wikimedia.org/wiki/File:Jan_tomb.jpg> |
| `maurice-fitzgerald-offaly` | adversary | Maurice FitzGerald, 2nd Lord of Offaly | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `john-fitzgerald-desmond` | adversary | John FitzGerald, 1st Earl of Desmond | Emblem (CC0) | No PD likeness known: no contemporary or later portrait located for the 1st Earl of Desmond. |
| `thomas-de-clare` | adversary | Thomas de Clare, Lord of Thomond | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `strongbow` | adversary | Richard de Clare, 2nd Earl of Pembroke | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/Image_of_Richard_de_Clare.jpg> |
| `william-marshal` | adversary | William Marshal, 1st Earl of Pembroke | Sourced | Wikimedia Commons - Richard Gough, Public domain; <https://commons.wikimedia.org/wiki/William_Marshal.jpg> |
| `raymond-fitzgerald` | adversary | Raymond FitzGerald | Sourced | Wikimedia Commons - Unknown artist of the 13th century, Public domain; <https://commons.wikimedia.org/wiki/File:National_Library_of_Ireland_MS_700_f77v_Raymond_de_Gros.jpg> |

## Gaelic resurgence (1300-1558)

| Card | Side | Figure | Outcome | Evidence |
|------|------|--------|---------|----------|
| `art-macmurrough-kavanagh` | spirit | Art Mac Murrough Kavanagh | Emblem (CC0) | No PD likeness known: only narrative illustrations of his campaigns, no portrait-oriented likeness. |
| `edward-bruce` | spirit | Edward Bruce | Emblem (CC0) | No PD likeness known: Commons/Wikidata lead with a different Edward Bruce (1st Lord Kinloss, 1549-1618). |
| `james-butler-ormond` | spirit | James Butler, 3rd Earl of Ormond | Emblem (CC0) | No PD likeness known: no contemporary likeness of the 3rd Earl of Ormond survives in the searched collections. |
| `gearaid-mor-fitzgerald` | spirit | Gearóid Mór FitzGerald | Emblem (CC0) | Only non-portrait-oriented sources: his Garter stall plate is armorial, and the 9th Earl portraits are a different person. |
| `silken-thomas` | spirit | Silken Thomas, Lord Offaly | Sourced | Wikimedia Commons - Attributed to Anthony van Dyck, Public domain; <https://commons.wikimedia.org/wiki/File:Thomas_FitzGerald,_10th_Earl_of_Kildare.jpg> |
| `sorley-boy-macdonnell` | spirit | Sorley Boy MacDonnell | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `shane-oneill` | spirit | Shane O'Neill | Emblem (CC0) | Only non-portrait-oriented sources: Commons holds a c.1600 map vignette and a book illustration of his submission, not a portrait. |
| `fiach-mchugh-obyrne` | spirit | Fiach McHugh O'Byrne | Emblem (CC0) | Only non-portrait-oriented sources: Commons holds an armorial achievement, no likeness of Fiach McHugh O'Byrne. |
| `hugh-roe-odonnell` | spirit | Hugh Roe O'Donnell | Emblem (CC0) | No PD likeness known: the only likeness in Commons is a modern CC BY painting; the 1885 print depicts his inauguration. |
| `john-de-bermingham` | adversary | John de Bermingham, 1st Earl of Louth | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `gerald-fitzgerald-desmond` | adversary | Gerald FitzGerald, 3rd Earl of Desmond | Emblem (CC0) | No PD likeness known: no contemporary or later portrait located for the 3rd Earl of Desmond. |
| `thomas-butler-7th-ormond` | adversary | Thomas Butler, 7th Earl of Ormond | Emblem (CC0) | No PD likeness known: the van der Meulen portrait depicts Thomas Butler, 10th Earl of Ormond (1531-1614), not the 7th Earl. |
| `thomas-cromwell` | adversary | Thomas Cromwell | Sourced | Wikimedia Commons - Hans Holbein the Younger, Public domain; <https://commons.wikimedia.org/wiki/File:Cromwell,Thomas(1EEssex)01.jpg> |
| `sir-john-perrot` | adversary | Sir John Perrot | Sourced | Wikimedia Commons - portrait by George Powle, Public domain; <https://commons.wikimedia.org/wiki/File:John_Perrot.png> |
| `sir-henry-sidney` | adversary | Sir Henry Sidney | Sourced | Wikimedia Commons - Arnold Bronckorst / After Arnold Bronckorst / Attributed to George Gower, Public domain; <https://commons.wikimedia.org/wiki/File:Henry_Sidney.jpg> |
| `robert-devereux-essex` | adversary | Robert Devereux, 2nd Earl of Essex | Sourced | Wikimedia Commons - After Marcus Gheeraerts the Younger, Public domain; <https://commons.wikimedia.org/wiki/File:Robert_Devereux,_2nd_Earl_of_Essex_by_Marcus_Gheeraerts_the_Younger.jpg> |
| `sir-henry-docwra` | adversary | Sir Henry Docwra | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |

## Plantation and Cromwell (1558-1690)

| Card | Side | Figure | Outcome | Evidence |
|------|------|--------|---------|----------|
| `geoffrey-keating` | spirit | Geoffrey Keating | Emblem (CC0) | No PD likeness known: Commons holds only digitised copies of his books, no portrait-oriented likeness. |
| `felim-oneill-kinard` | spirit | Felim O'Neill of Kinard | Sourced | Wikimedia Commons - English School, Public domain; <https://commons.wikimedia.org/wiki/File:Sir_Phelim_O%E2%80%99Neill.png> |
| `maire-rua-obrien` | spirit | Máire Rua O'Brien, Lady Inchiquin | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:M%C3%A1ire_Rua_O%27Brien.jpg> |
| `dubhaltach-mac-fhirbhisigh` | spirit | Dubhaltach Mac Fhirbhisigh | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `richard-talbot-tyrconnell` | spirit | Richard Talbot, 1st Earl of Tyrconnell | Sourced | Wikimedia Commons - John Bulfinch, Public domain; <https://commons.wikimedia.org/wiki/File:Richard_Talbot_1st_Earl_of_Tyrconnell.jpg> |
| `daibhidh-o-bruadair` | spirit | Daibhidh Ó Bruadair | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `james-ussher` | adversary | James Ussher | Sourced | Wikimedia Commons - After Peter Lely, Public domain; <https://commons.wikimedia.org/wiki/File:James_Ussher_by_Sir_Peter_Lely.jpg> |
| `james-butler-1st-duke-ormond` | adversary | James Butler, 1st Duke of Ormond | Sourced | Wikimedia Commons - anonymous, Public domain; <https://commons.wikimedia.org/wiki/File:Peter_Lely_(1618-1680)_(style_of)_-_James_Butler_(1611%E2%80%931688),_1st_Duke_of_Ormonde,_in_Garter_Robes_-_1171123_-_National_Trust.jpg> |
| `murrough-obrien-inchiquin` | adversary | Murrough O'Brien, 1st Earl of Inchiquin | Sourced | Wikimedia Commons - John Michael Wright (1617–1694), Public domain; <https://commons.wikimedia.org/wiki/File:Murrough_O%27Brien,_1st_Earl_of_Inchiquin_by_Wright,_John_Michael.jpg> |
| `sir-james-ware` | adversary | Sir James Ware | Sourced | Wikimedia Commons - Edited, from a Ms. in the Library of Trinity College, Dublin, with Notes and Illustrations, by James Hardiman, M.R.I.A, Public domain; <https://commons.wikimedia.org/wiki/File:Sir.James.Ware.png> |
| `frederick-schomberg` | adversary | Frederick Schomberg, 1st Duke of Schomberg | Sourced | Wikimedia Commons - Attributed to Adriaen van der Werff, Public domain; <https://commons.wikimedia.org/wiki/File:Adrian_van_der_Werff_Portrait_Friedrich_von_Schomberg.jpg> |
| `sir-william-petty` | adversary | Sir William Petty | Sourced | Wikimedia Commons - Isaac Fuller, Public domain; <https://commons.wikimedia.org/wiki/File:SirWilliamPetty.jpg> |

## Penal era and United Irishmen (1690-1803)

| Card | Side | Figure | Outcome | Evidence |
|------|------|--------|---------|----------|
| `turlough-ocarolan` | spirit | Turlough O'Carolan | Sourced | Wikimedia Commons - From R.B. Armstrong "The Irish and Highland Harps", Edinburgh, David Douglas, 1904., Public domain; <https://commons.wikimedia.org/wiki/File:Maurice_O%27Connor.jpg> |
| `aogan-o-rahaille` | spirit | Aogán Ó Rathaille | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `art-o-laoghaire` | spirit | Art Ó Laoghaire | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `eibhlin-dubh-ni-chonaill` | spirit | Eibhlín Dubh Ní Chonaill | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `brian-merriman` | spirit | Brian Merriman | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Brian_Merriman_miniature.jpg> |
| `father-john-murphy` | spirit | Father John Murphy | Emblem (CC0) | Only non-portrait-oriented sources: Commons holds an 1845 narrative illustration, not a portrait. |
| `hugh-boulter` | adversary | Hugh Boulter, Archbishop of Armagh | Sourced | Wikimedia Commons - Unidentified painter, Public domain; <https://commons.wikimedia.org/wiki/File:Bp_Hugh_Boulter.jpg> |
| `william-king-dublin` | adversary | William King, Archbishop of Dublin | Sourced | Wikimedia Commons - Attributed to Ralph Holland, Public domain; <https://commons.wikimedia.org/wiki/WilliamKing.jpg> |
| `john-beresford` | adversary | John Beresford | Emblem (CC0) | No PD likeness known: Commons/NPG-derived hits are portraits of his wife, not John Beresford (1711-1770). |
| `john-hely-hutchinson` | adversary | John Hely-Hutchinson | Sourced | Wikimedia Commons - Joshua Reynolds, Public domain; <https://commons.wikimedia.org/wiki/File:Portrait_of_Rt_Hon._John_Hely-Hutchinson_.PNG> |
| `frederick-hervey-bristol` | adversary | Frederick Hervey, 4th Earl of Bristol | Sourced | Wikimedia Commons - Élisabeth Louise Vigée Le Brun, Public domain; <https://commons.wikimedia.org/wiki/File:Vig%C3%A9e_le_Brun_Lord_Bristol.jpg> |
| `sir-john-moore` | adversary | Sir John Moore | Sourced | Wikimedia Commons - Sir Thomas Lawrence, Public domain; <https://commons.wikimedia.org/wiki/Sir_John_Moore_by_Sir_Thomas_Lawrence.jpg> |

## Union, emancipation and famine (1803-1870)

| Card | Side | Figure | Outcome | Evidence |
|------|------|--------|---------|----------|
| `michael-dwyer` | spirit | Michael Dwyer | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Dwyer.jpg> |
| `robert-emmet` | spirit | Robert Emmet | Sourced | Wikimedia Commons - John Comerford, Public domain; <https://commons.wikimedia.org/wiki/File:RobertEmmetWatercolor.png> |
| `anne-devlin` | spirit | Anne Devlin | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Portrait-of-anne-devlin.jpg> |
| `william-smith-obrien` | spirit | William Smith O'Brien | Sourced | Wikimedia Commons - George Francis Mulvany, Public domain; <https://commons.wikimedia.org/wiki/File:Portrait_of_William_Smith_O%27Brien_P1934.jpg> |
| `james-fintan-lalor` | spirit | James Fintan Lalor | Sourced | Wikimedia Commons - not identified, Public domain; <https://commons.wikimedia.org/wiki/File:James_Fintan_Lalor_(Young_Irelander).jpg> |
| `john-mitchel` | spirit | John Mitchel | Sourced | Wikimedia Commons - Unknown; original uploader was Domer48 at en.wikipedia, Public domain; <https://commons.wikimedia.org/wiki/File:John_Mitchel_(Young_Ireland).JPG> |
| `margaret-aylward` | spirit | Margaret Aylward | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `thomas-judkin-fitzgerald` | adversary | Sir Thomas Judkin-Fitzgerald | Emblem (CC0) | No PD likeness known: no portrait-oriented likeness located in the searched collections. |
| `william-wickham` | adversary | William Wickham | Emblem (CC0) | No PD likeness known: Commons hits depict William of Wykeham (1324-1404), not William Wickham (1761-1840). |
| `henry-charles-sirr` | adversary | Henry Charles Sirr | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Photograph_of_Henry_Charles_Sirr.jpg> |
| `earl-clarendon-4th` | adversary | George Villiers, 4th Earl of Clarendon | Sourced | Wikimedia Commons - John Watkins, Public domain; <https://commons.wikimedia.org/wiki/File:George_Villiers,_4th_Earl_of_Clarendon.jpg> |
| `sir-robert-peel` | adversary | Sir Robert Peel | Sourced | Wikimedia Commons - Henry William Pickersgill, Public domain; <https://commons.wikimedia.org/wiki/File:Sir_Robert_Peel,_2nd_Bt_by_Henry_William_Pickersgill-detail.jpg> |
| `sir-george-grey` | adversary | Sir George Grey, 2nd Baronet | Sourced | Wikimedia Commons - John & Charles Watkins, Public domain; <https://commons.wikimedia.org/wiki/File:Sir_George_Grey,_2nd_Baronet.jpg> |
| `william-monsell-emly` | adversary | William Monsell, 1st Baron Emly | Sourced | Wikimedia Commons - John Watkins, Public domain; <https://commons.wikimedia.org/wiki/File:William_Monsell,_Lord_Emly.jpg> |

## Fenians, land war and home rule (1870-1912)

| Card | Side | Figure | Outcome | Evidence |
|------|------|--------|---------|----------|
| `john-omahony` | spirit | John O'Mahony | Sourced | Wikimedia Commons - US War Department. Office of the Chief Signal Officer. (8/1/1866), Public domain; <https://commons.wikimedia.org/wiki/File:John_Francis_O%27Mahony,_with_coat_(cropped).jpg> |
| `thomas-francis-meagher` | spirit | Thomas Francis Meagher | Sourced | Wikimedia Commons - Mathew B. Brady, circa 1823- 15 Jan 1896, Public domain; <https://commons.wikimedia.org/wiki/File:Thomas_Francis_Meagher_(cropped).jpg> |
| `jeremiah-odonovan-rossa` | spirit | Jeremiah O'Donovan Rossa | Sourced | Wikimedia Commons - Unknown photographer, Public domain; <https://commons.wikimedia.org/wiki/File:Jeremiah_O%27Donovan_Rossa,_circa_1900_to_1910_(cropped).png> |
| `john-devoy` | spirit | John Devoy | Sourced | Wikimedia Commons - Unknown (Bain News Service, publisher), Public domain; <https://commons.wikimedia.org/wiki/File:John_Devoy.jpg> |
| `fanny-parnell` | spirit | Fanny Parnell | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Fanny_Parnell,_circa_1870s.jpg> |
| `anna-parnell` | spirit | Anna Parnell | Sourced | Wikimedia Commons - Henry O’Shea of Limerick, Public domain; <https://commons.wikimedia.org/wiki/File:Anna_Parnell_c1878.jpg> |
| `william-ewart-gladstone` | adversary | William Ewart Gladstone | Sourced | Wikimedia Commons - Samuel Alexander Walker, Public domain; <https://commons.wikimedia.org/wiki/File:William_Ewart_Gladstone,_1892_(cropped).jpg> |
| `earl-carlisle-7th` | adversary | George Howard, 7th Earl of Carlisle | Sourced | Wikimedia Commons - Thomas Cranfield, published by Mason & Co, Public domain; <https://commons.wikimedia.org/wiki/File:7th_Earl_of_Carlisle-edit.jpg> |
| `lord-salisbury` | adversary | Robert Gascoyne-Cecil, 3rd Marquess of Salisbury | Sourced | Wikimedia Commons - Elliott & Fry, Public domain; <https://commons.wikimedia.org/wiki/File:Robert-Gascoyne-Cecil-3rd-Marquess-of-Salisbury_(cropped).jpg> |
| `sir-william-harcourt` | adversary | Sir William Harcourt | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Sir_William_Harcourt.jpg> |
| `duke-devonshire-8th` | adversary | Spencer Cavendish, 8th Duke of Devonshire | Sourced | Wikimedia Commons - Alexander Bassano, Public domain; <https://commons.wikimedia.org/wiki/File:Spencer_Cavendish,_8th_Duke_of_Devonshire.jpg> |
| `arthur-balfour` | adversary | Arthur Balfour | Sourced | Wikimedia Commons - Bain News Service, publisher, Public domain; <https://commons.wikimedia.org/wiki/File:A.J._Balfour_LCCN2014682753_(cropped).jpg> |
| `pat-nally` | spirit | Pat Nally | Emblem | Emblem kept (no PD likeness known); in-house CC0 emblem |
| `william-edward-forster` | adversary | W. E. Forster | Sourced | Wikimedia Commons - Henry Tanworth Wells, Public domain; <https://commons.wikimedia.org/wiki/File:William_Edward_Forster_by_Henry_Tanworth_Wells.jpg> |

## Road to the Rising (1912-1916)

| Card | Side | Figure | Outcome | Evidence |
|------|------|--------|---------|----------|
| `lady-augusta-gregory` | spirit | Lady Augusta Gregory | Sourced | Wikimedia Commons - Originally uploaded by Filiocht on the English Wikipedia, uploaded to Commons for use on the English Wikisource., Public domain; <https://commons.wikimedia.org/wiki/File:Lady_gregory.jpg> |
| `wb-yeats` | spirit | W. B. Yeats | Sourced | Wikimedia Commons - George Charles Beresford, Public domain; <https://commons.wikimedia.org/wiki/File:William_Butler_Yeats_by_George_Charles_Beresford.jpg> |
| `eva-gore-booth` | spirit | Eva Gore-Booth | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/Eva_Selina_Laura_Gore-Booth_(c._late1880s).jpg> |
| `roger-casement` | spirit | Roger Casement | Sourced | Wikimedia Commons - Sarah Purser, Public domain; <https://commons.wikimedia.org/wiki/File:Portrait_of_Roger_Casement_P557.jpg> |
| `james-larkin` | spirit | James Larkin | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:James_Larkin,_circa_1910_(cropped).png> |
| `tom-clarke` | spirit | Tom Clarke | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Thomas_Clarke,_1910.jpg> |
| `george-wyndham` | adversary | George Wyndham | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:George_Wyndham.jpg> |
| `matthew-nathan` | adversary | Matthew Nathan | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Sir_Matthew_Nathan.jpg> |
| `lord-dunraven` | adversary | Windham Wyndham-Quin, 4th Earl of Dunraven | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:4thEarlOfDunraven.jpg> |
| `augustine-birrell` | adversary | Augustine Birrell | Sourced | Wikimedia Commons - George Grantham Bain Collection (Library of Congress), Public domain; <https://commons.wikimedia.org/wiki/File:Augustine_Birrell.jpg> |
| `sir-basil-thomson` | adversary | Sir Basil Thomson | Sourced | Wikimedia Commons - Unknown, Public domain; <https://commons.wikimedia.org/wiki/File:Sir-Basil-Home-Thomson.jpg> |
| `sir-george-askwith` | adversary | Sir George Askwith | Sourced | Wikimedia Commons - Bassano Ltd, Public domain; <https://commons.wikimedia.org/wiki/File:George_Askwith,_1st_Baron_Askwith,_in_1921.jpg> |

## Notes

- The Strongbow pair (`richard-de-clare-strongbow` spirit and `strongbow`
  adversary) is one historical figure and shares one sourced likeness.
- Where a source file's description names a *different* person with the same
  name (for example the van der Meulen portrait of the 10th Earl of Ormond,
  or the 9th Earl of Kildare portraits), the card keeps its emblem: identity
  was not treated as satisfied by a name match alone.
- Already-shipped portraits (the 41 entries that were portraits before this
  sweep) were deliberately not re-verified; re-checking them is out of scope.
- The two cards added by the content rebalance (RISE-0MW2VG0CN0065SOT) —
  `tom-clarke` (spirit) and `matthew-nathan` (adversary) — postdate the
  sweep; both were sourced to public-domain photographs on Wikimedia Commons
  (rows above) and normalised to 140×190.
- The Pat Nally pair (RISE-0MXVURZJ8006UWA7) — `pat-nally` (spirit) and
  `william-edward-forster` (adversary) — likewise postdate the sweep. Forster
  was sourced from the public-domain Henry Tanworth Wells portrait on
  Wikimedia Commons and normalised to 140×190; no public-domain portrait of
  Nally is known (Wikimedia Commons and his Wikipedia article carry none), so
  the spirit card keeps the in-house CC0 emblem.
