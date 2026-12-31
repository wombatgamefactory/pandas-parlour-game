// medium.js - Medium bot. Level id 'medium'.
//
// A decision-for-decision port of the reference heuristic bot (the "base policy", written out in
// base-policy.js): no search, no randomness, deterministic. It reads only what a seated player can see:
// its own hand, the counter, the trump suit, its own suit, the cards played so far in this trick (the
// panda's included), the cards that have been face up this round, and the suits rivals have shown they
// lack. There is no flag for hidden information: the reference bot reads nothing a player could not know
// (it never looks at another hand, the stock's order or the back room), so there is nothing to make honest.
//
// The decision is a pure function of plain data, so the SAME code serves the real bot (from a view) and
// Hard's rollouts (from a full state, no viewFor per step). It draws no randomness and never touches the
// rng it is given, so Easy, Medium and Hard seats do not disturb each other's streams.

import { legalActionsFromView, getValidActions, seenCards, shownVoids } from '../engine/index.js';
import { baseChoose } from './base-policy.js';
import { rowChoose } from './row-policy.js';

/** The panda's cards in a row are another game with its own policy. */
const choose = (ctx) => (ctx.row ? rowChoose(ctx) : baseChoose(ctx));

/** The context a view gives the policy (see base-policy.js). */
export function contextFromView(view) {
  return {
    seat: view.seat, hand: view.hand, counter: view.counter, trump: view.trump, suit: view.suits[view.seat],
    params: view.params, trick: view.trick, row: view.row, suits: view.suits, seen: view.seen, voids: view.voids,
  };
}

/** The context a full state gives the policy for the seat to act (a rollout). `seen` and `voids` are read only at a lead. */
export function contextFromState(st) {
  const seat = st.toAct;
  return {
    seat, hand: st.hands[seat], counter: st.counter, trump: st.trump, suit: st.suits[seat], params: st.params, trick: st.trick, row: st.row, suits: st.suits,
    get seen() { return seenCards(st); },
    get voids() { return shownVoids(st); },
  };
}

/** The legal action holding `card`. */
const actionFor = (legal, card) => legal.find((a) => a.card === card);

/** The Medium choice from a view (what the real bot sees). */
export function chooseMediumFromView(view) {
  const legal = legalActionsFromView(view);
  if (legal.length === 1) return legal[0];
  return actionFor(legal, choose(contextFromView(view)));
}

/** The Medium choice for the seat to act in a full state (Hard's rollouts; no view is built). */
export function mediumActionFromState(st) {
  const legal = getValidActions(st);
  if (legal.length === 1) return legal[0];
  return actionFor(legal, choose(contextFromState(st)));
}

export const mediumBot = {
  id: 'medium',
  label: 'Medium',
  chooseAction(view) {
    return chooseMediumFromView(view);
  },
};
