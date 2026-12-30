// walk.mjs - the walking panda (PANDA_WALKS): his jobs, the bells, scoring, what is hidden, and a replay of hands played
// by an independent Python version of the same rules.

import fs from 'node:fs';
import {
  startGame, createGame, applyAction, getValidActions, trickWinner, viewFor, determinise, makeRng, cardSuit, cardValue, rulesCode,
  DEFAULT_RULES, CONSTANTS, countBells, fullDeck, rngNext,
} from '../src/engine/index.js';
import { getBot } from '../src/bots/index.js';
import { boardFromState, buildFrames, sameBoard } from '../src/ui/board.js';
import { previewCard } from '../src/ui/preview.js';
import { previewText, describeUi, trickSentence } from '../src/ui/text.js';
import { WALK_EXAMPLE } from '../src/ui/walk-landing.js';
import { suite, same, card, cards, conservation } from './lib.mjs';

const { check, done } = suite('walk');
const WALK = { PANDA_WALKS: 'on' };
const plays = (s) => cards(s).map((c, seat) => ({ seat, card: c }));
const who = (s, panda, job, trump = 'pen') => { const p = plays(s); return trickWinner(p, card(panda), cardSuit(p[0].card), trump, job).winner; };

// ---------- who gets his card ----------
check('Best: the highest card of the led suit', who('T4 T9 T2', 'W3', 'best') === 1);
check('Best: a trump beats it', who('T4 T9 P1', 'W3', 'best') === 2);
check('Best: his own card can win, and he keeps it', who('T4 T9 T2', 'T10', 'best') === -1 && who('T4 T9 T2', 'P1', 'best') === -1);
check('Lowest: the lowest card of the led suit', who('T4 T9 T2', 'W1', 'lowest') === 2);
check('Lowest: trumps and other suits do not count', who('T4 P1 W1', 'P2', 'lowest') === 0);
check('Lowest: his own card counts when it is of the led suit', who('T4 T9 T2', 'T1', 'lowest') === -1);
check('Second best: the runner-up by the normal rules', who('T4 T9 T2', 'W3', 'second') === 0 && who('T4 T9 P1', 'W3', 'second') === 1);
check('Second best: his own card can come between, and he keeps it', who('T4 T9 T2', 'T6', 'second') === -1);
check('Second best: beat every player but not him, and it is yours', who('T4 T9 T2', 'T12', 'second') === 1);
check('Second best: with one card in the running, that one gets it', who('T4 W9 U2', 'W3', 'second') === 0);
check('Bells: one on each 1, 2 and 3', countBells(cards('T1 T2 T3 T4 P12')) === 3);

// ---------- the deal ----------
for (const n of [2, 3, 4]) {
  const st = createGame({ seed: 5, players: n, rules: WALK });
  check(`${n} players: ${{ 2: 14, 3: 10, 4: 8 }[n]} cards each, six places, two of each job, he starts at the first`,
    st.hands.every((h) => h.length === { 2: 14, 3: 10, 4: 8 }[n]) && st.counter.length === 6 && st.walk.pos === 0
    && same([...st.walk.jobs].sort(), ['best', 'best', 'lowest', 'lowest', 'second', 'second']));
}
check('the jobs are shuffled again each round', (() => {
  const seen = new Set();
  for (let s = 0; s < 20; s++) seen.add(createGame({ seed: s, players: 3, rules: WALK }).walk.jobs.join());
  return seen.size > 8;
})());
check('the standard game is dealt exactly as before for the same seed', (() => {
  const a = createGame({ seed: 9, players: 3 });
  return a.walk === null && a.counter.length === CONSTANTS.COUNTER_SIZE && a.hands[0].length === 12;
})());
check('its rules code is walk-on, whatever the other switches say', rulesCode({ ...DEFAULT_RULES, ...WALK }) === 'walk-on' && rulesCode({ PANDA_TRUMPS: 'off', CURIO: '3', PANDA_WALKS: 'on' }) === 'walk-on');

// ---------- the Python replay ----------
const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/walk-python.json', import.meta.url), 'utf8'));
let tricks = 0;
const wrong = [];
for (const [i, f] of fixtures.entries()) {
  const { state: st } = startGame({
    seed: i, players: f.n, rules: WALK, firstDealer: (f.leader + f.n - 1) % f.n, manualSeats: [0, 1, 2, 3].slice(0, f.n),
    deals: [{ hands: f.hands, counter: f.counter, stock: f.stock, jobs: f.jobs }],
  });
  if (st.trump !== f.trump) wrong.push(`hand ${i}: trumps`);
  f.tricks.forEach((t, k) => {
    let events = [];
    for (const c of t.plays) events = events.concat(applyAction(st, { type: 'play', card: c }));
    const won = events.find((e) => e.type === 'trick-won');
    const last = k === f.tricks.length - 1;
    const rec = (last ? st.roundLog[0].tricks : st.tricks)[k];
    const now = last ? st.roundLog[0].scores : null;
    const ok = rec.panda === t.panda && won.winner === t.taker && rec.nextLeader === t.next && (last ? same(now, t.scores) : st.walk.pos === t.pos);
    if (!ok) wrong.push(`hand ${i} trick ${k + 1}`);
    tricks++;
  });
}
check(`${fixtures.length} hands (${tricks} tricks) play out as in the Python version: his card, who takes it, who leads, where he walks, the scores`, wrong.length === 0 && tricks > 500, wrong.slice(0, 5).join('; '));

// ---------- whole games: nothing lost, nothing leaked ----------
let bad = null; let games = 0; let emptyPlace = false;
for (const n of [2, 3, 4]) {
  for (let s = 0; s < 40; s++) {
    const st = createGame({ seed: `w${s}`, players: n, rules: WALK });
    const rng = makeRng(`r${s}`);
    while (st.toAct !== null) {
      const v = viewFor(st, st.toAct);
      const hidden = [...st.hands.flatMap((h, q) => (q === st.toAct ? [] : h)), ...st.stock];
      const text = JSON.stringify({ ...v, roundLog: [] });
      if (hidden.some((c) => text.includes(`"${c}"`))) bad = bad || `seed ${s}: a hidden card in the view`;
      if (!st.trick && st.counter.some((c) => c === null)) emptyPlace = true;
      const world = determinise(v, rng);
      const c1 = conservation(world); if (!c1.ok) bad = bad || `determinise: ${c1.problem}`;
      applyAction(st, getBot('easy').chooseAction(v, rng));
      const c2 = conservation(st); if (!c2.ok) bad = bad || c2.problem;
      if (!same(JSON.parse(JSON.stringify(st)), st)) bad = bad || 'not plain JSON';
    }
    for (const r of st.roundLog) {
      for (const x of r.seats) {
        const want = x.curios.reduce((a, c) => a + (cardSuit(c) === cardSuit(x.curios[0]) ? 3 : 1), 0);
        if (x.score !== want || (x.curios.length ? x.suit !== cardSuit(x.curios[0]) : x.suit !== null)) bad = bad || `score ${x.score} for ${x.curios}`;
      }
    }
    games++;
  }
}
check(`${games} random games: every card in one place, views hide hands and stock, first card sets the suit, 3 and 1 points`, bad === null, bad);
check('there is a card at every place before every lead', !emptyPlace);

// ---------- the example in How to play ----------
check('How to play: its four tricks follow the rules (who takes it, the bells, the next leader, where he walks)', WALK_EXAMPLE.tricks.every((t, i) => {
  const names = t.plays.map(([who]) => who);
  const r = trickWinner(t.plays.map(([, c], s) => ({ seat: s, card: c })), t.panda, cardSuit(t.plays[0][1]), WALK_EXAMPLE.trump, t.job);
  const next = WALK_EXAMPLE.tricks[i + 1];
  const leads = names[r.winner === -1 ? r.bestSeat : r.winner];
  return (r.winner === -1 ? 'panda' : names[r.winner]) === t.taker && countBells([...t.plays.map(([, c]) => c), t.panda]) === t.bells
    && (!next || (next.place === (t.place + t.bells) % 6 && next.plays[0][0] === leads));
}));

// ---------- the table model ----------
check('walking the events over the table gives the live table, and every sentence is complete', (() => {
  const names = ['Charles', 'Loretta', 'Jean', 'Alan'];
  for (const n of [2, 3, 4]) {
    for (let s = 0; s < 15; s++) {
      const { state: st } = startGame({ seed: `t${s}`, players: n, rules: WALK });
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
        if (/undefined|null|NaN/.test(text + frames.map((f) => f.log || '').join(' '))) return false;
        const won = ev.find((e) => e.type === 'trick-won');
        if (won && hint.final && (hint.winnerSeat !== won.winner || (hint.walk.to !== (ev.find((e) => e.type === 'panda-walks') || { to: hint.walk.to }).to))) return false;
      }
    }
  }
  return true;
})());

check('every card of the deck can be read by value', fullDeck().every((c) => cardValue(c) >= 1));
done();
