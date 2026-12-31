// stats-game-browser.mjs - this game's own stats checks in the real page: the fields of its stored record, its CSV columns, its
// section of the stats screen, its three analytics parameters and the kinds of its bug-report action log. The kit's stats,
// analytics and bug-report checks are tests/kit/stats-browser.mjs, which runs this file when it has finished
// (tests/game-support.mjs GAME_BROWSER_SUITES). It reuses the kit's page helpers (tests/kit/page-kit.mjs) and the stored names in
// support.STORED_NAMES.
// Needs Playwright (see tests/kit/browser-lib.mjs); prints SKIPPED without it, or exits 1 with --require.
// Run: node tests/stats-game-browser.mjs [--require]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suite } from './lib.mjs';
import { requireChromium, serveRepo } from './kit/browser-lib.mjs';
import { pageKit } from './kit/page-kit.mjs';
import { STORED_NAMES } from './game-support.mjs';
import { createController } from '../src/kit/controller.js';
import { createStatsStore, createRecorder } from '../src/kit/stats-store.js';
import { statsHtml } from '../src/kit/stats-view.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { check, done } = suite('stats-game-browser');

const chromium = await requireChromium('stats-game-browser');
const { base: BASE, close } = await serveRepo(ROOT);
const browser = await chromium.launch();
const pageErrors = [];
const K = pageKit({ browser, base: BASE, problems: [] });
const { setup, finishBots, humanStep, newStats, events } = K;

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctx.route(/cdn-cookieyes\.com|googletagmanager\.com|google-analytics\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
}

// ---------- two all-bot games (4 players, then 3): the record, the CSV, the section, the parameters ----------
{
  const page = await newPage();
  await setup(page, { players: 4, types: ['easy', 'easy', 'easy', 'easy'], q: 'seed=31', delay: 0 });
  await finishBots(page);
  await page.click('.end--game [data-action=new]');
  await page.waitForSelector('#setup-form');
  await setup(page, { players: 3, types: ['easy', 'easy', 'easy'], reload: false });
  await finishBots(page);
  const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).games, STORED_NAMES.storeKey);
  check('store: two records of this game, with no switches', stored.length === 2 && stored.every((g) => g.rules_code === 'std' && Object.keys(g.rules).length === 0) && stored[1].players === 3 && stored[0].players === 4);
  check('store: records carry the round breakdown and the game\'s own counts', stored.every((g) => g.round_log.length === g.rounds && g.rounds === (g.players === 3 ? 3 : 4) && Number.isInteger(g.tricks) && Number.isInteger(g.panda_tricks) && !('curios' in g) && !('trumps_set' in g) && Number.isInteger(g.zero_rounds) && g.round_log.every((r) => r.seats.length === g.players && ['teapot', 'umbrella', 'watch', 'pen'].includes(r.trump))));
  check('store: no hidden card lists', !JSON.stringify(stored).match(/"(hands?|stock|backRoom)"/));

  await page.click('.end--game [data-action=open-stats]');
  await page.waitForSelector('.dialog .st');
  const dlgText = await page.textContent('.dialog');
  check('stats: the panda\'s own section is there, and the screen says round, never hand', (await page.$$eval('.st h3', (hs) => hs.map((h) => h.textContent))).includes('The panda') && !/\bhands?\b/i.test(dlgText), (dlgText.match(/.{20}\bhands?\b.{20}/i) || [''])[0]);
  check('stats: with only this game played there is no table of versions', !/fives-all/.test(dlgText));

  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-csv]')]);
  const csvText = fs.readFileSync(await csvDl.path(), 'utf8');
  const csv = csvText.trim().split('\n');
  const head = csv[0].split(',');
  check('export: the csv carries the round columns and no hand column', csv.length === 3 && head.includes('rounds') && head.includes('round_scores') && head.includes('round_trumps') && !head.includes('trumps_set') && !head.some((c) => /hand/.test(c)), String(csv.length));
  const cell = (row, name) => csv[row].split(',')[head.indexOf(name)];
  check('export: csv panda_tricks, the round trumps and rounds equal the store', stored.every((g, i) => cell(i + 1, 'panda_tricks') === String(g.panda_tricks) && cell(i + 1, 'round_trumps') === g.round_log.map((r) => r.trump).join(' ') && cell(i + 1, 'rounds') === String(g.rounds)));

  const calls = await events(page);
  const ge = calls.filter((c) => c[1] === 'game_end').map((c) => c[2]);
  check('analytics: game_end carries trump_trick_pct (0 to 100), and panda_tricks, equal to the store, and none of the retired ones', ge.length === 2 && ge.every((g, i) => g.trump_trick_pct >= 0 && g.trump_trick_pct <= 100 && !('curios' in g) && g.panda_tricks === stored[i].panda_tricks && !('trumps_set' in g) && g.tricks === stored[i].tricks), JSON.stringify(ge));
  const he = calls.filter((c) => c[1] === 'hand_end').map((c) => c[2]);
  check('analytics: hand_end numbers the rounds 1 to 4 then 1 to 3, with the round\'s trick count', JSON.stringify(he.map((h) => h.hand_number)) === '[1,2,3,4,1,2,3]' && he.slice(0, 4).every((h) => h.tricks === 12) && he.slice(4).every((h) => h.tricks === 12), JSON.stringify(he));
  await page.close();
}

// ---------- a human game: the action log's kinds ----------
{
  const page = await newPage();
  await setup(page, { players: 4, types: ['human', 'easy', 'easy', 'easy'], q: 'seed=41', delay: 0 });
  const s = newStats();
  for (let guard = 0; guard < 900 && s.plays < 8; guard++) await humanStep(page, s);
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('#bug-form');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bug-form button[type=submit]')]);
  const rep = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check('bug: the report holds the four-player state (n is 4)', rep.game && rep.game.n === 4);
  check('bug: the action log is the public event tail: plays, tricks won, the panda\'s plays', rep.actionLog.length >= 8 && rep.actionLog.some((a) => a.kind === 'play') && rep.actionLog.some((a) => a.kind === 'trick-won') && rep.actionLog.some((a) => /^panda-/.test(a.kind)));
  await page.close();
}

// ---------- an abandoned game carries no result of this game ----------
{
  const page = await newPage();
  await setup(page, { players: 4, types: ['human', 'easy', 'easy', 'easy'], q: 'seed=43', delay: 0 });
  const st = newStats();
  for (let guard = 0; guard < 900 && st.plays < 6; guard++) await humanStep(page, st);
  if (await page.locator('#continue').count()) await page.click('#continue');
  page.once('dialog', (d) => d.accept());
  await page.click('[data-action=quit]');
  await page.waitForSelector('#setup-form');
  const ab = (await events(page)).filter((c) => c[1] === 'game_abandoned').map((c) => c[2]);
  check('analytics: game_abandoned carries no trump, curios or panda key (the results of this game stay out of an abandoned game)', ab.length === 1 && Object.keys(ab[0]).every((k) => !/trump|curios|panda/.test(k)), JSON.stringify(ab));
  await page.close();
}

// ---------- a shared screen: the report's game section holds no hidden pile ----------
{
  const page = await newPage();
  await setup(page, { players: 3, types: ['human', 'human', 'easy'], q: 'seed=61', delay: 0 });
  await page.waitForSelector('.cover', { timeout: 30000 });
  await page.click('.cover .btn--primary');
  await page.waitForSelector('.hand .card');
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('#bug-form');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bug-form button[type=submit]')]);
  const rep = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check('shared-screen report: the game section has no stock, deals, piles, backRoom, hands or rng key', rep.game && ['stock', 'deals', 'piles', 'backRoom', 'hands', 'rng'].every((k) => !(k in rep.game)), rep.game ? Object.keys(rep.game).join(',') : 'no game section');
  await page.close();
}

// ---------- the stats screen with this game and earlier versions, at 1440 and 390 px ----------
{
  const CODES = ['Standard rules', 'row-on', 'fives-all', 'row-off+pt-off'];
  const fake = new Map();
  const store = createStatsStore(() => ({ getItem: (k) => (fake.has(k) ? fake.get(k) : null), setItem: (k, v) => fake.set(k, v), removeItem: (k) => fake.delete(k) }));
  const rec = createRecorder(store, (() => { let t = Date.UTC(2026, 10, 20, 18, 0, 0); return () => (t += 61_000); })());
  for (let i = 0; i < 24; i++) {
    const n = [2, 3, 4][i % 3];
    const kinds = ['human', ...Array.from({ length: n - 1 }, (_, j) => ['easy', 'medium'][(i + j) % 2])];
    const ctl = createController({ seats: kinds.map((k) => ({ type: k === 'human' ? 'medium' : k })), seed: 700 + i });
    ctl.runBots();
    rec.gameStart();
    rec.gameEnd({ state: ctl.state, seats: kinds.map((k) => ({ type: k, name: '' })), seed: 700 + i });
  }
  // three in four are relabelled as they would have been saved by the earlier versions
  const data = JSON.parse(fake.get(STORED_NAMES.storeKey));
  data.games.forEach((g, i) => {
    if (i % 4 === 1) { g.rules = { PANDA_ROW: 'on', FIVES: 'suit' }; } // saved as 'std'
    if (i % 4 === 2) { g.rules = { PANDA_ROW: 'on', FIVES: 'all' }; g.rules_code = 'fives-all'; }
    if (i % 4 === 3) { g.rules = { PANDA_TRUMPS: 'off', CURIO: '2' }; g.rules_code = 'pt-off'; g.round_log.forEach((x) => { delete x.panda_score; }); }
  });
  fake.set(STORED_NAMES.storeKey, JSON.stringify(data));
  const seeded = fake.get(STORED_NAMES.storeKey);
  const wantTables = (statsHtml({ games: store.load().games }, 'all').match(/<table/g) || []).length;
  for (const [w, h] of [[1440, 1500], [390, 3200]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, acceptDownloads: true });
    await ctx.route(/cdn-cookieyes\.com|googletagmanager\.com|google-analytics\.com/, (r) => r.abort());
    await ctx.addInitScript((a) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(a.key, a.raw); sessionStorage.setItem('seeded', '1'); } } catch { /* none */ } }, { key: STORED_NAMES.storeKey, raw: seeded });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`${BASE}?botdelay=0&seed=9`);
    await page.waitForSelector('#setup-form');
    await page.click('.landing [data-action=open-stats]');
    await page.waitForSelector('.dialog .st');
    const rows = await page.$$eval('.st__table tbody th', (t) => t.map((x) => x.textContent.trim()));
    check(`${w}px: the by-rules table lists this game and the earlier versions, each once`, CODES.every((c) => rows.filter((x) => x === c).length === 1), rows.join(' | '));
    const m = await page.evaluate(() => ({ tables: document.querySelectorAll('.st__table').length, boxes: [...document.querySelectorAll('.st__scroll')].map((b) => ({ has: !!b.querySelector('.st__table'), inside: b.getBoundingClientRect().right <= document.documentElement.clientWidth + 1 })), loose: [...document.querySelectorAll('.st__table')].filter((t) => !t.closest('.st__scroll')).length }));
    check(`${w}px: every one of the ${wantTables} tables sits inside its own scroll box`, wantTables >= 5 && m.tables === wantTables && m.boxes.length === wantTables && m.loose === 0 && m.boxes.every((b) => b.has && b.inside), JSON.stringify(m));
    await ctx.close();
  }
}

check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
close();
done();
