// bots.mjs - the bots: registry, determinism, no view mutation, legality of every move at every player count and
// under every variant value, Medium's decision match against the reference bot (bots-match.mjs), Medium's habits on
// hand-built positions, Hard's search (candidates, reproducibility, timing, the Web Worker path) and strength checks
// (Medium beats Easy; Hard beats Medium) with counts and z-scores.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure.
//   node tests/bots.mjs            quick (about a minute)
//   node tests/bots.mjs --full     the full counts: 500 games per player count for every level, 300 strength games per cell
//   --threads=N                    worker threads for the strength runs (default 4, at most 8)

import './earlier-game.mjs';
import {
  createGame, applyAction, viewFor, legalActionsFromView, getActionBlockReason, makeRng, deriveSeed,
  VARIANTS, rngPick, fullDeck,
} from '../src/engine/index.js';
import { getBot, botLevels, registerBot } from '../src/bots/index.js';
import {
  searchAction, samplesFor, pruneEquivalent, HARD_WORLDS, HARD_MIN_WORLDS, HARD_MAX_ROLLOUTS,
} from '../src/bots/hard.js';
import { suite, position, same, cards } from './lib.mjs';
import { strengthRun, fmt } from './bots-strength.mjs';

const { check, done } = suite('bots');
const FULL = process.argv.includes('--full');
const threadsArg = process.argv.find((a) => a.startsWith('--threads='));
const THREADS = Math.min(8, Number(threadsArg ? threadsArg.slice(10) : 4));
const T0 = Date.now();
const lap = (what) => console.log(`  info: ${what} done at ${((Date.now() - T0) / 1000).toFixed(0)} s`);
const sameAction = (a, b) => a.type === b.type && a.card === b.card;

/** The bot for a name: a registry id, `hard-fast` / `never-feed-fast` (a 2-world search: legality does not depend on the budget), or a spec. */
const botOf = (level) => {
  if (level === 'hard-fast') return { id: level, chooseAction: (view, rng) => searchAction(view, rng, { samples: 2 }).action };
  if (level === 'never-feed-fast') return { id: level, chooseAction: (view, rng) => searchAction(view, rng, { samples: 2, neverFeed: true }).action };
  return getBot(level);
};

/** Every rules set the legality sweep cycles through: standard, each switch value alone, and both switches together. */
const RULE_SETS = [{}, ...VARIANTS.flatMap((v) => v.values.filter((x) => x !== v.default).map((x) => ({ [v.name]: x }))), { PANDA_TRUMPS: 'off', CURIO: '3' }];

/** Plays one game; `levels[seat]` names each seat's bot. */
function playGame({ levels, seed, rules = {}, checkView = true }) {
  const players = levels.length;
  const state = createGame({ seed, players, rules });
  const rngs = Array.from({ length: players }, (_, s) => makeRng(deriveSeed(seed, 'bot', s)));
  let refusals = 0; let illegal = 0; let mutated = 0; let actions = 0;
  const trace = [];
  while (state.toAct !== null && actions < 3000) {
    const seat = state.toAct;
    const view = viewFor(state, seat);
    const before = checkView ? JSON.stringify(view) : null;
    const act = botOf(levels[seat]).chooseAction(view, rngs[seat]);
    if (checkView && JSON.stringify(view) !== before) mutated++;
    if (!legalActionsFromView(view).some((a) => sameAction(a, act))) illegal++;
    if (getActionBlockReason(state, act) !== null) { refusals++; break; }
    trace.push(act.card);
    applyAction(state, act, { silent: true });
    actions++;
  }
  return { state, refusals, illegal, mutated, actions, trace, over: state.phase === 'over' && state.result !== null };
}

// ---------- 1. registry ----------
{
  const levels = botLevels();
  check('registry: easy, medium and hard are offered', ['easy', 'medium', 'hard'].every((id) => levels.some((l) => l.id === id && l.offered)));
  check('registry: high, low and never-feed are registered and not offered', ['high', 'low', 'never-feed'].every((id) => levels.some((l) => l.id === id && !l.offered)));
  check('registry: nothing else is offered', levels.filter((l) => l.offered).length === 3);
  check('registry: an unknown level is refused with the known list', (() => { try { getBot('genius'); return false; } catch (e) { return /Known:/.test(e.message); } })());
  check('registry: a bot needs an id and a chooseAction', (() => { try { registerBot({ id: 'x' }); return false; } catch { return true; } })());
}

lap('registry');
// ---------- 2. determinism, no mutation, no rng use ----------
{
  const g = createGame({ seed: 77, players: 4 });
  const seat = g.toAct;
  const view = viewFor(g, seat);
  let ok = true;
  for (const id of ['easy', 'medium', 'hard-fast', 'never-feed-fast', 'high', 'low']) {
    const a = botOf(id).chooseAction(view, { s: 5 });
    const b = botOf(id).chooseAction(view, { s: 5 });
    if (!sameAction(a, b)) ok = false;
  }
  check('determinism: the same view and the same rng give the same action, for every bot', ok);
  const r1 = { s: 9 };
  getBot('easy').chooseAction(view, r1);
  check('determinism: Easy advances only the rng it is given', r1.s !== 9);
  const r2 = { s: 9 }; const r3 = { s: 9 };
  getBot('medium').chooseAction(view, r2); getBot('high').chooseAction(view, r3);
  check('determinism: Medium draws no randomness (the rng it is given is untouched)', r2.s === 9 && r3.s === 9);
  const rng = makeRng('pick');
  const picked = rngPick(rng, legalActionsFromView(view));
  check('determinism: rngPick returns an element', legalActionsFromView(view).some((a) => sameAction(a, picked)));

  const deepFreeze = (x) => { if (x && typeof x === 'object') { Object.freeze(x); for (const k of Object.keys(x)) deepFreeze(x[k]); } return x; };
  let frozenOk = true;
  const mid = createGame({ seed: 12, players: 3 });
  for (let i = 0; i < 9; i++) applyAction(mid, legalActionsFromView(viewFor(mid, mid.toAct))[0], { silent: true });
  const frozen = deepFreeze(viewFor(mid, mid.toAct));
  for (const id of ['medium', 'hard-fast', 'never-feed-fast']) {
    try { const a = botOf(id).chooseAction(frozen, { s: 3 }); if (!legalActionsFromView(frozen).some((x) => sameAction(x, a))) frozenOk = false; } catch { frozenOk = false; }
  }
  check('purity: Medium and Hard work on a deeply frozen view (they only read it)', frozenOk);

  const a = playGame({ levels: ['hard-fast', 'medium', 'easy', 'never-feed-fast'], seed: 'det-1', checkView: false });
  const b = playGame({ levels: ['hard-fast', 'medium', 'easy', 'never-feed-fast'], seed: 'det-1', checkView: false });
  const c = playGame({ levels: ['hard-fast', 'medium', 'easy', 'never-feed-fast'], seed: 'det-2', checkView: false });
  check('determinism: the same seed replays a whole mixed game card for card; another seed differs', same(a.trace, b.trace) && !same(a.trace, c.trace));
}

lap('determinism');
// ---------- 3. legality at every player count and variant ----------
{
  const PLAN = [
    ['easy', 500], ['medium', 500], ['high', 500], ['low', 500],
    ['hard-fast', FULL ? 500 : 24], ['never-feed-fast', FULL ? 500 : 24],
    ['hard', FULL ? 24 : 1], ['never-feed', FULL ? 24 : 1],
  ];
  let games = 0; let refusals = 0; let illegal = 0; let mutated = 0; let unfinished = 0;
  const perLevel = [];
  for (const [level, perCount] of PLAN) {
    let g = 0;
    for (const n of [2, 3, 4]) {
      for (let i = 0; i < perCount; i++) {
        const rules = RULE_SETS[i % RULE_SETS.length];
        const r = playGame({ levels: Array(n).fill(level), seed: deriveSeed('leg', level, n, i), rules, checkView: i < 30 });
        g++; refusals += r.refusals; illegal += r.illegal; mutated += r.mutated;
        if (!r.over) unfinished++;
      }
    }
    games += g;
    perLevel.push(`${level} ${perCount}/count`);
  }
  check(`legality: ${games} bot-v-bot games finish (${perLevel.join(', ')}; every rules set in turn)`, unfinished === 0, `${unfinished}`);
  check('legality: no bot ever proposes an action the view does not list, or one the engine refuses', illegal === 0 && refusals === 0, `${illegal} illegal, ${refusals} refused`);
  check('legality: no bot mutates its view', mutated === 0, `${mutated}`);
}

lap('legality');
// ---------- 4. Medium: the decision match, then its habits on hand-built positions ----------
await import('./bots-match.mjs');
{
  const med = (g, seat) => getBot('medium').chooseAction(viewFor(g, seat), { s: 1 }).card;

  // Lead, no suit yet. Counter U4: a lead of U1 would be beaten (4 > 1), a lead of U5 is not; the star suit is the one held most.
  const noSure = position({ hands: [cards('U1 U5 W6'), cards('U2 W1'), cards('U3 W2'), cards('U6 W4')], counter: cards('U4') });
  check('medium: with no sure card it plays low in another suit, never into the panda (leads W6, not the U1 he would beat)', med(noSure, 0) === 'watch-6');
  const allFeed = position({ hands: [cards('U1 U2'), cards('U3 W1'), cards('U5 W2'), cards('U6 W4')], counter: cards('U9') });
  check('medium: when every card feeds the panda it still plays (the least likely to win: the lowest of the suit)', ['umbrella-1', 'umbrella-2'].includes(med(allFeed, 0)));

  // Lead, with a suit: W12 is the top Watch, the counter has no Watch and no trumps: a sure card, led at once.
  const sureLead = position({ hands: [cards('W12 W2 U3'), cards('W1 U2 T1'), cards('U4 T2 T3'), cards('W3 W4 U5')], counter: cards('U9'), suits: ['watch', null, null, null] });
  check('medium: with a suit it leads its sure card of that suit (the top Watch, which the panda cannot beat)', med(sureLead, 0) === 'watch-12');

  // PANDA_TRUMPS is read at the lead: with trumps on a lead of U4 meets his trump P9 (he beats it); off, he sits out.
  const hands = [cards('U4 W8'), cards('U1 W1'), cards('U2 W2'), cards('U3 W3')];
  const on = position({ hands, counter: cards('P9 W5'), trump: 'pen', rules: { PANDA_TRUMPS: 'on' } });
  const off = position({ hands, counter: cards('P9 W5'), trump: 'pen', rules: { PANDA_TRUMPS: 'off' } });
  check('medium: reads PANDA_TRUMPS (on: it will not lead the card his trump beats; off: that card is safe)', med(on, 0) === 'watch-8' && med(off, 0) === 'umbrella-4');

  // Follow, no suit yet: the cheapest winner of the suit held most.
  const follow = position({ players: 3, hands: [cards('W5 P1'), cards('W8 W7 P2'), cards('W1 T3')], counter: cards('W6') });
  applyAction(follow, { type: 'play', card: 'watch-5' });
  check('medium: follows with the cheapest card that beats the trick as it stands (the panda W6 included): W7', med(follow, 1) === 'watch-7');
  const lose = position({ players: 3, hands: [cards('W9 P1'), cards('W2 W3 P10'), cards('W1 T3')], counter: cards('T2') });
  applyAction(lose, { type: 'play', card: 'watch-9' });
  check('medium: when it cannot win it follows with its lowest card of the suit', med(lose, 1) === 'watch-2');
  const dump = position({ players: 3, hands: [cards('W3 P1'), cards('U1 U2 P5 T9'), cards('W1 T3')], counter: cards('T2') });
  applyAction(dump, { type: 'play', card: 'watch-3' });
  check('medium: void, it dumps its lowest card outside the suit it holds most of (P5, not the Umbrellas)', med(dump, 1) === 'pen-5');
}

lap('medium');
// ---------- 5. Hard ----------
{
  check('hard: world counts shrink as candidates grow, within the bounds', samplesFor(1) === HARD_WORLDS && samplesFor(10) >= HARD_MIN_WORLDS && samplesFor(10) <= HARD_WORLDS && samplesFor(1000) === HARD_MIN_WORLDS);
  check('hard: a decision never exceeds its rollout cap (or the minimum worlds)', [2, 3, 5, 8, 10, 14].every((c) => samplesFor(c) * c <= Math.max(HARD_MAX_ROLLOUTS, HARD_MIN_WORLDS * c)));

  const g = createGame({ seed: 31, players: 3 });
  const v = viewFor(g, g.toAct);
  const a = searchAction(v, { s: 3 }, { samples: 8 });
  const b = searchAction(v, { s: 3 }, { samples: 8 });
  check('hard: a search is reproducible from its rng, and scores one entry per candidate', sameAction(a.action, b.action) && a.scores.length === a.candidates.length && same(a.scores, b.scores));
  const single = position({ players: 3, hands: [cards('U5'), cards('U3 W1'), cards('U2 W2')], leader: 0 });
  check('hard: a single legal action is returned at once', searchAction(viewFor(single, 0), { s: 1 }).scores.length === 1);

  // Candidate pruning on a hand-made view: Umbrellas 3 4 5 with only U7 unseen are one card; with U4 unseen they are not.
  const deck = fullDeck(12);
  const hand = cards('U3 U4 U5 W2');
  const fake = (unseen, handCards) => ({ params: { deckRanks: 12 }, hand: handCards, counter: [], trick: null, seen: deck.filter((c) => !unseen.includes(c) && !handCards.includes(c)) });
  const legal = (h) => h.map((card) => ({ type: 'play', card }));
  check('hard: of Umbrellas 3 4 5 with nothing unseen between them only the lowest is a candidate', same(pruneEquivalent(fake(cards('U7'), hand), legal(hand)).map((x) => x.card), ['umbrella-3', 'watch-2']));
  const hand2 = cards('U3 U8 W2');
  check('hard: a card that could fall between two cards keeps both candidates', pruneEquivalent(fake(cards('U7'), hand2), legal(hand2)).length === 3);

  // The never-feed archetype never leads a card the panda's reply beats unless every card does.
  const nf = position({ hands: [cards('U1 U5 W6 T9'), cards('U2 W1 T1 P1'), cards('U3 W2 T2 P2'), cards('U6 W4 T3 P3')], counter: cards('U4') });
  const pick = botOf('never-feed-fast').chooseAction(viewFor(nf, 0), { s: 1 }).card;
  check('never-feed: does not lead the U1 that his U4 would beat', pick !== 'umbrella-1');
  const nfAll = position({ hands: [cards('U1 U2'), cards('U3 W1'), cards('U5 W2'), cards('U6 W4')], counter: cards('U9') });
  check('never-feed: when every card feeds the panda it plays one anyway', ['umbrella-1', 'umbrella-2'].includes(botOf('never-feed-fast').chooseAction(viewFor(nfAll, 0), { s: 1 }).card));

  // The Web Worker path: the kit's bot-worker.js answers { id, level, view, rng } with the same action and the advanced rng a direct call gives.
  const posted = [];
  globalThis.self = { postMessage: (m) => posted.push(m) };
  await import('../src/kit/bot-worker.js');
  let workerOk = true;
  const mid = createGame({ seed: 8, players: 4 });
  for (let i = 0; i < 6; i++) applyAction(mid, legalActionsFromView(viewFor(mid, mid.toAct))[0], { silent: true });
  const wview = viewFor(mid, mid.toAct);
  for (const level of ['easy', 'medium', 'hard', 'never-feed']) {
    const direct = { s: 41 };
    const want = getBot(level).chooseAction(wview, direct);
    globalThis.self.onmessage({ data: { id: level, level, view: wview, rng: { s: 41 } } });
    const got = posted.find((m) => m.id === level);
    if (!got || !sameAction(got.action, want) || got.rng.s !== direct.s) workerOk = false;
  }
  globalThis.self.onmessage({ data: { id: 'bad', level: 'genius', view: wview, rng: { s: 1 } } });
  check('worker: bot-worker.js answers easy, medium, hard and never-feed exactly as a direct call, with the advanced rng; an unknown level is an error reply', workerOk && posted.find((m) => m.id === 'bad').error !== undefined);

  // Time per decision with the real budget: 4 players (10-card hands, the widest table) and 2 players (14-card hands, the longest round).
  const timing = (n) => {
    const times = [];
    for (let game = 0; game < 3; game++) {
      const state = createGame({ seed: `time-${game}`, players: n });
      const rngs = Array.from({ length: n }, (_, s) => makeRng(deriveSeed('time', game, s)));
      while (state.toAct !== null && state.roundNo < 1) {
        const seat = state.toAct;
        const view = viewFor(state, seat);
        const t0 = process.hrtime.bigint();
        const act = getBot('hard').chooseAction(view, rngs[seat]);
        times.push(Number(process.hrtime.bigint() - t0) / 1e6);
        applyAction(state, act, { silent: true });
      }
    }
    times.sort((x, y) => x - y);
    return { n, hand: createGame({ seed: 1, players: n }).handSize, count: times.length, p50: times[Math.floor(times.length / 2)], p95: times[Math.floor(times.length * 0.95)], max: times[times.length - 1] };
  };
  for (const t of [timing(4), timing(2)]) {
    check(`hard: ${t.n} players, ${t.hand}-card hands: a decision stays well under a second in Node (p95 under 800 ms)`, t.p95 < 800, `p95 ${t.p95.toFixed(0)} ms`);
    console.log(`  info: hard at ${t.n}p (${t.hand}-card hands): ${t.count} decisions, p50 ${t.p50.toFixed(1)} ms, p95 ${t.p95.toFixed(1)} ms, max ${t.max.toFixed(1)} ms`);
  }
}

lap('hard');
// ---------- 6. Strength ----------
{
  const Z = 3;
  const medGames = FULL ? 300 : 200;
  for (const n of [2, 3, 4]) {
    const r = await strengthRun({ strong: 'medium', opp: 'easy', n, games: medGames, tag: 'm-v-e', threads: 1 });
    console.log(`  info: Medium v Easy at ${n}p: ${fmt(r)}`);
    check(`strength: one Medium against Easy at ${n} players wins well above a fair seat (${fmt(r)})`, r.win > 1 / n && r.z >= Z, `z ${r.z.toFixed(1)}`);
  }
  const hardGames = FULL ? { 2: 300, 3: 300, 4: 300 } : { 2: 24, 3: 45, 4: 60 };
  for (const n of [2, 3, 4]) {
    const r = await strengthRun({ strong: 'hard', opp: 'medium', n, games: hardGames[n], tag: 'h-v-m', threads: THREADS });
    console.log(`  info: Hard v Medium at ${n}p: ${fmt(r)}`);
    check(`strength: one Hard against Medium at ${n} players wins well above a fair seat (${fmt(r)})`, r.win > 1 / n && r.z >= Z, `z ${r.z.toFixed(1)}`);
  }
  // Under every Playtest switch value Medium still beats Easy (a quick check that no switch breaks a bot).
  for (const [name, value] of VARIANTS.flatMap((v) => v.values.filter((x) => x !== v.default).map((x) => [v.name, x]))) {
    const r = await strengthRun({ strong: 'medium', opp: 'easy', n: 3, games: 120, tag: `m-v-e-${name}`, rules: { [name]: value }, threads: 1 });
    console.log(`  info: Medium v Easy at 3p with ${name} ${value}: ${fmt(r)}`);
    check(`strength: Medium beats Easy at 3 players with ${name} ${value} (${fmt(r)})`, r.win > 1 / 3 && r.z >= Z, `z ${r.z.toFixed(1)}`);
  }
}

lap('strength');
console.log(`  (${FULL ? 'full' : 'quick'} run)`);
done();
