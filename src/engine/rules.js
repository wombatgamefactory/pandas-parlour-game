// rules.js - suits and constants, plus the small functions every kit game has for its rules: resolveVariants(), rulesCode()
// and deriveParams().
//
// Panda's Parlour: a trick-taker for 2 to 4 players with one automatic house player, the panda, who is never a seat. His whole
// hand is face up in a row and he plays it left to right, one card a trick, second in every trick.
//
// A game stores the numbers it is played with at `state.params`, fixed at createGame. Logic reads `state.params`, or the points on
// the cards from CONSTANTS.POINTS (row.js).

/** The suits in ENGINE order: also the sort order of a hand, and the order a ported bot breaks ties in (suit*16 + rank). */
export const SUITS = ['umbrella', 'watch', 'pen', 'teapot'];

/** Every card kind in engine sort order. */
export const SUIT_ORDER = [...SUITS];

/** The order the UI lays suits out in (the printed sheet's order). Display only. */
export const DISPLAY_SUIT_ORDER = ['teapot', 'umbrella', 'watch', 'pen'];

/** Plural suit names. */
export const SUIT_NAMES = { umbrella: 'Umbrellas', watch: 'Watches', pen: 'Pens', teapot: 'Teapots' };

/** Singular suit names, for a card: "Pen 7". */
export const SUIT_SINGULAR = { umbrella: 'Umbrella', watch: 'Watch', pen: 'Pen', teapot: 'Teapot' };

/** The animal on each suit. */
export const SUIT_ANIMALS = { umbrella: 'fox', watch: 'tabby', pen: 'poodle', teapot: 'rabbit' };

/** A shape per suit, for colour-blind play and the text-chip card faces. */
export const SUIT_ICONS = { umbrella: 'diamond', watch: 'circle', pen: 'triangle', teapot: 'square' };

export const CONSTANTS = {
  RANK_MIN: 1,
  /** Cards in each suit: four suits of 1 to 15 = 60 cards. */
  RANKS: 15,
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 4,
  /** Cards dealt to each player, and to the panda, by player count. */
  HAND_SIZE: { 2: 12, 3: 12, 4: 12 },
  /** Rounds per game by player count. */
  ROUNDS_PER_GAME: { 2: 4, 3: 3, 4: 4 },
  /** The points on a card by its number; every other card is worth 1. A card below zero counts for whoever wins it, all others only in the winner's own suit. */
  POINTS: { 2: -5, 8: 3, 14: 5 },
  /** A player with no tricks scores the panda's total this many times over. */
  NO_TRICKS_TIMES: 2,
};

/** Playtest switches: none. The kit draws its panel, the CSV columns and the rules code from this table. */
export const VARIANTS = [];
export const DEFAULT_RULES = {};

/** Merges overrides onto the defaults; an unknown rule is refused. */
export function resolveVariants(overrides = {}) {
  for (const key of Object.keys(overrides || {})) throw new Error(`Unknown rule "${key}". This game has no switches`);
  return {};
}

/** The short rules code for stats and analytics: always 'std', as there are no switches. */
export const rulesCode = () => 'std';

/**
 * The numbers of a game of n players, read from CONSTANTS now.
 * @returns {{ n:number, deckRanks:number, deckSize:number, handSize:number, counterSize:number, stockSize:number, roundsPerGame:number }}
 *   counterSize: the panda's row, one card for every trick; stockSize: the cards set aside unseen.
 */
export function deriveParams(rules, n) {
  if (!Number.isInteger(n) || n < CONSTANTS.MIN_PLAYERS || n > CONSTANTS.MAX_PLAYERS) {
    throw new Error(`This game needs ${CONSTANTS.MIN_PLAYERS} to ${CONSTANTS.MAX_PLAYERS} players, got ${n}`);
  }
  const deckRanks = CONSTANTS.RANKS;
  const deckSize = SUITS.length * deckRanks;
  const handSize = CONSTANTS.HAND_SIZE[n];
  const stockSize = deckSize - (n + 1) * handSize;
  if (stockSize < 0) throw new Error(`${n + 1} hands of ${handSize} do not fit ${deckSize} cards`);
  return { n, deckRanks, deckSize, handSize, counterSize: handSize, stockSize, roundsPerGame: CONSTANTS.ROUNDS_PER_GAME[n] };
}
