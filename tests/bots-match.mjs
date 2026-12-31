// bots-match.mjs - the Medium decision match against the reference heuristic bot.
//
// tests/fixtures/bots-<setting>-<n>p.json hold whole games recorded from the original Python simulator (driven
// unchanged by a generator kept OUTSIDE the repo): the deals, the cards played at every decision, and the card
// the reference heuristic bot chooses from the same position. Setting = the standard rules (the 48-card deck), each
// Playtest switch alone, and both together; 2, 3 and 4 players; three lineups (the heuristic against itself,
// random play, and a mixture), so the heuristic is asked about positions its own play never reaches.
//
// Each round is replayed through the real engine from the recorded deal with every seat manual. At every
// decision the REAL path is taken, viewFor(state, seat) -> the registered Medium bot, and its card must equal the
// reference's; then the card actually played is applied (so every decision is judged on its own and a mismatch
// cannot cascade). The state-based path Hard's rollouts use (mediumActionFromState) is checked against the view
// path at every decision too.
//
// `node tests/bots-match.mjs --dir=<folder>` replays another fixture folder (the larger run).
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure.

import './earlier-game.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGame, applyAction, viewFor } from '../src/engine/index.js';
import { getBot } from '../src/bots/index.js';
import { mediumActionFromState } from '../src/bots/medium.js';
import { suite } from './lib.mjs';

const { check, done } = suite('bots-match');
const dirArg = process.argv.find((a) => a.startsWith('--dir='));
const DIR = dirArg ? dirArg.slice(6) : fileURLToPath(new URL('./fixtures/', import.meta.url));
const FILES = readdirSync(DIR).filter((f) => /^bots-[a-z0-9-]+-\dp\.json$/.test(f)).sort();
const SUIT = { U: 'umbrella', W: 'watch', P: 'pen', T: 'teapot' };
const card = (x) => `${SUIT[x[0]]}-${x.slice(1)}`;
const cards = (s) => (s ? s.split(' ').map(card) : []);
const medium = getBot('medium');

let mismatches = 0;
let stateMismatches = 0;
const firstFew = [];
const cells = {};
const kinds = { lead: 0, follow: 0 };

function describe(view, want, got) {
  const t = view.trick;
  const plays = t ? t.plays.map((p) => `${p.seat}:${p.card}`).join(' ') : '-';
  return `seat ${view.seat} hand [${view.hand.join(' ')}] counter [${view.counter.join(' ')}] trump ${view.trump} suit ${view.suits[view.seat]} `
    + `trick [${plays}] panda ${t ? t.panda : '-'} voids ${JSON.stringify(view.voids)} reference ${want} v medium ${got}`;
}

function replayGame(fx, game) {
  const n = fx.n;
  const deals = game.rounds.map((r) => ({ hands: r.hands.map(cards), counter: cards(r.counter), stock: cards(r.stock) }));
  const { state } = startGame({ seed: game.id, players: n, rules: fx.rules, firstDealer: n - 1, deals, manualSeats: Array.from({ length: n }, (_, s) => s) });
  let decisions = 0;
  for (let ri = 0; ri < game.rounds.length; ri++) {
    const r = game.rounds[ri];
    const played = cards(r.plays);
    const ref = r.ref.split(' ');
    if (played.length !== ref.length) throw new Error(`${game.id} round ${ri}: ${played.length} plays but ${ref.length} reference choices`);
    for (let i = 0; i < played.length; i++) {
      if (state.roundNo !== ri || state.toAct === null) throw new Error(`${game.id} round ${ri}: engine out of step at decision ${i}`);
      const seat = state.toAct;
      const view = viewFor(state, seat);
      const want = ref[i] === '=' ? played[i] : card(ref[i]);
      const got = medium.chooseAction(view, { s: 1 }).card;
      kinds[view.trick && view.trick.plays.length ? 'follow' : 'lead']++;
      if (got !== want) {
        mismatches++;
        if (firstFew.length < 6) firstFew.push(`${game.id} round ${ri} decision ${i}: ${describe(view, want, got)}`);
      }
      const fromState = mediumActionFromState(state).card;
      if (fromState !== got) {
        stateMismatches++;
        if (firstFew.length < 6) firstFew.push(`${game.id} round ${ri} decision ${i}: the state path chose ${fromState}, the view path ${got}`);
      }
      applyAction(state, { type: 'play', card: played[i] }, { silent: true });
      decisions++;
    }
  }
  return decisions;
}

let games = 0; let rounds = 0; let decisions = 0;
for (const f of FILES) {
  const fx = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
  const key = `${fx.setting} ${fx.n}p`;
  cells[key] = { games: 0, decisions: 0 };
  for (const game of fx.games) {
    games++; rounds += game.rounds.length;
    const d = replayGame(fx, game);
    decisions += d; cells[key].games++; cells[key].decisions += d;
  }
}
const settings = new Set(Object.keys(cells).map((k) => k.split(' ')[0]));
check('bots-match: fixtures cover std and every switch value at 2, 3 and 4 players', ['std', 'pt-off', 'cur-3', 'combo'].every((s) => settings.has(s))
  && [2, 3, 4].every((n) => Object.keys(cells).some((k) => k.endsWith(` ${n}p`))), Object.keys(cells).join(', '));
check(`bots-match: Medium chooses the reference bot's card at all ${decisions} decisions (${games} games, ${rounds} rounds)`, mismatches === 0 && decisions > 0, `${mismatches} mismatches: ${firstFew.join(' || ')}`);
check('bots-match: the state path (Hard rollouts) chooses what the view path chooses at every decision', stateMismatches === 0, `${stateMismatches}`);
console.log(`  ${FILES.length} files: ${games} games, ${rounds} rounds, ${decisions} decisions (${kinds.lead} leads, ${kinds.follow} follows)`);
if (process.argv.includes('--cells')) for (const [k, v] of Object.entries(cells)) console.log(`  ${k}: ${v.games} games, ${v.decisions} decisions`);
done();
