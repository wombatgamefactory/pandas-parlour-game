// preview.js - "what would this do?", by clone-and-apply (spec N4).
//
// The UI never re-derives a rule. To hint at a card it copies the state, applies the action with the
// engine, and reads what happened: the panda's reply comes from the engine's panda-plays / panda-sits-out
// event; if the trick completed the trick-won event says who won; if the trick is still open, the engine's
// trickWinner() names who leads it right now (the panda's card included). The real state is never touched.
//
// One thing keeps a hint from leaking hidden information: the copy plays NO forced cards for the other
// seats (every seat is made manual), so a hint never reveals that another player holds exactly one legal
// card. The panda's reply is public before a lead (the counter is face up), so the lead hint shows it.

import { applyAction, getActionBlockReason, trickWinner, cloneState, countBells, placeAfter } from '../engine/index.js';

/**
 * @param {object} state  the live state; the seat to act is state.toAct (phase 'play')
 * @param {string} card
 * @returns {null | object}  null if the card may not be played now. Otherwise
 *   { kind: 'lead'|'follow', seat, card, trump, pandaReply (card|null, leads only), feeds (his reply beats it),
 *     wins, final (the trick is decided), remaining (plays still to come when not final),
 *     winnerSeat (seat, or -1 = the panda), winnerCard,
 *     walk: null, or for the walking panda { job, card (his), bells (in the trick so far), to (the place they lead to), jobTo, cardTo } }
 */
export function previewCard(state, card) {
  const seat = state.toAct;
  if (seat === null || state.phase !== 'play') return null;
  const action = { type: 'play', card };
  if (getActionBlockReason(state, action) !== null) return null;
  const sim = cloneState(state);
  sim.manualSeats = Array.from({ length: sim.n }, (_, s) => s);
  const events = applyAction(sim, action);
  const played = events.find((e) => e.type === 'card-played');
  const trickN = state.trick ? state.trick.n : state.trickNo + 1;
  const pandaEv = events.find((e) => (e.type === 'panda-plays' || e.type === 'panda-sits-out') && e.trickNo === trickN);
  const won = events.find((e) => e.type === 'trick-won' && e.roundNo === state.roundNo && e.trickNo === trickN);
  const base = {
    seat, card, trump: !!played.trump, pandaReply: pandaEv && pandaEv.type === 'panda-plays' ? pandaEv.card : null,
    feeds: !!(pandaEv && pandaEv.beatsLead), wins: false, final: !!won, remaining: 0, winnerSeat: null, winnerCard: null,
  };
  if (won) {
    Object.assign(base, { wins: won.winner === seat, winnerSeat: won.winner, winnerCard: won.card });
  } else {
    const t = sim.trick;
    const win = trickWinner(t.plays, t.panda, t.ledSuit, t.trumpAtStart, t.job);
    base.remaining = t.seats.length - t.plays.length;
    if (win) Object.assign(base, { wins: win.winner === seat, winnerSeat: win.winner, winnerCard: win.card });
  }
  if (state.walk) {
    const t = state.trick;
    const his = t ? t.panda : state.counter[state.walk.pos];
    const bells = countBells([...(t ? t.plays.map((p) => p.card) : []), card, his]);
    const to = placeAfter(state.walk, bells);
    base.walk = { job: state.walk.jobs[state.walk.pos], card: his, bells, to, jobTo: state.walk.jobs[to], cardTo: bells % 6 ? state.counter[to] : null, last: state.trickNo + 1 === state.handSize };
  } else base.walk = null;
  return { ...base, kind: played.asLeader ? 'lead' : 'follow' };
}
