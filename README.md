# Panda's Parlour

A trick-taking card game for 2 to 4 players, played in the browser. The shop is open late: rain on the window, gaslight, and a panda in spectacles behind the counter, his best stock on show. He plays into every trick.

*Your first win decides what you score. You always know what the panda will play next.*

**Play it online: <https://www.wombatgamefactory.com/pandas-parlour-game/>**

## How a game goes

The deck is 60 cards in four suits (Teapots, Umbrellas, Watches and Pens), numbered 1 to 15.

- Every card is worth 1 point, except three in each suit: the 14 is worth +5, the 8 is worth +3 and the 2 is worth -3. A tab on each card says so: a suit icon means "if this is your scoring suit", the crowd of animals means "everyone".
- Everyone is dealt 12 cards, and the panda has 12 face up in a row. Any left over are set aside, unseen. The suit he has most of is his scoring suit (if two are level, the one with the highest card, then the one furthest left), and it is trumps for the round.
- The panda plays second in every trick: always the card at the left end of his row, whatever was led. Players follow suit if they can, and the highest trump or else the highest card of the led suit takes the whole trick.
- The suit of the first card you win with is your scoring suit. From every trick you win you keep the cards of that suit, and every -3 whatever its suit, face up in front of you; the rest score for nobody. The panda does the same with his suit when he wins, and then the player with the best card leads.
- At the end of a round, add up the points on your cards. **A player who won no tricks scores double the panda's total**, shared evenly if several won none (fractions are ignored).
- A game is 4 rounds at 2 players, 3 at 3 and 4 at 4. The highest total wins; a tie is a shared win.

The page has a short how-to-play with a worked example.

## What is in the game

- 2 to 4 seats. Each seat can be a human or an Easy, Medium or Hard bot. Set every seat to a bot to watch a game.
- Hover (or tap) a card in your hand to see who would win the trick with it, and what it would be worth to them.
- Pass and play: with two or more humans on one device, a cover hides each hand between turns.
- For learners, you play every card yourself, even when only one is legal. Tick "Play forced cards for me" on the setup screen to have those played automatically.
- A local stats screen with CSV and JSON export. Results stay in your browser.
- A built-in "report a problem" button (also Ctrl+Shift+B) that saves a JSON snapshot of the game as it stands. Nothing is sent automatically; it prepares an email to info@wombatgamefactory.com.

### Privacy

Your games and stats stay in your browser's local storage. The live site uses Google Analytics behind a cookie-consent banner: only after you accept does it send anonymous usage events (a game started or finished, the number of players, kinds of seat, scores and a few counts such as the tricks the panda won); no names or free text are sent. Neither the banner nor Analytics loads on localhost.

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

Runs every Node test suite: the shared kit's checks first (who may import whom, that the kit files are unchanged, the game's port, a smoke test that plays thousands of bot games, the game controller, the bot driver, the stats store, the analytics whitelist, the bug report and the page), then the game's own: the rules (with a replay of hands played by a separate Python version), the bots, the game's stats and the interface. It needs only Node.js.

```sh
npm run test:engine
```

The engine and bots only: purity, the port, the smoke test, the rules and the bots.

```sh
npm run test:browser
```

Drives the real page in headless Chromium: the shared page checks first, then this game's own, which play whole games by clicking on five screen sizes and work out every score, mark and hint again from the page alone. They also check that nothing on the table changes height during a game. This one needs [Playwright](https://playwright.dev) (`npm install -g playwright`, then `npx playwright install chromium`); the tests look for it in the global npm folder, or in the folder named by the `PLAYWRIGHT_PATH` environment variable. It takes several minutes.

Two more scripts are for people preparing a release:

```sh
npm run qa       # a longer browser run from a sub-path, with screenshots in your temp folder
npm run sweep    # checks that nothing private or oversized is in the files that would be published
npm run sweep:plant   # proves the sweep catches each kind of leak, by planting one at a time in a scratch copy
```

## The bots

`npm run sim` plays the longer strength runs, each level against the one below it.

- **Easy** plays a random legal card.
- **Medium** follows a fixed heuristic: it wins tricks worth having, loses the others, and with a weak hand tries to win nothing, using only what a seated player can see.
- **Hard** samples the cards it cannot see, plays each candidate card out over those samples, and picks the best. It runs in a Web Worker so the page never freezes.

## Project layout

```text
index.html, style.css      the page and this game's styles (kit.css, the shared shell styles, loads first)
kit.css                    the shared shell stylesheet: setup page, buttons, dialogs, cover, stats screen, bug reporter
src/engine/                the rules: pure functions on a plain-JSON game state (no DOM, no clock)
src/bots/                  Easy, Medium and Hard bots (and two fixed-policy players for the tests)
src/game/                  what this game tells the shared kit: port.js (names, engine, bots, art, analytics, bug-report entries) and stats.js (its stored record, CSV columns and stats section)
src/kit/                   the shared kit, the same files in every game built on it: the page shell (src/kit/app.js is the page's entry), game controller, bot driver and Web Worker, setup page, dialogs, stats store and screen, analytics, bug reporter, art plumbing
src/ui/                    this game's contents for the page: the table model and staged trick (board.js), the sentences (text.js), the table, hand, side panels and end-of-round count (components.js), the hints, the How to play text and the hero art
assets/                    runtime art, and manifest.json listing every image
tests/                     the game's Node suites, its own Playwright suites, tests/qa (its QA scenarios), and tests/game-support.mjs (what the kit's tests need to know about this game)
tests/kit/                 the kit's own tests (Node and Playwright suites, the QA run) and the publication sweep, the same files in every game built on the kit
kit-lock.json              the fingerprint of every kit file; a test fails if one changes
```

The engine never touches the page, so the same code runs in the browser and in the Node tests. The files in `src/kit/` and `tests/kit/` are shared and never edited here: this game's own details go in `src/game/` and `tests/game-support.mjs`.

## Credits

Game design: Dean Morris, Wombat Game Factory.

## Contact

info@wombatgamefactory.com

## Copyright

© 2026 Dean Morris. All rights reserved. See [LICENSE](LICENSE.md).
