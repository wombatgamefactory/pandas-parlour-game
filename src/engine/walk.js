// walk.js - the walking panda (the PANDA_WALKS switch): his jobs, the bells that move him and what his cards score.
//
// Six places lie in a ring. Each has a job and a face-up card. The panda stands at one of them and plays that card into
// the trick: everyone sees it before the lead, and he never chooses. The job says who gets his card:
//   best     the winner of the trick by the normal rules
//   lowest   the lowest card of the led suit (trumps do not matter)
//   second   the card that comes second by the normal rules; with one card in the running, that one
// His own card counts too, and if it is the one, he keeps it. After the trick he walks on one place for every bell in
// it (the 1s, 2s and 3s, his own card included). The first card a player takes sets their suit; at the end of the round
// the panda's cards of that suit score 3 each and the others 1.
//
// `state.walk` is null in the standard game, else { jobs: [job by place], pos }. `state.counter` then holds one card
// by place (null while the card is in the trick, and after the last trick).

import { CONSTANTS } from './rules.js';
import { cardSuit, cardValue } from './cards.js';

export const JOBS = ['best', 'lowest', 'second'];
export const JOB_NAMES = { best: 'Best', lowest: 'Lowest', second: 'Second best' };
/** Who gets the panda's card, as the end of a sentence. */
export const JOB_RULES = {
  best: 'the highest card takes it',
  lowest: 'the lowest card of the led suit takes it',
  second: 'the second-highest card takes it',
};

/** The jobs before they are shuffled: two of each. */
export const jobDeck = () => [...JOBS, ...JOBS];

/** Bells on one card: 1 on a low card, else 0. */
export const bellsOn = (card) => (cardValue(card) <= CONSTANTS.WALK.BELL_TOP ? 1 : 0);

/** Bells on a list of cards (nulls allowed). */
export const countBells = (cards) => cards.reduce((a, c) => a + (c ? bellsOn(c) : 0), 0);

/** The job at the panda's place, or null in the standard game. Works on a state or a view. */
export const jobNow = (st) => (st.walk ? st.walk.jobs[st.walk.pos] : null);

/** The place `bells` places on from `pos`. */
export const placeAfter = (walk, bells) => (walk.pos + bells) % walk.jobs.length;

/** What one of the panda's cards is worth to a player whose suit is `suit` (null: it would be their first, so it sets their suit). */
export const cardWorth = (params, suit, card) => (suit === null || cardSuit(card) === suit ? params.ownValue : params.otherValue);

/** Points for a player's cards from the panda, in either game. */
export function curioPoints(params, suit, curios) {
  if (!params.walks) return curios.length * params.curioValue;
  return curios.reduce((a, c) => a + cardWorth(params, suit, c), 0);
}
