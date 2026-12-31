# Changelog

## v0.4.0 (2026-12-31)
> **Release focus:** This release focuses on deepening the face-off experience, with a more anticipatory adversary, smoother turn flow, pre-commit previews and clearer moment bonuses, alongside a new Fenians chapter featuring Pat Nally and W. E. Forster.
### Features
- Upgraded the adversary's planning so it anticipates your best reply, making matches genuinely contested. (RISE-0MWNER7RZ0052BCO)
- Turns now open with your card drawn automatically, and an End turn button lets you pass without discarding. (RISE-0MXN027SG002QVJ9)
- Preview face-offs before committing, cancel without losing your turn, and watch every participating card attack. (RISE-0MXU9ZQ8Q004QFNP)
- Key moments can now be played on any slot, boosting every allied character there. (RISE-0MX0HMVWT002YPMC)
- Recruit Pat Nally as a spirit card, facing W. E. Forster as his rival in the Fenians chapter. (RISE-0MXVURZJ8006UWA7)
- Show each figure's moment bonus as a signed bubble beside its strength, so face-offs read at a glance. (RISE-0MXN08L9B000GJVM)
- Compact face-off prompt so staged support cards stay visible while you confirm. (RISE-0MY64FNEJ002XHLK)
### Bug Fixes
- Hardened the finish process so a duplicate finish can't falsely flag a completed child as an infrastructure failure. (RISE-0MWP3N5OJ006U660)
- Smoke test command now runs the browser smoke suite, giving a quick check of the scene, decks, board, hands and HUD. (RISE-0MX1XGL5H007UG73)
- Hardened core dependency setup so core's own tests run reliably in every worktree. (RISE-0MXHFB4M2003POUI)
- Hardened browser test timing so face-off disposal animations are checked reliably under heavy load. (RISE-0MY3Z5C4Y0083GEE)
- Retry truncated AI responses in place so large-slice work isn't lost, and flag the model's output budget. (RISE-0MXZYBWG00002MAO)
- Extended the browser test run budget so busy test runs no longer fail during cleanup, keeping automated checks reliable. (RISE-0MY3LB4K9005BH84)
- Hardened the production build checks so the 404 guard stays reliable under heavy load. (RISE-0MY3W69LV007QTIS)
- Allow driven sessions to edit files inside declared submodules of their worktree. (RISE-0MXP20IR8002IUK8)
- Hardened the balance command's checks so a stalled run fails fast with a clear message instead of hanging. (RISE-0MY3W6C0B00759L2)
- Hardened timeline stack selection so tapping your own stack reliably highlights the adjacent empty slots. (RISE-0MY3W6EDO003B3IB)
- Dev sessions now save play transcripts to disk, keeping the console clear of 404 noise. (RISE-0MY7KI8FX0092DF5)
- Hardened stacked face-offs so confirming one can't freeze the match, with clear reasons when a contest can't form. (RISE-0MY64VLOY006PHWN)
- Corrected face-off resolution so supported defenders are removed as the rules intend. (RISE-0MYAKPLLV00642HQ)
- Corrected adversary moment cards so their printed values match the effects they actually have. (RISE-0MXSTT9P7006MGNO)
- Arena face-offs now crumble both cards on a mutual wipe, so the winner no longer vanishes silently. (RISE-0MX4X34EN009SCCL)
- Restore a surviving stack's fanned layout as it returns from the face-off, so cards settle home without overlapping. (RISE-0MXC9YP6L0019ZAL)
- Clarified Key Moments help text so two-person polarity reads from the card's own side. (RISE-0MXZYW8B1004KPUH)
### Other
- Hardened drag interactions so busy machines no longer cause false test failures. (RISE-0MX7O0XGD004UTIA)
- Hardened the game's build tooling to clear security alerts, keeping the shipped game unchanged and fully re-tested. (RISE-0MXTPG89H0050JMS)

## v0.3.0 (2026-12-04)
> **Release focus:** This release focuses on making face-offs fair and consistent, with the AI following the same win-first rules, all contests playing out with full visuals and sounds, and correct damage and strength tracking. It also introduces key-moment cards that can boost spirit or weaken rivals, a right-click card menu, and clearer win conditions based on building a wall across the timeline. Alongside these gameplay changes, developer tooling is improved with faster test feedback and more reliable browser test runs.
### Features
- The AI now plays key moments fairly, following the same win-first rules as every other move. (RISE-0MWJ74NH1007PB8W)
- Slot 0 now behaves like any other slot, so won face-offs hold the front and the board no longer slides. (RISE-0MWIFXXKK003NUJ1)
- Faster test feedback for developers means quicker fixes and updates for you. (RISE-0MX1X62320018RM8)
- Historic moments can now boost your spirit or weaken a rival in a face-off. (RISE-0MWEZ0CMM0077MKM)
- Right-click any card to see its details and available actions in one handy menu. (RISE-0MWNEC7QC003KN5W)
- AI-initiated face-offs now play out exactly like yours, with the same visuals and sounds. (RISE-0MWMPAW9P002DGZF)
- Win by building a wall across the whole timeline, not by grabbing the last slot. (RISE-0MW7V58ZP0058NMI)
- Every stand-off, including draws and supported contests, now plays the full arena clash. (RISE-0MWQZDKGO003V7VD)
- Browser test runs now retry dropped connections instead of failing, so your green work won't be lost to network hiccups. (RISE-0MX5YLCIJ0051J4N)
- Balance regressions are now caught automatically before release, not just in manual sweeps. (RISE-0MWX1XQJH001NUUY)
- Your played cards now visibly fly from your hand to the timeline, even in contests. (RISE-0MWMCVM1E005MS54)
- Draw key-moment cards and play them on figures to change their strength. (RISE-0MWJ74HWP002J54C)
### Bug Fixes
- Right-click menu actions now work reliably without selecting the card behind the menu. (RISE-0MX4IYV2L0004ZHG)
- Fixes the test suite so finished work can ship again. (RISE-0MX8Y2WEO007OCNP)
- Driving an epic no longer aborts on harmless leftover files in other worktrees. (RISE-0MWOIAXAG008HMK3)
- Face-off damage now hits the right cards and strength badges update correctly during and after the fight. (RISE-0MX4IEZQH000ZED2)
- Browser test runs no longer fail from dropped connections under heavy load, so green work isn't lost. (RISE-0MX4QPZJN0053X0S)
- Face-offs involving moment-boosted figures now resolve correctly instead of freezing the match. (RISE-0MWRZNCMQ004V5C8)
- Balance reports now show accurate re-entry data instead of a fixed, misleading claim. (RISE-0MWXH4Q4E007L59K)
- Face-off cards now show their true starting strength and drop only as blows land. (RISE-0MWNE4ZH3008AACX)
### Other
- Retired the unbalanced instant face-off mode so every build uses the fair default ruleset. (RISE-0MWZ7P7WC006JTFE)

## v0.2.0 (2026-11-25)
> **Release focus:** This release focuses on making key moment cards fully playable and visible in matches, with detailed card information and a new full-screen face-off arena where support cards actively contribute strength and take hits. It also adds sound effects, improves card tooltip and stack behaviour, ensures fresh shuffles each match, and fixes a bug that blocked future draws.
### Features
- Retire spirits from the timeline to free up slots, at the cost of your turn. (RISE-0MWJNKOGN006RSS0)
- Key moment cards now actually appear in matches, so you can draw, play and be hit by them. (RISE-0MWR1A414003RSF3)
- Card tooltips now appear only after you rest on a card, so sweeping across the board no longer flashes text. (RISE-0MWNEACUU009KOTH)
- Every new match now deals a fresh, unpredictable shuffle, so no two games open the same way. (RISE-0MWJNYT28006UZFK)
- Play real historic moments as cards to boost your spirits or weaken your rival. (RISE-0MWJ74D7Z001TDJ3)
- Moment cards now show their value, participants and full history at a glance. (RISE-0MWJ74HD700475S1)
- Face-offs now play out as a full-screen duel arena, making every clash feel like a real confrontation. (RISE-0MWER4KHI0004GF4)
- Support cards now fight for real—adding full strength, taking hits, and striking back in face-offs. (RISE-0MWJO7YPR008DITC)
### Bug Fixes
- Face-off read-outs now show each supporting card's strength, so stacked help is clear. (RISE-0MWJNF5L10009M29)
- Hovered cards in a stack now snap back into place when you move your cursor away. (RISE-0MW6M69LE004Z0QG)
- Face-off cards now show their true current strength and count down as the duel plays out. (RISE-0MWJNHO9O000C8C1)
- The game now has sound again—card placements, reveals, and face-offs all play their effects. (RISE-0MWMQAPZO004JMH6)
- Drawing a Moment card from your deck now works instead of silently blocking all future draws. (RISE-0MWT53JRE0080EAK)
- Test failures caused by outdated checks are fixed, so green test runs can be trusted again. (RISE-0MWWLQ1X1007LB1Y)
### Other
- Face-off rules are now described consistently everywhere, with no outdated support-cap wording. (RISE-0MWWGINGQ005CG8S)

## v0.1.26 (2026-11-16)
> **Release focus:** This release focuses on making face-offs fairer and more transparent, with losing a duel now weakening cards instead of destroying them, visible duel resolution, and a strategic reference opponent that keeps matches close and balanced. It also improves hand management and readability through card reordering, stackable-card highlighting, and clearer card visibility during selection and dragging.
### Features
- Losing a face-off now weakens your cards instead of wiping them out. (RISE-0MW7VGD1X0024R2X)
- Face-offs now play out as a visible duel, so you can see exactly why you won or lost. (RISE-0MWBX02H2005S77V)
- The reference opponent now plays strategically, so balance changes are tested against a real opponent. (RISE-0MW3GUJUA000XKGB)
- Matches against the adversary now stay close, so games aren't decided before the deck runs out. (RISE-0MWC9J1OD001CT26)
- The adversary now turns its card face-up in hand before playing it, so you see what's coming. (RISE-0MWBX68GF0066W77)
- Matches are now a fair, tense contest instead of lopsided blowouts. (RISE-0MW3GUBZA009EKRE)
- Every chapter now stays a fair fight, with both sides kept within one strength point of each other. (RISE-0MW9ATT2A008PH82)
- Overlapping cards now always stack left-to-right, so the rightmost card stays readable. (RISE-0MWBXMJXW0089NDF)
- Compatible cards in your hand now glow when you select a card, so you can spot stackable plays at a glance. (RISE-0MWBXAM3N004S0ZJ)
- Hand cards now stay fully visible when selected or dragged, no longer hidden behind timeline cards. (RISE-0MW7VDIAG0066NDK)
- Drag cards left or right in your hand to arrange the order you plan to play them. (RISE-0MWCPEVTM005I20B)
### Bug Fixes
- Balance data now correctly reflects the strategic opponent under current rules. (RISE-0MWA8SU2D008P94S)
- You can now add cards to your own stack even if a neighbour's death year is later. (RISE-0MW6M3LBD001PDSW)
- Face-offs now use attrition by default, and a slot-0 winner that survives stays on the board at reduced strength. (RISE-0MW6MIT3K006ODLN)
- You can now click or drop onto a card already on a slot to play there. (RISE-0MWBX8G3M004PTKD)
- Engine updates during development are now clearly documented, so you can review or undo them safely. (RISE-0MWCDC1720047SNQ)
- Engine updates now stage automatically, so you can commit them without hunting for unstaged changes. (RISE-0MW2JZTTS009FFCT)
- Card placement sounds now play even with reduced motion enabled. (RISE-0MVTOOUZC006MT9X)
### Other
- Balance data now matches the current rules, so opponent difficulty and tuning are accurate again. (RISE-0MWA79PZU0021TG0)
- Balance reports now reflect the game you actually play, confirming fair matchups with no tuning needed. (RISE-0MWAVDPYP009O77V)

## v0.1.25 (2026-11-08)
> **Release focus:** This release focuses on making the AI opponent smarter and more resilient, with it now targeting your strongest cards when it has a follow-up plan and fighting back against stacked cards instead of conceding slots. It also rebalances face-offs so winning costs stack strength and losing or tying removes supporting characters, while adding a new win condition for controlling every timeline slot. Alongside these gameplay changes come timeline and card layout improvements, clearer discard animations, and various quality-of-life and tooling fixes.
### Features
- The AI opponent can now smartly target your strongest cards when it has a follow-up plan. (RISE-0MW3GUQKX004W74K)
- Winning a face-off now costs your stack strength, so brute force is no longer free. (RISE-0MVWWBT8Y009FMZ6)
- Control every timeline slot to win the match outright, even with fewer victory points. (RISE-0MW12YSRB007979Y)
- Running the game locally now automatically updates the engine first, so you're never testing against stale code. (RISE-0MW19AROF0035FRH)
- Cards are now more evenly spread across the timeline's eras, so no period feels starved or overcrowded. (RISE-0MW0V8SD1003IT8Q)
- Cards in timeline slots now fan out evenly and centered, so your hand looks balanced and readable. (RISE-0MW18QHGM008WCZG)
- Discarded cards now visibly fly to the discard pile with sound, so you can always follow which card went where. (RISE-0MW18M9NJ0094BUY)
- The AI opponent now fights back against your stacked cards instead of giving up the slot. (RISE-0MW18TL9N000NHS2)
- Losing or tying a face-off now removes your supporting characters too, not just your champion. (RISE-0MW0VQ6NL0017E5T)
- Hover any card in a stack to bring it forward and read it fully; it slides back when you move away. (RISE-0MW11SN8O005WV49)
- Debug event feed is now colour-coded by category, with a colour-blind-safe option and tags for easy scanning. (RISE-0MW0V2CQ2006JDQV)
- Discard several selected cards at once as a single action, with one undo. (RISE-0MW0VJGYW006N3LQ)
- Portrait credit URLs in card tooltips now display readable text instead of percent-encoded characters. (RISE-0MVWXYWWR0090DEZ)
- After a face-off, surviving cards now slide all the way to the front, so the timeline never shows an empty first slot. (RISE-0MW0VSK2Z0082YMF)
- All seven era chapters are now documented in one place, so names stay consistent in-game and in help. (RISE-0MVPX73RX000VYE9)
### Bug Fixes
- Release notes for v0.1.24 are now available so you can see what changed. (RISE-0MW1DP5CL0010047)
- The timeline row is now properly centred on screen, making the play area look balanced. (RISE-0MW0UUYAT008JYDD)
- Browser tests now run correctly during validation, so fixes aren't blocked by setup errors. (RISE-0MVZINRVC002TSWW)
### Other
- AI opponents can now change their playstyle without breaking unrelated game tests. (RISE-0MW4XICXH006AEVS)
- Removed leftover unused code to keep the game running smoothly. (RISE-0MVXSNH71005PONU)

## v0.1.24 (2026-11-04)
> **Release focus:** This release focuses on refining The Rising's core gameplay and board clarity, with fixes to face-off resolution, card stacking visibility, and adversary behaviour. It also tightens progression and balance accuracy while improving release tooling and test coverage.
### Features
- Watch the AI's attacking card fly in and hold beside your defender before the face-off resolves. (RISE-0MVWW0T34008WTTQ)
- The game now uses one clear progression mechanic, so matches always play the intended way. (RISE-0MVPY83CA00335W3)
- The official balance targets now reflect the current game, so future tuning is measured against realistic win rates. (RISE-0MVZEOVQG0075XSU)
- The adversary now discards cards it can never play, keeping its turns purposeful. (RISE-0MVTTTS5L0089FBM)
- You can now place cards on more historical figures, making the board feel less restrictive. (RISE-0MVXW2HRT000GO5E)
- Face-off strength is now simply base strength plus support, with no hidden +1 bonus. (RISE-0MVTU0HG7002DZWM)
- Your hand now shows every card clearly in a straight row, and stacked cards fan out so no card is ever hidden. (RISE-0MVTTFYF900241LO)
- You can now play two cards together into an enemy-held slot in one move, even if they weren't alive at the same time. (RISE-0MVWXDQ16003427T)
- Every card in a stack now shows its own strength, making it clear who contributes what. (RISE-0MW122SOF006HFB7)
- Pushing to dev or main now runs the full test suite first, so broken builds can't slip through. (RISE-0MVSS1KVV002TJUL)
- Face-offs you're entitled to take stay legal, and the game's balance is confirmed as intended. (RISE-0MVRN4V5H0015D7M)
- Legal slots that already hold a card are now clearly marked, so stacking and face-offs are easy to spot. (RISE-0MVTPB2XZ0081Y0Q)
- Timeline slots now spread across the board, card strength badges moved so they stay visible, and stacked cards fan out so you can read each one. (RISE-0MVWVW3J8003QBCX)
- Spirit and adversary cards now show their era on a timeline strip, with green or orange highlights to tell sides apart. (RISE-0MVPX79RN004Y01L)
### Bug Fixes
- Release notes now show the full changelog and focus again instead of arriving nearly empty. (RISE-0MVXXKJGK004WO6L)
- Ensures The Rising's pacing stats stay accurate so balance comparisons remain reliable. (RISE-0MW09SZ74007B8MJ)
- Fixed a crash when re-clicking the selected card in The Rising, so deselecting now works reliably. (RISE-0MW07X007005F9M0)
- Instant face-off matches now play the full fight and timeline animations instead of jumping ahead. (RISE-0MVS96P6U005WXSM)
- The end-of-match dialog now correctly explains that a match ended because one side held the last slot, never mentioning a clock. (RISE-0MVS912270025UM5)
- The adversary now fights for the front slot and the final slot in instant face-offs too. (RISE-0MVYA85LY0090EBA)

## v0.1.23 (2026-11-01)
> **Release focus:** This release focuses on overhauling the game's core face-off and timeline mechanics, with instant clashes, stackable cards, champion support bonuses, and clearer face-off pacing and resolution. It also improves match balance and fairness, adds live logging and better rejection feedback, and polishes the interface with centered end screens, richer tooltips, and real historical portraits.
### Features
- Every draw, discard, placement, face-off and VP award is now logged live, making sessions easier to follow and debug. (RISE-0MVO0075N005E9WZ)
- Cards now clash the instant they share a timeline slot, and winning the front slot scores both cards and pushes the whole timeline forward. (RISE-0MVLFZZDM006YXPI)
- Stack cards from the same side in one slot to combine their strength, and play several at once in a single move. (RISE-0MVOHRK1Z008MEN2)
- Matches no longer stall into endless discarding; games now finish naturally instead of grinding out. (RISE-0MVMX5GFK000AFFQ)
- The game now has one clear progression system, so matches always play the intended way. (RISE-0MVPY83CA00335W3)
- Cards beside your champion now lend support in face-offs, rewarding well-built timelines. (RISE-0MVLHZW7B003XEHV)
- Rejected moves now explain why they failed, so you know which card or rule blocked you. (RISE-0MVPAAWIV003CE3D)
- Face-offs now resolve instantly, with winners returning to your deck later and losers discarded. (RISE-0MVN2V6YO002AHL4)
- Both decks now start with equal total strength, so matches feel fair instead of rigged. (RISE-0MVP9ZBRV0054KC4)
- More historical figures now show real portraits instead of placeholder emblems, making the deck feel more authentic. (RISE-0MVN327BK0037UST)
- Watch the AI's card fly from its hand to the timeline and flip face-up as it lands. (RISE-0MVN2IDVL002NA9C)
- Supporting actors now give a smaller bonus, so face-offs feel fairer and less one-sided. (RISE-0MVR5OPTK006V05H)
- Card tooltips now show where each portrait came from, so you can see the artwork's source and credit in-game. (RISE-0MVN32I6U009KUQU)
- Face-offs now play at a slower, clearer pace with pauses between stages, so you can follow every strike and see who wins. (RISE-0MVOHUSQB000BVD6)
- Drawn face-offs now destroy both cards and award no points to either side. (RISE-0MVPAGZP0003EKZU)
### Bug Fixes
- You can now face off against contemporaries even when other cards aren't in date order. (RISE-0MVPAAGM3008OJAB)
- Fixed a rare timing issue so end-of-board battles always play out correctly. (RISE-0MVS94EDD005W6R4)
- Rebalanced adversary stacking so matches are fair again instead of the adversary winning most games. (RISE-0MVUWCAMF006KGWH)
- The end-of-match screen now appears centered with working Play Again and Menu buttons. (RISE-0MVOHMQZX0070RPQ)
- Drawn duels now correctly record as ties with no winner or loser. (RISE-0MVX1MXET00338FH)
- Dragging cards to the timeline now highlights valid slots and explains rejected drops. (RISE-0MVN2GP71001C6M5)
- Fixed a mix-up where two different James Butlers could be confused, so card dates now always match the right figure. (RISE-0MVMX6BP8003JFMG)
- Face-down cards now match their deck's colour, so hands and decks look consistent. (RISE-0MVLFH6R6005P4AP)
- Card tooltips now appear when you hover anywhere on a card, not just the portrait. (RISE-0MVP9GUVX000GLGO)
### Other
- Matches now last longer with more deck exhaustion, and the updated balance figures reflect this accepted pacing. (RISE-0MVP7W0ZZ000PM3I)

## Unreleased

> The release sections below are generated from completed work items by the
> ship pipeline. This section records a rule change and its balance note ahead of
> the next release so the player-facing record is complete on `dev`; the release
> tooling folds the work item into the next `## v…` section.

### Features
- A drawn face-off is now a mutual destruction: **both cards leave the board**,
  neither side scores and no winning death year reaches the clock, so an evenly
  matched duel reads as a hard-fought stalemate instead of a free win. A level
  victory-point standing at the end of the match is still a player win (the
  separate match-level rule, decision D2). (RISE-0MVPAGZP0003EKZU)
- The adversary now values a drawn slot 0 as neutral rather than as a denial,
  matching the resolver; the slot-0 contest weight `W = 3` was re-derived from a
  fresh 1,000-seed sweep rather than inherited. (RISE-0MVRMIF0T008A72W)

### Balance note
- **Expected effect:** mutual destruction **thins the board faster** (a tie now
  costs two cards, not one) and **removes the player-favoured stalemate** that
  used to hand the player the slot, its card and any slot-0 both-card VP. On the
  committed 1,000-seed sweep **16.1%** of resolved face-offs tie (1350 of 8363,
  127 of them at slot 0), with a 37.3% player win rate (a level match-level
  standing counting as a win — D2) and 5.73 / 9.13 average victory points.
  Decision and expected effect:
  [`docs/balance/tie-neutral-disposal-decision.md`](docs/balance/tie-neutral-disposal-decision.md).
  Evidence:
  [`docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.md`](docs/balance/rising-sweep-1000-progressiveFaceOff-tie-neutral.md).
  (RISE-0MVRMIGXS0073HDX)

## v0.1.22 (2026-10-26)
> **Release focus:** This release focuses on making the card game clearer and more historically consistent, with larger, more readable cards, colour-coded decks, and a shared timeline that enforces chronological placement and limits face-offs to figures who could have been alive at the same time. It also adds 44 new spirit cards and rival adversaries spanning 1169–1916, and reworks battles and end-of-round results into step-by-step duels so every face-off and VP gain is easy to follow.
### Features
- Card dates are now bigger and easier to read, with full card details in a hover or press-and-hold tooltip. (RISE-0MVN2CN56000P3BO)
- Face-offs now only happen between figures who could have been alive at the same time. (RISE-0MVLFQGU7002K8KY)
- Cards must now fit the shared timeline, so the board never shows out-of-order dates. (RISE-0MVNZXRMZ001EZTC)
- End-of-round results now play out step by step so you can follow every face-off and VP gain. (RISE-0MVCFXSLO003GV6K)
- Cards must now be placed in chronological order, and you can discard a card if no legal spot exists. (RISE-0MVLFNI8I004PK1B)
- Each side now has its own colour-coded deck, with a cleaner, balanced board. (RISE-0MVHAMUKD004NWQY)
- Face-off sound effects are now documented consistently for future games. (RISE-0MVBUSQUR006LPVP)
- 44 new spirit cards now span the full 1169–1916 timeline for a richer, more varied deck. (RISE-0MVEX1Y9I0008QSK)
- Your draw deck now sits beside the timeline and your hand is centred for a cleaner board. (RISE-0MVCFNWSA003UOXS)
- 44 new historical rivals join the deck, giving every spirit its own adversary. (RISE-0MVGJ5Q9J0002I5Q)
- Cards now show character portraits and a colour-coded strength badge, making face-offs easier to read at a glance. (RISE-0MVCFPMU7003X3L9)
- The adversary's hand is now hidden until cards are played, keeping the game fair. (RISE-0MVCFSM9B0019M8L)
- Drawn cards now fly from the deck to your hand and flip face-up on landing. (RISE-0MVCFRD8I007Z1W3)
- Card battles now play out as duels: winners slash, losers split and dissolve. (RISE-0MVFQPKVH006QOK2)
- Matches now last longer, and the Rising clock never reads past 1916. (RISE-0MVK049JA002FAIX)
- Cards are now much larger, so names, dates and summaries are easier to read at a glance. (RISE-0MVHAIMRX009TANS)
### Bug Fixes
- Face-offs now remove only the correct side's cards, so unrelated characters no longer vanish. (RISE-0MVNQGY2Y003K446)
- The Draw Deck now shows a proper card back instead of a green missing-art box. (RISE-0MV96JYWF009318D)
### Other
- The clock now advances at a fairer pace, so late-era cards no longer jump straight to the end. (RISE-0MVJZB2HT00239HH)
- Matches now last longer and end by running out of cards instead of the clock. (RISE-0MVB9KHH5008WFVX)

## v0.1.21 (2026-10-19)
> **Release focus:** This release introduces a complete card-battle loop for The Rising, with a smarter AI adversary that plays cards in historical order, competes for timeline slots, and races the player to victory points before 1916. It also adds persistent saves with resume support, clearer face-off feedback and rules, and a dedicated project space for the game.
### Features
- The Rising now has its own dedicated project space, keeping the game's files organised and up to date. (RISE-0MV29RDA40044697)
- Face a real adversary each round and race for victory points before 1916. (RISE-0MV2W57MP0064IML)
- The adversary now takes its turn each round, and you can counter or decline it in-game. (RISE-0MV5BTTSW003WV9B)
- You can now hold a spirit in hand instead of placing it, so you can finally counter the adversary. (RISE-0MV5N4A5E006PIXI)
- A faster, simpler card battle: draw or play onto a shared board, win face-offs, and race the clock to 1916. (RISE-0MV75X0CS0059QL1)
- Face-offs now clearly show who wins each slot, with cards flying into your VP total and new sound effects. (RISE-0MVBEM888006IZWG)
- The adversary now plays cards in historical order and blocks your early cards more cleverly. (RISE-0MVEWCLVV006WN8L)
- The AI opponent now plays smarter, only committing cards to matchups it can win. (RISE-0MVBEJ3S8006YFHK)
- Rounds now end once one side fills its timeline, so you no longer draw dead turns. (RISE-0MVCG55LR0095AJJ)
- Your progress now saves after every card, and you can resume unfinished games. (RISE-0MV5M10G30060NU1)
- Spirit placement and face-offs now follow clear, consistent rules. (RISE-0MV7AA3E1004G377)
- In-game help and rules now clearly explain drawing, playing, bonuses and face-offs. (RISE-0MV7AA69D005DVUJ)
- Your progress, undo history and game log now fully track every draw, play and face-off. (RISE-0MV7AA5Z30072W9S)
- Draw or play cards and instantly see bonus tiers and face-off results on the board. (RISE-0MV7AA5OY008WHCD)
- Drawing cards now costs Memory and earns Insight, with clearer round timing and deck-exhaustion rules. (RISE-0MV7AA5ES006YIL5)
- The adversary now directly challenges your cards on the timeline, making each round feel more tense. (RISE-0MV7AA54F004ZX3T)
- Cards sharing a timeline slot now battle by strength, with the stronger card winning VP. (RISE-0MV7AA4U3003FNBV)
- Place spirits in any timeline slot and earn bonus points for getting the position right. (RISE-0MV7AA4JV009OLSO)
- Start each game with three cards in hand and choose to draw or play once per turn. (RISE-0MV7AA49I0093QRJ)
- Spirits now have strength ratings, making face-offs and placement bonuses work properly. (RISE-0MV7AA3Z70013QN6)
- Draw or play cards from your hand and watch face-offs animate with clear winner and VP feedback. (RISE-0MV7AA3OV003HT6E)
### Bug Fixes
- Empty Timeline slots are now visible, so you can see exactly where cards will go. (RISE-0MV2T1G9P004DOYF)
- The game now loads reliably in the browser during development instead of showing a blank page. (RISE-0MV5SE6SZ00794RO)
- You can now click a selected card again to deselect it and draw instead. (RISE-0MVE8EHGP008T1YS)
- Prevents the dev server from crashing when files change during development. (RISE-0MV5T3LG1004XGMQ)
### Other
- Keeps the game's development tools secure and up to date, so releases stay safe and on schedule. (RISE-0MV29TB9T005FYJ1)
- The full game flow is verified end to end, so saves and resumes work reliably. (RISE-0MV7AA6JL000OPA4)

