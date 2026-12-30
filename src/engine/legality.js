// legality.js - legal actions, block reasons, the panda's reply and the trick-winner rule.
//
// ONE implementation of "which cards may this seat play": playableCards() (R5.1, R5.3). It reads only
// the actor's own hand and the led suit, so getValidActions (full state) and legalActionsFromView (a
// bot's view, view.js) both call it and cannot disagree. applyAction refuses through
// getActionBlockReason, which asks the same function.
//
// ONE implementation of the panda's rule: pandaReply() (R4.4, R4.5, RV1). The engine, the bots and the
// UI's preview all call it, so nobody re-derives his rule.
//
// ONE implementation of "which suit is trumps": trumpFromCounter() (R3.1 step 5), called once a round at
// the deal.
//
// Actions (the acting seat is always state.toAct; actions carry no seat):
//   { type: 'play', card }    a card to the trick (the only decision in the game, R5.9)

import { SUIT_NAMES } from './rules.js';
import { cardSuit, cardValue, cardName, listCardNames } from './cards.js';

/**
 * Every card of `hand` that may be played now (R5.1 any card leads; R5.3 must follow if able).
 * @param {string[]} hand
 * @param {string|null} ledSuit   the led suit, or null in a lead position
 */
export function playableCards(hand, ledSuit) {
  if (ledSuit === null || ledSuit === undefined) return [...hand];
  const follow = hand.filter((c) => cardSuit(c) === ledSuit);
  return follow.length ? follow : [...hand];
}

/** playableCards; every card is distinct, so nothing is merged. */
export function legalCards(hand, ledSuit) {
  return playableCards(hand, ledSuit);
}

/**
 * The card on the counter that names trumps at the deal (R3.1 step 5): the highest card on the counter; of two or
 * more cards of that number, the one turned first (earliest in the array: furthest left on a table).
 * @param {string[]} counter  the counter in the order the cards were turned
 * @returns {{ card:string, suit:string, tied:string[] }|null}  tied: the OTHER cards on the counter of the same
 *   number, in the order turned. Null for an empty counter.
 */
export function trumpFromCounter(counter) {
  let best = null;
  for (const c of counter) if (best === null || cardValue(c) > cardValue(best)) best = c;
  if (best === null) return null;
  return { card: best, suit: cardSuit(best), tied: counter.filter((c) => c !== best && cardValue(c) === cardValue(best)) };
}

/**
 * The panda's reply to a lead of `ledSuit` (R4.4): his highest card of that suit on the counter; otherwise,
 * if he may trump (PANDA_TRUMPS on), his highest trump; otherwise null (he sits out). An empty counter
 * always gives null (R4.5).
 * @param {string[]} counter
 * @param {string} ledSuit
 * @param {string|null} trump       the trump suit of the round
 * @param {boolean} pandaTrumps     params.pandaTrumps (RV1)
 * @returns {string|null}
 */
export function pandaReply(counter, ledSuit, trump, pandaTrumps = true) {
  let best = null;
  for (const c of counter) if (cardSuit(c) === ledSuit && (best === null || cardValue(c) > cardValue(best))) best = c;
  if (best !== null) return best;
  if (trump !== null && trump !== undefined && pandaTrumps) {
    for (const c of counter) if (cardSuit(c) === trump && (best === null || cardValue(c) > cardValue(best))) best = c;
  }
  return best;
}

/**
 * The panda's reply to a lead of `ledSuit`, read from a state OR a view (counter, trump, params).
 * Between tricks this is what he would play to a lead of that suit; during a trick it is what he would
 * play against the counter as it is NOW (after he has played, use trick.panda instead).
 */
export function pandaReplyFor(stateOrView, ledSuit) {
  if (stateOrView.walk) return stateOrView.counter[stateOrView.walk.pos]; // the walking panda plays the card he stands at
  return pandaReply(stateOrView.counter, ledSuit, stateOrView.trump, stateOrView.params.pandaTrumps);
}

/**
 * The strength of a card in a trick (R5.5): a trump 32 + rank, the led suit 16 + rank, any other -1.
 * The highest key wins; all cards are different, so there are no ties.
 */
export function cardKey(card, ledSuit, trump) {
  const s = cardSuit(card);
  if (trump !== null && trump !== undefined && s === trump) return 32 + cardValue(card);
  if (s === ledSuit) return 16 + cardValue(card);
  return -1;
}

/** True when the panda's reply to a lead of `card` would beat it (public before the lead). */
export function feedsPanda(stateOrView, card) {
  const reply = pandaReplyFor(stateOrView, cardSuit(card));
  if (reply === null) return false;
  return cardKey(reply, cardSuit(card), stateOrView.trump) > cardKey(card, cardSuit(card), stateOrView.trump);
}

/**
 * The winner of a (possibly partial) trick (R5.5, R4.8). The trump is the round's trump suit.
 * @param {{seat:number, card:string}[]} plays  the players' cards in play order
 * @param {string|null} panda    the panda's card in this trick, or null
 * @param {string|null} ledSuit
 * @param {string|null} trump
 * @param {string|null} [job]    the walking panda's job (walk.js): who gets his card. Null or 'best' is the normal rule.
 *   With 'lowest' and 'second' the "winner" is whoever gets the panda's card, not the highest card.
 * @returns {{ winner:number, card:string, byPanda:boolean, byTrump:boolean,
 *   bestSeat:number|null, bestCard:string|null } | null}
 *   winner: a seat, or -1 for the panda. byTrump: the winning card is not of the led suit (only a trump
 *   can win so). bestSeat / bestCard: the best of the players' cards alone (R4.8: who leads after a
 *   panda win). Null when no card is down yet.
 */
export function trickWinner(plays, panda, ledSuit, trump, job = null) {
  let bestSeat = null; let bestCard = null; let bestKey = -1;
  for (const p of plays) {
    const k = cardKey(p.card, ledSuit, trump);
    if (k > bestKey) { bestKey = k; bestSeat = p.seat; bestCard = p.card; }
  }
  let winner = bestSeat; let card = bestCard;
  if (panda !== null && panda !== undefined && cardKey(panda, ledSuit, trump) > bestKey) { winner = -1; card = panda; }
  if (card === null) return null;
  if (job === 'lowest' || job === 'second') {
    const all = plays.map((p) => ({ seat: p.seat, card: p.card }));
    if (panda) all.push({ seat: -1, card: panda });
    let got;
    if (job === 'lowest') {
      got = all.filter((x) => cardSuit(x.card) === ledSuit).sort((a, b) => cardValue(a.card) - cardValue(b.card))[0];
    } else {
      const order = all.filter((x) => cardKey(x.card, ledSuit, trump) >= 0).sort((a, b) => cardKey(b.card, ledSuit, trump) - cardKey(a.card, ledSuit, trump));
      got = order[1] || order[0];
    }
    winner = got.seat; card = got.card;
  }
  return { winner, card, byPanda: winner === -1, byTrump: cardSuit(card) !== ledSuit, bestSeat, bestCard };
}

/**
 * The legal actions of the seat to act in a state-like object (state or view).
 * @param {string} phase 'play' | 'over'
 * @param {string[]} hand  the actor's hand
 * @param {object|null} trick
 */
function actionsFor(phase, hand, trick) {
  if (phase === 'play') return legalCards(hand, trick ? trick.ledSuit : null).map((card) => ({ type: 'play', card }));
  return [];
}

/** Every legal action for state.toAct; empty when nobody may act. Complete and sound. Never the panda (R4.1). */
export function getValidActions(state) {
  if (state.toAct === null || state.phase === 'over') return [];
  return actionsFor(state.phase, state.hands[state.toAct], state.trick);
}

/** Internal: shared with view.js. */
export { actionsFor as legalActionsFor };

/**
 * Why `seat` may not play `card` now, as a sentence addressed to that player, or null if it is legal.
 * For UI tooltips; checks in rule-book order.
 */
export function getPlayBlockReason(state, seat, card) {
  if (state.phase === 'over') return 'The game is over.';
  if (seat !== state.toAct) return 'It is not your turn.';
  const hand = state.hands[seat];
  if (!hand.includes(card)) return `You do not hold ${typeof card === 'string' && card.includes('-') ? cardName(card) : JSON.stringify(card)}.`;
  const led = state.trick ? state.trick.ledSuit : null;
  if (playableCards(hand, led).includes(card)) return null;
  const follow = hand.filter((c) => cardSuit(c) === led);
  return `You must follow suit: ${SUIT_NAMES[led]} were led, and you hold ${listCardNames(follow)}.`;
}

/** Why an action object is refused, or null. */
export function getActionBlockReason(state, action) {
  if (!action || action.type !== 'play' || typeof action.card !== 'string') {
    return `Unknown action ${JSON.stringify(action)}; actions are { type: 'play', card }.`;
  }
  if (state.phase === 'over' || state.toAct === null) return 'The game is over.';
  return getPlayBlockReason(state, state.toAct, action.card);
}
