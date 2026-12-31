// row.js - the panda's suit, what a card scores and for whom, and what a player with no tricks scores.
//
// The panda is dealt as many cards as each player, all face up in a row. His suit is the one he has most of in his row at the deal
// (rowSuit), and his suit is trumps for the round. The suit of the card you first win with is your suit. The winner takes the whole
// trick. Everyone, the panda included, keeps the cards of their suit from the tricks they win, and every card worth less than
// nothing whatever its suit; the rest go to the back room. The points on the cards you keep are your score. A player who won no
// trick scores double the panda's total; if several won none, they split that evenly, ignoring fractions.
//
// `state.row` is { suit, kept: [cards] }: the panda's suit and the cards he keeps. `state.counter` is his row, left to right. The
// players' kept cards are firstWins (the card they first won with) and piles.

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

/** The points on a card. */
export const cardPoints = (card) => CONSTANTS.POINTS[cardValue(card)] || 1;

/** Whether `card` counts for a winner whose suit is `suit`, and so is kept: a card of that suit, or any card worth less than nothing. */
export const countsFor = (suit, card) => cardSuit(card) === suit || cardPoints(card) < 0;

/** The points on a list of cards. */
export const sumPoints = (cards) => cards.reduce((a, c) => a + cardPoints(c), 0);

/** What each of `sharers` players with no tricks scores when the panda's total is `panda`: double it, split evenly, fractions dropped. */
export const noTrickPoints = (panda, sharers) => (sharers ? Math.trunc((CONSTANTS.NO_TRICKS_TIMES * panda) / sharers) + 0 : 0);

/**
 * Every score as the round stands. `kept` is each player's kept cards by seat, `suits` their suits (null = no trick won yet).
 * @returns {{ panda:number, sharers:number, seats:number[] }}
 */
export function rowScores(suits, kept, pandaKept) {
  const panda = sumPoints(pandaKept);
  const sharers = suits.filter((s) => s === null).length;
  return { panda, sharers, seats: suits.map((s, i) => (s === null ? noTrickPoints(panda, sharers) : sumPoints(kept[i]))) };
}
