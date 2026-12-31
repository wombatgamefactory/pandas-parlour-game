// scoring.js - the round reckoning and the game result: totals, ranking, tiebreak, shared wins.
//
// Round score (R7.1, R7.2): 1 point per card kept (the face-up first winning card included) plus
// CURIO (2, or 3 under RV2) per curio. Nothing is ever subtracted. Cards on the counter, in the stock or
// in the back room score for nobody (R7.3).
// The panda's cards in a row (RV3, row.js): the points on the cards you kept, which can be below zero; with no trick won, double
// the panda's total, split between everyone who won none. There are no curios, so a tie at the end is a shared win.
// Game (R8.1, R8.2): the highest total wins; among those tied on it, the most curios over the whole game
// wins; still tied = a shared win.

import { rowScores } from './row.js';

/**
 * The reckoning of a round that has just ended (R7.1, R7.4).
 * @param {object} state  at the moment the round ends (every card still in place)
 * @returns {{ seats: {seat:number, suit:string|null, firstWin:string|null, kept:number, keptPoints:number,
 *   curios:string[], curioCount:number, curioPoints:number, score:number}[], scores:number[] }}
 */
export function reckonRound(state) {
  const { suitCardValue, curioValue } = state.params;
  if (state.row) return reckonRow(state);
  const seats = state.suits.map((suit, s) => {
    const kept = (state.firstWins[s] ? 1 : 0) + state.piles[s].length;
    const curios = [...state.curios[s]];
    const keptPoints = kept * suitCardValue;
    const curioPoints = curios.length * curioValue;
    return { seat: s, suit, firstWin: state.firstWins[s], kept, keptPoints, curios, curioCount: curios.length, curioPoints, score: keptPoints + curioPoints };
  });
  return { seats, scores: seats.map((x) => x.score) };
}

/** The reckoning with the panda's cards in a row: the same shape, plus each seat's `cards` and `noTricks`, and the panda's own count. */
function reckonRow(state) {
  const cards = state.suits.map((_, s) => [...(state.firstWins[s] ? [state.firstWins[s]] : []), ...state.piles[s]]);
  const sc = rowScores(state.suits, cards, state.row.kept);
  const seats = state.suits.map((suit, s) => ({
    seat: s, suit, firstWin: state.firstWins[s], kept: cards[s].length, keptPoints: suit === null ? 0 : sc.seats[s],
    curios: [], curioCount: 0, curioPoints: 0, score: sc.seats[s], cards: cards[s], noTricks: suit === null,
  }));
  return { seats, scores: sc.seats, panda: { suit: state.row.suit, cards: [...state.row.kept], score: sc.panda, sharers: sc.sharers } };
}

/**
 * The result of a finished game (also usable mid-game as a provisional standing).
 * @returns {{
 *   totals: number[], roundScores: number[][], curioTotals: number[],
 *   winners: number[], shared: boolean, tiebreakUsed: boolean, tiedOnTotal: number[],
 *   ranking: {seat:number, total:number, curios:number, rank:number}[],
 *   winningScore: number, margin: number, rounds: number, tricks: number }}
 *   winners: seats that win (more than one = shared win).
 *   tiebreakUsed: the curio count separated (some of) the players tied on the top total.
 *   margin: top total minus the next-best total (0 on a tie).
 *   ranking: by total, then curios, most first; equal on both = equal rank (R8.3).
 */
export function gameResult(state) {
  const n = state.n;
  const totals = [...state.totals];
  const curios = [...state.curioTotals];
  const top = Math.max(...totals);
  const tied = totals.map((t, s) => (t === top ? s : -1)).filter((s) => s >= 0);
  let winners = tied;
  if (tied.length > 1) {
    const most = Math.max(...tied.map((s) => curios[s]));
    winners = tied.filter((s) => curios[s] === most); // still tied -> shared (R8.2)
  }
  const better = (a, b) => totals[a] > totals[b] || (totals[a] === totals[b] && curios[a] > curios[b]);
  const seats = Array.from({ length: n }, (_, s) => s);
  const ranking = [...seats]
    .sort((a, b) => totals[b] - totals[a] || curios[b] - curios[a] || a - b)
    .map((s) => ({ seat: s, total: totals[s], curios: curios[s], rank: 1 + seats.filter((o) => better(o, s)).length }));
  const sorted = [...totals].sort((a, b) => b - a);
  return {
    totals,
    roundScores: state.roundLog.map((h) => [...h.scores]),
    curioTotals: curios,
    winners,
    shared: winners.length > 1,
    tiebreakUsed: winners.length < tied.length,
    tiedOnTotal: tied,
    ranking,
    winningScore: top,
    margin: n > 1 ? sorted[0] - sorted[1] : 0,
    ...(state.row ? { noTiebreak: true } : {}), // the row: no curios, so a tie is shared
    rounds: state.roundLog.length,
    tricks: state.measures.tricks,
  };
}
