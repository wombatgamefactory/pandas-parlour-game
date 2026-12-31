// row.js - the panda's cards in a row (the PANDA_ROW switch): what a card scores, and what a player with no tricks scores.
//
// A game of its own, with 15 ranks in each suit. The panda is dealt as many cards as each player, all face up in a row,
// and plays them left to right, one a trick, second in every trick, whatever is led. The winner takes the whole trick.
// His suit is the one he has most of in his row at the deal (rowSuit), and his suit is trumps for the round. The suit of the card you first win
// with is your suit. Everyone, the panda included, keeps the cards of their suit from the tricks they win, face up; the rest go to
// the back room. Each kept card scores the number of points on it: +5 on
// the 14s, -5 on the 2s, 1 on the rest. A player who won no trick scores double the panda's total; if several won none,
// they split that evenly, ignoring fractions.
//
// `state.row` is null in the earlier game, else { suit, kept: [cards] }: the panda's suit and the cards he keeps. The
// players' kept cards are firstWins and piles, as in the earlier game, but face up. `state.counter` is his row.

import { CONSTANTS } from './rules.js';
import { cardSuit, cardValue } from './cards.js';

/**
 * The panda's suit for the round, which is trumps: the suit he has most of in his row; of suits with as many, the one with the
 * highest card; of those, the one whose highest card is furthest left.
 * @returns {{ suit:string, card:string, count:number, level:{suit:string, card:string}[] }}  card: his highest of the suit;
 *   level: the other suits he has as many of, each with its highest card
 */
export function rowSuit(row) {
  const bySuit = new Map();
  row.forEach((c, i) => {
    const s = cardSuit(c);
    const x = bySuit.get(s) || { suit: s, count: 0, card: c, at: i };
    x.count++;
    if (cardValue(c) > cardValue(x.card)) { x.card = c; x.at = i; }
    bySuit.set(s, x);
  });
  const [best, ...rest] = [...bySuit.values()].sort((a, b) => b.count - a.count || cardValue(b.card) - cardValue(a.card) || a.at - b.at);
  return { suit: best.suit, card: best.card, count: best.count, level: rest.filter((x) => x.count === best.count).map((x) => ({ suit: x.suit, card: x.card })) };
}

/** The points printed on a card. */
export function cardPoints(card) {
  const { PLUS, MINUS, BIG } = CONSTANTS.ROW;
  const v = cardValue(card);
  return v === PLUS ? BIG : v === MINUS ? -BIG : 1;
}

/**
 * Whether `card` counts for a winner whose suit is `suit` (and so is kept): a card of that suit, or, with fivesForAll (RV4), any
 * card worth +5 or -5.
 */
export const countsFor = (params, suit, card) => cardSuit(card) === suit || (!!params.fivesForAll && cardPoints(card) !== 1);

/** The points on a list of cards. */
export const sumPoints = (cards) => cards.reduce((a, c) => a + cardPoints(c), 0);

/** What each of `sharers` players with no tricks scores when the panda's total is `panda`: double it, split evenly, fractions dropped. */
export const noTrickPoints = (panda, sharers) => (sharers ? Math.trunc((CONSTANTS.ROW.TIMES * panda) / sharers) + 0 : 0);

/**
 * Every score as the round stands. `kept` is each player's kept cards by seat, `suits` their suits (null = no trick won yet).
 * @returns {{ panda:number, sharers:number, seats:number[] }}
 */
export function rowScores(suits, kept, pandaKept) {
  const panda = sumPoints(pandaKept);
  const sharers = suits.filter((s) => s === null).length;
  return { panda, sharers, seats: suits.map((s, i) => (s === null ? noTrickPoints(panda, sharers) : sumPoints(kept[i]))) };
}
