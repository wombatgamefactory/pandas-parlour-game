// actions.js - applyAction (returns events). The panda plays inside it.
//
// applyAction(state, action) mutates `state` and RETURNS the events it produced; nothing is logged into the state. It throws,
// before changing anything, if getActionBlockReason refuses.
//
// The panda is never a seat. Everything he does is a consequence of a lead or of the last card of a trick, applied in the same
// call, each with its own event so the UI can stage one beat per event. After the action, every decision that has exactly ONE
// legal card is applied at once and its card-played event carries `auto: true`. A round end and the next deal happen inside the
// same call, so one call can return the last trick, the reckoning, the next deal and even the game result.
//
// Events, in the order one call emits them (every event has `type`; the fields are listed where each is pushed below):
//   card-played        a seat's card                         (every play; auto when forced)
//   panda-plays        his card, the one at the left end of his row, after a lead
//   ... the followers' card-played events ...
//   trick-won          winner (seat, or -1 = the panda), winning card, next leader
//   suit-set           a seat's first win: its suit and first winning card
//   kept               the cards of the trick the winner keeps, possibly none (seat -1 = the panda)
//   back-room          every other card of the trick; only if any
//   round-end          the round record
//   round-start        the next deal                         | game-end (the result)
//   trumps-set         straight after round-start: the panda's suit, which is trumps
//
// A completed trick record (state.tricks, roundLog[r].tricks) is:
//   { n, leader, seats, ledSuit, plays: [{ seat, card }], panda, trumpAtStart, winner, winningCard, byPanda, byTrump, bestSeat,
//     nextLeader, suitSet (seat or null), kept: [cards], keptBy (seat or -1), toBackRoom: [cards], last }

import { cardSuit } from './cards.js';
import { getActionBlockReason, getValidActions, trickWinner, cardKey } from './legality.js';
import { dealRound } from './state.js';
import { reckonRound, gameResult } from './scoring.js';
import { countsFor } from './row.js';

/**
 * Applies one action by state.toAct, then any forced (single-option) decisions.
 * @param {object} state
 * @param {object} action
 * @param {{silent?: boolean}} [opts]  silent: skip building events (search speed)
 * @returns {object[]} events (empty array when silent)
 */
export function applyAction(state, action, opts = {}) {
  const reason = getActionBlockReason(state, action);
  if (reason !== null) throw new Error(reason);
  const events = opts.silent ? null : [];
  playCard(state, action.card, events, false);
  runForced(state, events);
  return events || [];
}

/**
 * Applies single-option decisions until a real choice or the end. A card play by one of
 * state.manualSeats is left for that seat to make, even when it is the only legal card.
 */
function runForced(state, events) {
  const manual = state.manualSeats || [];
  while (state.toAct !== null) {
    if (manual.includes(state.toAct)) return;
    const acts = getValidActions(state);
    if (acts.length !== 1) return;
    playCard(state, acts[0].card, events, true);
  }
}

function playCard(state, card, events, auto) {
  const seat = state.toAct;
  const n = state.n;
  const r = state.roundNo;
  if (state.trick === null) {
    state.trick = { n: state.trickNo + 1, leader: seat, seats: Array.from({ length: n }, (_, k) => (seat + k) % n), ledSuit: null, plays: [], panda: null, trumpAtStart: state.trump };
  }
  const t = state.trick;
  state.hands[seat] = state.hands[seat].filter((c) => c !== card);
  const lead = t.ledSuit === null;
  if (lead) { t.ledSuit = cardSuit(card); state.measures.leadsBy[seat]++; }
  t.plays.push({ seat, card });
  if (events) {
    const s = cardSuit(card);
    events.push({
      type: 'card-played', roundNo: r, trickNo: t.n, seat, card, asLeader: lead, ledSuit: t.ledSuit,
      offSuit: !lead && s !== t.ledSuit, trump: s === t.trumpAtStart && s !== t.ledSuit, auto,
    });
  }
  if (lead) pandaPlays(state, card, events); // second, before anyone follows
  const i = t.seats.indexOf(seat);
  if (i < t.seats.length - 1) {
    state.toAct = t.seats[i + 1];
    return;
  }
  resolveTrick(state, events);
}

/** The panda's card: the one at the left end of his row, whatever was led. */
function pandaPlays(state, leadCard, events) {
  const t = state.trick;
  t.panda = state.counter[0];
  state.counter = state.counter.slice(1);
  if (events) {
    events.push({
      type: 'panda-plays', roundNo: state.roundNo, trickNo: t.n, card: t.panda, ledSuit: t.ledSuit,
      beatsLead: cardKey(t.panda, t.ledSuit, t.trumpAtStart) > cardKey(leadCard, t.ledSuit, t.trumpAtStart), counter: [...state.counter],
    });
  }
}

/** The winner takes the whole trick, sets their suit if it is their first, keeps what counts for them, and leads (the best player leads after the panda). */
function resolveTrick(state, events) {
  const t = state.trick;
  const m = state.measures;
  const last = t.n === state.handSize;
  const at = { roundNo: state.roundNo, trickNo: t.n };
  const win = trickWinner(t.plays, t.panda, t.ledSuit, t.trumpAtStart);
  const w = win.winner;
  const nextLeader = win.byPanda ? win.bestSeat : w;
  m.tricks++;
  if (events) {
    events.push({
      type: 'trick-won', ...at, winner: w, card: win.card, byPanda: win.byPanda, byTrump: win.byTrump,
      ledSuit: t.ledSuit, bestSeat: win.bestSeat, nextLeader: last ? null : nextLeader, last,
    });
  }
  let suitSet = null;
  if (win.byPanda) {
    m.pandaTricks++;
    if (win.byTrump) m.pandaTrumpWins++;
  } else {
    m.tricksWon[w]++;
    if (w === t.leader) m.leaderWins++;
    if (win.byTrump) m.playerTrumpWins++;
    if (state.suits[w] === null) {
      state.suits[w] = cardSuit(win.card); // the card that won, not the led card
      state.firstWins[w] = win.card;
      suitSet = w;
      if (events) events.push({ type: 'suit-set', ...at, seat: w, suit: state.suits[w], card: win.card });
    }
  }
  const suit = win.byPanda ? state.row.suit : state.suits[w];
  const pile = win.byPanda ? state.row.kept : state.piles[w];
  const all = [...t.plays.map((p) => p.card), t.panda];
  const kept = all.filter((c) => countsFor(suit, c));
  const toBackRoom = all.filter((c) => !kept.includes(c));
  pile.push(...kept.filter((c) => suitSet === null || c !== win.card)); // the card that set the suit is in firstWins
  state.backRoom.push(...toBackRoom);
  if (events) {
    events.push({ type: 'kept', ...at, seat: w, cards: [...kept] });
    if (toBackRoom.length) events.push({ type: 'back-room', ...at, cards: [...toBackRoom], count: state.backRoom.length });
  }
  state.tricks.push({
    n: t.n, leader: t.leader, seats: [...t.seats], ledSuit: t.ledSuit, plays: t.plays.map((p) => ({ seat: p.seat, card: p.card })), panda: t.panda, trumpAtStart: t.trumpAtStart,
    winner: w, winningCard: win.card, byPanda: win.byPanda, byTrump: win.byTrump, bestSeat: win.bestSeat, nextLeader, suitSet, kept, keptBy: w, toBackRoom, last,
  });
  state.trick = null;
  state.trickNo++;
  if (last) { endRound(state, events); return; }
  state.leader = nextLeader;
  state.toAct = nextLeader;
}

/** Per-round measures, from the round's trick records and the reckoning. */
function roundMeasures(state, rk) {
  const suits = state.suits.filter((s) => s !== null);
  return {
    pandaTricks: state.tricks.filter((t) => t.byPanda).length,
    zeroScoreSeats: rk.scores.filter((x) => x === 0).length,
    noTrickSeats: rk.panda.sharers,
    sharedSuit: new Set(suits).size !== suits.length,
  };
}

function endRound(state, events) {
  const n = state.n;
  const m = state.measures;
  const rk = reckonRound(state);
  const rm = roundMeasures(state, rk);
  const rec = {
    roundNo: state.roundNo,
    dealer: state.dealer,
    firstLeader: (state.dealer + 1) % n,
    handSize: state.handSize,
    seats: rk.seats,
    scores: rk.scores,
    panda: rk.panda,
    trump: state.trump,
    stockLeftCount: state.stock.length, // the cards set aside are never shown
    backRoomCount: state.backRoom.length,
    measures: rm,
    tricks: state.tricks,
  };
  for (let s = 0; s < n; s++) state.totals[s] += rk.scores[s];
  m.rounds++;
  m.zeroScoreSeatRounds += rm.zeroScoreSeats;
  m.noTrickSeatRounds += rm.noTrickSeats;
  if (rm.sharedSuit) m.sharedSuitRounds++;
  state.roundLog.push(rec);
  state.tricks = [];
  state.toAct = null;
  if (events) {
    const { tricks, ...summary } = rec;
    events.push({ type: 'round-end', roundNo: state.roundNo, scores: [...rk.scores], totals: [...state.totals], record: JSON.parse(JSON.stringify(summary)) });
  }
  state.roundNo++;
  if (state.roundNo >= state.params.roundsPerGame) {
    state.phase = 'over';
    state.result = gameResult(state);
    if (events) events.push({ type: 'game-end', ...JSON.parse(JSON.stringify(state.result)) });
    return;
  }
  dealRound(state, events); // everything gathered and reshuffled
}
