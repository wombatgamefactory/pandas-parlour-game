// designed-positions.mjs - finds games that reach the rare positions of the rules, plays them in the real page and
// takes a screenshot of each.
//
//   node tests/qa/designed-positions.mjs [--shots=<folder>] [--scan=4000] [--only=<tag>]
//
// 1. SCAN: all-bot Easy games are played headlessly (seeds 1 up) and each rare position is noted with its seed, round and
//    trick: the panda trumping and winning the first trick; a player over-trumping the panda; a first win by trumping; a winner
//    who keeps nothing; a curio of the winner's own suit; two seats sharing a suit; the stock running out; the counter
//    emptying; a deal where two cards tie for the highest on the counter; a game decided by the curio tiebreak; a game still shared.
//    (The scan reads the engine's events. It only chooses seeds: the page is judged by tests/qa/qa-lib.mjs.)
// 2. REPLAY: each seed is played in the page at full speed with the independent rules check, which must see the same
//    position (its own tag), and then again slowly, with a screenshot at the moment the position is on the table.
// Exit 1 if a position is not found, the page disagrees with the rules, or the page does not reach it.

import '../earlier-game.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createController } from '../../src/kit/controller.js';
import { loadPlaywright } from '../kit/browser-lib.mjs';
import { makeSite, OBSERVER, playBrowserGame } from './qa-lib.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const SCAN = Number(arg('scan', 4000));
const ONLY = arg('only', '');
const site = await makeSite('designed');
const SHOTS = arg('shots', site.SHOTS);
fs.mkdirSync(SHOTS, { recursive: true });
const suitOf = (c) => c.split('-')[0];

// ---------- 1. scan ----------
const found = {}; // tag -> { seed, n, round (1-based), trick (1-based) | null }
const WANT = ['panda-trumps-first-trick', 'player-over-trumps-panda', 'first-win-by-trumping', 'winner-keeps-nothing', 'curio-of-own-suit', 'two-seats-share-a-suit', 'stock-ran-out', 'counter-empties', 'trumps-tie-at-the-deal', 'game-decided-by-curio-tiebreak', 'game-shared-win'];
function scanGame(seed, n) {
  const ctl = createController({ seats: Array.from({ length: n }, () => ({ type: 'easy' })), seed, rules: {} });
  let ledSuit = null; let pandaCard = null; let trumpAtStart = null; let trickNo = 0; let roundNo = 0;
  // what is true now is tracked from the events, because one action can run on into the next deal (the last trick's forced cards)
  let curTrump = null; let curSuits = [];
  const mark = (tag, round, trick) => { if (!found[tag]) found[tag] = { seed, n, round, trick }; };
  const handle = (events) => {
    for (const ev of events) {
      if (ev.type === 'round-start') { roundNo = ev.roundNo + 1; curTrump = null; curSuits = []; }
      if (ev.type === 'trumps-set') { curTrump = ev.suit; if (ev.tied.length) mark('trumps-tie-at-the-deal', ev.roundNo + 1, 1); }
      if (ev.type === 'suit-set') curSuits[ev.seat] = ev.suit;
      if (ev.type === 'card-played' && ev.asLeader) { ledSuit = ev.ledSuit; pandaCard = null; trumpAtStart = curTrump; trickNo = ev.trickNo; }
      if (ev.type === 'panda-plays') pandaCard = ev.card;
      if (ev.type === 'trick-won') {
        if (ev.winner === -1 && trickNo === 1 && pandaCard && suitOf(pandaCard) !== ledSuit) mark('panda-trumps-first-trick', roundNo, trickNo);
        if (ev.winner >= 0 && pandaCard && suitOf(pandaCard) === trumpAtStart && suitOf(pandaCard) !== ledSuit && suitOf(ev.card) === trumpAtStart) mark('player-over-trumps-panda', roundNo, trickNo);
      }
      if (ev.type === 'suit-set' && ev.suit !== ledSuit) mark('first-win-by-trumping', roundNo, trickNo);
      if (ev.type === 'kept' && ev.cards.length === 0) mark('winner-keeps-nothing', roundNo, trickNo);
      if (ev.type === 'curio-taken' && suitOf(ev.card) === curSuits[ev.seat]) mark('curio-of-own-suit', roundNo, trickNo);
      if (ev.type === 'round-end') {
        const rec = ev.record;
        const suits = rec.seats.map((x) => x.suit).filter(Boolean);
        if (new Set(suits).size !== suits.length) mark('two-seats-share-a-suit', ev.roundNo + 1, null);
        if (rec.measures.stockOutTrick) mark('stock-ran-out', ev.roundNo + 1, rec.measures.stockOutTrick);
        if (rec.measures.counterEmptyTrick) mark('counter-empties', ev.roundNo + 1, rec.measures.counterEmptyTrick);
      }
      if (ev.type === 'game-end') {
        if (ev.tiebreakUsed && !ev.shared) mark('game-decided-by-curio-tiebreak', null, null);
        if (ev.shared) mark('game-shared-win', null, null);
      }
    }
  };
  handle(ctl.startEvents);
  let guard = 0;
  while (ctl.isBotTurn() && guard++ < 5000) handle(ctl.stepBot());
}
let scanned = 0;
for (let seed = 1; seed <= SCAN && WANT.some((t) => !found[t]); seed++) {
  for (const n of [4, 3, 2]) { scanGame(seed, n); scanned++; }
}
// the last two (ties) need many games: carry on with 2 and 3 players, which tie more often
for (let seed = SCAN + 1; seed <= SCAN * 8 && ['game-decided-by-curio-tiebreak', 'game-shared-win'].some((t) => !found[t]); seed++) for (const n of [2, 3]) { scanGame(seed, n); scanned++; }
console.log(`scan: ${scanned} games`);
const missing = WANT.filter((t) => !found[t]);
for (const t of WANT) console.log(`  ${found[t] ? 'found  ' : 'MISSING'} ${t}${found[t] ? `: seed ${found[t].seed}, ${found[t].n} players${found[t].round ? `, round ${found[t].round}` : ''}${found[t].trick ? `, trick ${found[t].trick}` : ''}` : ''}`);

// ---------- 2. replay in the page ----------
const ORACLE_TAG = { 'panda-trumps-first-trick': 'panda-trumps-first-trick', 'player-over-trumps-panda': 'player-over-trumps-panda-trump', 'first-win-by-trumping': 'first-win-by-trumping', 'winner-keeps-nothing': 'winner-keeps-nothing', 'curio-of-own-suit': 'curio-of-own-suit', 'two-seats-share-a-suit': 'two-seats-share-a-suit', 'stock-ran-out': 'stock-ran-out', 'counter-empties': 'counter-empty-panda-sits-out', 'trumps-tie-at-the-deal': 'trumps-tie-at-the-deal', 'game-decided-by-curio-tiebreak': 'game-decided-by-curio-tiebreak', 'game-shared-win': 'game-shared-win' };
const chromium = await loadPlaywright();
if (!chromium) { console.log('designed-positions: Playwright not found'); process.exit(1); }
const browser = await chromium.launch();
const problems = [];
let failures = missing.length;
const table = [];
for (const tag of WANT.filter((t) => found[t] && (!ONLY || t === ONLY))) {
  const f = found[tag];
  const types = Array.from({ length: f.n }, () => 'easy');
  const names = ['Charles', 'Loretta', 'Jean', 'Alan'].slice(0, f.n);
  // (a) full speed, with the independent check
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addInitScript(OBSERVER);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${tag}] ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[${tag}] pageerror ${e.message}`));
  const out = await playBrowserGame(page, site.BASE, { players: f.n, types, names, rules: {}, seed: f.seed, id: tag, delay: 12 });
  const o = out.oracle;
  const seen = o.tags.get(ORACLE_TAG[tag]) || 0;
  await ctx.close();
  // (b) slowly, with the screenshot
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const p2 = await ctx2.newPage();
  await p2.goto(`${site.BASE}?botdelay=260&seed=${f.seed}`);
  await p2.waitForSelector('#setup-form');
  await p2.check(`input[name=players][value="${f.n}"]`);
  for (let i = 0; i < f.n; i++) await p2.selectOption(`select[name=type${i}]`, 'easy');
  await p2.click('#start');
  let shotFile = null;
  const wantStage = (st) => (f.trick ? st === 'decided' : false);
  const deadline = Date.now() + 240000;
  while (Date.now() < deadline && !shotFile) {
    const st = await p2.evaluate(() => ({ status: (document.querySelector('.status__line') || {}).textContent || '', stage: (document.querySelector('.area-centre') || { dataset: {} }).dataset.stage, end: !!document.querySelector('.end--game'), round: !!document.querySelector('[data-overlay=round]'), rtitle: (document.querySelector('#round-title') || {}).textContent || '' })).catch(() => null);
    if (!st) continue;
    const m = /Round (\d+) of \d+ · Trick (\d+)/.exec(st.status);
    if (f.trick && m && Number(m[1]) === f.round && Number(m[2]) === f.trick && wantStage(st.stage)) {
      // a beat later the steps under the trick are all shown: take the picture when the consequences are on screen
      await p2.waitForFunction(() => document.querySelectorAll('#steps .step').length >= 2, null, { timeout: 4000 }).catch(() => {});
      shotFile = path.join(SHOTS, `designed-${tag}.png`);
      await p2.screenshot({ path: shotFile });
    } else if (!f.trick && f.round && st.round && new RegExp(`Round ${f.round} of`).test(st.rtitle)) {
      shotFile = path.join(SHOTS, `designed-${tag}.png`);
      await p2.screenshot({ path: shotFile });
    } else if (!f.round && st.end) {
      shotFile = path.join(SHOTS, `designed-${tag}.png`);
      await p2.screenshot({ path: shotFile });
    } else await p2.waitForTimeout(30);
  }
  await ctx2.close();
  const ok = !out.error && !o.badCount && seen > 0 && !!shotFile;
  if (!ok) failures++;
  table.push({ tag, seed: f.seed, n: f.n, round: f.round, trick: f.trick, oracleSaw: seen, disagreements: o.badCount || 0, shot: shotFile ? path.basename(shotFile) : null });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${tag}: seed ${f.seed} (${f.n}p) oracle saw it ${seen}x, ${o.badCount || 0} disagreements, screenshot ${shotFile ? path.basename(shotFile) : 'none'}${out.error ? ` -- ${out.error}` : ''}`);
  for (const v of o.violations.slice(0, 3)) console.log(`     ${v}`);
}
await browser.close();
site.close();
fs.writeFileSync(path.join(site.TMP, 'designed-results.json'), `${JSON.stringify({ found, table, problems }, null, 1)}\n`);
console.log(`designed-positions: ${table.length} replayed, ${failures} failure(s), ${problems.length} console problems; screenshots in ${SHOTS}`);
process.exit(failures || problems.length ? 1 : 0);
