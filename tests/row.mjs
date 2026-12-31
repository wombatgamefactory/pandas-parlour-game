// row.mjs - the panda's cards in a row, the standard game (PANDA_ROW): the deal, his play, keeping and scoring, what is hidden, and a replay of
// hands played by an independent Python version of the same rules.

import fs from 'node:fs';
import {
  startGame, createGame, applyAction, getValidActions, trickWinner, viewFor, determinise, makeRng, cardSuit, cardValue, rulesCode,
  DEFAULT_RULES, CONSTANTS, SUITS, cardPoints, noTrickPoints, rowScores, rowSuit, fullDeck, rngNext, gameResult,
} from '../src/engine/index.js';
import { getBot } from '../src/bots/index.js';
import { pruneEquivalent } from '../src/bots/hard.js';
import { boardFromState, buildFrames, sameBoard } from '../src/ui/board.js';
import { previewCard } from '../src/ui/preview.js';
import { previewText, describeUi, trickSentence, stepText, tiebreakText } from '../src/ui/text.js';
import { ROW_EXAMPLE } from '../src/ui/row-landing.js';
import { suite, same, conservation, cards } from './lib.mjs';

const { check, done } = suite('row');
const ROW = { PANDA_ROW: 'on' };
const FIVES = { ...ROW, FIVES: 'all' }; // the +5s and -5s count for whoever wins them
const HAND = 12;

// ---------- the deal ----------
for (const n of [2, 3, 4]) {
  const st = createGame({ seed: 5, players: n, rules: ROW });
  const all = [...st.hands.flat(), ...st.counter, ...st.stock];
  check(`${n} players: 60 cards up to 15, 12 each, 12 face up for the panda, ${24 - (n - 2) * 12} set aside`,
    all.length === 60 && new Set(all).size === 60 && all.filter((c) => cardValue(c) === 15).length === 4
    && st.hands.every((h) => h.length === HAND) && st.counter.length === HAND && st.stock.length === 24 - (n - 2) * 12);
}
check('his suit is the one he has most of, then the one with the highest card, then the one furthest left, and it is trumps', (() => {
  const suitOf = (x) => rowSuit(cards(x)).suit;
  if (suitOf('T1 T2 T3 W15 W14 P9') !== 'teapot' || suitOf('T1 T9 W3 W8 P15') !== 'teapot' || suitOf('T1 T9 W3 W10 P15') !== 'watch') return false;
  if (rowSuit(cards('W1 T9 P2 W9 T3 P4')).suit !== 'teapot' || !same(rowSuit(cards('W1 T9 P2 W9 T3 P4')).level.map((x) => x.suit), ['watch', 'pen'])) return false; // two 9s: the Teapot is further left
  for (let s = 0; s < 80; s++) {
    const st = createGame({ seed: s, players: 3, rules: ROW });
    const count = (x) => st.counter.filter((c) => cardSuit(c) === x).length;
    const most = Math.max(...SUITS.map(count));
    const level = SUITS.filter((x) => count(x) === most);
    const top = Math.max(...st.counter.filter((c) => level.includes(cardSuit(c))).map(cardValue));
    if (st.row.suit !== st.trump || st.trump !== cardSuit(st.counter.find((c) => level.includes(cardSuit(c)) && cardValue(c) === top))) return false;
  }
  return true;
})());
check('it is the standard game; the earlier one is dealt exactly as before for the same seed', (() => {
  const a = createGame({ seed: 9, players: 3, rules: { PANDA_ROW: 'off' } });
  return createGame({ seed: 9, players: 3 }).row !== null && a.row === null && a.counter.length === CONSTANTS.COUNTER_SIZE && a.hands[0].length === 12 && !a.hands.flat().some((c) => cardValue(c) > 12);
})());
check('rules codes: std; a switch of the earlier game chooses that game; the earlier game is row-off, then its own switches', rulesCode(DEFAULT_RULES) === 'std' && rulesCode({ ...DEFAULT_RULES, PANDA_TRUMPS: 'off', CURIO: '3' }) === 'row-off+pt-off+cur-3' && createGame({ seed: 1, players: 3, rules: { CURIO: '3' } }).row === null && rulesCode({ ...DEFAULT_RULES, FIVES: 'all' }) === 'fives-all' && rulesCode({ ...DEFAULT_RULES, PANDA_ROW: 'off', FIVES: 'all' }) === 'row-off' && rulesCode({ ...DEFAULT_RULES, PANDA_ROW: 'off' }) === 'row-off' && rulesCode({ PANDA_TRUMPS: 'off', CURIO: '3', PANDA_ROW: 'off' }) === 'row-off+pt-off+cur-3');

// ---------- points ----------
check('points: each 14 is +5, each 2 is -5, every other card 1', fullDeck(15).every((c) => cardPoints(c) === ({ 14: 5, 2: -5 }[cardValue(c)] || 1)));
check('no tricks: double his total, shared evenly, fractions ignored, below zero too',
  noTrickPoints(7, 1) === 14 && noTrickPoints(7, 2) === 7 && noTrickPoints(7, 3) === 4 && noTrickPoints(-4, 1) === -8 && noTrickPoints(-4, 3) === -2 && Object.is(noTrickPoints(-1, 3), 0) && noTrickPoints(5, 0) === 0);

// ---------- the Python replay ----------
const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/row-python.json', import.meta.url), 'utf8'));
let tricks = 0;
const wrong = [];
for (const [i, f] of fixtures.entries()) {
  const { state: st } = startGame({
    seed: i, players: f.n, rules: f.fives ? FIVES : ROW, firstDealer: (f.leader + f.n - 1) % f.n, manualSeats: [0, 1, 2, 3].slice(0, f.n),
    deals: [{ hands: f.hands, counter: f.row, stock: f.aside }],
  });
  if (st.trump !== f.trump) wrong.push(`hand ${i}: trumps`);
  f.tricks.forEach((t, k) => {
    let events = [];
    for (const c of t.plays) events = events.concat(applyAction(st, { type: 'play', card: c }));
    const won = events.find((e) => e.type === 'trick-won');
    const rec = (k === f.tricks.length - 1 ? st.roundLog[0].tricks : st.tricks)[k];
    if (rec.panda !== t.panda || rec.panda !== f.row[k] || won.winner !== t.winner || rec.nextLeader !== t.next) wrong.push(`hand ${i} trick ${k + 1}`);
    tricks++;
  });
  const r = st.roundLog[0];
  if (!same(r.scores, f.scores) || r.panda.score !== f.panda_score || !same(r.seats.map((x) => x.suit), f.suits)) wrong.push(`hand ${i}: ${r.scores} for ${f.scores}, panda ${r.panda.score} for ${f.panda_score}`);
}
const none = fixtures.filter((f) => f.suits.includes(null));
check(`${fixtures.length} hands (${tricks} tricks; ${none.length} with a player on no tricks) play out as in the Python version: his card, the winner, who leads, every suit and score`,
  wrong.length === 0 && tricks > 1000 && none.length > 30 && none.some((f) => f.suits.filter((s) => s === null).length > 1) && none.some((f) => f.panda_score < 0) && fixtures.filter((f) => f.fives).length >= 60, wrong.slice(0, 5).join('; '));

// ---------- whole games: nothing lost, nothing leaked, scores counted again from the tricks ----------
let bad = null; let games = 0; let minus = 0; let noTricks = 0;
for (const n of [2, 3, 4]) {
  for (let s = 0; s < 50; s++) {
    const all5 = s >= 30;
    const st = createGame({ seed: `w${s}`, players: n, rules: all5 ? FIVES : ROW });
    const rng = makeRng(`r${s}`);
    while (st.toAct !== null) {
      const v = viewFor(st, st.toAct);
      const hidden = [...st.hands.flatMap((h, q) => (q === st.toAct ? [] : h)), ...st.stock];
      const text = JSON.stringify({ ...v, roundLog: [] });
      if (hidden.some((c) => text.includes(`"${c}"`))) bad = bad || `seed ${s}: a hidden card in the view`;
      const world = determinise(v, rng);
      const c1 = conservation(world); if (!c1.ok) bad = bad || `determinise: ${c1.problem}`;
      if (!same(world.row, st.row) || !same(world.piles.map((p) => [...p].sort()), st.piles.map((p) => [...p].sort()))) bad = bad || 'determinise: kept cards';
      applyAction(st, getBot('easy').chooseAction(v, rng));
      const c2 = conservation(st); if (!c2.ok) bad = bad || c2.problem;
      if (!same(JSON.parse(JSON.stringify(st)), st)) bad = bad || 'not plain JSON';
    }
    for (const r of st.roundLog) {
      const suit = { [-1]: r.trump }; const pts = {};
      for (const t of r.tricks) {
        const all = [...t.plays.map((p) => p.card), t.panda];
        if (suit[t.winner] === undefined) suit[t.winner] = cardSuit(t.winningCard);
        for (const c of all) if (cardSuit(c) === suit[t.winner] || (all5 && [2, 14].includes(cardValue(c)))) pts[t.winner] = (pts[t.winner] || 0) + ({ 14: 5, 2: -5 }[cardValue(c)] || 1);
      }
      const out = r.scores.map((_, q) => q).filter((q) => suit[q] === undefined);
      const p = pts[-1] || 0;
      if ((r.panda.score || 0) !== p) bad = bad || `the panda scored ${r.panda.score}, not ${p}`;
      r.scores.forEach((x, q) => {
        const want = suit[q] === undefined ? Math.trunc((2 * p) / out.length) + 0 : pts[q];
        if (x !== want) bad = bad || `seat ${q} scored ${x}, not ${want}`;
        if (x < 0) minus++;
      });
      noTricks += out.length;
    }
    if (gameResult(st).tiebreakUsed) bad = bad || 'a tiebreak was used';
    games++;
  }
}
check(`${games} random games: every card in one place, views hide hands and the cards set aside, the scores add up again from the tricks (${minus} below zero, ${noTricks} with no tricks)`, bad === null && minus > 20 && noTricks > 5, bad);
check('a tie on the top total is a shared win, and says so', (() => {
  const r = gameResult({ n: 3, totals: [4, 9, 9], curioTotals: [0, 0, 0], row: { suit: null, kept: [] }, roundLog: [], measures: { tricks: 36 } });
  return same(r.winners, [1, 2]) && r.shared && tiebreakText(r, ['Charles', 'Loretta', 'Jean']) === 'Loretta and Jean tied on 9, so the win is shared.';
})());
check('Hard never treats a 2 and a 3, or a 13 and a 14, as the same card', (() => {
  const hand = ['pen-2', 'pen-3', 'pen-4', 'pen-13', 'pen-14', 'pen-15'];
  const v = { hand, params: { deckRanks: 15 }, seen: fullDeck(15).filter((c) => !hand.includes(c)), counter: [], trick: null, row: {} };
  return same(pruneEquivalent(v, hand.map((card) => ({ type: 'play', card }))).map((a) => a.card), ['pen-2', 'pen-3', 'pen-14', 'pen-15']);
})());

// ---------- the example in How to play ----------
check('How to play: its tricks and its scores follow the rules, and each leader is the one who should lead', (() => {
  const seats = ['Charles', 'Loretta', 'Jean'];
  const kept = [[], [], []]; const suits = [null, null, null]; const panda = { suit: ROW_EXAMPLE.trump, kept: [] };
  let lead = null;
  for (const t of ROW_EXAMPLE.tricks) {
    if (lead !== null && t.plays[0][0] !== lead) return false;
    const led = cardSuit(t.plays[0][1]);
    const r = trickWinner(t.plays.map(([who, c]) => ({ seat: seats.indexOf(who), card: c })), t.panda, led, ROW_EXAMPLE.trump);
    if ((r.winner === -1 ? 'panda' : seats[r.winner]) !== t.winner) return false;
    const all = [...t.plays.map(([, c]) => c), t.panda];
    if (r.winner === -1) { panda.kept.push(...all.filter((c) => cardSuit(c) === panda.suit)); } else {
      suits[r.winner] = suits[r.winner] || cardSuit(r.card); kept[r.winner].push(...all.filter((c) => cardSuit(c) === suits[r.winner]));
    }
    lead = seats[r.winner === -1 ? r.bestSeat : r.winner];
  }
  // nobody plays off suit while a later trick shows them holding the suit that was led
  for (const [i, t] of ROW_EXAMPLE.tricks.entries()) {
    const led = cardSuit(t.plays[0][1]);
    for (const [who, c] of t.plays) if (cardSuit(c) !== led && ROW_EXAMPLE.tricks.slice(i + 1).some((u) => u.plays.some(([w, d]) => w === who && cardSuit(d) === led))) return false;
  }
  const sc = rowScores(suits, kept, panda.kept);
  return same({ panda: sc.panda, Charles: sc.seats[0], Loretta: sc.seats[1], Jean: sc.seats[2] }, ROW_EXAMPLE.scores);
})());

// ---------- the table model ----------
check('walking the events over the table gives the live table, every sentence is complete, and every hint comes true', (() => {
  const names = ['Charles', 'You', 'Jean', 'Alan'];
  for (const n of [2, 3, 4]) {
    for (let s = 0; s < 15; s++) {
      const { state: st } = startGame({ seed: `t${s}`, players: n, rules: s % 3 ? ROW : FIVES });
      const rng = makeRng(`t${s}`);
      let b = boardFromState(st, [0]);
      while (st.toAct !== null) {
        const acts = getValidActions(st);
        const a = acts[Math.floor(rngNext(rng) * acts.length)];
        const hint = previewCard(st, a.card);
        const text = previewText(hint, names);
        const ev = applyAction(st, a);
        const frames = buildFrames(b, ev, { names, describe: describeUi, trickText: trickSentence, liveHands: (q) => st.hands[q] });
        b = frames[frames.length - 1].board;
        if (!sameBoard(b, boardFromState(st, [0]))) return false;
        const steps = frames.flatMap((f) => f.board.steps.map((x) => stepText(x, { names, winner: -1, suits: f.board.suits, curioValue: 2, row: true }) || ''));
        const words = [text, ...frames.map((f) => f.log || ''), ...steps].join(' ');
        if (/undefined|null|NaN|You (keeps|wins|leads)|curio|counter|restock/.test(words)) { console.log(words); return false; }
        const won = ev.find((e) => e.type === 'trick-won');
        const kept = ev.find((e) => e.type === 'kept');
        if (won && hint.final && (hint.winnerSeat !== won.winner || hint.points !== kept.cards.reduce((x, c) => x + cardPoints(c), 0))) return false;
      }
    }
  }
  return true;
})());
done();
