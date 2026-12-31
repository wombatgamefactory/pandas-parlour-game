// sim-check.mjs - the simulator is deterministic and its records are consistent (a few seconds).
// Same seed twice gives identical JSON (also across worker threads); every game plays n hands and the
// records agree with the engine's own totals and winners; bad arguments are refused; --const is
// restored after a run; the per-round measures agree with each other; the report and the paired comparison run.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure.

import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, runSim, runSimThreaded } from './sim.mjs';
import { report, pairedReport, winnersOf } from './sim-report.mjs';
import './earlier-game.mjs'; // its sums are kept cards and curios
import { CONSTANTS } from '../src/engine/index.js';
import { suite } from './lib.mjs';

const { check, done } = suite('sim-check');
const run = (argv) => runSim(parseArgs(argv));
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

// ---- determinism, termination, consistency ----
for (const argv of [
  ['--players=2', '--seats=easy', '--games=60', '--seed=7'],
  ['--players=3', '--seats=medium,high,easy', '--games=60', '--seed=7', '--jitter=10'],
  ['--players=4', '--seats=medium,high,low,easy', '--games=60', '--seed=9', '--variant.PANDA_TRUMPS=off'],
  ['--players=4', '--seats=medium', '--games=40', '--seed=3', '--variant.CURIO=3', '--variant.PANDA_TRUMPS=off'],
  ['--players=3', '--seats=hard:2,medium,easy', '--games=6', '--seed=4'],
  ['--players=2', '--seats=never-feed,medium', '--games=3', '--seed=11'],
]) {
  const a = JSON.stringify(run(argv));
  const b = JSON.stringify(run(argv));
  const tag = argv.slice(0, 3).join(' ');
  check(`same seed, same JSON (${tag})`, a === b);
  const games = JSON.parse(a);
  const n = parseArgs(argv).players;
  check(`${tag}: rounds per game 4 / 3 / 4 (R2.2)`, games.every((g) => g.h.length === { 2: 4, 3: 3, 4: 4 }[n]));
  check(`${tag}: round scores add up to the totals`, games.every((g) => g.tot.every((t, s) => g.h.reduce((x, h) => x + h.s[s], 0) === t)));
  check(`${tag}: tricks won by players plus the panda's add up to the tricks played`, games.every((g) => g.h.every((h) => h.tw.reduce((x, y) => x + y, 0) + h.pt === h.tp)));
  const cv = Number(parseArgs(argv).rules.CURIO);
  check(`${tag}: the round measures agree (leads, fed leads, suits, stock, kept + curios = score)`, games.every((g) => g.cv === cv && g.h.every((h) => h.ld.reduce((x, y) => x + y, 0) === h.tp
    && h.fe.reduce((x, y) => x + y, 0) === h.fl && h.fw <= h.fl && h.pw <= h.pt && h.su.length === g.n && h.st >= 1 && h.st <= h.tp
    && (h.sk === null || (h.sk >= 1 && h.sk < h.tp)) && h.s.every((x, s) => x === h.k[s] + cv * h.c[s]) && 'uwpt'.includes(h.tr) && h.tr.length === 1
    && (h.sh === 1) === (new Set([...h.su].filter((c) => c !== '-')).size < [...h.su].filter((c) => c !== '-').length))));
  check(`${tag}: the winners are the top total, then the most curios, and the report agrees`, games.every((g) => {
    const w = winnersOf(g);
    return JSON.stringify(w.withTb) === JSON.stringify(g.win) && JSON.stringify(w.tied) === JSON.stringify(g.tied) && g.tb === (g.win.length < g.tied.length);
  }));
}
check('different seeds differ', JSON.stringify(run(['--games=30', '--seed=1', '--seats=easy'])) !== JSON.stringify(run(['--games=30', '--seed=2', '--seats=easy'])));
{
  const a = parseArgs(['--players=4', '--seats=medium,easy,easy,easy', '--games=24', '--seed=5', '--variant.PANDA_ROW=off']); // named: a worker thread does not see earlier-game.mjs
  const serial = JSON.stringify(runSim(a));
  for (const t of [3, 4]) {
    const threaded = JSON.stringify((await runSimThreaded({ ...a, threads: t })).games);
    check(`${t} worker threads give the same games as one thread`, serial === threaded);
  }
  const rot = runSim(a);
  check('seat rotation moves the bot list', rot[0].lv[0] === 'medium' && rot[1].lv[3] === 'medium' && rot[1].lv[0] === 'easy');
  const fixed = runSim({ ...a, rotate: false });
  check('--rotate=0 keeps the seats as listed', fixed.every((g) => g.lv[0] === 'medium' && g.lv[1] === 'easy'));
}
{
  const before = JSON.stringify(CONSTANTS);
  const a = parseArgs(['--players=4', '--seats=medium', '--games=10', '--seed=1', '--const.SUIT_CARD_VALUE=3']);
  const g = run(['--players=4', '--seats=medium', '--games=10', '--seed=1', '--const.SUIT_CARD_VALUE=3']);
  check('--const changes the rules for the run (3 points a kept card)', a.consts.SUIT_CARD_VALUE === 3 && g.every((x) => x.h.every((h) => h.s.every((sc, s) => sc === h.k[s] * 3 + h.c[s] * 2))));
  check('--const is restored after the run', JSON.stringify(CONSTANTS) === before);
}

// ---- refusals ----
{
  let threw = 0;
  const bad = [['--variant.NOPE=1'], ['--variant.CURIO=9'], ['--seats=genius'], ['--players=5'], ['--players=1'], ['--players=4', '--seats=easy,easy'], ['--const.NOPE=1'], ['--bogus=1'], ['--threads=9'], [`--variant.${['DE', 'CK'].join('')}=40`]];
  for (const b of bad) {
    try { parseArgs(b); } catch { threw++; }
  }
  check('bad variants, bots, counts, constants and options are refused', threw === bad.length, `${threw}/${bad.length}`);
}

// ---- sanity numbers: with 4 players every round is 10 tricks; scores are kept + 2 per curio ----
{
  const games = run(['--players=4', '--seats=medium', '--games=200', '--seed=1']);
  const hands = games.flatMap((g) => g.h);
  check('4p medium: 10 tricks a round; every score is kept + 2 per curio, never negative', mean(hands.map((h) => h.tp)) === 10 && hands.every((h) => h.s.every((x, s) => x === h.k[s] + 2 * h.c[s] && x >= 0)));
}

// ---- the report and the paired comparison ----
{
  const dir = mkdtempSync(join(tmpdir(), 'sim-check-'));
  try {
    const f = join(dir, 'a.json');
    const a = parseArgs(['--players=3', '--seats=medium,high,easy', '--games=40', '--seed=1']);
    writeFileSync(f, JSON.stringify({ meta: { players: 3, seats: a.seats, rotate: true, jitter: 0, variants: {}, consts: {}, rules: a.rules }, games: runSim(a) }));
    const text = report([f]);
    check('report prints the game table, the round table and the bot table', /tie for 1st/.test(text) && /Win % by bot/.test(text) && /still shared/.test(text) && /PER ROUND/.test(text) && /panda share of tricks/.test(text));
    const x = pairedReport(f, f);
    const cells = x.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(-2)[0].trim()).filter((c) => /^\+\d/.test(c));
    check('paired comparison of a file against itself shows no difference', cells.length > 8 && cells.every((c) => /^[+-]0\.0+ ±|^[+-]0\.0 ±/.test(c)) && /PER GAME/.test(x), cells.join(' ; '));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

done();
