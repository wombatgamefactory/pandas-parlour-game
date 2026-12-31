// preview.js - "what would this do?", by clone-and-apply.
//
// The UI never re-derives a rule. To hint at a card it copies the state, applies the action with the engine, and reads what
// happened: who wins the trick, or, while it is still open, who would win it as it stands (trickWinner), and what it is worth to
// them. The real state is never touched.
//
// One thing keeps a hint from leaking hidden information: the copy plays NO forced cards for the other seats (every seat is made
// manual), so a hint never reveals that another player holds exactly one legal card. The panda's card is public before a lead.

import { applyAction, getActionBlockReason, trickWinner, cloneState, cardSuit, countsFor, sumPoints } from '../engine/index.js';

/**
 * @param {object} state  the live state; the seat to act is state.toAct (phase 'play')
 * @param {string} card
 * @returns {null | object}  null if the card may not be played now. Otherwise
 *   { kind: 'lead'|'follow', seat, card, wins, final (the trick is decided), remaining (plays still to come when not final),
 *     winnerSeat (seat, or -1 = the panda), winnerCard, points (what the trick as it stands is worth to whoever is winning it) }
 */
export function previewCard(state, card) {
  const seat = state.toAct;
  if (seat === null || state.phase !== 'play') return null;
  const action = { type: 'play', card };
  if (getActionBlockReason(state, action) !== null) return null;
  const sim = cloneState(state);
  sim.manualSeats = Array.from({ length: sim.n }, (_, s) => s);
  const events = applyAction(sim, action);
  const kind = events.find((e) => e.type === 'card-played').asLeader ? 'lead' : 'follow';
  const won = events.find((e) => e.type === 'trick-won');
  if (won) {
    return { kind, seat, card, wins: won.winner === seat, final: true, remaining: 0, winnerSeat: won.winner, winnerCard: won.card, points: sumPoints(events.find((e) => e.type === 'kept').cards) };
  }
  const t = sim.trick;
  const win = trickWinner(t.plays, t.panda, t.ledSuit, t.trumpAtStart);
  const suit = (win.winner === -1 ? state.row.suit : state.suits[win.winner]) || cardSuit(win.card);
  const points = sumPoints([...t.plays.map((p) => p.card), t.panda].filter((c) => countsFor(suit, c)));
  return { kind, seat, card, wins: win.winner === seat, final: false, remaining: t.seats.length - t.plays.length, winnerSeat: win.winner, winnerCard: win.card, points };
}
