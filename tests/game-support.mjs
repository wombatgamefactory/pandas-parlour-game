// game-support.mjs - what the kit's tests (tests/kit/*.mjs) need to know about THIS game and the
// browser must never load. Game-owned; imported only by kit tests and the publication sweep, never by
// anything under src/. The kit's tests read these exports; an optional export that is null means
// "this game has none".

import fs from 'node:fs';
import { CONSTANTS } from '../src/engine/index.js';
import { RULEBOOK_URL } from '../src/game-config.js';
import { conservation as gameConservation } from './lib.mjs';

/** Node suites of this game's own, run after the kit's (names under tests/). A missing file is skipped with a note. */
export const NODE_SUITES = ['rules.mjs', 'worked-example.mjs', 'conformance.mjs', 'bots.mjs', 'sim-check.mjs', 'stats-game.mjs', 'ui-game.mjs', 'row.mjs', 'row-bots.mjs'];
/** This game's own browser files, run by the kit's browser suite of the same family when it has finished. */
export const GAME_BROWSER_SUITES = { ui: ['ui-game-browser.mjs', 'row-browser.mjs'], stats: ['stats-game-browser.mjs'], qa: ['qa/qa-game.mjs'] };
/** The subset that needs only the engine and bots (run-all --engine). */
export const ENGINE_SUITES = ['rules.mjs', 'worked-example.mjs', 'conformance.mjs', 'bots.mjs', 'sim-check.mjs', 'row.mjs', 'row-bots.mjs'];

/** Every card must be in exactly one of the nine places of the rules: returns { ok, problem }. */
export const conservation = gameConservation;

/**
 * Game-specific invariants checked after every action of the smoke games: a problem sentence, or null.
 * The counter never holds more than its size (4 cards, or his row of 12), the stock never grows within a round, no total is negative in the earlier game.
 * `previous` is a copy of the state before the action (null at the start of a game).
 */
export function invariants(state, events, previous) {
  if (state.counter.length > state.params.counterSize) return `counter above ${state.params.counterSize}`;
  if (previous && previous.roundNo === state.roundNo && state.stock.length > previous.stock.length) return 'the stock grew';
  if (!state.row && state.totals.some((t) => t < 0)) return `a negative total ${JSON.stringify(state.totals)}`;
  return null;
}

/** Cards that the viewer at `seat` must never see in any markup, report or log it may read: other hands and the stock. */
export function hiddenCards(state, seat) {
  return [...state.hands.flatMap((h, s) => (s === seat ? [] : h)), ...state.stock];
}

/** The table model's equality, ignoring the fields that exist only while a frame is on screen. */
export { sameBoard } from '../src/ui/board.js';

/** True when the view-model carries only public information. It holds the shown seat's own hand, so false. */
export const VM_IS_PUBLIC = false;

/** Cards dealt to each seat at n players (12 with the panda's cards in a row), and deals (rounds) in a whole game. */
export const handSize = (n, rules = {}) => (rules && rules.PANDA_ROW === 'off' ? CONSTANTS.HAND_SIZE : CONSTANTS.ROW.HAND_SIZE)[n];
export const dealsPerGame = (n) => CONSTANTS.ROUNDS_PER_GAME[n];

/** The smoke harness: games per run, a livelock cap, and named combinations of switches beyond "all non-default". */
export const SMOKE = { games: 1000, maxActions: 2000, combos: [] };

/** For the suites of the earlier game (the panda at his counter): the standard rules are the row, so they ask for it by name. */
export const COUNTER = { PANDA_ROW: 'off' };

/** One Playtest switch the controller, stats and QA tests flip to prove the rules code. */
export const SWITCH = { name: 'PANDA_ROW', value: 'off' };

/** What the log says when the lone human acts (the controller test names "You"). */
export const YOU_PATTERN = /^You (win|lead|play)/;

/** A card id that is never a legal play: the decks are numbered 1 to 12 and 1 to 15. */
export const NEVER_LEGAL = 'pen-16';

/** A human decision other than "play a card" or Continue: this game has none. */
export const humanStepNode = null;
export const humanStep = null;

/**
 * The stored names, as LITERALS (never read from the port: a test that reads the port cannot catch a moved key). The kit's
 * browser suites check the localStorage keys, the download file names, the JSON export's `game` field, the bug-report file
 * names and the analytics `game_name` against these. They never change, or players lose their saved results.
 */
export const STORED_NAMES = {
  storeKey: 'pandas-parlour-stats-v1',
  archiveKey: 'pandas-parlour-bugreports-v1',
  exportPrefix: 'pandas-parlour',
  reportIdPrefix: 'pandas-parlour',
  analyticsName: 'pandas-parlour',
};

/**
 * The game's side of the publication sweep (tests/kit/qa/sweep.mjs; every field optional, all documented in that
 * file's header). This file is exempt from the game-specific word rules, because it is where the words live.
 */
const j = (...parts) => parts.join('');
const append = (file, text) => ({ file, apply: (t) => `${t}\n${text}\n` });
export const SWEEP = {
  internalDocs: [j('victorian-', 'animals'), j('Base', 'Bot3'), j('Smart', 'Bot3')],
  oldTitles: [
    j('Curios', 'ity Shop'), '\\bquills?\\b', j('counter', ' card\\b'), '40-card', '40 card', j('1s ', 'to 10s'), 'in the box', 'deck-48',
  ],
  retiredWords: [
    { word: j("Panda['’]?s Coun", 'ter'), caseSensitive: true }, // the old title in capitals; the lower-case "the panda's counter" is the counter on the table
    { word: j('\\bDE', 'CK\\b'), caseSensitive: true }, // the retired rules switch for the deck size
    { word: '\\bdeck-40\\b' },
  ],
  // Names of people in earlier examples (whole words, case-sensitive). The four seat names Charles, Loretta, Jean and Alan are the allowed ones.
  personalNames: [
    'Ada', 'Ben', 'Cora', 'Dev', 'Ann', 'Anna', 'Bo', 'Cy', 'Mia', 'Sam', 'Kim', 'Alex', 'Bob', 'Zoe', 'Amy', 'Tom', 'Joe', 'Jim', 'Sue', 'Tim',
    'Ted', 'Dan', 'Eva', 'Ivy', 'Rob', 'Roy', 'Sid', 'Una', 'Alice', 'Carol', 'Dave', 'Erin', 'Frank', 'Grace', 'Henry', 'Isla', 'Jack', 'Kate', 'Lucy', 'Nina',
    'Olga', 'Pete', 'Rosa', 'Sara', 'Tess', 'Juan', 'Hernández', 'Hernandez',
  ],
  /** Extra planted leaks for sweep-plant.mjs, same shape as the kit's; `control: true` must PASS. */
  plants: [
    ...[j('victorian-', 'animals'), j('Base', 'Bot3'), j('Smart', 'Bot3')].map((w) => ({ name: `internal name "${w}"`, rule: 'internal-doc', ...append('src/ui/text.js', `// ${w} says so`) })),
    { name: "old title \"Panda's Counter\"", rule: 'retired-word', ...append('README.md', j("Panda's Coun", 'ter is a game.')) },
    { name: 'control: the counter on the table is not the old title', control: true, ...append('README.md', "The panda's counter holds four cards.") },
    { name: 'old title "Curiosity Shop"', rule: 'old-title', ...append('README.md', j('The Curios', 'ity Shop')) },
    { name: 'retired word "quill"', rule: 'old-title', ...append('src/ui/text.js', j('// the qui', 'll suit')) },
    { name: 'retired word "counter card"', rule: 'old-title', ...append('src/ui/text.js', j('// a coun', 'ter card')) },
    { name: 'retired "40-card"', rule: 'old-title', ...append('README.md', j('the 40', '-card game')) },
    { name: 'retired "1s to 10s"', rule: 'old-title', ...append('README.md', j('plays with the 1s ', 'to 10s')) },
    { name: 'retired "in the box"', rule: 'old-title', ...append('README.md', j('stays in the ', 'box')) },
    { name: 'retired "deck-48" code', rule: 'old-title', ...append('src/ui/text.js', j('// rules code dec', 'k-48')) },
    { name: 'retired "deck-40" code', rule: 'retired-word', ...append('src/ui/text.js', j('// rules code dec', 'k-40')) },
    { name: 'DECK as a rules switch', rule: 'retired-word', ...append('src/ui/text.js', j('// the DE', 'CK switch')) },
    { name: 'control: the lower-case word deck is ordinary English', control: true, ...append('README.md', 'Shuffle the deck and deal.') },
    ...[j('Ad', 'a'), j('B', 'en'), j('Co', 'ra'), j('D', 'ev')].map((w) => ({ name: `old example name "${w}"`, rule: 'personal-name', ...append('README.md', `${w} leads.`) })),
    { name: 'another personal name', rule: 'personal-name', ...append('README.md', j('Thanks to Ju', 'an for the idea.')) },
    { name: 'control: the four example players stay allowed', control: true, ...append('README.md', 'Charles leads, Loretta follows, then Jean and Alan.') },
    { name: 'the rule book copied under another name', rule: 'size', make: () => ({ file: 'rules/copy-of-rules.pdf', data: fs.readFileSync(new URL(`../${RULEBOOK_URL}`, import.meta.url)) }) },
    { name: 'a leak inside a fixture file', rule: 'email', file: 'tests/fixtures/worked-example-v3.json', apply: (t) => t.replace('{', j('{"note":"a.person', '@gmail', '.com",')) },
    { name: 'a leak inside the QA script', rule: 'local-path', ...append('tests/qa/qa-game.mjs', j('// C:', '\\Users\\someone\\x')) },
  ],
};
