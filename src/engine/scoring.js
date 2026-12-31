// scoring.js - the round reckoning and the game result: totals, ranking, shared wins.
//
// Round score (row.js): the points on the cards you kept, which can be below zero; with no trick won, double the panda's total,
// split between everyone who won none. Game: the highest total wins; a tie is a shared win.

import { rowScores } from './row.js';

/**
 * The reckoning of a round that has just ended.
 * @param {object} state  at the moment the round ends (every card still in place)
 * @returns {{ seats: {seat:number, suit:string|null, firstWin:string|null, kept:number, score:number, cards:string[], noTricks:boolean}[],
 *   scores:number[], panda: {suit:string, cards:string[], score:number, sharers:number} }}
 */
export function reckonRound(state) {
  const cards = state.suits.map((_, s) => [...(state.firstWins[s] ? [state.firstWins[s]] : []), ...state.piles[s]]);
  const sc = rowScores(state.suits, cards, state.row.kept);
  const seats = state.suits.map((suit, s) => ({ seat: s, suit, firstWin: state.firstWins[s], kept: cards[s].length, score: sc.seats[s], cards: cards[s], noTricks: suit === null }));
  return { seats, scores: sc.seats, panda: { suit: state.row.suit, cards: [...state.row.kept], score: sc.panda, sharers: sc.sharers } };
}

/**
 * The result of a finished game (also usable mid-game as a provisional standing).
 * @returns {{
 *   totals: number[], roundScores: number[][], winners: number[], shared: boolean, tiebreakUsed: boolean, tiedOnTotal: number[],
 *   ranking: {seat:number, total:number, tricks:number, rank:number}[],
 *   winningScore: number, margin: number, rounds: number, tricks: number }}
 *   winners: seats that win (more than one = shared win). tiebreakUsed: always false, there is no tiebreak.
 *   margin: top total minus the next-best total (0 on a tie). ranking: by total; equal totals = equal rank.
 */
export function gameResult(state) {
  const totals = [...state.totals];
  const top = Math.max(...totals);
  const winners = totals.map((t, s) => (t === top ? s : -1)).filter((s) => s >= 0);
  const seats = totals.map((_, s) => s);
  const ranking = [...seats].sort((a, b) => totals[b] - totals[a] || a - b)
    .map((s) => ({ seat: s, total: totals[s], tricks: state.measures.tricksWon[s], rank: 1 + seats.filter((o) => totals[o] > totals[s]).length }));
  const sorted = [...totals].sort((a, b) => b - a);
  return {
    totals,
    roundScores: state.roundLog.map((h) => [...h.scores]),
    winners,
    shared: winners.length > 1,
    tiebreakUsed: false,
    tiedOnTotal: winners,
    ranking,
    winningScore: top,
    margin: sorted.length > 1 ? sorted[0] - sorted[1] : 0,
    rounds: state.roundLog.length,
    tricks: state.measures.tricks,
  };
}
