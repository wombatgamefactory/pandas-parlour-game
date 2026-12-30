// walk-policy.js - Medium's decision in the walking-panda game (PANDA_WALKS), as a pure function of plain data.
//
// ctx is base-policy.js's, plus `walk` ({ jobs, pos }). Deterministic and honest: it reads its own hand, the panda's card
// and the cards on the table. Hard's rollouts call it for every seat.
//
//   LEAD    Lead the card most likely to take the panda's card under his job: high for Best (not under a card of his
//           that beats it), low for Lowest, middling for Second best.
//   FOLLOW  If a card would take it as things stand, play one: the cheapest when last to play or when his card is worth
//           only 1 point, else the one hardest to beat. Otherwise throw a card of little use later: middling ranks first,
//           since the lowest cards win at Lowest and carry the bells and the highest win at Best; trumps last.

import { cardSuit, cardValue, cardKey, cardInt, cardWorth, trickWinner } from '../engine/index.js';

const least = (list, key) => {
  let best = null; let bestKey = null;
  for (const c of list) {
    const k = key(c);
    if (best === null || k < bestKey || (k === bestKey && cardInt(c) < cardInt(best))) { best = c; bestKey = k; }
  }
  return best;
};

export function walkChoose(ctx) {
  const { hand, trump, walk, seat } = ctx;
  const t = ctx.trick;
  const job = walk.jobs[walk.pos];
  if (!t || t.plays.length === 0) {
    const his = ctx.counter[walk.pos];
    const isTrump = (c) => cardSuit(c) === trump;
    if (job === 'lowest') return least(hand, (c) => cardValue(c) * 2 + (isTrump(c) ? 1 : 0));
    if (job === 'second') return least(hand, (c) => Math.abs(cardValue(c) - 7) * 2 + (isTrump(c) ? 8 : 0));
    return least(hand, (c) => {
      const led = cardSuit(c);
      const beaten = his && cardKey(his, led, trump) > cardKey(c, led, trump);
      return -(cardValue(c) + (isTrump(c) ? 2 : 0)) + (beaten ? 40 : 0);
    });
  }
  const led = t.ledSuit;
  const follow = hand.filter((c) => cardSuit(c) === led);
  const legal = follow.length ? follow : hand;
  if (legal.length === 1) return legal[0];
  const takes = (c) => trickWinner([...t.plays, { seat, card: c }], t.panda, led, trump, job).winner === seat;
  const good = legal.filter(takes);
  if (good.length) {
    const last = t.plays.length === t.seats.length - 1;
    const cheap = last || cardWorth(ctx.params, ctx.suit === undefined ? null : ctx.suit, t.panda) === ctx.params.otherValue;
    if (job === 'lowest') return least(good, (c) => (last ? -cardValue(c) : cardValue(c)));
    if (job === 'second') return least(good, (c) => cardKey(c, led, trump));
    return least(good, (c) => (cheap ? cardKey(c, led, trump) : -cardKey(c, led, trump)));
  }
  return least(legal, (c) => Math.abs(cardValue(c) - 6) + (cardSuit(c) === trump ? 20 : 0));
}
