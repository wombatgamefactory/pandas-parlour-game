// medium.js - Medium bot. Level id 'medium'.
//
// A fixed heuristic (row-policy.js): no search, no randomness, deterministic. It reads only what a seated player can see: its own
// hand, the panda's row, the trump suit, everyone's suit, and the cards played so far in this trick.
//
// The decision is a pure function of plain data, so the SAME code serves the real bot (from a view) and Hard's rollouts (from a
// full state, no viewFor per step). It draws no randomness and never touches the rng it is given.

import { legalActionsFromView, getValidActions } from '../engine/index.js';
import { rowChoose } from './row-policy.js';

/** The context a view gives the policy (see row-policy.js). */
export const contextFromView = (v) => ({ seat: v.seat, hand: v.hand, counter: v.counter, trump: v.trump, trick: v.trick, row: v.row, suits: v.suits });

/** The context a full state gives the policy for the seat to act (a rollout). */
export const contextFromState = (st) => ({ seat: st.toAct, hand: st.hands[st.toAct], counter: st.counter, trump: st.trump, trick: st.trick, row: st.row, suits: st.suits });

/** The legal action holding `card`. */
const actionFor = (legal, card) => legal.find((a) => a.card === card);

/** The Medium choice from a view (what the real bot sees). */
export function chooseMediumFromView(view) {
  const legal = legalActionsFromView(view);
  if (legal.length === 1) return legal[0];
  return actionFor(legal, rowChoose(contextFromView(view)));
}

/** The Medium choice for the seat to act in a full state (Hard's rollouts; no view is built). */
export function mediumActionFromState(st) {
  const legal = getValidActions(st);
  if (legal.length === 1) return legal[0];
  return actionFor(legal, rowChoose(contextFromState(st)));
}

export const mediumBot = {
  id: 'medium',
  label: 'Medium',
  chooseAction(view) {
    return chooseMediumFromView(view);
  },
};
