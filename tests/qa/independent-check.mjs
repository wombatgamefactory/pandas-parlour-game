// independent-check.mjs - plays whole games in the real page and checks every trick it shows against the rules written
// out again in tests/qa/qa-lib.mjs (the Oracle), not against the engine: the panda's reply, the winner, who leads
// next, the first win and the suit it sets, what is kept and what goes to the back room, curios, the restock, trumps,
// the counter, the stock, the back room, the 48-card total, the round count, the totals, the ranking, the curio
// tiebreak and a shared win. Also the human's reply marker and would-win marks.
//
//   node tests/qa/independent-check.mjs [--games=60] [--first=0] [--seed0=1000] [--width=1440] [--out=<json>]
//
// Games are spread over 2, 3 and 4 players and the four rules codes (standard, PANDA_TRUMPS off, CURIO 3, both), with a
// human against Easy, Medium and Hard bots, all-bot games and pass-and-play. Game i uses seed seed0 + i.
// Exit 1 on any disagreement. Needs Playwright (see tests/browser-lib.mjs). Screenshots and results go to the system
// temp folder.

import fs from 'node:fs';
import path from 'node:path';
import { loadPlaywright } from '../kit/browser-lib.mjs';
import { makeSite, OBSERVER, playBrowserGame } from './qa-lib.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const GAMES = Number(arg('games', 60));
const FIRST = Number(arg('first', 0));
const SEED0 = Number(arg('seed0', 1000));
const WIDTH = Number(arg('width', 1440));

const RULES = [{}, { PANDA_TRUMPS: 'off' }, { CURIO: '3' }, { PANDA_TRUMPS: 'off', CURIO: '3' }];
const MIXES = [
  ['human', 'easy', 'easy', 'easy'],
  ['human', 'medium', 'easy', 'medium'],
  ['human', 'hard', 'medium', 'easy'],
  ['easy', 'medium', 'hard', 'medium'], // all bots
  ['human', 'human', 'easy', 'medium'], // pass and play, two humans
  ['human', 'easy', 'medium', 'hard'],
];

export function configFor(i) {
  const players = [2, 3, 4][i % 3];
  const rules = RULES[Math.floor(i / 3) % 4];
  const mix = MIXES[(i + Math.floor(i / 3)) % MIXES.length];
  const types = mix.slice(0, players);
  return { id: `game ${i} (${players}p ${Object.entries(rules).map(([k, v]) => `${k}=${v}`).join(' ') || 'std'} ${types.join('/')})`, players, types, rules, seed: SEED0 + i };
}

const chromium = await loadPlaywright();
if (!chromium) { console.log('independent-check: Playwright not found'); process.exit(1); }
const site = await makeSite(`indep-${WIDTH}-${FIRST}`);
const browser = await chromium.launch();
const problems = [];
const results = [];
const allTags = new Map();
let rounds = 0; let gameEnds = 0; let tricks = 0; let snaps = 0; let violations = 0; let handChecks = 0; let markChecks = 0; let hoverChecks = 0;
const t0 = Date.now();
for (let k = 0; k < GAMES; k++) {
  const i = FIRST + k;
  const cfg = configFor(i);
  const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 1000 } });
  await ctx.addInitScript(OBSERVER);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${cfg.id}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[${cfg.id}] pageerror: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`[${cfg.id}] request failed: ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`[${cfg.id}] HTTP ${r.status()} ${r.url()}`); });
  let out;
  try { out = await playBrowserGame(page, site.BASE, { ...cfg, hoverEvery: 2 }); } catch (e) { out = { oracle: { violations: [`threw: ${e.message}`], tags: new Map(), counts: {}, badCount: 1 }, error: e.message, ms: 0, snaps: 0 }; }
  const o = out.oracle;
  const bad = (o.badCount || 0) + (out.error ? 1 : 0);
  violations += bad;
  rounds += o.counts.rounds || 0; gameEnds += o.counts.gameEnds || 0;
  tricks += o.counts.tricks || 0; snaps += o.counts.snaps || 0; handChecks += o.counts.handChecks || 0; markChecks += o.counts.markChecks || 0; hoverChecks += o.counts.hoverChecks || 0;
  for (const [t, c] of o.tags) allTags.set(t, (allTags.get(t) || 0) + c);
  results.push({ id: cfg.id, seed: cfg.seed, tricks: o.counts.tricks, snaps: o.counts.snaps, violations: o.violations, error: out.error || null, result: o.result || null, firstAt: o.firstAt || {}, tags: Object.fromEntries(o.tags), seconds: Math.round(out.ms / 100) / 10 });
  console.log(`${bad ? 'FAIL' : 'ok  '} ${cfg.id}: ${o.counts.tricks} tricks, ${o.counts.snaps} frames, ${(out.ms / 1000).toFixed(1)} s${out.error ? ` -- ${out.error}` : ''}`);
  for (const v of o.violations.slice(0, 5)) console.log(`     ${v}`);
  if (bad) { try { await page.screenshot({ path: path.join(site.SHOTS, `fail-${i}.png`) }); } catch { /* none */ } }
  await ctx.close();
}
await browser.close();
site.close();
const outFile = arg('out', path.join(site.TMP, `indep-results-${WIDTH}-${FIRST}.json`));
fs.writeFileSync(outFile, `${JSON.stringify({ games: results.length, rounds, gameEnds, tricks, snapshots: snaps, handChecks, markChecks, hoverChecks, violations, tags: Object.fromEntries(allTags), results, problems }, null, 1)}\n`);
console.log(`\nindependent-check: ${results.length} games, ${rounds} rounds, ${gameEnds} end screens, ${tricks} tricks, ${snaps} frames read, ${handChecks} human decisions (${markChecks} would-win / lead marks, ${hoverChecks} hovered reply markers), ${violations} disagreements, ${problems.length} console problems, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
console.log(`tags seen: ${[...allTags].map(([t, c]) => `${t} ${c}`).join(', ')}`);
console.log(`results: ${outFile}`);
if (problems.length) for (const p of problems.slice(0, 6)) console.log(`  problem: ${p}`);
process.exit(violations || problems.length ? 1 : 0);
