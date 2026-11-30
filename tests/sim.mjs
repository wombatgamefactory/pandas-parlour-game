// sim.mjs - headless bot-v-bot simulator for balance work.
//
//   node tests/sim.mjs --players=4 --seats=medium,hard,easy,medium --games=2000 --seed=1
//        [--rotate=1] [--jitter=5] [--threads=8] [--variant.CURIO=3 ...] [--const.X=Y] [--out=path]
//
//  --players=2..4       table size. Default: the number of --seats entries (or 4).
//  --seats=a,b,c,d      bot per seat. One entry fills every seat. Default: medium for every seat.
//                       Ids from the bot registry: easy | medium | hard | high | low | never-feed, plus
//                         hard:N   Hard at N sampled worlds per decision (plain "hard" = the real budget)
//  --games=N            games to play.
//  --seed=S             run seed; game i uses deriveSeed(S, 'game', i); bot and jitter streams are separate
//                       from the game's deal RNG, so a bot's choices never change the deals.
//  --rotate=1|0         1 (default): in game i seat s plays the bot listed at (s + i) mod n, so a bot's strength
//                       is spread over every seat and seat effects cancel out of bot results. 0: list used as given.
//  --jitter=N           N percent chance per decision of playing a random legal action instead of the bot's choice.
//  --variant.NAME=VALUE a rules switch from the VARIANTS table; the engine's resolveVariants throws on a bad name or value.
//  --const.NAME=VALUE   a numeric/JSON entry of the engine's CONSTANTS object (a probe, e.g. --const.SUIT_CARD_VALUE=2).
//  --threads=N          worker threads, 1 to 8 (default 1). Results are identical for any N: games are independent.
//  --out=path           JSON output (default tests/tmp/sim-<auto-name>.json).
//
// Deterministic for a fixed argument list: the JSON holds no clock values (timing goes to stderr).
//
// Record per game (compact; explained in sim-report.mjs):
//   n, lv (bot by seat), fd (first dealer), tot (final totals), cur (curios over the game, the tiebreak),
//   win (winners after the curio tiebreak), tied (seats on the top total), tb (the tiebreak separated them),
//   cv (points a curio is worth in this game),
//   h: one entry per round, every figure PER ROUND:
//      s scores, k kept cards, c curios, tw tricks won by seat, tp tricks played,
//      tt tricks won by a trump, pt tricks the panda won, tr the round's trump suit as one letter (u w p t),
//      L first leader, pw panda wins by playing a trump, so tricks he sat out,
//      ld leads by seat, fe leads by seat that his reply beat, fl total leads his reply beat, fw of those he kept,
//      su suit by seat as one letter (u w p t, '-' = none yet), sh two seats share a suit (0/1),
//      sk trick on which the stock ran out (null = never), rd restocks refused (stock empty),
//      ce first trick met by an empty counter (null = never), st the trick after which the round's top
//      scorer(s) were final (the set of leaders never changed after it).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  createGame, applyAction, viewFor, legalActionsFromView, makeRng, deriveSeed, rngInt, rngNext,
  VARIANTS, CONSTANTS, resolveVariants,
} from '../src/engine/index.js';
import { getBot, botLevels } from '../src/bots/index.js';
import { searchAction } from '../src/bots/hard.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);

// ---------- bots ----------
const isHardN = (id) => /^hard:\d+$/.test(id);

/** The bot object for a --seats name. */
export function simBot(id) {
  if (isHardN(id)) { const samples = Number(id.slice(5)); return { id, chooseAction: (view, rng) => searchAction(view, rng, { samples }).action }; }
  return getBot(id);
}

// ---------- arguments ----------
export function parseArgs(argv) {
  const a = { players: null, seats: null, games: 1000, seed: 1, jitter: 0, rotate: true, threads: 1, out: null, variants: {}, consts: {} };
  for (const raw of argv) {
    const m = /^--([^=]+)=(.*)$/.exec(raw);
    if (!m) throw new Error(`Bad argument "${raw}" (use --name=value)`);
    const [, key, val] = m;
    if (key.startsWith('variant.')) {
      const name = key.slice(8);
      if (!VARIANTS.some((v) => v.name === name)) throw new Error(`Unknown variant "${name}". Known: ${VARIANTS.map((v) => v.name).join(', ')}`);
      a.variants[name] = val;
    } else if (key.startsWith('const.')) {
      const name = key.slice(6);
      if (!(name in CONSTANTS)) throw new Error(`Unknown constant "${name}". Known: ${Object.keys(CONSTANTS).join(', ')}`);
      try { a.consts[name] = JSON.parse(val); } catch { a.consts[name] = val; }
    } else if (key === 'seats') a.seats = val.split(',').map((s) => s.trim()).filter(Boolean);
    else if (key === 'out') a.out = val;
    else if (key === 'rotate') a.rotate = !['0', 'false', 'no'].includes(val);
    else if (['players', 'games', 'jitter', 'threads'].includes(key)) {
      a[key] = Number(val);
      if (!Number.isFinite(a[key])) throw new Error(`--${key} must be a number`);
    } else if (key === 'seed') a.seed = /^\d+$/.test(val) ? Number(val) : val;
    else throw new Error(`Unknown option --${key}`);
  }
  if (!a.seats) a.seats = ['medium'];
  if (a.players === null) a.players = a.seats.length > 1 ? a.seats.length : 4;
  if (![2, 3, 4].includes(a.players)) throw new Error('--players must be 2, 3 or 4');
  if (a.seats.length === 1) a.seats = Array(a.players).fill(a.seats[0]);
  if (a.seats.length !== a.players) throw new Error(`--seats lists ${a.seats.length} bots for ${a.players} players`);
  const known = botLevels().map((l) => l.id);
  for (const s of a.seats) if (!known.includes(s) && !isHardN(s)) throw new Error(`--seats: unknown bot "${s}" (${known.join(', ')}, hard:N)`);
  if (a.jitter < 0 || a.jitter > 100) throw new Error('--jitter is a percentage 0..100');
  if (!Number.isInteger(a.games) || a.games < 1) throw new Error('--games must be a positive integer');
  if (!Number.isInteger(a.threads) || a.threads < 1 || a.threads > 8) throw new Error('--threads must be a whole number from 1 to 8');
  a.rules = resolveVariants(a.variants); // throws on a bad name or value
  return a;
}

function defaultOut(a) {
  const tag = (o) => Object.entries(o).map(([k, v]) => `${k.toLowerCase().replace(/_/g, '-')}-${v}`).join('-');
  const variants = tag(a.variants);
  const consts = tag(a.consts);
  const who = a.seats.join('-').replace(/:/g, '');
  const name = `sim-${a.players}p-${who}-n${a.games}-s${a.seed}${a.rotate ? '' : '-fixed'}${a.jitter ? `-j${a.jitter}` : ''}${variants ? `-${variants}` : ''}${consts ? `-${consts}` : ''}.json`;
  return resolve(HERE, 'tmp', name.toLowerCase());
}

// ---------- recording ----------
/** The trick after which the round's top scorer(s) were final: running scores are read off the trick records. */
function settledTrick(h, curioValue, suitValue) {
  const n = h.scores.length;
  const run = Array(n).fill(0);
  const tops = [];
  for (const t of h.tricks) {
    if (!t.byPanda) run[t.winner] += t.kept.length * suitValue + (t.curio ? curioValue : 0);
    const top = Math.max(...run);
    tops.push(run.map((x) => (x === top ? 1 : 0)).join(''));
  }
  const fin = tops[tops.length - 1];
  let st = tops.length;
  while (st > 1 && tops[st - 2] === fin) st--;
  return st;
}

/** One compact record from a finished game state. */
export function recordGame(g, levels) {
  const r = g.result;
  const cv = g.params.curioValue;
  const sv = g.params.suitCardValue;
  return {
    n: g.n,
    lv: [...levels],
    fd: g.firstDealer,
    tot: r.totals,
    cur: r.curioTotals,
    win: r.winners,
    tied: r.tiedOnTotal,
    tb: r.tiebreakUsed,
    cv,
    h: g.roundLog.map((h) => {
      const m = h.measures;
      const ld = h.scores.map(() => 0);
      const fe = h.scores.map(() => 0);
      for (const t of h.tricks) { ld[t.leader]++; if (t.fed) fe[t.leader]++; }
      return {
        s: h.scores, k: h.seats.map((x) => x.kept), c: h.curioCounts, tw: h.scores.map((_, s) => h.tricks.filter((t) => t.winner === s).length),
        tp: h.tricks.length, tt: h.tricks.filter((t) => t.byTrump).length, pt: m.pandaTricks, tr: h.trump ? h.trump[0] : '-',
        L: h.firstLeader, pw: m.pandaTrumpWins, so: m.pandaSitOuts, ld, fe, fl: m.feedingLeads, fw: m.feedingLeadsPandaWon,
        su: h.seats.map((x) => (x.suit ? x.suit[0] : '-')).join(''), sh: m.sharedSuit ? 1 : 0,
        sk: m.stockOutTrick, rd: m.restocksDenied, ce: m.counterEmptyTrick, st: settledTrick(h, cv, sv),
      };
    }),
  };
}

// ---------- playing ----------
function makeChooser(id, jitter, rngBot, rngJit) {
  const bot = simBot(id);
  return (view) => {
    if (jitter > 0 && rngNext(rngJit) * 100 < jitter) {
      const legal = legalActionsFromView(view);
      return legal[rngInt(rngJit, legal.length)];
    }
    return bot.chooseAction(view, rngBot);
  };
}

function playToEnd(state, choosers) {
  let guard = 0;
  while (state.toAct !== null) {
    const seat = state.toAct;
    const act = choosers[seat](viewFor(state, seat));
    applyAction(state, act, { silent: true });
    if (++guard > 5000) throw new Error('livelock');
  }
}

/** Plays games [from, to) of the run. Pure function of the arguments (CONSTANTS are set for the run, then restored). */
export function runRange(a, from, to, onProgress = null) {
  const saved = {};
  for (const [k, v] of Object.entries(a.consts)) { saved[k] = CONSTANTS[k]; CONSTANTS[k] = v; }
  try {
    const n = a.players;
    const games = [];
    for (let i = from; i < to; i++) {
      const seed = deriveSeed(a.seed, 'game', i);
      const levels = Array.from({ length: n }, (_, s) => a.seats[a.rotate ? (s + i) % n : s]);
      const choosers = levels.map((lv, s) => makeChooser(lv, a.jitter, makeRng(deriveSeed(seed, 'bot', s)), makeRng(deriveSeed(seed, 'jitter', s))));
      const g = createGame({ seed, players: n, rules: a.variants });
      playToEnd(g, choosers);
      games.push(recordGame(g, levels));
      if (onProgress) onProgress(i + 1 - from);
    }
    return games;
  } finally {
    for (const [k, v] of Object.entries(saved)) CONSTANTS[k] = v;
  }
}

export function runSim(a) {
  return runRange(a, 0, a.games);
}

/** Splits the run across worker threads; output order and content are the same as runSim. */
export async function runSimThreaded(a, onProgress = null) {
  const t0 = Date.now();
  if (a.threads <= 1 || a.games < 2 * a.threads) return { games: runRange(a, 0, a.games, onProgress ? (k) => onProgress(k) : null), ms: Date.now() - t0 };
  const done = Array(a.threads).fill(0);
  const size = Math.ceil(a.games / a.threads);
  const jobs = [];
  let idx = 0;
  for (let from = 0; from < a.games; from += size) {
    const to = Math.min(a.games, from + size);
    const me = idx++;
    jobs.push(new Promise((res, rej) => {
      const w = new Worker(SELF, { workerData: { a, from, to } });
      w.on('message', (m) => {
        if (m.progress !== undefined) { done[me] = m.progress; if (onProgress) onProgress(done.reduce((x, y) => x + y, 0)); } else res(m.games);
      });
      w.once('error', rej);
    }));
  }
  const parts = await Promise.all(jobs);
  return { games: parts.flat(), ms: Date.now() - t0 };
}

// ---------- worker entry ----------
if (!isMainThread && workerData && workerData.a) {
  let last = 0;
  const games = runRange(workerData.a, workerData.from, workerData.to, (k) => {
    if (k - last >= 10) { last = k; parentPort.postMessage({ progress: k }); }
  });
  parentPort.postMessage({ games });
}

// ---------- main ----------
if (isMainThread && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const a = parseArgs(process.argv.slice(2));
    let lastPrint = 0;
    const tick = (k) => {
      const now = Date.now();
      if (now - lastPrint > 10000 || k === a.games) { lastPrint = now; console.error(`progress ${k}/${a.games} games (${((now - t0) / 1000).toFixed(0)}s)`); }
    };
    const t0 = Date.now();
    const { games, ms } = await runSimThreaded(a, tick);
    const out = a.out ? resolve(a.out) : defaultOut(a);
    const meta = {
      tool: 'card-game-sim', version: 1, players: a.players, seats: a.seats, rotate: a.rotate, games: a.games, seed: a.seed,
      jitter: a.jitter, rules: a.rules, variants: a.variants, consts: a.consts,
    };
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ meta, games }) + '\n');
    console.error(`${a.games} games in ${(ms / 1000).toFixed(1)}s`);
    console.log(out);
  } catch (e) {
    console.error(`sim: ${e.message}`);
    process.exit(2);
  }
}
