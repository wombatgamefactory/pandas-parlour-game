// stats-browser.mjs - the stats screen, exports, analytics events and the bug reporter in the
// real UI (headless Chromium): two quick all-bot games (one under a switch) are played, then the
// stats screen split by rules_code, CSV/JSON downloads, gtag events (read back from dataLayer, with
// the third-party scripts blocked), a non-local host name with the consent and tag scripts stubbed
// (events fire, whitelisted parameters only), localhost (nothing sent), blocked localStorage, the
// pass-and-play cover, the bug-report downloads and the stats screen at 1440 and 390 px (screenshots
// into the folder named by the SHOT_DIR environment variable, when it is set).
// Needs Playwright (see tests/browser-lib.mjs); prints SKIPPED without it (exit 0), or exits 1
// with --require. Run: node tests/stats-browser.mjs [--require]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suite } from './lib.mjs';
import { requireChromium, serveRepo } from './browser-lib.mjs';
import { ALLOWED_PARAMS, EVENT_NAMES } from '../src/ui/analytics.js';
import { createStatsStore, createRecorder, STORE_KEY } from '../src/ui/stats-store.js';
import { createController } from '../src/ui/controller.js';
import { GAME_SLUG } from '../src/game-config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOT_DIR = process.env.SHOT_DIR ? path.resolve(process.env.SHOT_DIR) : null;
const { check, done } = suite('stats-browser');
const STORE = `${GAME_SLUG}-stats-v1`;
const BUGS = `${GAME_SLUG}-bugreports-v1`;
const TOKEN = /^[A-Za-z0-9_,.+-]{1,60}$/;

const chromium = await requireChromium('stats-browser');
const { base: BASE, close } = await serveRepo(ROOT);
const PORT = new URL(BASE).port;

const browser = await chromium.launch();
const pageErrors = [];
// index.html defines the real gtag (it pushes onto window.dataLayer), which would overwrite any stub,
// so the events are read back from dataLayer. The third-party scripts (consent banner, GA) are blocked.
const events = (page) => page.evaluate(() => (window.dataLayer || []).map((a) => Array.from(a)).filter((a) => a[0] === 'event'));

async function newPage(init, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  if (init) await ctx.addInitScript(init);
  await ctx.route(/cdn-cookieyes\.com|googletagmanager\.com|google-analytics\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) pageErrors.push(`console: ${m.text()}`); });
  return page;
}

/** Opens the setup page and starts a game. types: seat types; rules: { NAME: value }. */
async function start(page, { players = 4, types = ['easy', 'easy', 'easy', 'easy'], rules = {}, seed = 31, reload = true } = {}) {
  if (reload) await page.goto(`${BASE}?botdelay=0&seed=${seed}`);
  await page.waitForSelector('#setup-form');
  await page.check(`input[name=players][value="${players}"]`);
  for (let i = 0; i < players; i++) await page.selectOption(`select[name=type${i}]`, types[i]);
  if (Object.keys(rules).length) {
    await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
    for (const [k, v] of Object.entries(rules)) await page.selectOption(`select[name="rule-${k}"]`, v);
  }
  await page.click('#start');
}

const tryClick = (loc) => loc.click({ timeout: 5000 }).then(() => true, () => false);

/** An all-bot game: every round-end count has to be clicked on, so click it until the final panel is up. */
async function finish(page, limit = 150000) {
  const t0 = Date.now();
  while (Date.now() - t0 < limit) {
    if (await page.locator('.end--game').count()) return;
    if (await page.locator('#continue').count()) { await tryClick(page.locator('#continue')); continue; }
    await page.waitForTimeout(25);
  }
  throw new Error('the game did not finish');
}

async function openStats(page, from) {
  await page.click(`${from} [data-action=open-stats]`);
  await page.waitForSelector('.dialog .st');
}

/** A few human decisions (cards, round counts) so the game has progress worth abandoning or reporting. */
async function playSome(page, count) {
  let played = 0;
  for (let guard = 0; guard < 800 && played < count; guard++) {
    if (await page.locator('#continue').count()) { await tryClick(page.locator('#continue')); continue; }
    const legal = page.locator('.hand .card.is-legal');
    if (await legal.count()) { if (await tryClick(legal.first())) { played++; await page.waitForTimeout(60); } } else await page.waitForTimeout(40);
  }
  return played;
}

const handOnScreen = (page) => page.$$eval('.hand .card', (cs) => cs.map((c) => c.dataset.card));
const SWITCH = { name: 'PANDA_TRUMPS', value: 'off' };
const CODE2 = 'pt-off';

// ---------- empty state, then two games (one under a switch) ----------
{
  const page = await newPage();
  await page.goto(`${BASE}?botdelay=0&seed=31`);
  await page.waitForSelector('#setup-form');
  check('landing: a Stats link is in the top nav', (await page.locator('#topnav-links [data-action=open-stats]').count()) === 1);
  await openStats(page, '.landing');
  check('empty: shows the empty state', /No games recorded yet/.test(await page.textContent('.dialog .st')));
  check('empty: export buttons disabled', await page.$eval('[data-action=export-csv]', (b) => b.disabled));
  await page.keyboard.press('Escape');

  await start(page, { players: 4, reload: false });
  await finish(page);
  check('end screen: a Stats button is among the end buttons', (await page.locator('#end-buttons [data-action=open-stats]').count()) === 1);
  await page.click('.end [data-action=new]');
  await page.waitForSelector('#setup-form');
  await start(page, { players: 3, rules: { [SWITCH.name]: SWITCH.value }, reload: false });
  await finish(page);
  await openStats(page, '.end');
  const lead = await page.textContent('.dialog .st__lead');
  check('stats from the end screen: 2 games played', /^\s*2\s+games played/.test(lead), lead);
  const codes = await page.$$eval('.st__table tbody th', (ths) => ths.map((t) => t.textContent.trim()));
  check('stats: both rules_codes listed in the by-rules table, standard first', codes.includes('Standard rules') && codes.includes(CODE2) && codes.indexOf('Standard rules') < codes.indexOf(CODE2), codes.join(' | '));
  const sections = await page.$$eval('.st h3', (hs) => hs.map((h) => h.textContent));
  check('stats: all sections present', ['Win rate by seat type', 'Win rate by seat position', 'Scores by player count', 'The panda and the shop', 'Ties and the tiebreak', 'By rules'].every((s) => sections.includes(s)), sections.join(' | '));
  const dlgText = await page.textContent('.dialog');
  check('stats: scores by player count has 3 and 4 players', dlgText.includes('3 players') && dlgText.includes('4 players'));
  check('stats: says round, never hand', !/\bhands?\b/i.test(dlgText), (dlgText.match(/.{20}\bhands?\b.{20}/i) || [''])[0]);
  check('stats: small sample flagged', (await page.locator('.st__small').count()) > 0);
  await page.selectOption('[data-action=stats-filter]', CODE2);
  check('stats: filtering by rules_code shows just that game', new RegExp(`^\\s*1\\s+game played under ${CODE2}`).test(await page.textContent('.dialog .st__lead')));
  await page.selectOption('[data-action=stats-filter]', 'all');
  check('stats: filter back to all', /^\s*2\s+games played/.test(await page.textContent('.dialog .st__lead')));

  const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).games, STORE);
  check('store: two records, one std and one with the switch', stored.length === 2 && stored[0].rules_code === 'std' && stored[1].rules_code === CODE2 && stored[1].rules[SWITCH.name] === SWITCH.value && stored[1].players === 3 && stored[0].players === 4);
  check('store: records carry the round breakdown and the game\'s own counts', stored.every((g) => g.round_log.length === g.rounds && g.rounds === (g.players === 3 ? 3 : 4) && Number.isInteger(g.tricks) && Number.isInteger(g.panda_tricks) && Number.isInteger(g.curios) && Number.isInteger(g.trumps_set) && Number.isInteger(g.zero_rounds) && g.round_log.every((r) => r.seats.length === g.players)));
  check('store: no typed name for default seat names, and no hidden card lists', stored.every((g) => g.seats.every((s) => !('name' in s))) && !JSON.stringify(stored).match(/"(hands?|stock|backRoom)"/));

  // exports
  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-csv]')]);
  check('export: csv filename', new RegExp(`^${GAME_SLUG}-stats-\\d{4}-\\d{2}-\\d{2}\\.csv$`).test(csvDl.suggestedFilename()), csvDl.suggestedFilename());
  const csvText = fs.readFileSync(await csvDl.path(), 'utf8');
  const csv = csvText.trim().split('\n');
  const head = csv[0].split(',');
  check('export: csv has a header and one row per game, LF only, the round columns', csv.length === 3 && csv[0].startsWith('date,id,seed,players,rules_code') && !csvText.includes('\r') && head.includes('rounds') && head.includes('round_scores') && !head.some((c) => /hand/.test(c)), String(csv.length));
  check('export: csv rows carry the rules codes', csv[1].includes(',std,') && csv[2].includes(`,${CODE2},`));
  const cell = (row, name) => csv[row].split(',')[head.indexOf(name)];
  check('export: csv curios, panda_tricks and trumps_set equal the store', stored.every((g, i) => cell(i + 1, 'curios') === String(g.curios) && cell(i + 1, 'panda_tricks') === String(g.panda_tricks) && cell(i + 1, 'trumps_set') === String(g.trumps_set) && cell(i + 1, 'rounds') === String(g.rounds)));
  const [jsonDl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-json]')]);
  const json = JSON.parse(fs.readFileSync(await jsonDl.path(), 'utf8'));
  check('export: json is valid and holds both records, identical to the store', json.games.length === 2 && JSON.stringify(json.games) === JSON.stringify(stored) && /\.json$/.test(jsonDl.suggestedFilename()) && json.game === GAME_SLUG);
  check('analytics: nothing from Google is loaded on 127.0.0.1 (no consent or tag script added)', (await page.locator('script[src*="googletagmanager"], script[src*="cdn-cookieyes"]').count()) === 0);
  await page.keyboard.press('Escape');

  // analytics: setup-page events, then everything seen so far
  await page.click('.end [data-action=new]');
  await page.waitForSelector('#setup-form');
  await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
  await page.selectOption(`select[name="rule-${SWITCH.name}"]`, SWITCH.value);
  await page.click('[data-action=reset-rules]');
  await page.click('.landing [data-action=open-rules]');
  await page.keyboard.press('Escape');
  const calls = await events(page);
  const names = calls.map((c) => c[1]);
  for (const n of ['game_start', 'hand_end', 'game_end', 'stats_viewed', 'stats_exported', 'rules_opened', 'variant_changed']) check(`analytics: ${n} fired in the page`, names.includes(n));
  check('analytics: two games started, two ended, one hand_end per round (4 + 3)', names.filter((n) => n === 'game_start').length === 2 && names.filter((n) => n === 'game_end').length === 2 && names.filter((n) => n === 'hand_end').length === 7, `${names.filter((n) => n === 'hand_end').length}`);
  check('analytics: every event name is known', names.every((n) => EVENT_NAMES.includes(n)));
  const keys = new Set(calls.flatMap((c) => Object.keys(c[2] || {})));
  check('analytics: page params within the whitelist', [...keys].every((k) => ALLOWED_PARAMS.includes(k)), [...keys].join(','));
  check('analytics: values are numbers or short tokens', calls.every((c) => Object.values(c[2] || {}).every((v) => typeof v === 'number' || TOKEN.test(v))));
  check('analytics: stats_exported fired for csv and json', names.filter((n) => n === 'stats_exported').length === 2);
  const ge = calls.filter((c) => c[1] === 'game_end').map((c) => c[2]);
  check('analytics: game_end carries the result summary, rules_code and counts', ge.length === 2 && ge[0].rules_code === 'std' && ge[1].rules_code === CODE2 && ge[0].player_count === 4 && ge[0].hands === 4 && ge[1].hands === 3
    && ge.every((g) => g.game_name === 'pandas-parlour' && Number.isInteger(g.winning_score) && Number.isInteger(g.winning_margin) && /^(easy|shared)$/.test(g.winner_seat_type) && /^(yes|no)$/.test(g.tiebreak_used) && g.trump_trick_pct >= 0 && g.trump_trick_pct <= 100 && g.human_players === 0 && g.human_rank === undefined && g.bot_levels.startsWith('easy')), JSON.stringify(ge));
  check('analytics: game_end carries curios, panda_tricks and trumps_set, equal to the store', ge.every((g, i) => g.curios === stored[i].curios && g.panda_tricks === stored[i].panda_tricks && g.trumps_set === stored[i].trumps_set));
  check('analytics: game_end matches the stored record', ge[0].winning_score === stored[0].winning_score && ge[0].winning_margin === stored[0].margin && ge[1].winning_score === stored[1].winning_score && ge[0].tricks === stored[0].tricks);
  const he = calls.filter((c) => c[1] === 'hand_end').map((c) => c[2]);
  check('analytics: hand_end numbers the rounds 1 to 4 then 1 to 3, with the round\'s trick count', JSON.stringify(he.map((h) => h.hand_number)) === '[1,2,3,4,1,2,3]' && he.slice(0, 4).every((h) => h.tricks === 10) && he.slice(4).every((h) => h.tricks === 12), JSON.stringify(he));
  const ve = calls.filter((c) => c[1] === 'variant_changed').map((c) => c[2]);
  check('analytics: variant_changed for the switch and for the reset', ve.length >= 2 && ve.some((v) => v.rules_code === CODE2) && ve[ve.length - 1].rules_code === 'std' && ve.every((v) => Object.keys(v).sort().join() === 'game_name,player_count,rules_code'), JSON.stringify(ve));
  check('analytics: nothing sent says who won by name, or carries a name or seed', !JSON.stringify(calls).match(/bot 1|Player|You|Charles|Loretta|Jean|Alan|seed/));

  // the clear button, with a confirm
  await openStats(page, '.landing');
  page.once('dialog', (d) => d.dismiss());
  await page.click('[data-action=clear-stats]');
  check('clear: dismissing the confirm keeps the data', (await page.locator('.dialog .st__table').count()) > 0);
  page.once('dialog', (d) => d.accept());
  await page.click('[data-action=clear-stats]');
  await page.waitForSelector('.st__empty');
  check('clear: accepting empties the store', (await page.evaluate((k) => localStorage.getItem(k), STORE)) === null);
  await page.close();
}

// ---------- a non-local host name: the consent banner, then the tag; events with whitelisted parameters ----------
{
  const b2 = await chromium.launch({ args: ['--host-resolver-rules=MAP game.example.test 127.0.0.1'] });
  const ctx = await b2.newContext({ viewport: { width: 1280, height: 900 } });
  const seen = [];
  await ctx.route(/cdn-cookieyes\.com/, (r) => { seen.push('cookieyes'); r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.__consent = "granted";' }); });
  await ctx.route(/googletagmanager\.com/, (r) => { seen.push(`gtag:${/id=(G-[A-Z0-9]+)/.exec(r.request().url())[1]}`); r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.__tagLoaded = window.__consent === "granted";' }); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(`http://game.example.test:${PORT}/?botdelay=0&seed=71`);
  await page.waitForSelector('#setup-form');
  await page.waitForTimeout(400);
  check('real host: CookieYes is requested first, then the Google tag for the shared property', seen.join(',') === 'cookieyes,gtag:G-FNNQF917JJ', seen.join(','));
  check('real host: the tag loaded only after the consent script had run', await page.evaluate(() => window.__tagLoaded === true));
  check('real host: the tag is configured in dataLayer', await page.evaluate(() => (window.dataLayer || []).some((a) => a[0] === 'config' && a[1] === 'G-FNNQF917JJ')));
  await start(page, { players: 2, types: ['easy', 'easy'], reload: false });
  await finish(page);
  const calls = await events(page);
  const names = calls.map((c) => c[1]);
  check('real host: game_start, one hand_end per round (4) and game_end fired', names.filter((n) => n === 'game_start').length === 1 && names.filter((n) => n === 'hand_end').length === 4 && names.filter((n) => n === 'game_end').length === 1, names.join(','));
  check('real host: every parameter is whitelisted and a number or short token, and game_name is pandas-parlour', calls.every((c) => Object.entries(c[2] || {}).every(([k, v]) => ALLOWED_PARAMS.includes(k) && (typeof v === 'number' || TOKEN.test(v))) && c[2].game_name === 'pandas-parlour'));
  check('real host: no name, seed or sentence is sent', !JSON.stringify(calls).match(/Charles|Loretta|seed/));
  await page.close();
  await b2.close();
}

// ---------- localhost and 127.0.0.1: nothing is requested, nothing is sent ----------
for (const host of ['127.0.0.1', 'localhost']) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const third = [];
  page.on('request', (r) => { if (!/^(http:\/\/(127\.0\.0\.1|localhost):\d+\/|data:|blob:)/.test(r.url())) third.push(r.url()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(`http://${host}:${PORT}/?botdelay=0&seed=72`);
  await page.waitForSelector('#setup-form');
  await start(page, { players: 2, types: ['easy', 'easy'], reload: false });
  await finish(page);
  await page.waitForTimeout(200);
  check(`${host}: no third-party request and no consent or tag script`, third.length === 0 && (await page.locator('script[src*="googletagmanager"], script[src*="cdn-cookieyes"]').count()) === 0, third.join(' '));
  check(`${host}: the game still queues its events locally (no hit leaves)`, (await events(page)).length > 0);
  await ctx.close();
}

// ---------- human game: bug reporter, abandonment ----------
{
  const page = await newPage();
  await start(page, { players: 4, types: ['human', 'easy', 'easy', 'easy'], seed: 41 });
  check('bug: button on body, on the game screen', (await page.locator('body > #bug-button').count()) === 1);
  const played = await playSome(page, 5);
  check('bug: human played some decisions', played >= 5, String(played));
  check('bug: button still there after re-renders', (await page.locator('body > #bug-button').count()) === 1);
  check('bug: button visible while a hand is on show', await page.isVisible('#bug-button'));
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('#bug-form');
  await page.fill('#bug-form [name=title]', 'Card would not play');
  await page.fill('#bug-form [name=happened]', 'clicked and nothing');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bug-form button[type=submit]')]);
  const text = fs.readFileSync(await dl.path(), 'utf8');
  const rep = JSON.parse(text);
  check('bug: file name from id and title', new RegExp(`^${GAME_SLUG}-\\d{8}-\\d{6}-[a-z0-9]+-card-would-not-play\\.json$`).test(dl.suggestedFilename()), dl.suggestedFilename());
  check('bug: valid JSON that round-trips', JSON.stringify(JSON.parse(JSON.stringify(rep))) === JSON.stringify(rep) && text.trim().startsWith('{'));
  check('bug: report has build, rules, state, diagnostics, controller and logs', rep.schemaVersion === 1 && rep.build.game === GAME_SLUG && rep.controller.rulesCode === 'std' && rep.gameMode === 'full' && rep.game && rep.game.kind === 'game' && rep.game.n === 4 && rep.diagnostics && Array.isArray(rep.diagnostics.cards) && Array.isArray(rep.diagnostics.legalActions) && rep.controller.seed === 41 && rep.player.title === 'Card would not play' && rep.player.whatHappened === 'clicked and nothing');
  check('bug: action log is the public event tail: plays, tricks won, the panda', rep.actionLog.length >= 8 && new Set(rep.actionLog.map((a) => a.seatType)).size >= 2 && rep.actionLog.some((a) => a.kind === 'play') && rep.actionLog.some((a) => a.kind === 'trick-won') && rep.actionLog.some((a) => /^panda-/.test(a.kind)));
  check('bug: mailto link shown with the contact address', (await page.locator('.bug a[href^="mailto:info@wombatgamefactory.com?"]').count()) === 1);
  const archived = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), BUGS);
  check('bug: a copy is archived locally and equals the download', archived.length === 1 && JSON.stringify(archived[0]) === JSON.stringify(rep));
  await page.click('.bug .btn--primary');
  check('bug: modal closes', (await page.locator('.bug').count()) === 0);
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('.bug__past');
  await page.click('.bug__past summary');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('.bug__past [data-bug=redownload]')]);
  check('bug: past report re-downloads identically', JSON.stringify(JSON.parse(fs.readFileSync(await dl2.path(), 'utf8'))) === JSON.stringify(rep));
  await page.keyboard.press('Escape');
  check('bug: Escape closes the modal', (await page.locator('.bug').count()) === 0);

  // leaving a running game through Setup counts as abandoning it (once)
  const before = (await events(page)).filter((c) => c[1] === 'game_abandoned').length;
  if (await page.locator('#continue').count()) await page.click('#continue'); // a round count may be up
  page.once('dialog', (d) => d.accept());
  await page.click('[data-action=quit]');
  await page.waitForSelector('#setup-form');
  const abandoned = (await events(page)).filter((c) => c[1] === 'game_abandoned');
  check('analytics: game_abandoned fires once when leaving a running game', before === 0 && abandoned.length === 1, `${before} -> ${abandoned.length}`);
  const ab = abandoned[0] ? abandoned[0][2] : {};
  check('analytics: game_abandoned carries usage and progress, not results', Object.keys(ab).every((k) => ALLOWED_PARAMS.includes(k) && !/winn|rank|tiebreak|trump|curios|panda/.test(k)) && ab.tricks >= 1 && ab.hands >= 0 && ab.human_players === 1 && ab.bot_players === 3 && ab.player_count === 4, JSON.stringify(ab));
  check('store: an abandoned game is not recorded', (await page.evaluate((k) => localStorage.getItem(k), STORE)) === null);
  await page.close();
}

// ---------- pass-and-play: no bug report while the cover is up; a report holds only the seat's own view ----------
{
  const page = await newPage();
  await start(page, { players: 3, types: ['human', 'human', 'easy'], seed: 61 });
  await page.waitForSelector('.cover', { timeout: 30000 });
  check('cover: body is marked covered', (await page.getAttribute('body', 'data-covered')) === '1');
  check('cover: the bug button is not available', !(await page.isVisible('#bug-button')));
  await page.keyboard.press('Control+Shift+B');
  await page.waitForTimeout(200);
  check('cover: Ctrl+Shift+B opens nothing (no hands in a report)', (await page.locator('.bug').count()) === 0);
  await page.click('.cover .btn--primary');
  await page.waitForSelector('.hand .card');
  check('cover: after revealing, the button is back and the shortcut works', (await page.isVisible('#bug-button')) && (await (async () => { await page.keyboard.press('Control+Shift+B'); return page.waitForSelector('#bug-form', { timeout: 3000 }).then(() => true, () => false); })()));
  check('cover: the report form says it holds only this player\'s view', /never another player/.test(await page.textContent('.bug__lead')));
  const mine = await handOnScreen(page).catch(() => []);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('#bug-form');
  const mine2 = await handOnScreen(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bug-form button[type=submit]')]);
  const rep = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  const s = JSON.stringify(rep);
  check('shared-screen report: seat view only, no seed, no stock, no hands, no rng', rep.gameMode === 'seat-view' && rep.controller.seed === null && rep.game.kind === 'view' && !('stock' in rep.game) && !('hands' in rep.game) && !('rng' in rep.game) && !('deals' in rep.game) && !('piles' in rep.game) && !('backRoom' in rep.game) && !/"seed":\s*\d/.test(s) && !/[?&]seed=/.test(rep.environment.url), `${rep.gameMode} ${rep.controller.seed} ${Object.keys(rep.game).join(',')}`);
  check('shared-screen report: the hand is the one on screen, and the diagnostics are for it', mine.length > 0 && JSON.stringify([...rep.game.hand].sort()) === JSON.stringify([...mine2].sort()) && JSON.stringify(rep.diagnostics.cards.map((c) => c.card).sort()) === JSON.stringify([...mine2].sort()));
  await page.click('.bug .btn--primary');
  await page.close();
}

// ---------- localStorage blocked: the game and the screens still work ----------
{
  const page = await newPage(() => {
    const boom = () => { throw new Error('storage blocked'); };
    Object.defineProperty(window, 'localStorage', { get: boom, configurable: true });
  });
  await start(page, { players: 3, seed: 51, types: ['easy', 'easy', 'easy'] });
  await finish(page);
  check('blocked storage: game reached the end panel', (await page.locator('.end--game').count()) === 1);
  await openStats(page, '.end');
  check('blocked storage: stats screen shows the empty state', /No games recorded yet/.test(await page.textContent('.dialog .st')));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('#bug-form');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bug-form button[type=submit]')]);
  check('blocked storage: bug report still downloads', JSON.parse(fs.readFileSync(await dl.path(), 'utf8')).schemaVersion === 1);
  await page.close();
}

// ---------- no gtag at all ----------
{
  const page = await newPage(() => { document.addEventListener('DOMContentLoaded', () => { window.gtag = undefined; }); });
  await start(page, { players: 3, seed: 52, types: ['easy', 'easy', 'easy'] });
  await finish(page);
  check('no gtag: game completes', (await page.locator('.end--game').count()) === 1);
  await openStats(page, '.end');
  check('no gtag: the game is still recorded locally', /^\s*1\s+game played/.test(await page.textContent('.dialog .st__lead')));
  await page.close();
}

// ---------- the stats screen at 1440 and 390 px, with a spread of games in the store ----------
{
  // records from the real engine and the real recorder, put into localStorage before the page loads
  const fake = new Map();
  const store = createStatsStore(() => ({ getItem: (k) => (fake.has(k) ? fake.get(k) : null), setItem: (k, v) => fake.set(k, v), removeItem: (k) => fake.delete(k) }));
  const rec = createRecorder(store, (() => { let t = Date.UTC(2026, 10, 20, 18, 0, 0); return () => (t += 61_000); })());
  const plan = [];
  const SW = [{}, {}, {}, { PANDA_TRUMPS: 'off' }, { CURIO: '3' }, { PANDA_TRUMPS: 'off', CURIO: '3' }];
  for (let i = 0; i < 24; i++) {
    const n = 2 + (i % 3);
    const kinds = n === 2 ? ['human', ['easy', 'medium', 'hard'][i % 3]] : n === 3 ? ['human', 'medium', ['easy', 'hard'][i % 2]] : ['human', 'easy', 'medium', 'hard'];
    plan.push({ n, kinds, rules: SW[i % SW.length], seed: 500 + i });
  }
  for (const p of plan) {
    const ctl = createController({ seats: p.kinds.map((k) => ({ type: k === 'human' ? 'medium' : k })), seed: p.seed, rules: p.rules });
    ctl.runBots();
    rec.gameStart();
    rec.gameEnd({ state: ctl.state, seats: p.kinds.map((k) => ({ type: k, name: '' })), seed: p.seed });
  }
  const seeded = fake.get(STORE_KEY);
  const widths = [[1440, 1500], [390, 3200]];
  for (const [w, h] of widths) {
    const page = await newPage(null, { width: w, height: h });
    await page.addInitScript((raw) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pandas-parlour-stats-v1', raw); sessionStorage.setItem('seeded', '1'); } } catch { /* none */ } }, seeded);
    await page.goto(`${BASE}?botdelay=0&seed=9`);
    await page.waitForSelector('#setup-form');
    await openStats(page, '.landing');
    const lead = await page.textContent('.dialog .st__lead');
    check(`${w}px: the stats screen shows the 24 seeded games`, /^\s*24\s+games played/.test(lead), lead);
    const m = await page.evaluate(() => {
      const d = document.querySelector('.dialog');
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        dialog: d.scrollWidth - d.clientWidth,
        tables: [...document.querySelectorAll('.st__scroll')].map((s) => ({ scrolls: s.scrollWidth > s.clientWidth, inside: s.getBoundingClientRect().right <= document.documentElement.clientWidth + 1 })),
        outside: [...document.querySelectorAll('.dialog *')].filter((e) => !e.closest('.st__scroll') && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length,
      };
    });
    check(`${w}px: no horizontal page scroll, and the dialog does not overflow sideways`, m.page <= 0 && m.dialog <= 0, JSON.stringify(m));
    check(`${w}px: every table sits inside its own box, and nothing else sticks out`, m.tables.length >= 5 && m.tables.every((t) => t.inside) && m.outside === 0, JSON.stringify(m));
    if (w === 390) check('390px: the wide tables scroll inside their own box', m.tables.some((t) => t.scrolls), JSON.stringify(m.tables));
    check(`${w}px: the by-rules table lists four rules codes`, (await page.$$eval('.st__table tbody th', (t) => t.map((x) => x.textContent.trim()).filter((x) => /^(Standard rules|pt-off|cur-3|pt-off\+cur-3)$/.test(x)))).length === 4);
    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(SHOT_DIR, `stats-${w}.png`) }).catch((e) => console.log(`  (screenshot failed: ${String(e.message).slice(0, 80)})`));
    }
    await page.close();
  }
}

check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
close();
done();
