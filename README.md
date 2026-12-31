# Panda's Parlour

A trick-taking card game for 2 to 4 players, played in the browser. The shop is open late: rain on the window, gaslight, and a panda in spectacles behind the counter, his best stock on show. He plays into every trick.

*Your first win decides what you score. You always know what the panda will play next.*

**Play it online: <https://www.wombatgamefactory.com/pandas-parlour-game/>**

## How a game goes

The deck is 60 cards in four suits (Teapots, Umbrellas, Watches and Pens), numbered 1 to 15.

- Every card has its points on it: each 14 is worth +5, each 2 is worth -5 and every other card 1.
- Everyone is dealt 12 cards, and the panda has 12 face up in a row. Any left over are set aside, unseen. The suit he has most of is his suit (if two are level, the one with the highest card, then the one furthest left), and his suit is trumps for the round.
- The panda plays second in every trick: always the card at the left end of his row, whatever was led. Players follow suit if they can, and the highest trump or else the highest card of the led suit takes the whole trick.
- The suit of the first card you win with is your suit. You keep the cards of it from every trick you win, face up; the rest score for nobody. The panda keeps the cards of his suit in the same way when he wins, and then the player with the best card leads.
- At the end of a round, add up the points on your cards. **A player who won no tricks scores double the panda's total**, shared evenly if several won none (fractions are ignored).
- A game is 4 rounds at 2 players, 3 at 3 and 4 at 4. The highest total wins; a tie is a shared win.

This version is new and still being tested.

### The earlier version

"At his counter" on the setup screen is the game the printed rule book describes.

- The deck is 48 cards in four suits (Teapots, Umbrellas, Watches and Pens), numbered 1 to 12, and four Trump cards, one for each suit. Each round, every player is dealt a hand (14 cards at 2 players, 12 at 3, 10 at 4), four cards are turned face up in a row as **the counter**, and the rest, face down, is the panda's **stock**.
- **The highest card on the counter names trumps.** Its suit is trumps for the whole round, and that suit's Trump card goes beside the counter. If cards tie for highest, the one turned first decides. Trumps never change during a round.
- **The panda is not a player.** He plays second in every trick, by a fixed rule, from cards that are always face up: his highest card of the led suit; if he has none, his highest trump; if he has neither, he sits out. So you can see what he will play before you lead.
- The leader plays any card, the panda answers, and everyone else follows the led suit if they can. The highest trump wins; otherwise the highest card of the led suit. After a trick he played in, the top card of the stock is turned face up onto the counter.
- **If the panda wins,** the whole trick, his own card included, goes to the shared back room and scores for nobody. The player whose card would have won without him leads next.
- **Your first winning card sets your suit.** The card you win with stays face up, and its suit is what you came in for. From then on you keep only the cards of that suit from the tricks you win, face down in your pile; every other card goes to the shared back room.
- **Beat the panda and you take his card as a curio**, worth 2 points whatever its suit.
- At the end of a round, each card in your pile (your face-up card too) scores 1 and each curio scores 2. **Nothing is ever subtracted.** Cards left on the counter, in the stock or in the back room score for nobody, and a player with no win has no suit and scores 0.
- A game is 4 rounds at 2 players, 3 at 3 and 4 at 4. The highest total wins; a tie goes to the most curios over the game, and if that is level too the win is shared.

The printed rule book is in [`rules/`](rules/pandas-parlour-rule-book-v8.pdf), and the page has a short how-to-play with a worked example.

## What is in the game

- 2 to 4 seats. Each seat can be a human or an Easy, Medium or Hard bot. Set every seat to a bot to watch a game.
- Hover (or tap) a card in your hand to see who would win the trick with it, and what it would be worth to them.
- Pass and play: with two or more humans on one device, a cover hides each hand between turns.
- For learners, you play every card yourself, even when only one is legal. Tick "Play forced cards for me" on the setup screen to have those played automatically.
- A local stats screen with CSV and JSON export. Results stay in your browser.
- A built-in "report a problem" button (also Ctrl+Shift+B) that saves a JSON snapshot of the game as it stands. Nothing is sent automatically; it prepares an email to info@wombatgamefactory.com.

### Playtest switches

The choice of version, an open question about its scoring, and two about the earlier version, are switches in the "Playtest rules" panel on the setup screen. Each game records which rules it used, and the stats screen splits results by rules.

| Switch | Standard | Other value |
|---|---|---|
| His cards in a row | On: his whole hand is face up and he plays it left to right | Off: the earlier version, where he plays from his counter |
| The +5s and -5s count | Only in your own suit | For whoever wins them, whatever their suit |
| Earlier version: the panda trumps | On: with no card of the led suit, he plays his highest trump | Off: he never plays a trump, and sits out instead |
| Earlier version: a curio is worth | 2 points | 3 points |

### Privacy

Your games and stats stay in your browser's local storage. The live site uses Google Analytics behind a cookie-consent banner: only after you accept does it send anonymous usage events (a game started or finished, the number of players, kinds of seat, scores and a few counts such as curios); no names or free text are sent. Neither the banner nor Analytics loads on localhost.

## Run it locally

There is no build step and nothing to install. The game is plain JavaScript modules, HTML and CSS.

```sh
npm run dev
```

This serves the folder on <http://localhost:8080> (it uses `npx http-server`, so it needs Node.js and an internet connection the first time). Any other static file server works too: serve the repository root and open `index.html` through it. Opening the file directly from disk will not work in most browsers, because modules need a server.

Two URL options are handy while testing: `?seed=7` makes the deals repeatable, and `?botdelay=50` sets the pause (in milliseconds) before each bot move.

## Tests

```sh
npm test
```

Runs every Node test suite: the shared kit's checks first (who may import whom, that the kit files are unchanged, the game's port, a smoke test that plays thousands of bot games, the game controller, the bot driver, the stats store, the analytics whitelist, the bug report and the page), then the game's own: the rules (one check per rule), the worked example from the rule book, a replay of recorded games, the bots, the simulator, the game's stats and the interface helpers. It needs only Node.js.

```sh
npm run test:engine
```

The engine and bots only: purity, the port, the smoke test, the rules, the worked example, the replay, the bots and the simulator check.

```sh
npm run test:browser
```

Drives the real page in headless Chromium: the shared page checks first, then this game's own (the panda's side of the table, the seats, the reply marker, the staged trick, its stats and its wording). This one needs [Playwright](https://playwright.dev) (`npm install -g playwright`, then `npx playwright install chromium`); the tests look for it in the global npm folder, or in the folder named by the `PLAYWRIGHT_PATH` environment variable. It takes several minutes.

Two more scripts are for people preparing a release:

```sh
npm run qa       # a longer browser run from a sub-path, with screenshots in your temp folder
npm run sweep    # checks that nothing private or oversized is in the files that would be published
npm run sweep:plant   # proves the sweep catches each kind of leak, by planting one at a time in a scratch copy
```

## The bots and the simulator

- **Easy** plays a random legal card.
- **Medium** follows a fixed heuristic that weighs which suit it came in for, what the panda will answer and which cards are still unseen, using only what a seated player can see.
- **Hard** samples the cards it cannot see, plays each candidate move out over those samples, and picks the best. It runs in a Web Worker so the page never freezes.

`tests/sim.mjs` plays bots against each other with no page at all, for balance work:

```sh
node tests/sim.mjs --players=4 --seats=medium,hard,easy,medium --games=2000 --seed=1 --variant.PANDA_ROW=off --out=tests/tmp/earlier.json
node tests/sim.mjs --players=4 --seats=medium,hard,easy,medium --games=2000 --seed=1 --variant.PANDA_ROW=off --variant.CURIO=3 --out=tests/tmp/curio-3.json
node tests/sim-report.mjs tests/tmp/earlier.json                  # a summary of one run
node tests/sim-report.mjs --vs=tests/tmp/earlier.json tests/tmp/curio-3.json   # paired differences, same seeds
```

By default the seats rotate between games so that a bot's result is not a seat effect, and the output is identical for any `--threads` value. Large runs use many cores: keep `--threads` to 8 or fewer. The header of `tests/sim.mjs` lists every option.

## Project layout

```text
index.html, style.css      the page and this game's styles (kit.css, the shared shell styles, loads first)
kit.css                    the shared shell stylesheet: setup page, buttons, dialogs, cover, stats screen, bug reporter
src/engine/                the rules: pure functions on a plain-JSON game state (no DOM, no clock)
src/bots/                  Easy, Medium and Hard bots (and fixed-policy players for the simulator)
src/game/                  what this game tells the shared kit: port.js (names, engine, bots, art, analytics, bug-report entries) and stats.js (its stored record, CSV columns and stats section)
src/kit/                   the shared kit, the same files in every game built on it: the page shell (src/kit/app.js is the page's entry), game controller, bot driver and Web Worker, setup page, dialogs, stats store and screen, analytics, bug reporter, art plumbing
src/ui/                    this game's contents for the page: the table model and staged trick (board.js), the sentences (text.js), the table, hand, side panels and end-of-round count (components.js), the hints, the reply marker, the How to play text and hero
assets/                    runtime art, and manifest.json listing every image
rules/                     the printed rule book (PDF)
tests/                     the game's Node suites, its own Playwright suites, the simulator, tests/qa (its QA scenarios and independent check), and tests/game-support.mjs (what the kit's tests need to know about this game)
tests/kit/                 the kit's own tests (Node and Playwright suites, the QA run) and the publication sweep, the same files in every game built on the kit
kit-lock.json              the fingerprint of every kit file; a test fails if one changes
```

The engine never touches the page, so the same code runs in the browser, in the Node tests and in the simulator. The files in `src/kit/` and `tests/kit/` are shared and never edited here: this game's own details go in `src/game/` and `tests/game-support.mjs`.

## Credits

Game design: Dean Morris, Wombat Game Factory.

## Contact

info@wombatgamefactory.com

## Copyright

© 2026 Dean Morris. All rights reserved. See [LICENSE](LICENSE.md).
