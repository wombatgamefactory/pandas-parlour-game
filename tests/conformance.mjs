// conformance.mjs - replays the Python fixtures (tests/fixtures/python-conformance-<setting>-<n>p.json, made by a
// generator kept OUTSIDE the repo that drives the original Python simulator unchanged, with random legal play,
// whole games at 2-4 players on the 48-card deck, under the standard rules (trumps from the highest card on the counter),
// each Playtest switch alone and both together)
// through the JS engine over the same fixed deals, and requires identical results:
//   * at every decision: the seat to act (R2.4 first leader, R5.3 clockwise, R5.8 / R4.8 next leader) and the
//     card legal for the JS engine (R5.1, R5.3);
//   * per trick: the panda's card or none (R4.3-R4.5, RV1), the winner (R5.5), the next leader (R4.8, R5.8),
//     the curio (R6.3), the restocked card (R4.9, R4.10), the trump suit after the trick (R4.6: the suit fixed at
//     the deal, R3.1 step 5, and unchanged by anything), the counter;
//   * per round and seat: the suit (R6.1), the cards kept of that suit (R6.2), the curios and the score
//     (R7.1, R7.2, RV2);
//   * per game: the totals, the curios and the winners after the curio tiebreak (R8.1, R8.2).
// Every game is replayed twice: every card an explicit action (learner style, all checks above), and with forced
// cards auto-played (the same results). Python seats = JS seats with firstDealer = n - 1 (D2); suit letters
// U W P T = umbrella, watch, pen, teapot.
// `node tests/conformance.mjs --dir=<folder>` replays another fixture folder (the larger run).
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure.

import './earlier-game.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGame, applyAction, getActionBlockReason } from '../src/engine/index.js';
import { suite } from './lib.mjs';

const { check, done } = suite('conformance');
const dirArg = process.argv.find((a) => a.startsWith('--dir='));
const DIR = dirArg ? dirArg.slice(6) : fileURLToPath(new URL('./fixtures/', import.meta.url));
const FILES = readdirSync(DIR).filter((f) => /^python-conformance-[a-z0-9-]+-\dp\.json$/.test(f)).sort();
const SUIT = { U: 'umbrella', W: 'watch', P: 'pen', T: 'teapot' };
const card = (x) => `${SUIT[x[0]]}-${x.slice(1)}`;
const cards = (s) => (s ? s.split(' ').map(card) : []);
const suitOf = (x) => (x === '-' ? null : SUIT[x]);
const opt = (x) => (x === '-' ? null : card(x));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let mismatches = 0;
const firstFew = [];
function bad(id, what) {
  mismatches++;
  if (firstFew.length < 12) firstFew.push(`${id}: ${what}`);
}

function deals(game) {
  return game.rounds.map((r) => ({ hands: r.hands.map(cards), counter: cards(r.counter), stock: cards(r.stock) }));
}

/** Learner-style replay with every check. Returns the number of decisions. */
function replayFull(fx, game) {
  const n = fx.n;
  const id = game.id;
  const { state } = startGame({ seed: id, players: n, rules: fx.rules, firstDealer: n - 1, deals: deals(game), manualSeats: Array.from({ length: n }, (_, s) => s) });
  let decisions = 0;
  for (let ri = 0; ri < game.rounds.length; ri++) {
    const r = game.rounds[ri];
    if (state.roundNo !== ri) { bad(id, `round ${ri}: engine is on round ${state.roundNo}`); return decisions; }
    if (state.dealer !== r.dealer || state.toAct !== r.leader) bad(id, `round ${ri}: dealer ${state.dealer} / leader ${state.toAct}, python ${r.dealer} / ${r.leader}`);
    if (state.trump !== suitOf(r.trump) || state.trumpCard === null || !state.counter.includes(state.trumpCard)) bad(id, `round ${ri}: trumps at the deal ${state.trump} (${state.trumpCard}), python ${r.trump}`);
    for (let ti = 0; ti < r.tricks.length; ti++) {
      const t = r.tricks[ti];
      const plays = cards(t.p);
      for (let k = 0; k < plays.length; k++) {
        const seat = (t.l + k) % n;
        if (state.toAct !== seat) { bad(id, `round ${ri} trick ${ti + 1}: seat to act ${state.toAct}, python ${seat}`); return decisions; }
        const action = { type: 'play', card: plays[k] };
        const why = getActionBlockReason(state, action);
        if (why) { bad(id, `round ${ri} trick ${ti + 1}: ${plays[k]} refused: ${why}`); return decisions; }
        applyAction(state, action);
        decisions++;
      }
      const rec = ri < state.roundLog.length ? state.roundLog[ri].tricks[ti] : state.tricks[ti];
      const got = { s: rec.panda, w: rec.winner, nl: rec.nextLeader, c: rec.curio, r: rec.restock, ca: rec.counterAfter };
      const want = { s: opt(t.s), w: t.w, nl: t.nl, c: opt(t.c), r: opt(t.r), ca: cards(t.ca) };
      if (!same(got, want)) bad(id, `round ${ri} trick ${ti + 1}: ${JSON.stringify(got)} v python ${JSON.stringify(want)}`);
      // The trump after this trick (R4.6): the suit fixed at the deal, whoever won.
      const trumpAfter = ri < state.roundLog.length ? state.roundLog[ri].trump : state.trump;
      if (trumpAfter !== suitOf(t.t) || rec.trumpAtStart !== suitOf(r.trump)) bad(id, `round ${ri} trick ${ti + 1}: trump ${trumpAfter} (at the start ${rec.trumpAtStart}) v python ${t.t}`);
    }
    const rec = state.roundLog[ri];
    if (!rec) { bad(id, `round ${ri} did not end`); return decisions; }
    const got = { suits: rec.seats.map((x) => x.suit), own: rec.seats.map((x) => x.kept), ncur: rec.curioCounts, score: rec.scores };
    const want = { suits: r.suits.map(suitOf), own: r.own, ncur: r.ncur, score: r.score };
    if (!same(got, want)) bad(id, `round ${ri}: ${JSON.stringify(got)} v python ${JSON.stringify(want)}`);
  }
  if (state.phase !== 'over' || !state.result) { bad(id, 'the game did not end'); return decisions; }
  const res = state.result;
  if (!same(res.totals, game.totals) || !same(res.curioTotals, game.curios) || !same(res.winners, game.winners)) {
    bad(id, `game: totals ${res.totals} curios ${res.curioTotals} winners ${res.winners} v python ${game.totals} / ${game.curios} / ${game.winners}`);
  }
  return decisions;
}

/** Replay with forced cards auto-played: a recorded card the engine already played itself is skipped. */
function replayAuto(fx, game) {
  const n = fx.n;
  const { state } = startGame({ seed: game.id, players: n, rules: fx.rules, firstDealer: n - 1, deals: deals(game) });
  let autos = 0;
  for (let ri = 0; ri < game.rounds.length; ri++) {
    const flat = game.rounds[ri].tricks.flatMap((t) => cards(t.p));
    for (let i = 0; i < flat.length; i++) {
      if (state.phase === 'over' || state.roundNo !== ri) { autos++; continue; }
      const playedSoFar = state.handSize * n - state.hands.reduce((a, h) => a + h.length, 0);
      if (i < playedSoFar) { autos++; continue; } // the engine played it as a forced card
      applyAction(state, { type: 'play', card: flat[i] });
    }
  }
  const res = state.result;
  if (!res || !same(res.totals, game.totals) || !same(res.winners, game.winners)) bad(game.id, 'auto-play replay gives a different result');
  return autos;
}

let games = 0; let rounds = 0; let decisions = 0; let autos = 0;
// Corner cases random play must reach (read from the fixtures; the replay above checked the engine on each).
const corner = { stockRanOut: 0, restockDenied: 0, counterEmptied: 0, trumpTie: 0, pandaTrumpsFirstTrick: 0, pandaTrumps: 0, overTrumpPanda: 0, noSuitSeat: 0, sharedSuit: 0 };
function coverRound(r) {
  const trump = r.trump;
  const ranks = r.counter.split(' ').map((x) => Number(x.slice(1)));
  if (ranks.filter((x) => x === Math.max(...ranks)).length > 1) corner.trumpTie++;
  r.tricks.forEach((t, i) => {
    const lead = t.p.split(' ')[0];
    const last = i === r.tricks.length - 1;
    if (t.s !== '-' && !last && t.r === '-') corner.restockDenied++;
    if (!t.ca) corner.counterEmptied++;
    if (i === 0 && t.w === -1 && t.s !== '-' && t.s[0] !== lead[0]) corner.pandaTrumpsFirstTrick++;
    if (t.w === -1 && t.s !== '-' && t.s[0] !== lead[0]) corner.pandaTrumps++;
    if (t.w >= 0 && t.s !== '-' && t.s[0] === trump && t.s[0] !== lead[0]) corner.overTrumpPanda++;
  });
  if (r.tricks.some((t, i) => t.r !== '-' && i < r.tricks.length - 1) && r.stock.split(' ').length === r.tricks.filter((t) => t.r !== '-').length) corner.stockRanOut++;
  if (r.suits.includes('-')) corner.noSuitSeat++;
  const set = r.suits.filter((x) => x !== '-');
  if (new Set(set).size !== set.length) corner.sharedSuit++;
}
const bySetting = {};
for (const f of FILES) {
  const fx = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
  const key = `${fx.setting} ${fx.n}p`;
  bySetting[key] = (bySetting[key] || 0) + fx.games.length;
  for (const game of fx.games) {
    games++;
    rounds += game.rounds.length;
    for (const r of game.rounds) coverRound(r);
    try { decisions += replayFull(fx, game); } catch (e) { bad(game.id, `full replay threw: ${e.message}`); }
    try { autos += replayAuto(fx, game); } catch (e) { bad(game.id, `auto replay threw: ${e.message}`); }
  }
}
const settings = new Set(Object.keys(bySetting).map((k) => k.split(' ')[0]));
check('conformance: fixtures cover std and every switch value at 2, 3 and 4 players', ['std', 'pt-off', 'cur-3', 'combo'].every((s) => settings.has(s))
  && [2, 3, 4].every((n) => Object.keys(bySetting).some((k) => k.endsWith(` ${n}p`))), Object.keys(bySetting).join(', '));
check(`conformance: ${games} games, ${rounds} rounds, ${decisions} decisions replay with zero mismatches (R2-R8, RV1-RV3)`, mismatches === 0 && games > 0, `${mismatches} mismatches: ${firstFew.join(' || ')}`);
check('conformance: the auto-play replays reach forced cards', autos > 0, `${autos}`);
check('conformance: the corner cases are reached (stock runs out, restock denied, counter empties, a tie for the highest card on the counter, the panda trumps in the first trick, he trumps, he is over-trumped, shared suits, a seat with no suit)',
  ['stockRanOut', 'restockDenied', 'counterEmptied', 'trumpTie', 'pandaTrumpsFirstTrick', 'pandaTrumps', 'overTrumpPanda', 'sharedSuit', 'noSuitSeat'].every((k) => corner[k] > 0), JSON.stringify(corner));
console.log(`  corners: ${Object.entries(corner).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log(`  ${FILES.length} files from ${DIR.replace(/\\/g, '/').split('/').slice(-2).join('/')}: ${games} games, ${rounds} rounds, ${decisions} decisions, ${autos} forced cards auto-played`);
done();
