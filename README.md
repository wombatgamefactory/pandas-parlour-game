# Panda's Parlour

A trick-taking card game for 2 to 4 players, played in the browser. The shop is open late: rain on the window, gaslight, and a panda in spectacles behind the counter, his best stock on show. He plays into every trick.

*Everyone's first win decides something.*

**Play it online: <https://www.wombatgamefactory.com/pandas-parlour-game/>**

## How a game goes

- The deck is 48 cards in four suits (Teapots, Umbrellas, Watches and Pens), numbered 1 to 12. Each round, every player is dealt a hand (14 cards at 2 players, 12 at 3, 10 at 4), four cards are turned face up in a row as **the counter**, and the rest, face down, is the panda's **stock**.
- **The panda is not a player.** He plays second in every trick, by a fixed rule, from cards that are always face up: his highest card of the led suit; if he has none, and trumps have been set, his highest trump; otherwise he sits out. So you can see what he will play before you lead.
- The leader plays any card, the panda answers, and everyone else follows the led suit if they can. The highest trump wins; otherwise the highest card of the led suit. There are no trumps until the panda wins a trick. After a trick he played in, the top card of the stock is turned face up onto the counter.
- **His first win sets trumps.** His winning card goes on the Trump card, and its suit is trumps for the rest of the round.
- **Your first winning card sets your suit.** The card you win with stays face up, and its suit is what you came in for. From then on you keep only the cards of that suit from the tricks you win, face down in your pile; every other card goes to the shared back room.
- **Beat the panda and you take his card as a curio**, worth 2 points whatever its suit.
- At the end of a round, each card in your pile (your face-up card too) scores 1 and each curio scores 2. **Nothing is ever subtracted.** Cards left on the counter, in the stock or in the back room score for nobody, and a player with no win has no suit and scores 0.
- A game is 4 rounds at 2 players, 3 at 3 and 4 at 4. The highest total wins; a tie goes to the most curios over the game, and if that is level too the win is shared.

The printed rule book is in [`rules/`](rules/pandas-parlour-rule-book-v5.pdf), and the page has a short how-to-play with a worked example.

## What is in the game

- 2 to 4 seats. Each seat can be a human or an Easy, Medium or Hard bot. Set every seat to a bot to watch a game.
- Before you lead, hover (or tap) a card in your hand to see which card on the counter the panda will answer it with, and who would be ahead.
- Pass and play: with two or more humans on one device, a cover hides each hand between turns.
- For learners, you play every card yourself, even when only one is legal. Tick "Play forced cards for me" on the setup screen to have those played automatically.
- A local stats screen with CSV and JSON export. Results stay in your browser.
- A built-in "report a problem" button (also Ctrl+Shift+B) that saves a JSON snapshot of the game as it stands. Nothing is sent automatically; it prepares an email to info@wombatgamefactory.com.

### Playtest switches

Two open questions are offered as switches in the "Playtest rules" panel on the setup screen. Each game records which rules it used, and the stats screen splits results by rules.

| Switch | Standard | Other value |
|---|---|---|
| The panda trumps | On: with no card of the led suit, he plays his highest trump once trumps are set | Off: he never plays a trump, and sits out instead |
| A curio is worth | 2 points | 3 points |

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

Runs every Node test suite: the engine's purity, the rules (one check per rule), the worked example from the rule book, a replay of recorded games, a smoke test that plays thousands of bot games, the game controller, the bots, the simulator, the stats store, the analytics whitelist and the interface helpers. It needs only Node.js.

```sh
npm run test:browser
```

Drives the real page in headless Chromium. This one needs [Playwright](https://playwright.dev) (`npm install -g playwright`, then `npx playwright install chromium`); the tests look for it in the global npm folder, or in the folder named by the `PLAYWRIGHT_PATH` environment variable. It takes several minutes.

Two more scripts are for people preparing a release:

```sh
npm run qa       # a longer browser run from a sub-path, with screenshots in your temp folder
npm run sweep    # checks that nothing private or oversized is in the files that would be published
```

## The bots and the simulator

- **Easy** plays a random legal card.
- **Medium** follows a fixed heuristic that weighs which suit it came in for, what the panda will answer and which cards are still unseen, using only what a seated player can see.
- **Hard** samples the cards it cannot see, plays each candidate move out over those samples, and picks the best. It runs in a Web Worker so the page never freezes.

`tests/sim.mjs` plays bots against each other with no page at all, for balance work:

```sh
node tests/sim.mjs --players=4 --seats=medium,hard,easy,medium --games=2000 --seed=1 --out=tests/tmp/std.json
node tests/sim.mjs --players=4 --seats=medium,hard,easy,medium --games=2000 --seed=1 --variant.CURIO=3 --out=tests/tmp/curio-3.json
node tests/sim-report.mjs tests/tmp/std.json                  # a summary of one run
node tests/sim-report.mjs --vs=tests/tmp/std.json tests/tmp/curio-3.json   # paired differences, same seeds
```

By default the seats rotate between games so that a bot's result is not a seat effect, and the output is identical for any `--threads` value. Large runs use many cores: keep `--threads` to 8 or fewer. The header of `tests/sim.mjs` lists every option.

## Project layout

```text
index.html, style.css      the page and its styles
src/engine/                the rules: pure functions on a plain-JSON game state (no DOM, no clock)
src/bots/                  Easy, Medium and Hard bots (and fixed-policy players for the simulator)
src/ui/                    the interface: setup page, game screen, stats, bug reporter, analytics
assets/                    runtime art, and manifest.json listing every image
rules/                     the printed rule book (PDF)
tests/                     Node suites, Playwright suites, the simulator and tests/qa (QA run and sweep)
```

The engine never touches the page, so the same code runs in the browser, in the Node tests and in the simulator.

## Credits

Game design: Dean Morris, Wombat Game Factory.

## Contact

info@wombatgamefactory.com
