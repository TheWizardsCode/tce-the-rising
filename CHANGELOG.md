# Changelog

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

