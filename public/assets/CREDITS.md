# Asset Credits

All assets in this directory are licensed for free commercial use.

## Canonical card art (project standard)

- Orientation: portrait
- Canonical pixel size (source SVGs): 140 × 190 px

Rendering guidance: The project's canonical card art is 140×190 (portrait). All runtime renderers should preserve aspect ratio (fit-inside) when deriving thumbnails for market slots, street slots, hand sprites, and UI components. See `docs/main-street/card-dimensions.md` for recommended mappings and Phaser examples.

## Spirit and adversary portraits

Every spirit and adversary card face reserves a dedicated portrait region and
resolves its artwork from `src/data/portraits.json`, the single source of truth
for asset paths and provenance. All artwork is authored at the project's
canonical **140 × 190** portrait standard and is displayed **fit-inside**
without cropping or distortion. The current deck holds 66 spirits and
66 adversaries: 41 sourced public-domain likenesses and
91 original in-house emblems.

- **Sourced portraits** are **public domain**, verified at the listed archive or
  institution URL. They are normalised to 140 × 190 (letterboxed on the card
  background where the source aspect differs) and were never cropped or
  stretched.
- **In-house emblems** are original **CC0-1.0** artwork owned by the project
  (era-coloured heraldic shield with the figure's monogram), used where no
  suitable public-domain likeness exists or the only viable source is not a
  portrait-oriented image. They are generated deterministically by
  `npm run prepare:portraits` (`src/TheRisingEmblem.ts`), so they are
  reproducible and free of third-party licensing risk.

**This credit is shown in-game.** Hovering (or pressing and holding, on touch)
any spirit or adversary card opens the card tooltip, whose last block is the
disposition below for that card — `Source:`, `Author:`, `Licence:` and then the
artwork's **original source** — derived at runtime from `src/data/portraits.json`
(`src/TheRisingAttribution.ts`). Because the game reads the manifest directly,
the table below and the in-game credit cannot drift: re-sourcing a portrait
updates both.

- **Sourced portraits** end the block with `Portrait URL:` — the archive record
  the likeness was taken from, rendered in full (wrapped, never truncated).
- **In-house emblems** have no external source, so they end the block with
  `Origin: Original in-house artwork created for this project (no external
  source)` instead. The manifest's `sourceUrl` for an emblem is the canonical
  project repository, kept as a generator reference for maintainers; it is
  never presented to the player as the artwork's source.

| Card id | Side | Kind | Asset | Source | Author | Licence |
|---------|------|------|-------|--------|--------|---------|
| `diarmait-mac-murchada` | spirit | portrait | `spirit-diarmait-mac-murchada.png` | Wikimedia Commons (after Richard Caton Woodville Jr.) | Richard Caton Woodville Jr. | Public domain |
| `ruaidri-ua-conchobair` | spirit | portrait | `spirit-ruaidri-ua-conchobair.png` | Wikimedia Commons (photograph of a stone carving) | ClintMalpaso | Public domain |
| `aoife-mac-murrough` | spirit | portrait | `spirit-aoife-mac-murrough.png` | Wikimedia Commons (after Daniel Maclise) | Daniel Maclise | Public domain |
| `art-macmurrough-kavanagh` | spirit | emblem | `spirit-art-macmurrough-kavanagh.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `grace-omalley` | spirit | portrait | `spirit-grace-omalley.png` | Anthologia Hibernica via Wikimedia Commons | Unknown | Public domain |
| `hugh-oneill` | spirit | portrait | `spirit-hugh-oneill.png` | Wikimedia Commons | Anonymous | Public domain |
| `rory-odonnell` | spirit | portrait | `spirit-rory-odonnell.png` | Wikimedia Commons (attributed to Giovanni Battista Ricci) | Giovanni Battista Ricci | Public domain |
| `owen-roe-oneill` | spirit | portrait | `spirit-owen-roe-oneill.png` | Wikimedia Commons | Unknown (Van Brugens) | Public domain |
| `patrick-sarsfield` | spirit | portrait | `spirit-patrick-sarsfield.png` | Wikimedia Commons | Unidentified painter | Public domain |
| `jonathan-swift` | spirit | portrait | `spirit-jonathan-swift.png` | Wikimedia Commons | Charles Jervas | Public domain |
| `lord-edward-fitzgerald` | spirit | portrait | `spirit-lord-edward-fitzgerald.png` | Wikimedia Commons | Hugh Douglas Hamilton | Public domain |
| `wolfe-tone` | spirit | portrait | `spirit-wolfe-tone.png` | Wikimedia Commons | Unknown | Public domain |
| `daniel-oconnell` | spirit | portrait | `spirit-daniel-oconnell.png` | Wikimedia Commons (after Bernard Mulrenin) | Bernard Mulrenin | Public domain |
| `asenath-nicholson` | spirit | portrait | `spirit-asenath-nicholson.png` | Wikimedia Commons | Anna Maria Howitt | Public domain |
| `thomas-davis` | spirit | portrait | `spirit-thomas-davis.png` | Wikimedia Commons | Not identified | Public domain |
| `james-stephens` | spirit | portrait | `spirit-james-stephens.png` | Wikimedia Commons | Unknown | Public domain |
| `michael-davitt` | spirit | portrait | `spirit-michael-davitt.png` | Wikimedia Commons (Charlie Farr, restored) | Charlie Farr | Public domain |
| `charles-stewart-parnell` | spirit | portrait | `spirit-charles-stewart-parnell.png` | Brady-Handy Collection via Wikimedia Commons | Mathew Brady / Levin Corbin Handy | Public domain |
| `maud-gonne` | spirit | portrait | `spirit-maud-gonne.png` | Library of Congress via Wikimedia Commons | Library of Congress, Prints and Photographs Division | Public domain |
| `james-connolly` | spirit | portrait | `spirit-james-connolly.png` | Wikimedia Commons | David Granville | Public domain |
| `constance-markievicz` | spirit | portrait | `spirit-constance-markievicz.png` | Wikimedia Commons (Keogh Brothers Ltd.) | Keogh Brothers Ltd. | Public domain |
| `patrick-pearse` | spirit | portrait | `spirit-patrick-pearse.png` | Wikimedia Commons | Unknown | Public domain |
| `henry-ii` | adversary | portrait | `adversary-henry-ii.png` | British Library (Royal MS 13 B VIII) via Wikimedia Commons | Gerald of Wales | Public domain |
| `strongbow` | adversary | emblem | `adversary-strongbow.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `william-marshal` | adversary | emblem | `adversary-william-marshal.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `richard-ii` | adversary | portrait | `adversary-richard-ii.png` | Westminster Abbey via Wikimedia Commons | Anonymous (possibly André Beauneveu) | Public domain |
| `sir-richard-bingham` | adversary | portrait | `adversary-sir-richard-bingham.png` | Wikimedia Commons | Unknown | Public domain |
| `charles-blount-mountjoy` | adversary | portrait | `adversary-charles-blount-mountjoy.png` | Wikimedia Commons (after Paul van Somer I) | Valentine Green (after Paul van Somer I) | Public domain |
| `arthur-chichester` | adversary | portrait | `adversary-arthur-chichester.png` | Belfast Harbour Commissioners via Wikimedia Commons | Anglo/Irish School | Public domain |
| `oliver-cromwell` | adversary | portrait | `adversary-oliver-cromwell.png` | Wikimedia Commons (after Samuel Cooper) | After Samuel Cooper | Public domain |
| `william-iii` | adversary | portrait | `adversary-william-iii.png` | Wikimedia Commons | Godfrey Kneller | Public domain |
| `robert-walpole` | adversary | portrait | `adversary-robert-walpole.png` | Wikimedia Commons (studio of Jean-Baptiste van Loo) | Studio of Jean-Baptiste van Loo | Public domain |
| `charles-cornwallis` | adversary | portrait | `adversary-charles-cornwallis.png` | Wikimedia Commons | Thomas Gainsborough | Public domain |
| `gerard-lake` | adversary | portrait | `adversary-gerard-lake.png` | Wikimedia Commons | Attributed to George Place | Public domain |
| `duke-of-wellington` | adversary | portrait | `adversary-duke-of-wellington.png` | Wikimedia Commons | Thomas Lawrence | Public domain |
| `charles-trevelyan` | adversary | portrait | `adversary-charles-trevelyan.png` | Wikimedia Commons | Unknown | Public domain |
| `lord-john-russell` | adversary | portrait | `adversary-lord-john-russell.png` | Wikimedia Commons (Elliott & Fry) | Elliott & Fry | Public domain |
| `archbishop-cullen` | adversary | portrait | `adversary-archbishop-cullen.png` | Wikimedia Commons | Unknown 19th-century British portrait painter | Public domain |
| `lord-clanricarde` | adversary | portrait | `adversary-lord-clanricarde.png` | Vanity Fair via Wikimedia Commons | Leslie Ward | Public domain |
| `timothy-healy` | adversary | portrait | `adversary-timothy-healy.png` | Bain News Service via Wikimedia Commons | Bain News Service | Public domain |
| `edward-carson` | adversary | portrait | `adversary-edward-carson.png` | Wikimedia Commons (J. Beagles & Co.) | J. Beagles & Co., Ltd. | Public domain |
| `william-martin-murphy` | adversary | portrait | `adversary-william-martin-murphy.png` | Wikimedia Commons | William Orpen | Public domain |
| `general-john-maxwell` | adversary | portrait | `adversary-general-john-maxwell.png` | National Library of Ireland via Wikimedia Commons | Unknown | Public domain |
| `john-redmond` | adversary | portrait | `adversary-john-redmond.png` | Wikimedia Commons (Russell and Sons) | Russell and Sons | Public domain |
| `richard-de-clare-strongbow` | spirit | emblem | `spirit-richard-de-clare-strongbow.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `john-de-courcy` | spirit | emblem | `spirit-john-de-courcy.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `cathal-crobhdearg` | spirit | emblem | `spirit-cathal-crobhdearg.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `hugh-de-lacy` | spirit | emblem | `spirit-hugh-de-lacy.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `finghin-mac-carthaigh` | spirit | emblem | `spirit-finghin-mac-carthaigh.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `richard-de-burgh` | spirit | emblem | `spirit-richard-de-burgh.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `edward-bruce` | spirit | emblem | `spirit-edward-bruce.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `james-butler-ormond` | spirit | emblem | `spirit-james-butler-ormond.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `gearaid-mor-fitzgerald` | spirit | emblem | `spirit-gearaid-mor-fitzgerald.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `silken-thomas` | spirit | emblem | `spirit-silken-thomas.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sorley-boy-macdonnell` | spirit | emblem | `spirit-sorley-boy-macdonnell.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `shane-oneill` | spirit | emblem | `spirit-shane-oneill.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `fiach-mchugh-obyrne` | spirit | emblem | `spirit-fiach-mchugh-obyrne.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `hugh-roe-odonnell` | spirit | emblem | `spirit-hugh-roe-odonnell.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `geoffrey-keating` | spirit | emblem | `spirit-geoffrey-keating.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `felim-oneill-kinard` | spirit | emblem | `spirit-felim-oneill-kinard.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `maire-rua-obrien` | spirit | emblem | `spirit-maire-rua-obrien.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `dubhaltach-mac-fhirbhisigh` | spirit | emblem | `spirit-dubhaltach-mac-fhirbhisigh.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `richard-talbot-tyrconnell` | spirit | emblem | `spirit-richard-talbot-tyrconnell.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `daibhidh-o-bruadair` | spirit | emblem | `spirit-daibhidh-o-bruadair.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `turlough-ocarolan` | spirit | emblem | `spirit-turlough-ocarolan.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `aogan-o-rahaille` | spirit | emblem | `spirit-aogan-o-rahaille.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `art-o-laoghaire` | spirit | emblem | `spirit-art-o-laoghaire.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `eibhlin-dubh-ni-chonaill` | spirit | emblem | `spirit-eibhlin-dubh-ni-chonaill.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `brian-merriman` | spirit | emblem | `spirit-brian-merriman.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `father-john-murphy` | spirit | emblem | `spirit-father-john-murphy.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `michael-dwyer` | spirit | emblem | `spirit-michael-dwyer.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `robert-emmet` | spirit | emblem | `spirit-robert-emmet.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `anne-devlin` | spirit | emblem | `spirit-anne-devlin.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `william-smith-obrien` | spirit | emblem | `spirit-william-smith-obrien.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `james-fintan-lalor` | spirit | emblem | `spirit-james-fintan-lalor.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `john-mitchel` | spirit | emblem | `spirit-john-mitchel.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `margaret-aylward` | spirit | emblem | `spirit-margaret-aylward.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `john-omahony` | spirit | emblem | `spirit-john-omahony.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `thomas-francis-meagher` | spirit | emblem | `spirit-thomas-francis-meagher.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `jeremiah-odonovan-rossa` | spirit | emblem | `spirit-jeremiah-odonovan-rossa.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `john-devoy` | spirit | emblem | `spirit-john-devoy.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `fanny-parnell` | spirit | emblem | `spirit-fanny-parnell.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `anna-parnell` | spirit | emblem | `spirit-anna-parnell.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `lady-augusta-gregory` | spirit | emblem | `spirit-lady-augusta-gregory.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `wb-yeats` | spirit | emblem | `spirit-wb-yeats.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `eva-gore-booth` | spirit | emblem | `spirit-eva-gore-booth.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `roger-casement` | spirit | emblem | `spirit-roger-casement.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `james-larkin` | spirit | emblem | `spirit-james-larkin.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `william-de-burgh` | adversary | emblem | `adversary-william-de-burgh.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `king-john` | adversary | emblem | `adversary-king-john.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `maurice-fitzgerald-offaly` | adversary | emblem | `adversary-maurice-fitzgerald-offaly.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `john-fitzgerald-desmond` | adversary | emblem | `adversary-john-fitzgerald-desmond.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `thomas-de-clare` | adversary | emblem | `adversary-thomas-de-clare.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `raymond-fitzgerald` | adversary | emblem | `adversary-raymond-fitzgerald.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `john-de-bermingham` | adversary | emblem | `adversary-john-de-bermingham.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `gerald-fitzgerald-desmond` | adversary | emblem | `adversary-gerald-fitzgerald-desmond.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `thomas-butler-7th-ormond` | adversary | emblem | `adversary-thomas-butler-7th-ormond.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `thomas-cromwell` | adversary | emblem | `adversary-thomas-cromwell.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-john-perrot` | adversary | emblem | `adversary-sir-john-perrot.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-henry-sidney` | adversary | emblem | `adversary-sir-henry-sidney.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `robert-devereux-essex` | adversary | emblem | `adversary-robert-devereux-essex.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-henry-docwra` | adversary | emblem | `adversary-sir-henry-docwra.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `james-ussher` | adversary | emblem | `adversary-james-ussher.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `murrough-obrien-inchiquin` | adversary | emblem | `adversary-murrough-obrien-inchiquin.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-james-ware` | adversary | emblem | `adversary-sir-james-ware.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `frederick-schomberg` | adversary | emblem | `adversary-frederick-schomberg.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-william-petty` | adversary | emblem | `adversary-sir-william-petty.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `hugh-boulter` | adversary | emblem | `adversary-hugh-boulter.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `william-king-dublin` | adversary | emblem | `adversary-william-king-dublin.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `john-beresford` | adversary | emblem | `adversary-john-beresford.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `john-hely-hutchinson` | adversary | emblem | `adversary-john-hely-hutchinson.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `frederick-hervey-bristol` | adversary | emblem | `adversary-frederick-hervey-bristol.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-john-moore` | adversary | emblem | `adversary-sir-john-moore.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `thomas-judkin-fitzgerald` | adversary | emblem | `adversary-thomas-judkin-fitzgerald.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `william-wickham` | adversary | emblem | `adversary-william-wickham.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `henry-charles-sirr` | adversary | emblem | `adversary-henry-charles-sirr.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `earl-clarendon-4th` | adversary | emblem | `adversary-earl-clarendon-4th.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-robert-peel` | adversary | emblem | `adversary-sir-robert-peel.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-george-grey` | adversary | emblem | `adversary-sir-george-grey.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `william-monsell-emly` | adversary | emblem | `adversary-william-monsell-emly.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `william-ewart-gladstone` | adversary | emblem | `adversary-william-ewart-gladstone.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `earl-carlisle-7th` | adversary | emblem | `adversary-earl-carlisle-7th.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `lord-salisbury` | adversary | emblem | `adversary-lord-salisbury.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-william-harcourt` | adversary | emblem | `adversary-sir-william-harcourt.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `duke-devonshire-8th` | adversary | emblem | `adversary-duke-devonshire-8th.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `arthur-balfour` | adversary | emblem | `adversary-arthur-balfour.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `george-wyndham` | adversary | emblem | `adversary-george-wyndham.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `lord-dunraven` | adversary | emblem | `adversary-lord-dunraven.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `augustine-birrell` | adversary | emblem | `adversary-augustine-birrell.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-basil-thomson` | adversary | emblem | `adversary-sir-basil-thomson.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `sir-george-askwith` | adversary | emblem | `adversary-sir-george-askwith.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |
| `james-butler-1st-duke-ormond` | adversary | emblem | `adversary-james-butler-1st-duke-ormond.svg` | In-house (CC0 emblem) | Tableau Card Engine | CC0-1.0 |

## Application Icon — Tableau Emblem

The application icon (favicon, Apple touch icon, web app manifest, and packaged
desktop/installer icon) is the **tableau emblem**:

- **Source**: `public/favicon.svg` — original in-house SVG (single source of truth for every variant)
- **License**: CC0-1.0 / Public Domain (original in-house artwork, no external assets used)
- **Generator**: Run `npm run generate:icons` (`scripts/generate-app-icons.ts`) to rasterise every web and desktop variant from the SVG
- **Variants**: `public/icon-32.png`, `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, and the gitignored `build/icon.png` (electron-builder derives `.ico`/`.icns` from it)

See `docs/DEVELOPER.md` (Application icon) and `CG-0MUTTXRWZ009NUB9`.

## Playing Card Assets

52 card face SVGs and 1 card back SVG sourced from:

- **Source**: [saulspatz/SVGCards](https://github.com/saulspatz/SVGCards)
- **Deck**: Vertical2
- **License**: Public Domain
- **Modifications**: Resized from 210x315px to 140x190px; renamed to `rank_of_suit.svg` convention.

Files: `ace_of_clubs.svg` through `king_of_spades.svg` (52 card faces) and `card_back.svg`.

## Alternative Playing Card Assets (Webisso)

52 card face SVGs and 1 card back SVG for the alternative "Modern" card design:

- **Source**: [webisso/playing-cards](https://github.com/webisso/playing-cards)
- **License**: MIT License
- **Modifications**: Downloaded as-is from upstream; card back created in-house to match the design style.

Files (in `cards/alternative/webisso/`): `ace_of_clubs.svg` through `king_of_spades.svg` (52 card faces) and `card_back.svg`.

## Audio Sound Effects — Golf Game

8 synthesized WAV sound effects generated for the Golf solitaire game:

- **Source**: Procedurally generated using `scripts/generate-sfx.mjs`
- **License**: CC0 / Public Domain (original procedural synthesis, no external samples used)
- **Format**: 16-bit PCM WAV, 22050 Hz, mono
- **Generator**: Run `node scripts/generate-sfx.mjs` to regenerate

Files (in `audio/`):
- `card-draw.wav` — card being drawn from pile (swoosh)
- `card-flip.wav` — card flipping face-up (snap/click)
- `card-swap.wav` — card being swapped into grid (slide out + in)
- `card-discard.wav` — card being discarded (soft thud)
- `turn-change.wav` — turn transition (two-tone chime)
- `round-end.wav` — end of round (three-note fanfare)
- `score-reveal.wav` — score display (sparkle arpeggio)
- `ui-click.wav` — generic UI button click

## Card Art Sprites — Main Street

63 card-art sprites (plus a `Fallback`) used inside each Main Street card's
64×64 art zone (a layout dimension — the embedded bitmap is 256×256):

- **Source**: Project-generated art (per-card `art_notes` descriptions in
  `example-games/main-street/card-data.csv`). Source files:
  `example-games/main-street/sprites/<Name>_1024_x_1024.png`
- **License**: CC0 / Public Domain (project-owned, permissive)
- **Derived (CG-0MTORJ5FS006B0UN, CG-0MUCM36EQ008YP4R)**:
  `example-games/main-street/scripts/generate-main-street-card-art.mjs` downscales each 1024×1024 source
  to 256×256 and re-encodes it as lossy WebP (quality 90), then writes
  `example-games/main-street/card-art-map.json` (base64 data URIs) that both
  the runtime TS generator and the static SVG generator embed inline in the
  card art zone. WebP keeps the map small (~0.6 MB) while filling the 4×
  rasterised art zone at 1:1; the old 64×64 PNG map (~0.34 MB) was stretched 4×
  and looked pixelated. Cards without a dedicated sprite use the `Fallback` art.
  The `_64_x_64.png` files are superseded legacy thumbnails.

## Audio Sound Effects — Main Street

Minimal set of SFX and a short background loop added for the Main Street game:

- **Source**: Procedurally generated using `scripts/generate-sfx.mjs` and copied into the Main Street game audio folder
- **License**: CC0 / Public Domain (procedural synthesis, no external samples used)
- **Format**: 16-bit PCM WAV, 22050 Hz, mono
- **Generator**: Run `node scripts/generate-sfx.mjs` to regenerate, then copy or symlink required files into `public/assets/games/main-street/audio/`
- **Replacement workflow**: See `docs/main-street/prd-milestone-4.md` for the placeholder-to-final audio replacement runbook and validation commands.

Files (in `games/main-street/audio/`):
- `deal.wav` — card deal / draw swoosh
- `place.wav` — card placement snap
- `discard.wav` — card discard thud
- `coin-pop.wav` — coin / coin-pop reward sound
- `click.wav` — generic UI click
- `loop.wav` — short background loop (use sparingly; may be gated behind user interaction)

## Audio Sound Effects — Beleaguered Castle

14 medieval/castle-themed WAV sound effects generated for the Beleaguered Castle solitaire game:

- **Source**: Procedurally generated using `example-games/beleaguered-castle/scripts/generate-castle-sfx.mjs` with Tone.js frequency utilities
- **License**: CC0 / Public Domain (original procedural synthesis, no external samples used)
- **Format**: 16-bit PCM WAV, 22050 Hz, mono
- **Generator**: Run `node example-games/beleaguered-castle/scripts/generate-castle-sfx.mjs` to regenerate

Files (in `audio/beleaguered-castle/`):
- `card-pickup.wav` — stone scrape / heavy lift when picking up a card
- `card-to-foundation.wav` — metallic bell chime when placing a card on a foundation
- `card-to-tableau.wav` — stone thud when placing a card on a tableau column
- `card-snap-back.wav` — wooden clunk when an invalid move snaps back
- `deal-card.wav` — quick stone slide during deal animation
- `win-fanfare.wav` — triumphant brass-like ascending fanfare on victory
- `loss-sound.wav` — deep descending tone / heavy gate closing on defeat
- `auto-complete-start.wav` — ascending sparkle when auto-complete begins
- `auto-complete-card.wav` — quick bright chime for each auto-completed card
- `undo.wav` — reverse swoosh when undoing a move
- `redo.wav` — forward swoosh when redoing a move
- `card-select.wav` — soft metallic click when selecting a card (click-to-move)
- `card-deselect.wav` — softer inverse click when deselecting a card
- `ui-click.wav` — castle-themed button press (stone/iron)

## Lost Cities Card Assets

61 SVG card images (60 expedition cards + 1 card back) generated for the Lost Cities game:

- **Source**: Procedurally generated using `example-games/lost-cities/scripts/generate-lost-cities-cards.ts`
- **License**: MIT (original procedural generation, no external assets used)
- **Format**: SVG, 140x190px
- **Generator**: Run `npx tsx example-games/lost-cities/scripts/generate-lost-cities-cards.ts` to regenerate

Files (in `cards/lost-cities/`):
- `lc-{color}-{2-10}.svg` — numbered expedition cards (45 total, 9 per color)
- `lc-{color}-inv{1-3}.svg` — investment/wager cards (15 total, 3 per color)
- `lc-back.svg` — card back with expedition theme
- Colors: yellow (compass), blue (ship), white (mountain), green (torch), red (crystal)

## Sushi Go! Icons (in-house)

- **Source**: In-house authored SVG icons for Sushi Go! example game
- **Files**: `public/assets/sushi-go/icon-*.svg`
- **License**: MIT (see project LICENSE)

Notes: Icons are vector SVGs authored for the project. See `public/assets/sushi-go/STYLE.md` for style and regeneration notes.

## Audio Sound Effects — Lost Cities

12 expedition-themed WAV sound effects generated for the Lost Cities game:

- **Source**: Procedurally generated using `example-games/lost-cities/scripts/generate-lost-cities-sfx.mjs` with Tone.js frequency utilities
- **License**: CC0 / Public Domain (original procedural synthesis, no external samples used)
- **Format**: 16-bit PCM WAV, 22050 Hz, mono
- **Generator**: Run `node example-games/lost-cities/scripts/generate-lost-cities-sfx.mjs` to regenerate

Files (in `audio/lost-cities/`):
- `card-select.wav` — compass click when selecting a card from hand
- `card-deselect.wav` — soft click when deselecting a card
- `card-play.wav` — map stamp when playing a card to an expedition
- `card-discard.wav` — parchment toss when discarding a card
- `card-draw.wav` — scroll unfurl when drawing a card
- `illegal-move.wav` — locked chest rattle for invalid moves
- `turn-change.wav` — ship's bell for turn transitions
- `round-end.wav` — journal close when a round ends
- `match-win.wav` — discovery fanfare on match victory
- `match-lose.wav` — sandstorm loss on match defeat
- `score-reveal.wav` — artifact chimes when scores are displayed
- `ui-click.wav` — map pin click for UI button presses

## Audio Sound Effects — Game Win / Game Lost (shared default)

Shared game-outcome sounds used by games that play a distinct victory/defeat tone on game completion (e.g. Golf's `sfx-game-win` / `sfx-game-lost`):

- **Source**: Copied from the Lost Cities procedural synth set (see below; originally generated with `example-games/lost-cities/scripts/generate-lost-cities-sfx.mjs`)
- **License**: CC0 / Public Domain (original procedural synthesis, no external samples used)
- **Format**: 16-bit PCM WAV, 22050 Hz, mono

Files (in `audio/default/`, mirrored into game dirs as needed):
- `game-win.wav` — discovery fanfare on victory (copy of `match-win.wav`)
- `game-lost.wav` — sandstorm loss on defeat (copy of `match-lose.wav`)

## Game Thumbnails

Thumbnail images displayed on the Game Selector landing page:

- **Source**: Screenshots captured from the project's own example games via the replay pipeline or manual capture
- **License**: MIT (screenshots of the project's own games, no external content)
- **Format**: PNG, 120x68px (16:9 aspect ratio)
- **Generator**: Run `npx tsx scripts/generate-thumbnail.ts <game-name>` to regenerate from replay screenshots

Files (in `games/<game-name>/`):
- `games/golf/thumbnail.png` — Mid-game screenshot of 9-Card Golf

## Feudalism Crop Icons

Programmatic crop-themed icons drawn on resource tokens in the Feudalism game:

- **Source**: Drawn at runtime using Phaser 3 Graphics primitives in `example-games/feudalism/scenes/CropIconRenderer.ts`
- **License**: MIT (original procedural art, no external assets used)
- **Format**: Generated as in-memory Phaser textures (no static image files)
- **Icons**: Oats (grain heads), Flax (five-petal flower), Wheat (chevron ear), Barley (awned ear), Turnip (root bulb), Mead (honeycomb)

## Historical Sources — 1916: The Rising

_1916: The Rising_ is a commemorative example game whose spirit roster is
drawn from published, citable histories. The canonical, machine-readable
citation table lives in `../tce-the-rising/src/data/sources.json` (exposed as
`SOURCES` by `../tce-the-rising/src/TheRisingContent.ts`); the entries below
mirror it for attribution.

Every spirit card cites at least one primary reference and every first-person
testimony is attributed to a source. Authors, titles and dates are those of the
works consulted; any errors of interpretation are the game's own, and the
framing is commemorative rather than partisan.

### Card art and audio

- **Card art** — the spirit cards render over the project's canonical card back
  (`cards/card_back.svg`; see **Canonical card art (project standard)** above)
  plus procedurally drawn text labels. The game's two sides each use a
  game-specific back for **every** face-down card of that side — its draw pile,
  its hand and the player's deal overlay: `games/the-rising/card-back-player.svg`
  (green) and `games/the-rising/card-back-adversary.svg` (orange). Both are
  colour derivatives of the same CC0 `cards/card_back.svg` (only the blue field
  is recoloured), so they remain **CC0-1.0** and are in-house modifications
  owned by the project. The game ships no bespoke card illustrations and no
  third-party artwork.
- **Audio** — the nine SFX in `audio/the-rising/` (`card-draw`, `card-flip`,
  `card-swap`, `illegal-move`, `score-reveal`, `turn-change`, `ui-click`,
  `game-win`, `game-lost`) are copies of the shared procedurally generated
  default set; see **Audio Sound Effects — Lost Cities** and **Audio Sound
  Effects — Game Win / Game Lost (shared default)** above. Regenerate with
  `node scripts/generate-sfx.mjs`.
- **Thumbnail** — `games/the-rising/thumbnail.png` is an in-house placeholder
  generated for this repository; no third-party art is used.

### Books and reference works

- **Grace O'Malley: The Biography of Ireland's Pirate Queen 1530-1603** — Anne Chambers, Gill & Macmillan (revised edition Gill Books, 2018), 1979 (`chambers-grace-omalley`)
- **Constance Markievicz: Irish Revolutionary** — Anne Haverty, Pandora, 1988 (`haverty-markievicz`)
- **A New History of Ireland, Vol. II: Medieval Ireland 1169-1534** — Art Cosgrove (editor), Oxford University Press, 1987 (`new-history-ireland-2`)
- **Annals of the Famine in Ireland, in 1847, 1848, and 1849** — Asenath Nicholson, E. French, New York (reissued Irish Academic Press, 1998), 1851 (`nicholson-annals`)
- **Easter 1916: The Irish Rebellion** — Charles Townshend, Allen Lane / Penguin, 2005 (`townshend-easter-1916`)
- **This Great Calamity: The Irish Famine 1845-52** — Christine Kinealy, Gill & Macmillan, 1994 (`kinealy-great-calamity`)
- **James Connolly: A Full Life** — Donal Nevin, Gill & Macmillan, 2005 (`nevin-connolly`)
- **Land and Popular Politics in Ireland: County Mayo from the Plantation to the Land War** — Donald E. Jordan Jr., Cambridge University Press, 1994 (`jordan-land-popular-politics`)
- **Charles Stewart Parnell** — F. S. L. Lyons, Collins, 1977 (`lyons-parnell`)
- **The Rising: Ireland: Easter 1916** — Fearghal McGarry, Oxford University Press, 2010 (`mcgarry-the-rising`)
- **Tyrone's Rebellion: The Outbreak of the Nine Years War in Tudor Ireland** — Hiram Morgan, Boydell Press, 1993 (`morgan-tyrones-rebellion`)
- **Jacobite Ireland 1685-91** — J. G. Simms, Routledge & Kegan Paul, 1969 (`simms-jacobite-ireland`)
- **Dictionary of Irish Biography** — James McGuire and James Quinn (general editors), Royal Irish Academy / Cambridge University Press, 2009. https://www.dib.ie (`dib`)
- **Patrick Pearse: The Making of a Revolutionary** — Joost Augusteijn, Palgrave Macmillan, 2010 (`augusteijn-pearse`)
- **Jonathan Swift: His Life and His World** — Leo Damrosch, Yale University Press, 2013 (`damrosch-swift`)
- **Maud Gonne: Ireland's Joan of Arc** — Margaret Ward, Pandora, 1990 (`ward-maud-gonne`)
- **Wolfe Tone: Prophet of Irish Independence** — Marianne Elliott, Yale University Press, 1989 (`elliott-wolfe-tone`)
- **Irish Society, Anglo-Norman Settlers, Angevin Kingship: Interactions in Ireland in the Late Twelfth Century** — Marie Therese Flanagan, Oxford University Press, 1989 (`flanagan-anglo-norman`)
- **Confederate Ireland 1642-1649: A Constitutional and Political Analysis** — Micheál Ó Siochrú, Four Courts Press, 1999 (`ohart-confederate-ireland`)
- **The United Irishmen: Popular Politics in Ulster and Dublin, 1791-1798** — Nancy J. Curtin, Clarendon Press, 1994 (`curtin-united-irishmen`)
- **O'Connell: The Life of Daniel O'Connell 1775-1847** — Oliver MacDonagh, Weidenfeld & Nicolson, 1991 (`macdonagh-oconnell`)
- **The Fenians in Context: Irish Politics and Society 1848-82** — R. V. Comerford, Wolfhound Press, 1985 (`comerford-fenians`)
- **The Norman Invasion of Ireland** — Richard Roche, Anvil Books, 1970 (`roche-norman-invasion`)
- **The Oxford Companion to Irish History** — S. J. Connolly (editor), Oxford University Press, 2007 (`oxford-companion-irish-history`)
- **A New History of Ireland, Vol. IV: Eighteenth-Century Ireland 1691-1800** — T. W. Moody and W. E. Vaughan (editors), Oxford University Press, 1986 (`new-history-ireland-4`)
- **A New History of Ireland, Vol. III: Early Modern Ireland 1534-1691** — T. W. Moody, F. X. Martin and F. J. Byrne (editors), Oxford University Press, 1976 (`new-history-ireland-3`)
- **A New History of Ireland, Vol. V: Ireland under the Union, I: 1801-1870** — W. E. Vaughan (editor), Oxford University Press, 1989 (`new-history-ireland-5`)
- **A New History of Ireland, Vol. VI: Ireland under the Union, II: 1870-1921** — W. E. Vaughan (editor), Oxford University Press, 1996 (`new-history-ireland-6`)

### Scholarly papers and chapters

- **Gaelic society and economy in the high Middle Ages** — Kenneth Nicholls, Oxford University Press (chapter in A New History of Ireland, Vol. II), 1987 (`nicholls-gaelic-recovery`)

### Archives and exhibitions

- **1916: The Easter Rising - online exhibition and digitised collections** — National Library of Ireland, National Library of Ireland, 2016. https://www.nli.ie/1916 (`nli-1916`)
