// actions.js - applyAction (returns events). The panda plays inside it.
//
// applyAction(state, action) mutates `state` and RETURNS the events it produced; nothing is logged into
// the state. It throws, before changing anything, if getActionBlockReason refuses.
//
// The panda is never a seat (R4.1). Everything he does is a consequence of a lead or of the last card
// of a trick, applied in the same call, each with its own event so the UI can stage one beat per event
// (R5.7, R5.9). After the action, every decision that has exactly ONE legal card is applied at once and
// its card-played event carries `auto: true`. A round end and the next deal happen inside the same call,
// so one call can return the last trick, the reckoning, the next deal and even the game result.
//
// Events, in the order one call emits them (every event has `type`; the fields are listed where each is pushed below):
//   card-played        a seat's card                         (every play; auto when forced)
//   panda-plays        his card, after a lead (R4.3, R4.4)   | panda-sits-out (R4.4, R4.5)
//   ... the followers' card-played events ...
//   trick-won          winner (seat, or -1 = the panda), winning card, next leader (R5.5, R4.8, R5.8)
//   suit-set           a seat's first win: its suit and first winning card (R6.1)
//   kept               the cards of the winner's suit the winner keeps, possibly none (R6.2)
//   curio-taken        the winner takes the panda's card (R6.3)
//   back-room          every other card of the trick, face down (R4.6, R4.7, R6.2); only if any
//   restock            the top of the stock turned onto the counter (R4.9)  | no-restock (reason)
//   round-end          the round record (R7)
//   round-start        the next deal (R2.6, R3)               | game-end (the result, R8)
//   trumps-set         straight after round-start: the round's trump suit and the card on the counter that named it
//                      (R3.1 step 5; state.js dealRound)
//
// The panda's cards in a row (RV3) differ in three places: his card is the one at the left end of the row; kept comes for the
// panda too, with seat -1 (his suit is trumps, set at the deal), and counts his card in the trick; and there are no curio-taken, restock or no-restock
// events. The trick record's keptBy is -1 when the panda kept the cards.
//
// A completed trick record (state.tricks, roundLog[r].tricks) is:
//   { n, leader, seats, ledSuit, plays: [{ seat, card }], panda, pandaSatOut, pandaReason, fed,
//     trumpAtStart, winner, winningCard, byPanda, byTrump, bestSeat, nextLeader,
//     suitSet (seat or null), kept: [cards], keptBy (seat or null), curio, toBackRoom: [cards],
//     restock (card or null), noRestock (reason or null), stockAfter, counterAfter: [cards], last }

import { cardSuit } from './cards.js';
import { getActionBlockReason, getValidActions, trickWinner, pandaReply, cardKey } from './legality.js';
import { dealRound } from './state.js';
import { reckonRound, gameResult } from './scoring.js';
import { countsFor } from './row.js';

/**
 * Applies one action by state.toAct, then any forced (single-option) decisions.
 * @param {object} state
 * @param {object} action
 * @param {{silent?: boolean}} [opts]  silent: skip building events (search / simulator speed)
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
    state.trick = {
      n: state.trickNo + 1, leader: seat, seats: Array.from({ length: n }, (_, k) => (seat + k) % n),
      ledSuit: null, plays: [], panda: null, pandaSatOut: false, pandaReason: null, fed: false, trumpAtStart: state.trump,
    };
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
      offSuit: !lead && s !== t.ledSuit, trump: t.trumpAtStart !== null && s === t.trumpAtStart && s !== t.ledSuit, auto,
    });
  }
  if (lead) pandaPlays(state, card, events); // R4.3: second, before anyone follows
  const i = t.seats.indexOf(seat);
  if (i < t.seats.length - 1) {
    state.toAct = t.seats[i + 1];
    return;
  }
  resolveTrick(state, events);
}

/** R4.3-R4.5: the panda's reply to the lead, taken off the counter at once. */
function pandaPlays(state, leadCard, events) {
  const t = state.trick;
  const reply = state.row ? state.counter[0] : pandaReply(state.counter, t.ledSuit, t.trumpAtStart, state.params.pandaTrumps);
  if (reply === null) {
    t.pandaSatOut = true;
    t.pandaReason = state.counter.length === 0 ? 'empty-counter' : 'no-card';
    state.measures.pandaSitOuts++;
    if (events) events.push({ type: 'panda-sits-out', roundNo: state.roundNo, trickNo: t.n, ledSuit: t.ledSuit, reason: t.pandaReason });
    return;
  }
  state.counter = state.counter.filter((c) => c !== reply);
  t.panda = reply;
  t.fed = cardKey(reply, t.ledSuit, t.trumpAtStart) > cardKey(leadCard, t.ledSuit, t.trumpAtStart);
  if (t.fed) state.measures.feedingLeads++;
  if (events) {
    events.push({
      type: 'panda-plays', roundNo: state.roundNo, trickNo: t.n, card: reply, ledSuit: t.ledSuit,
      byTrump: cardSuit(reply) !== t.ledSuit && cardSuit(reply) === t.trumpAtStart, beatsLead: t.fed, counter: [...state.counter], ...(state.row ? { row: true } : {}),
    });
  }
}

function resolveTrick(state, events) {
  const t = state.trick;
  const m = state.measures;
  const r = state.roundNo;
  const last = t.n === state.handSize;
  const win = trickWinner(t.plays, t.panda, t.ledSuit, t.trumpAtStart);
  const playerCards = t.plays.map((p) => p.card);
  const rec = {
    n: t.n, leader: t.leader, seats: [...t.seats], ledSuit: t.ledSuit, plays: t.plays.map((p) => ({ seat: p.seat, card: p.card })),
    panda: t.panda, pandaSatOut: t.pandaSatOut, pandaReason: t.pandaReason, fed: t.fed, trumpAtStart: t.trumpAtStart,
    winner: win.winner, winningCard: win.card, byPanda: win.byPanda, byTrump: win.byTrump, bestSeat: win.bestSeat,
    nextLeader: win.byPanda ? win.bestSeat : win.winner, // R4.8, R5.8
    suitSet: null, kept: [], keptBy: null, curio: null, toBackRoom: [],
    restock: null, noRestock: null, stockAfter: 0, counterAfter: [], last,
  };
  m.tricks++;
  if (events) {
    events.push({
      type: 'trick-won', roundNo: r, trickNo: t.n, winner: win.winner, card: win.card, byPanda: win.byPanda, byTrump: win.byTrump,
      ledSuit: t.ledSuit, bestSeat: win.bestSeat, nextLeader: last ? null : rec.nextLeader, last,
    });
  }
  const toBack = [];
  if (win.byPanda) {
    m.pandaTricks++;
    if (win.byTrump) m.pandaTrumpWins++;
    if (t.fed) m.feedingLeadsPandaWon++;
    if (state.row) keepRow(state, rec, [...playerCards, t.panda], toBack, events);
    else toBack.push(...playerCards, t.panda); // R4.7: the whole trick, his card too; his wins set nothing (R4.6)
  } else {
    const w = win.winner;
    m.tricksWon[w]++;
    if (w === t.leader) m.leaderWins++;
    if (win.byTrump) m.playerTrumpWins++;
    let fresh = null;
    if (state.suits[w] === null) {
      // R6.1: the card that won (not the led card) sets the seat's suit.
      state.suits[w] = cardSuit(win.card);
      state.firstWins[w] = win.card;
      fresh = win.card;
      rec.suitSet = w;
      if (events) events.push({ type: 'suit-set', roundNo: r, trickNo: t.n, seat: w, suit: state.suits[w], card: win.card, ...(state.row ? { row: true } : {}) });
    }
    if (state.row) keepRow(state, rec, [...playerCards, t.panda], toBack, events);
    else {
      // R6.2: keep the players' cards of your suit; everything else to the back room.
      const mine = state.suits[w];
      const kept = playerCards.filter((c) => cardSuit(c) === mine);
      for (const c of kept) if (c !== fresh) state.piles[w].push(c);
      toBack.push(...playerCards.filter((c) => cardSuit(c) !== mine));
      rec.kept = kept;
      rec.keptBy = w;
      if (events) events.push({ type: 'kept', roundNo: r, trickNo: t.n, seat: w, cards: [...kept], keptCount: (state.firstWins[w] ? 1 : 0) + state.piles[w].length });
      if (t.panda !== null) {
        // R6.3: his card is a curio, never also a suit card.
        state.curios[w].push(t.panda);
        rec.curio = t.panda;
        m.curios++;
        m.curiosBy[w]++;
        if (events) events.push({ type: 'curio-taken', roundNo: r, trickNo: t.n, seat: w, card: t.panda });
      }
    }
  }
  if (toBack.length) {
    state.backRoom.push(...toBack);
    rec.toBackRoom = [...toBack];
    if (events) events.push({ type: 'back-room', roundNo: r, trickNo: t.n, cards: [...toBack], count: state.backRoom.length });
  }
  // R4.9, R4.10: restock if he played, it is not the last trick and the stock has a card.
  let why = null;
  if (state.row) why = 'row'; // his row is all he has: nothing is turned up
  else if (t.panda === null) why = 'sat-out';
  else if (last) why = 'last-trick';
  else if (state.stock.length === 0) { why = 'stock-empty'; m.restocksDenied++; }
  if (why === null) {
    const card = state.stock.shift();
    state.counter.push(card);
    rec.restock = card;
    m.restocks++;
    if (events) events.push({ type: 'restock', roundNo: r, trickNo: t.n, card, counter: [...state.counter], stockCount: state.stock.length });
  } else {
    rec.noRestock = why;
    if (events && !state.row) events.push({ type: 'no-restock', roundNo: r, trickNo: t.n, reason: why, stockCount: state.stock.length });
  }
  rec.stockAfter = state.stock.length;
  rec.counterAfter = [...state.counter];
  state.tricks.push(rec);
  state.trick = null;
  state.trickNo++;
  if (last) { endRound(state, events); return; }
  state.leader = rec.nextLeader;
  state.toAct = rec.nextLeader;
}

/** The row (RV3): the winner of the trick, the panda included, keeps its cards of their suit, face up; the first win sets the suit. */
function keepRow(state, rec, all, toBack, events) {
  const w = rec.winner;
  const at = { roundNo: state.roundNo, trickNo: rec.n, seat: w };
  let fresh = null;
  const mine = w === -1 ? state.row.suit : state.suits[w];
  if (rec.suitSet === w) fresh = rec.winningCard; // already in front of them, as the card that set the suit
  const kept = all.filter((c) => countsFor(state.params, mine, c));
  const pile = w === -1 ? state.row.kept : state.piles[w];
  pile.push(...kept.filter((c) => c !== fresh));
  toBack.push(...all.filter((c) => !kept.includes(c)));
  rec.kept = kept;
  rec.keptBy = w;
  if (events) events.push({ type: 'kept', ...at, cards: [...kept], keptCount: pile.length + (w !== -1 && state.firstWins[w] ? 1 : 0), row: true });
}

/** Per-round measures (spec N1), from the round's trick records and the reckoning. */
function roundMeasures(state, rk) {
  const tr = state.tricks;
  const suits = state.suits.filter((s) => s !== null);
  const emptied = tr.find((t) => t.restock !== null && t.stockAfter === 0);
  return {
    pandaTricks: tr.filter((t) => t.byPanda).length,
    pandaTrumpWins: tr.filter((t) => t.byPanda && t.byTrump).length,
    pandaSitOuts: tr.filter((t) => t.pandaSatOut).length,
    feedingLeads: tr.filter((t) => t.fed).length,
    feedingLeadsPandaWon: tr.filter((t) => t.fed && t.byPanda).length,
    curios: rk.seats.reduce((a, s) => a + s.curioCount, 0),
    zeroScoreSeats: rk.scores.filter((x) => x === 0).length,
    noSuitSeats: state.suits.filter((s) => s === null).length,
    sharedSuit: new Set(suits).size !== suits.length,
    stockOutTrick: emptied ? emptied.n : null,
    restocksDenied: tr.filter((t) => t.noRestock === 'stock-empty').length,
    counterEmptyTrick: (tr.find((t) => t.pandaReason === 'empty-counter') || { n: null }).n,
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
    curioCounts: rk.seats.map((s) => s.curioCount),
    trump: state.trump,
    trumpCard: state.trumpCard,
    counterLeft: [...state.counter], // already face up (Q5)
    stockLeftCount: state.stock.length, // the stock is not turned up (Q5)
    backRoomCount: state.backRoom.length,
    ...(rk.panda ? { panda: rk.panda } : {}),
    measures: rm,
    tricks: state.tricks,
  };
  for (let s = 0; s < n; s++) { state.totals[s] += rk.scores[s]; state.curioTotals[s] += rec.curioCounts[s]; }
  m.rounds++;
  if (rm.stockOutTrick !== null) m.stockOutRounds++;
  if (rm.counterEmptyTrick !== null) m.counterEmptyRounds++;
  m.zeroScoreSeatRounds += rm.zeroScoreSeats;
  m.noSuitSeatRounds += rm.noSuitSeats;
  if (rm.sharedSuit) m.sharedSuitRounds++;
  state.roundLog.push(rec);
  state.tricks = [];
  state.toAct = null;
  if (events) {
    const { tricks, ...summary } = rec;
    events.push({ type: 'round-end', roundNo: state.roundNo, scores: [...rk.scores], totals: [...state.totals], curioTotals: [...state.curioTotals], record: JSON.parse(JSON.stringify(summary)) });
  }
  state.roundNo++;
  if (state.roundNo >= state.params.roundsPerGame) {
    state.phase = 'over';
    state.toAct = null;
    state.result = gameResult(state);
    if (events) events.push({ type: 'game-end', ...JSON.parse(JSON.stringify(state.result)) });
    return;
  }
  dealRound(state, events); // R2.6: everything gathered and reshuffled
}
