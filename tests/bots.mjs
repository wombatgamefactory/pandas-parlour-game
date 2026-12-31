// bots.mjs - the bots: the registry, determinism, honesty (they only read their view), legality at every player count, Medium's
// habits on hand-built positions, Hard's search (candidates, reproducibility, timing, the Web Worker path) and strength checks
// (each level beats the one below it, with z-scores). Semantics: PERMANENTLY GREEN. Exit 1 on any failure.
//   node tests/bots.mjs            quick (about a minute)
//   node tests/bots.mjs --full     five times the strength games

import { createGame, applyAction, viewFor, legalActionsFromView, getActionBlockReason, makeRng, deriveSeed, fullDeck } from '../src/engine/index.js';
import { getBot, botLevels, registerBot } from '../src/bots/index.js';
import { searchAction, samplesFor, pruneEquivalent, HARD_WORLDS, HARD_MIN_WORLDS, HARD_MAX_ROLLOUTS } from '../src/bots/hard.js';
import { suite, position, play, same, cards, throws } from './lib.mjs';

const { check, done } = suite('bots');
const FULL = process.argv.includes('--full') ? 5 : 1;
const sameAction = (a, b) => a.type === b.type && a.card === b.card;
/** `hard-fast` is Hard with a two-world search: legality does not depend on the budget. */
const botOf = (level) => (level === 'hard-fast' ? { chooseAction: (view, rng) => searchAction(view, rng, { samples: 2 }).action } : getBot(level));

function playGame({ levels, seed, rounds = null }) {
  const players = levels.length;
  const st = createGame({ seed, players });
  if (rounds) st.params.roundsPerGame = rounds;
  const rngs = levels.map((_, s) => makeRng(deriveSeed(seed, 'bot', s)));
  const out = { bad: null, trace: [], st };
  while (st.toAct !== null) {
    const seat = st.toAct;
    const view = viewFor(st, seat);
    const before = JSON.stringify(view);
    const act = botOf(levels[seat]).chooseAction(view, rngs[seat]);
    if (JSON.stringify(view) !== before) out.bad = `${levels[seat]} changed its view`;
    if (!legalActionsFromView(view).some((a) => sameAction(a, act)) || getActionBlockReason(st, act) !== null) { out.bad = `${levels[seat]} chose ${JSON.stringify(act)}`; break; }
    out.trace.push(act.card);
    applyAction(st, act, { silent: true });
  }
  return out;
}

// ---------- the registry ----------
{
  const levels = botLevels();
  check('registry: easy, medium and hard are offered, and nothing else', same(levels.filter((l) => l.offered).map((l) => l.id), ['easy', 'medium', 'hard']));
  check('registry: an unknown level is refused with the known list; a bot needs an id and a chooseAction', throws(() => getBot('genius'), /Known:/) && throws(() => registerBot({ id: 'x' })));
}

// ---------- determinism, honesty, legality ----------
{
  const freeze = (x) => { if (x && typeof x === 'object') { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };
  const g = createGame({ seed: 77, players: 4 });
  const view = freeze(viewFor(g, g.toAct));
  check('the same view and the same random stream give the same card, from a frozen view', ['easy', 'medium', 'hard-fast', 'high', 'low'].every((id) => sameAction(botOf(id).chooseAction(view, { s: 5 }), botOf(id).chooseAction(view, { s: 5 }))));
  const r = { s: 9 };
  getBot('medium').chooseAction(view, r);
  check('Medium draws no random numbers', r.s === 9);
  const mixed = ['hard-fast', 'medium', 'easy', 'medium'];
  check('the same seed replays a whole mixed game card for card; another seed differs', same(playGame({ levels: mixed, seed: 'a' }).trace, playGame({ levels: mixed, seed: 'a' }).trace) && !same(playGame({ levels: mixed, seed: 'a' }).trace, playGame({ levels: mixed, seed: 'b' }).trace));
  let bad = null; let games = 0;
  for (const [level, count] of [['easy', 60], ['medium', 60], ['high', 60], ['low', 60], ['hard-fast', 8]]) for (const n of [2, 3, 4]) for (let i = 0; i < count; i++) { bad = bad || playGame({ levels: Array(n).fill(level), seed: `l${level}${n}${i}` }).bad; games++; }
  check(`${games} games: every card a bot plays is legal, and no bot changes its view`, bad === null, bad);
}

// ---------- Medium's habits ----------
{
  const med = (g, seat) => getBot('medium').chooseAction(viewFor(g, seat), { s: 1 }).card;
  const g1 = position({ hands: [cards('W9 W4 U3'), cards('U6 U1 U4'), cards('T1 T3 T5')], row: cards('W2 T9 T10'), suits: ['watch', 'umbrella', 'teapot'] });
  check('Medium leads low when the panda\'s next card is a -3', med(g1, 0) === 'umbrella-3' || med(g1, 0) === 'watch-4', med(g1, 0));
  const g2 = position({ hands: [cards('U5 W1'), cards('U9 U7'), cards('T1 T3')], row: cards('U2 T9'), suits: ['umbrella', 'umbrella', 'teapot'] });
  play(g2, 'U5');
  const g3 = position({ hands: [cards('U5 W1'), cards('U9 U3'), cards('T1 T3')], row: cards('U2 T9'), suits: [null, null, null] });
  play(g3, 'U5');
  check('Medium loses a trick that costs points when it can (U3, not U9, on a -3), and plays on when it cannot', med(g3, 1) === 'umbrella-3' && ['umbrella-7', 'umbrella-9'].includes(med(g2, 1)));
  const g4 = position({ hands: [cards('U5 W1'), cards('U14 U3'), cards('T1 T3')], row: cards('U8 T9'), suits: [null, 'umbrella', null] });
  play(g4, 'U5');
  check('Medium wins a trick worth having (U14 over the panda\'s +3)', med(g4, 1) === 'umbrella-14');
  const g5 = position({ hands: [cards('U9 W3'), cards('T2 T5'), cards('U1 W4')], row: cards('U4 T9'), suits: ['umbrella', 'teapot', 'watch'] });
  play(g5, 'U9');
  check('Medium gives its -3 to a rival who is winning, whatever their suit', med(g5, 1) === 'teapot-2');
}

// ---------- Hard ----------
{
  check('Hard: fewer worlds for more candidates, never above its cap', samplesFor(1) === HARD_WORLDS && samplesFor(1000) === HARD_MIN_WORLDS && [2, 5, 8, 12].every((c) => samplesFor(c) * c <= Math.max(HARD_MAX_ROLLOUTS, HARD_MIN_WORLDS * c)));
  const g = createGame({ seed: 31, players: 3 });
  const v = viewFor(g, g.toAct);
  const a = searchAction(v, { s: 3 }, { samples: 8 }); const b = searchAction(v, { s: 3 }, { samples: 8 });
  check('Hard: a search is reproducible, with one score per candidate', sameAction(a.action, b.action) && a.scores.length === a.candidates.length && same(a.scores, b.scores));
  const fake = (hand) => ({ hand, params: { deckRanks: 15 }, seen: fullDeck().filter((c) => !hand.includes(c)), counter: [], trick: null });
  const kept = (s) => { const hand = cards(s); return pruneEquivalent(fake(hand), hand.map((card) => ({ type: 'play', card }))).map((x) => x.card); };
  check('Hard: cards with nothing between them count as one, but never cards that score differently', same(kept('U3 U4 U5 W2'), cards('U3 W2')) && same(kept('P1 P2 P3 P7 P8 P9 P13 P14 P15'), cards('P1 P2 P3 P8 P9 P14 P15')));
  const posted = [];
  globalThis.self = { postMessage: (m) => posted.push(m) };
  await import('../src/kit/bot-worker.js');
  const ok = ['easy', 'medium', 'hard'].every((level) => {
    const direct = { s: 41 };
    const want = getBot(level).chooseAction(v, direct);
    globalThis.self.onmessage({ data: { id: level, level, view: v, rng: { s: 41 } } });
    const got = posted.find((m) => m.id === level);
    return got && sameAction(got.action, want) && got.rng.s === direct.s;
  });
  globalThis.self.onmessage({ data: { id: 'bad', level: 'genius', view: v, rng: { s: 1 } } });
  check('the Web Worker answers exactly as a direct call; an unknown level is an error reply', ok && posted.find((m) => m.id === 'bad').error !== undefined);
  for (const n of [2, 4]) {
    const st = createGame({ seed: `time${n}`, players: n });
    const times = [];
    while (st.toAct !== null && st.roundNo < 1) {
      const view = viewFor(st, st.toAct);
      const t0 = process.hrtime.bigint();
      const act = getBot('hard').chooseAction(view, { s: 7 });
      times.push(Number(process.hrtime.bigint() - t0) / 1e6);
      applyAction(st, act, { silent: true });
    }
    times.sort((x, y) => x - y);
    const p95 = times[Math.floor(times.length * 0.95)];
    check(`Hard at ${n} players: a decision stays well under a second (p95 under 800 ms)`, p95 < 800, `p95 ${p95.toFixed(0)} ms`);
  }
}

// ---------- strength ----------
for (const [strong, weak, rounds] of [['medium', 'easy', 300], ['hard', 'medium', 60]]) {
  for (const n of [2, 3, 4]) {
    const total = rounds * FULL;
    let wins = 0;
    for (let i = 0; i < total; i++) {
      const seat = i % n;
      const sc = playGame({ levels: Array.from({ length: n }, (_, s) => (s === seat ? strong : weak)), seed: `s${strong}${i}`, rounds: 1 }).st.roundLog[0].scores;
      const top = Math.max(...sc);
      if (sc[seat] === top) wins += 1 / sc.filter((x) => x === top).length;
    }
    const z = (wins / total - 1 / n) / Math.sqrt(((1 / n) * (1 - 1 / n)) / total);
    check(`strength: one ${strong} among ${weak} at ${n} players wins ${((wins / total) * n).toFixed(2)} times a fair share`, z > 2, `z ${z.toFixed(1)}`);
    console.log(`  info: ${strong} among ${weak} at ${n}p: ${((wins / total) * n).toFixed(2)} x fair, z ${z.toFixed(1)}`);
  }
}
done();
