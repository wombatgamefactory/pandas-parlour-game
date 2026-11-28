// viewmodel.js - everything the game screen needs, worked out from the controller, the board being
// shown and the UI flags. Pure (no DOM), so the pass-and-play rules can be tested in Node:
//
//   * a lone human's hand is always on show;
//   * with two or more humans a hand is on show ONLY while it is that human's own decision, after
//     they confirmed the cover, and never while a replay of what just happened is on screen;
//   * the cards a human may play carry a reason when they may not, and a "what would it do?" hint
//     (clone-and-apply: for a lead the panda's reply and who is ahead, for a follow whether it wins);
//   * when the human leads, the panda's reply to every suit they hold (pandaReplyFor on their own view).
//
// The view-model holds PUBLIC information only: the seat's own hand (through its view), the board, and a
// public slice of the engine state. It never carries another hand, the stock's order or a pile's contents
// (tests/ui-node.mjs checks the serialised view-model against the live state).

import { SUITS, DISPLAY_SUIT_ORDER, cardSuit, cardValue, pandaReplyFor } from '../engine/index.js';
import { previewCard } from './preview.js';

/** A hand in the display order: Teapots, Umbrellas, Watches, Pens, then rank (R1.4 order of the printed sheet). */
export function displaySort(hand) {
  return [...hand].sort((a, b) => DISPLAY_SUIT_ORDER.indexOf(cardSuit(a)) - DISPLAY_SUIT_ORDER.indexOf(cardSuit(b)) || cardValue(a) - cardValue(b));
}

/** The slice of the engine state the screen may read: nothing hidden (no hands, no stock, no piles, no rng). */
export function publicState(st) {
  return {
    n: st.n, phase: st.phase, rules: st.rules, rulesCode: st.rulesCode, params: st.params,
    roundNo: st.roundNo, trickNo: st.trickNo, handSize: st.handSize,
    totals: st.totals, curioTotals: st.curioTotals, tricks: st.tricks, roundLog: st.roundLog, result: st.result,
  };
}

/**
 * @param {object} p
 * @param {object} p.ctl     the controller
 * @param {object} p.ui      UI flags: { frame, modal, selected, note, panels }
 * @param {object} p.board   the board to draw (a playback frame's, or the live one)
 * @param {object[]} p.log   log entries
 */
export function makeVm({ ctl, ui, board, log }) {
  const st = ctl.state;
  const isLive = !ui.frame;
  const humans = ctl.humanSeats;
  const revealed = ctl.shownSeat();
  let handSeat = null;
  if (humans.length === 1) handSeat = humans[0];
  else if (humans.length > 1 && isLive && !ui.modal && ctl.isHumanTurn() && revealed === st.toAct) handSeat = st.toAct;
  const me = handSeat !== null ? handSeat : (revealed !== null ? revealed : (humans[0] !== undefined ? humans[0] : 0));
  const view = isLive && handSeat !== null ? ctl.view(handSeat) : null;
  const myTurn = !!view && st.toAct === handSeat && st.phase !== 'over' && !ui.modal;
  let hand = null;
  if (handSeat !== null) hand = displaySort(isLive ? view.hand : (board.hands[handSeat] || []));
  const reasons = new Map();
  const hints = new Map();
  if (myTurn && st.phase === 'play') {
    for (const c of hand) {
      const r = ctl.blockReason(c, handSeat);
      reasons.set(c, r);
      if (!r) hints.set(c, previewCard(st, c));
    }
  }
  // The panda's answer to each suit the human could lead (only when it is their lead).
  const leading = myTurn && st.phase === 'play' && !view.trick;
  const replies = new Map();
  if (leading) for (const s of SUITS) if (hand.some((c) => cardSuit(c) === s)) replies.set(s, pandaReplyFor(view, s));
  // Only the shown seat's own hand travels with the board.
  const shownBoard = { ...board, hands: board.hands.map((h, s) => (s === handSeat ? h : null)) };
  return {
    state: publicState(st), board: shownBoard, frame: ui.frame ? { kind: ui.frame.kind } : null, names: ctl.names, types: ctl.seats.map((s) => s.type), humanSeats: humans,
    me, shown: handSeat, hand, view, reasons, hints, myTurn, leading, replies,
    ui: { selected: ui.selected, note: ui.note, panels: ui.panels || {} }, log,
  };
}
