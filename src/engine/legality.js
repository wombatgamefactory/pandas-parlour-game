// legality.js - legal actions, block reasons, the panda's reply and the trick-winner rule.
//
// ONE implementation of "which cards may this seat play": playableCards() (R5.1, R5.3). It reads only
// the actor's own hand and the led suit, so getValidActions (full state) and legalActionsFromView (a
// bot's view, view.js) both call it and cannot disagree. applyAction refuses through
// getActionBlockReason, which asks the same function.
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
 * The strength of a card in a trick (R5.5): a trump 32 + rank, the led suit 16 + rank, any other -1.
 * The highest key wins; all cards are different, so there are no ties.
 */
export function cardKey(card, ledSuit, trump) {
  const s = cardSuit(card);
  if (trump !== null && trump !== undefined && s === trump) return 32 + cardValue(card);
  if (s === ledSuit) return 16 + cardValue(card);
  return -1;
}

/**
 * The winner of a (possibly partial) trick (R5.5, R4.8). The trump is the round's trump suit.
 * @param {{seat:number, card:string}[]} plays  the players' cards in play order
 * @param {string|null} panda    the panda's card in this trick, or null
 * @param {string|null} ledSuit
 * @param {string|null} trump
 * @returns {{ winner:number, card:string, byPanda:boolean, byTrump:boolean,
 *   bestSeat:number|null, bestCard:string|null } | null}
 *   winner: a seat, or -1 for the panda. byTrump: the winning card is not of the led suit (only a trump
 *   can win so). bestSeat / bestCard: the best of the players' cards alone (R4.8: who leads after a
 *   panda win). Null when no card is down yet.
 */
export function trickWinner(plays, panda, ledSuit, trump) {
  let bestSeat = null; let bestCard = null; let bestKey = -1;
  for (const p of plays) {
    const k = cardKey(p.card, ledSuit, trump);
    if (k > bestKey) { bestKey = k; bestSeat = p.seat; bestCard = p.card; }
  }
  let winner = bestSeat; let card = bestCard;
  if (panda !== null && panda !== undefined && cardKey(panda, ledSuit, trump) > bestKey) { winner = -1; card = panda; }
  if (card === null) return null;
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
