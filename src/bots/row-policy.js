// row-policy.js - Medium's decision, as a pure function of plain data.
//
// ctx is { seat, hand, counter (the panda's row), trump, trick, row: { suit, kept } (the panda's), suits (every seat's) }.
// Deterministic and honest: it reads its own hand, the panda's row and the cards on the table. Hard's rollouts call it for every seat.
//
//   What a trick is worth to somebody = the points on its cards that count for them (their suit, and every card below zero). With no suit yet, the winning card sets it.
//   LEAD    Work out what the lead would win with the panda's next card in it. Lead high at a trick worth having, low at one
//           that is not.
//   FOLLOW  Win a trick worth having: last to play, with the cheapest card that does it, otherwise with the best. Else lose it,
//           throwing the card that is worth least to whoever is winning.
//   NONE    With no trick won and a weak hand, try to win nothing (double the panda's score): stay under, get rid of the
//           highest cards that lose, and give the panda his best cards when he is winning.

import { cardSuit, cardValue, cardKey, cardInt, cardPoints, countsFor, sumPoints } from '../engine/index.js';

/** A hand weaker than this on average (its numbers, a trump counting 6 more) tries to win nothing. */
export const NONE_BELOW = 7.5;

const least = (list, key) => {
  let best = null; let bestKey = null;
  for (const c of list) {
    const k = key(c);
    if (best === null || k < bestKey || (k === bestKey && cardInt(c) < cardInt(best))) { best = c; bestKey = k; }
  }
  return best;
};

export function rowChoose(ctx) {
  const { hand, trump, seat, suits, row } = ctx;
  const t = ctx.trick;
  const mine = suits[seat];
  const isTrump = (c) => cardSuit(c) === trump;
  const strength = hand.reduce((a, c) => a + cardValue(c) + (isTrump(c) ? 6 : 0), 0) / hand.length;
  const none = mine === null && strength < NONE_BELOW && sumPoints(row.kept) >= 0;
  /** The points `cards` bring whoever wins them with `won`, whose suit is `suit` (null: not set yet). */
  const worth = (cards, suit, won) => { const s = suit || cardSuit(won); return sumPoints(cards.filter((c) => countsFor(s, c))); };

  if (!t || t.plays.length === 0) {
    const his = ctx.counter[0];
    if (none) return least(hand, (c) => cardValue(c) + (isTrump(c) ? 20 : 0));
    return least(hand, (c) => {
      const led = cardSuit(c);
      const good = worth(his ? [c, his] : [c], mine, c) > 0;
      const beatsHim = !his || cardKey(c, led, trump) > cardKey(his, led, trump);
      return (good ? -cardValue(c) : cardValue(c)) - (beatsHim === good ? 3 : 0);
    });
  }

  const led = t.ledSuit;
  const follow = hand.filter((c) => cardSuit(c) === led);
  const legal = follow.length ? follow : hand;
  if (legal.length === 1) return legal[0];
  const down = [...t.plays.map((p) => p.card), t.panda];
  const top = down.reduce((a, c) => (cardKey(c, led, trump) > cardKey(a, led, trump) ? c : a));
  const holder = top === t.panda ? -1 : t.plays.find((p) => p.card === top).seat;
  const wins = legal.filter((c) => cardKey(c, led, trump) > cardKey(top, led, trump));
  const loses = legal.filter((c) => !wins.includes(c));
  const last = t.plays.length === t.seats.length - 1;
  const theirSuit = holder === -1 ? row.suit : suits[holder];
  const toThem = (c) => (countsFor(theirSuit || cardSuit(top), c) ? cardPoints(c) : 0);

  if (none) {
    if (!loses.length) return least(legal, cardValue);
    if (holder === -1) return least(loses, (c) => -20 * toThem(c) - cardValue(c));
    return least(loses, (c) => -cardValue(c) - (isTrump(c) ? 20 : 0));
  }
  if (wins.length) {
    const c = least(wins, (x) => -100 * worth([...down, x], mine, x) + (last ? cardKey(x, led, trump) : -cardKey(x, led, trump)));
    if (!loses.length || worth([...down, c], mine, c) > 0) return c;
  }
  // The panda's points go to a rival who has won nothing, so what he gets matters as much as what a player gets.
  const spare = (c) => (mine !== null && countsFor(mine, c) ? cardPoints(c) : 0); // a good card of my own suit is worth holding on to
  return least(loses, (c) => 20 * (toThem(c) + 0.5 * spare(c)) + cardValue(c) + (isTrump(c) ? 10 : 0));
}
