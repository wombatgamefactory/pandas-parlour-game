// rules.js - suits, constants and the VARIANTS table. Data only, plus resolveVariants(), rulesCode()
// and deriveParams().
//
// Panda's Parlour: a trick-taker for 2 to 4 players with one automatic house player, the panda, who
// is never a seat (R4.1). Rule numbers (R1.1 ...) and switch numbers (RV1 ...) are cited in comments
// and test names.
//
// A game stores its resolved switch values at `state.rules` (plain JSON, string values) and the numbers
// they imply at `state.params` (deck, hand size, stock size, rounds, curio value ...), both fixed at
// createGame. Logic reads `state.rules` / `state.params`, never these tables.
//
// CONSTANTS and DEFAULT_RULES are exported OBJECTS (not bare numbers) so a simulator probe can change a
// value at runtime (`--const.X=Y`) and every NEW game picks it up.

/**
 * The suits in ENGINE order (R1.4): umbrella 0, watch 1, pen 2, teapot 3. This is also the sort order
 * of a hand, and the order a ported bot breaks ties in (card integer suit*16 + rank).
 */
export const SUITS = ['umbrella', 'watch', 'pen', 'teapot'];

/** Every card kind in engine sort order. */
export const SUIT_ORDER = [...SUITS];

/** The order the UI lays suits out in (the printed sheet's order, R1.4). Display only. */
export const DISPLAY_SUIT_ORDER = ['teapot', 'umbrella', 'watch', 'pen'];

/** Plural suit names, as the rule book says them (R1.3). */
export const SUIT_NAMES = { umbrella: 'Umbrellas', watch: 'Watches', pen: 'Pens', teapot: 'Teapots' };

/** Singular suit names, for a card: "Pen 7". */
export const SUIT_SINGULAR = { umbrella: 'Umbrella', watch: 'Watch', pen: 'Pen', teapot: 'Teapot' };

/** The animal on each suit (R1.3). */
export const SUIT_ANIMALS = { umbrella: 'fox', watch: 'tabby', pen: 'poodle', teapot: 'rabbit' };

/** A shape per suit, for colour-blind play and the text-chip card faces. */
export const SUIT_ICONS = { umbrella: 'diamond', watch: 'circle', pen: 'triangle', teapot: 'square' };

/** Tunable numbers (R1.5). Mutable on purpose: see header. */
export const CONSTANTS = {
  RANK_MIN: 1,
  /** The highest rank (R1.1): the deck is four suits x 1-12 = 48 cards, always. */
  RANK_MAX: 12,
  /** Ranks per suit in play (R1.1): every printed card is used. */
  DECK_RANKS: 12,
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 4,
  /** Cards turned face up after the deal: the counter (R3.1). */
  COUNTER_SIZE: 4,
  /** Cards dealt to each seat by player count (R1.5, R3.1): change them HERE and nowhere else. */
  HAND_SIZE: { 2: 14, 3: 12, 4: 10 },
  /** Rounds per game by player count (R2.2). */
  ROUNDS_PER_GAME: { 2: 4, 3: 3, 4: 4 },
  /** Points per kept card of your suit (R7.1). */
  SUIT_CARD_VALUE: 1,
  /**
   * The panda's cards in a row (PANDA_ROW, RV3; row.js): ranks per suit, cards for each player and for the panda, the card worth
   * +BIG and the one worth -BIG in each suit, and how many times the panda's total goes to a player with no tricks.
   */
  ROW: { RANKS: 15, HAND_SIZE: { 2: 12, 3: 12, 4: 12 }, PLUS: 14, MINUS: 2, BIG: 5, TIMES: 2 },
};

/**
 * @typedef {object} VariantDef
 * @property {string} id            V1 ... Vn
 * @property {string} name          constant name, used as the key in a rules object
 * @property {string} code          short code for rules_code
 * @property {string[]} values      every allowed value (strings), the default first
 * @property {string[]} implemented values this engine plays; others throw
 * @property {string} default       the standard-rules value
 * @property {string} rule          rule numbers it touches
 * @property {string} label         short label for a settings panel
 * @property {object} valueLabels   value -> short label for a settings panel
 * @property {string} description   one-sentence rule text
 * @property {string} python        how the reference simulator expresses it
 */

/**
 * The Playtest rules. The first (V3) chooses between two games: the panda's cards in a row (row.js), which is the standard game
 * since 31/12/2026, and the earlier one, where he plays from his counter. FIVES (V4) shapes only the row, the other two only the earlier game. The panel on the setup page, the stats filter, the CSV columns and rules_code are all generated from this table.
 * @type {VariantDef[]}
 */
export const VARIANTS = [
  {
    id: 'V3', name: 'PANDA_ROW', code: 'row', values: ['on', 'off'], implemented: ['on', 'off'],
    default: 'on', rule: 'RV3', label: 'His cards in a row',
    valueLabels: { on: 'Yes: his whole hand is face up, played left to right', off: 'No: the earlier version, where he plays from his counter' },
    description: 'The panda plays his face-up row from left to right, one card a trick. Off: the earlier version, with 48 cards and four of his face up at a time. The last two switches work only in that one.',
    python: 'a separate script; tests/row.mjs replays hands it played',
  },
  {
    id: 'V4', name: 'FIVES', code: 'fives', values: ['suit', 'all'], implemented: ['suit', 'all'],
    default: 'suit', rule: 'RV4', label: 'The +5s and −5s count',
    valueLabels: { suit: 'Only in your own suit', all: 'For whoever wins them, whatever their suit' },
    description: 'With his cards in a row: a card worth +5 or −5 scores only if it is of your suit, like any other card. The other value: whoever wins it keeps it and scores it, the panda too.',
    python: 'lo / lo! in the same script',
  },
  {
    id: 'V1', name: 'PANDA_TRUMPS', code: 'pt', values: ['on', 'off'], implemented: ['on', 'off'],
    default: 'on', rule: 'R4.4, RV1', label: 'Earlier version: the panda trumps',
    valueLabels: { on: 'Yes: with none of the led suit he plays his highest trump', off: 'No: with none of the led suit he always sits out' },
    description: 'With none of the led suit, the panda plays his highest trump. Off: he sits out instead (players may still trump).',
    python: 'ptrump=True / ptrump=False (V3N)',
  },
  {
    id: 'V2', name: 'CURIO', code: 'cur', values: ['2', '3'], implemented: ['2', '3'],
    default: '2', rule: 'R7.1, RV2', label: 'Earlier version: a curio is worth',
    valueLabels: { 2: '2 points', 3: '3 points' },
    description: 'Each curio (a card you take from the panda by beating him) scores this many points.',
    python: 'curio3=2 / curio3=3',
  },
];

/** Standard-rules values by name. Mutable on purpose (runtime probes); see header. */
export const DEFAULT_RULES = Object.fromEntries(VARIANTS.map((v) => [v.name, v.default]));

/**
 * PANDA_TRUMPS and CURIO are switches of the earlier game only, so setting either away from its default means that game:
 * { PANDA_ROW: 'on', CURIO: '3' } is the earlier game with curios worth 3. Returns the rules with PANDA_ROW put right.
 */
export function settleVersion(rules) {
  const switched = VARIANTS.some((v) => (v.name === 'PANDA_TRUMPS' || v.name === 'CURIO') && rules[v.name] !== undefined && String(rules[v.name]) !== v.default);
  return switched && rules.PANDA_ROW !== 'off' ? { ...rules, PANDA_ROW: 'off' } : rules;
}

/**
 * Merges overrides onto DEFAULT_RULES and validates the result.
 * Numbers are accepted (a switch value 3 -> '3'). Throws on an unknown name, a value that is not
 * allowed, or a value that is not implemented.
 * @param {object} [overrides]  e.g. { CURIO: '3' }
 * @param {VariantDef[]} [table] for tests only
 * @returns {object} plain JSON rules object, every name present
 */
export function resolveVariants(overrides = {}, table = VARIANTS) {
  const byName = new Map(table.map((v) => [v.name, v]));
  for (const key of Object.keys(overrides || {})) {
    if (!byName.has(key)) {
      throw new Error(`Unknown rule "${key}". Known rules: ${table.map((v) => v.name).join(', ')}`);
    }
  }
  const defaults = table === VARIANTS ? DEFAULT_RULES : Object.fromEntries(table.map((v) => [v.name, v.default]));
  const rules = {};
  for (const def of table) {
    let value = overrides && Object.prototype.hasOwnProperty.call(overrides, def.name) ? overrides[def.name] : defaults[def.name];
    if (typeof value === 'number') value = String(value);
    if (!def.values.includes(value)) {
      throw new Error(`${def.name} must be one of ${def.values.join(', ')}, got ${JSON.stringify(value)}`);
    }
    if (!def.implemented.includes(value)) {
      throw new Error(`${def.name} = ${JSON.stringify(value)} is not implemented in the web engine`);
    }
    rules[def.name] = value;
  }
  return table === VARIANTS ? settleVersion(rules) : rules;
}

/**
 * The short rules code for stats and analytics: 'std' when every switch is at its
 * default; otherwise the non-default values as `code-value` joined with '+', in table order, e.g.
 * 'row-off+pt-off+cur-3'. With the panda's cards in a row only FIVES matters, so the code is 'std' or 'fives-all'; the
 * earlier game is 'row-off', with its own switches after it.
 * @param {object} rules  a resolved rules object
 * @param {number} [n]    player count (unused: kept for the shared signature)
 */
// eslint-disable-next-line no-unused-vars
export function rulesCode(rules, n) {
  rules = settleVersion(rules);
  if (rules.PANDA_ROW === 'on') return rules.FIVES === 'all' ? 'fives-all' : 'std';
  const parts = [];
  for (const def of VARIANTS) {
    if (def.name === 'FIVES') continue; // it does nothing in the earlier game
    if (rules[def.name] !== def.default) parts.push(`${def.code}-${rules[def.name]}`);
  }
  return parts.length ? parts.join('+') : 'std';
}

/**
 * The numbers a rules object implies at player count n, read from CONSTANTS now (stored at
 * state.params by createGame).
 * @returns {{ n:number, deckRanks:number, deckSize:number, handSize:number, counterSize:number,
 *   stockSize:number, roundsPerGame:number, curioValue:number, suitCardValue:number, pandaTrumps:boolean,
 *   row:boolean, fivesForAll:boolean }}
 */
export function deriveParams(rules, n) {
  if (!Number.isInteger(n) || n < CONSTANTS.MIN_PLAYERS || n > CONSTANTS.MAX_PLAYERS) {
    throw new Error(`This game needs ${CONSTANTS.MIN_PLAYERS} to ${CONSTANTS.MAX_PLAYERS} players, got ${n}`);
  }
  const row = rules.PANDA_ROW === 'on'; // RV3
  const deckRanks = row ? CONSTANTS.ROW.RANKS : CONSTANTS.DECK_RANKS; // R1.1: 12
  if (!row && deckRanks > CONSTANTS.RANK_MAX) throw new Error(`Ranks 1-${deckRanks} need cards above ${CONSTANTS.RANK_MAX}`);
  const deckSize = SUITS.length * deckRanks; // 48, or 60 with the row
  const handSize = (row ? CONSTANTS.ROW.HAND_SIZE : CONSTANTS.HAND_SIZE)[n];
  if (!Number.isInteger(handSize) || handSize < 1) throw new Error(`No hand size for ${n} players`);
  const counterSize = row ? handSize : CONSTANTS.COUNTER_SIZE; // the row: one card for every trick
  const stockSize = deckSize - n * handSize - counterSize; // R1.6: nothing is left out (with the row, these cards are set aside unseen)
  if (stockSize < 0) throw new Error(`${n} hands of ${handSize} and ${counterSize} counter cards do not fit ${deckSize} cards`);
  const roundsPerGame = CONSTANTS.ROUNDS_PER_GAME[n];
  if (!Number.isInteger(roundsPerGame) || roundsPerGame < 1) throw new Error(`No round count for ${n} players`);
  return {
    n,
    deckRanks,
    deckSize,
    handSize,
    counterSize,
    stockSize,
    roundsPerGame,
    curioValue: Number(rules.CURIO), // RV2
    suitCardValue: CONSTANTS.SUIT_CARD_VALUE,
    pandaTrumps: rules.PANDA_TRUMPS === 'on', // RV1
    row,
    fivesForAll: row && rules.FIVES === 'all', // RV4
  };
}
