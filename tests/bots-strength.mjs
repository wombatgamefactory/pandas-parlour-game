// bots-strength.mjs - strength runs: one strong seat against opponents of one level, seat rotated, win rate against
// the fair share 1/n with a z-score. A library for tests/bots.mjs and a command-line tool for the larger runs.
//
//   node tests/bots-strength.mjs --strong=hard --opp=medium --players=3 --games=300 [--seed=1] [--threads=4]
//        [--variant.NAME=VALUE ...] [--json]
//
// Bot specs: any registry id (easy, medium, hard, high, low, never-feed), or `hard@worlds=24,maxRollouts=240,prior=0,
// objective=best` for a Hard with other tuning (also `hard:N` = N worlds). Game i puts the strong bot in seat i mod n
// and uses the seed deriveSeed(seed, 'strength', n, i), so a run is reproducible and the result is the same for any
// --threads (games are independent; the threads only split the list). A shared win counts 1 / winners.
//
// z = (win rate - 1/n) / sqrt((1/n)(1 - 1/n) / games): how many standard errors the strong bot is above a fair seat.
// A heavy run: keep it to at most 8 threads, and run one at a time.

import './earlier-game.mjs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGame, applyAction, viewFor, makeRng, deriveSeed, resolveVariants } from '../src/engine/index.js';
import { getBot } from '../src/bots/index.js';
import { searchAction } from '../src/bots/hard.js';

const SELF = fileURLToPath(import.meta.url);

/** A bot object from a spec (see the header). */
export function botFromSpec(spec) {
  const m = /^([a-z-]+)(?::(\d+))?(?:@(.*))?$/.exec(spec);
  if (!m) throw new Error(`Bad bot spec "${spec}"`);
  const [, id, samplesText, optText] = m;
  if (id !== 'hard' && id !== 'never-feed') return getBot(id);
  const opts = { neverFeed: id === 'never-feed' };
  if (samplesText) opts.samples = Number(samplesText);
  for (const kv of (optText || '').split(',').filter(Boolean)) {
    const [k, v] = kv.split('=');
    opts[k] = k === 'objective' ? v : Number(v);
  }
  return { id: spec, chooseAction: (view, rng) => searchAction(view, rng, opts).action };
}

/** One game; returns { win: this seat's share of the win, margin, refusals }. */
function oneGame({ strong, opp, n, i, tag, rules }) {
  const strongSeat = i % n;
  const bots = Array.from({ length: n }, (_, s) => botFromSpec(s === strongSeat ? strong : opp));
  const seed = deriveSeed(tag, n, i);
  const state = createGame({ seed, players: n, rules });
  const rngs = Array.from({ length: n }, (_, s) => makeRng(deriveSeed(seed, 'bot', s)));
  let guard = 0;
  while (state.toAct !== null && guard++ < 5000) {
    const seat = state.toAct;
    applyAction(state, bots[seat].chooseAction(viewFor(state, seat), rngs[seat]), { silent: true });
  }
  const res = state.result;
  const win = res.winners.includes(strongSeat) ? 1 / res.winners.length : 0;
  const margin = res.totals[strongSeat] - Math.max(...res.totals.filter((_, s) => s !== strongSeat));
  return { win, margin };
}

function runSlice(job, from, to) {
  const out = [];
  for (let i = from; i < to; i++) out.push(oneGame({ ...job, i }));
  return out;
}

/**
 * Plays `games` games of one strong seat against the rest. With threads > 1 the games are split across worker threads.
 * @returns {Promise<{ n, games, win, z, margin, se }>}
 */
export async function strengthRun({ strong, opp, n, games, tag = 'strength', rules = {}, threads = 1 }) {
  const job = { strong, opp, n, tag, rules };
  let results = [];
  if (threads <= 1 || games < 2) results = runSlice(job, 0, games);
  else {
    const per = Math.ceil(games / threads);
    const parts = await Promise.all(Array.from({ length: threads }, (_, k) => new Promise((resolve, reject) => {
      const from = k * per; const to = Math.min(games, from + per);
      if (from >= to) { resolve([]); return; }
      const w = new Worker(SELF, { workerData: { job, from, to } });
      w.on('message', resolve); w.on('error', reject);
    })));
    results = parts.flat();
  }
  const win = results.reduce((a, r) => a + r.win, 0) / games;
  const margin = results.reduce((a, r) => a + r.margin, 0) / games;
  const p = 1 / n;
  const se = Math.sqrt(p * (1 - p) / games);
  return { n, games, win, z: (win - p) / se, margin, se };
}

export const fmt = (r) => `${(r.win * 100).toFixed(1)}% in ${r.games} games (fair ${(100 / r.n).toFixed(1)}%, z ${r.z.toFixed(1)}, margin ${r.margin.toFixed(2)})`;

if (!isMainThread && workerData && workerData.job) {
  parentPort.postMessage(runSlice(workerData.job, workerData.from, workerData.to));
} else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
  const rules = {};
  for (const a of process.argv.slice(2)) { const m = /^--variant\.([A-Z_]+)=(.*)$/.exec(a); if (m) rules[m[1]] = m[2]; }
  resolveVariants(rules);
  const n = Number(args.players || 3);
  const t0 = Date.now();
  const r = await strengthRun({ strong: args.strong || 'hard', opp: args.opp || 'medium', n, games: Number(args.games || 100), tag: `strength:${args.seed || 1}`, rules, threads: Math.min(8, Number(args.threads || 1)) });
  console.log(`${args.strong || 'hard'} v ${args.opp || 'medium'} at ${n}p ${Object.keys(rules).length ? JSON.stringify(rules) : 'standard rules'}: ${fmt(r)} [${((Date.now() - t0) / 1000).toFixed(0)} s]`);
  if (args.json) console.log(JSON.stringify(r));
}
