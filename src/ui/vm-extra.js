// vm-extra.js - what this game adds to the kit's view-model (src/kit/viewmodel.js), through ui.vmExtra. Pure (no DOM).
//
// The kit's view-model holds the live engine state; this game replaces it with a public slice, so the serialised view-model never
// carries another hand or the cards set aside (tests/ui-game.mjs checks it against the live state). It also sorts the hand for display.

import { DISPLAY_SUIT_ORDER, cardSuit, cardValue } from '../engine/index.js';

/** A hand in the display order: Teapots, Umbrellas, Watches, Pens, then rank. */
export function displaySort(hand) {
  return [...hand].sort((a, b) => DISPLAY_SUIT_ORDER.indexOf(cardSuit(a)) - DISPLAY_SUIT_ORDER.indexOf(cardSuit(b)) || cardValue(a) - cardValue(b));
}

/** The slice of the engine state the screen may read: nothing hidden (no hands, no cards set aside, no rng). */
export function publicState(st) {
  return {
    n: st.n, phase: st.phase, rules: st.rules, rulesCode: st.rulesCode, params: st.params, roundNo: st.roundNo, trickNo: st.trickNo,
    handSize: st.handSize, totals: st.totals, tricks: st.tricks, roundLog: st.roundLog, result: st.result,
  };
}

/** The fields merged over the kit's view-model: `vm` is the kit's, `ui` the page's flags. */
export function vmExtra(vm, { ui }) {
  return {
    state: publicState(vm.state),
    // Only the shown seat's own hand travels with the board.
    board: { ...vm.board, hands: vm.board.hands.map((h, s) => (s === vm.shown ? h : null)) },
    frame: ui.frame ? { kind: ui.frame.kind } : null,
    hand: vm.hand ? displaySort(vm.hand) : null,
    ui: { selected: ui.selected, note: ui.note, panels: ui.panels || {} },
  };
}
