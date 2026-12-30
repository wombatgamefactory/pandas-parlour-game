// vm-extra.js - what this game adds to the kit's view-model (src/kit/viewmodel.js), through ui.vmExtra. Pure (no DOM).
//
// The kit's view-model holds the live engine state; this game replaces it with a public slice, so the serialised
// view-model never carries another hand, the stock's order or a pile's contents (tests/ui-game.mjs checks it against the
// live state). It also sorts the hand for display and works out the panda's reply to every suit the human could lead.

import { SUITS, DISPLAY_SUIT_ORDER, cardSuit, cardValue, pandaReplyFor } from '../engine/index.js';

/** A hand in the display order: Teapots, Umbrellas, Watches, Pens, then rank (R1.4 order of the printed sheet). */
export function displaySort(hand) {
  return [...hand].sort((a, b) => DISPLAY_SUIT_ORDER.indexOf(cardSuit(a)) - DISPLAY_SUIT_ORDER.indexOf(cardSuit(b)) || cardValue(a) - cardValue(b));
}

/** The slice of the engine state the screen may read: nothing hidden (no hands, no stock, no piles, no rng). */
export function publicState(st) {
  return {
    n: st.n, phase: st.phase, rules: st.rules, rulesCode: st.rulesCode, params: st.params,
    walk: st.walk, roundNo: st.roundNo, trickNo: st.trickNo, handSize: st.handSize,
    totals: st.totals, curioTotals: st.curioTotals, tricks: st.tricks, roundLog: st.roundLog, result: st.result,
  };
}

/** The fields merged over the kit's view-model: `vm` is the kit's, `ui` the page's flags. */
export function vmExtra(vm, { ui }) {
  const st = vm.state; // the live state, until it is replaced below
  const hand = vm.hand ? displaySort(vm.hand) : null;
  // The panda's answer to each suit the human could lead (only when it is their lead).
  const leading = vm.myTurn && st.phase === 'play' && !vm.view.trick && !st.walk;
  const replies = new Map();
  if (leading) for (const s of SUITS) if (hand.some((c) => cardSuit(c) === s)) replies.set(s, pandaReplyFor(vm.view, s));
  return {
    state: publicState(st),
    // Only the shown seat's own hand travels with the board.
    board: { ...vm.board, hands: vm.board.hands.map((h, s) => (s === vm.shown ? h : null)) },
    frame: ui.frame ? { kind: ui.frame.kind } : null,
    hand, leading, replies,
    ui: { selected: ui.selected, note: ui.note, panels: ui.panels || {} },
  };
}
