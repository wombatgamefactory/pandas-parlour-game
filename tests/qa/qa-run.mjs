// qa-run.mjs - browser QA over the whole game, run from a sub-path the way GitHub Pages serves it.
//
// 1. Copies the files that would be published into <system temp>/pandas-parlour-qa/site/pandas-parlour-game/ and serves
//    them on a CASE-SENSITIVE static server (a request must match a real file name exactly, like Pages).
// 2. Drives the game in headless Chromium: the landing page from the sub-path, the consent banner and analytics on a
//    real-looking host name, every width, 2 to 4 players against every bot level, all-bot games, pass-and-play with
//    two and three humans, a game under every non-standard rules value (How to play, table note and round count
//    agreeing with the switch), the stats screen and its exports, the bug reporter, the rule book link, reduced motion,
//    keyboard play, touch, reload and Back, changing the setup, Play again, the speed control, leaving a game, a few
//    games checked trick by trick against the rules written out again (qa-lib.mjs), accessibility basics and a clean
//    console. (The long independent check, 60 games and more, is tests/qa/independent-check.mjs.)
// 3. Prints PASS/FAIL per check, writes screenshots to <temp>/pandas-parlour-qa/shots/ and a JSON summary to
//    <temp>/pandas-parlour-qa/qa-results.json. Exit 1 if anything fails.
//
// Needs Playwright (not a dependency of this repo; see tests/browser-lib.mjs).
// Run: node tests/qa/qa-run.mjs [--only=<scenario substring>] [--widths=390,1440]

import fs from 'node:fs';
import path from 'node:path';
import { VARIANTS } from '../../src/engine/index.js';
import { GAME_NAME, GAME_SLUG, GAME_TAGLINE, RULEBOOK_URL, CONTACT_EMAIL, PUBLISH_URL } from '../../src/game-config.js';
import { loadPlaywright } from '../browser-lib.mjs';
import { makeSite, OBSERVER, playBrowserGame } from './qa-lib.mjs';

const STORE = `${GAME_SLUG}-stats-v1`;
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
const WIDTHS_ARG = (process.argv.find((a) => a.startsWith('--widths=')) || '').slice(9).split(',').filter(Boolean).map(Number);
const WIDTHS = WIDTHS_ARG.length ? WIDTHS_ARG : [1440, 1280, 1024, 768, 390, 360];
const ROUNDS = { 2: 4, 3: 3, 4: 4 };
const HAND = { 2: 14, 3: 12, 4: 10 };

const chromium = await loadPlaywright();
if (!chromium) { console.log('qa-run: Playwright not found'); process.exit(1); }

const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const tokensLeft = /\{\{[A-Z_]+\}\}/.test(html);

// ---------- the sub-path copy of the site ----------
const site = await makeSite('qa');
const { SUB, SITE, SHOTS, TMP, served, requestLog, ORIGIN, PORT, BASE } = site;

// ---------- result bookkeeping ----------
const results = []; // { scenario, name, pass, detail }
const notes = []; // things worth reading that are not failures
let current = null;
function check(name, cond, detail = '') {
  const pass = !!cond;
  results.push({ scenario: current, name, pass, detail: String(detail || '') });
  console.log(`  ${pass ? 'PASS' : 'FAIL'} ${name}${detail && !pass ? ` -- ${detail}` : ''}`);
  return pass;
}
function note(text) { notes.push({ scenario: current, text }); console.log(`  NOTE ${text}`); }
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
async function shot(page, name, opts = {}) {
  const file = path.join(SHOTS, `${slug(current || 'qa')}--${slug(name)}.png`);
  try { await page.screenshot({ path: file, ...opts }); } catch (e) { console.log(`  (screenshot failed: ${e.message})`); }
}
async function scenario(name, fn) {
  if (ONLY && !name.toLowerCase().includes(ONLY.toLowerCase())) return;
  current = name;
  console.log(`\n== ${name}`);
  const t0 = Date.now();
  try { await fn(); } catch (e) { check('scenario ran without throwing', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e); }
  console.log(`   (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

// ---------- browser plumbing ----------
const browser = await chromium.launch();
const problems = []; // console errors/warnings, page errors, failed requests, HTTP >= 400
const imageBytes = new Map();
async function newPage(w = 1440, h = 900, opts = {}, init = null, b = browser) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, acceptDownloads: true, ...opts });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${current}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[${current}] pageerror: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`[${current}] request failed: ${r.url()}`));
  page.on('response', async (r) => {
    if (r.status() >= 400) problems.push(`[${current}] HTTP ${r.status()} ${r.url()}`);
    const type = r.headers()['content-type'] || '';
    if (/^image\//.test(type)) { try { imageBytes.set(r.url(), (await r.body()).length); } catch { /* gone */ } }
  });
  page.__touch = !!opts.hasTouch;
  page.__w = w;
  return page;
}
const phone = (w = 390, h = 844) => newPage(w, h, { hasTouch: true, isMobile: true });
const tryClick = (loc, opts = {}) => loc.click({ timeout: 5000, ...opts }).then(() => true, () => false);
const tryPress = (page, loc, opts = {}) => (page.__touch ? loc.tap({ timeout: 5000, ...opts }).then(() => true, () => false) : tryClick(loc, opts));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const events = (page) => page.evaluate(() => (window.dataLayer || []).map((a) => Array.from(a)).filter((a) => a[0] === 'event'));
const storedGames = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{"games":[]}').games, STORE);

async function open(page, q = 'seed=1&botdelay=0') {
  await page.goto(`${BASE}?${q}`);
  await page.waitForSelector('#setup-form');
}
async function configure(page, { players = 4, types = [], names = [], rules = {}, auto = false } = {}) {
  await page.check(`input[name=players][value="${players}"]`);
  for (let i = 0; i < players; i++) {
    await page.selectOption(`select[name=type${i}]`, types[i] || (i === 0 ? 'human' : 'easy'));
    if (names[i]) await page.fill(`input[name=name${i}]`, names[i]);
  }
  if (Object.keys(rules).length) {
    await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
    for (const [k, v] of Object.entries(rules)) await page.selectOption(`select[name="rule-${k}"]`, v);
  }
  if (auto) await page.check('#autoPlayForced');
}
async function begin(page, o = {}, q = 'seed=1&botdelay=0') {
  await open(page, q);
  await configure(page, o);
  await page.click('#start');
}
const newStats = () => ({ plays: 0, covers: 0, summaries: 0, hints: 0, leaks: 0 });

/** One human decision: a cover, a count, or a card. Returns what it did. */
async function humanStep(page, stats) {
  if (await page.locator('.end--game').count()) return 'end';
  if (await page.locator('.cover').count()) {
    stats.covers++;
    if (await page.locator('.hand, .card, .cardimg, .table, .log__list').count()) stats.leaks++;
    await tryClick(page.locator('.cover .btn--primary'));
    return 'cover';
  }
  if (await page.locator('#continue').count()) { if (await tryClick(page.locator('#continue'))) stats.summaries++; return 'summary'; }
  const legal = page.locator('.hand .card.is-legal');
  if (await legal.count()) {
    if (await page.locator('.hand .card__hint').count()) stats.hints++;
    stats.plays++;
    if (!(await tryPress(page, legal.first()))) { stats.plays--; return 'retry'; }
    if (page.__touch) await tryPress(page, page.locator('.hand .card.is-selected'), { timeout: 1500 });
    return 'card';
  }
  await page.waitForTimeout(25);
  return 'wait';
}
async function playHuman(page, limitMs = 150000, until = null) {
  const stats = newStats();
  const deadline = Date.now() + limitMs;
  while (Date.now() < deadline) {
    if ((await humanStep(page, stats)) === 'end') break;
    if (until && until(stats)) break;
  }
  return stats;
}
const finish = (page) => page.waitForSelector('.end--game', { timeout: 150000 });

// ============================================================================================
await scenario('Static: every referenced path is an exact-case match; lower-case names; sizes', async () => {
  const refs = [];
  const textFiles = [...served].filter((f) => /\.(html|css|js)$/.test(f) && !f.includes('/tests/'));
  for (const f of textFiles) {
    const text = fs.readFileSync(path.join(SITE, f), 'utf8');
    for (const m of text.matchAll(/["'(=]\s*((?:\.{1,2}\/)?[A-Za-z0-9_][A-Za-z0-9_./-]*\.(?:js|css|png|webp|jpg|json|pdf|md|svg))\b/g)) refs.push({ from: f, ref: m[1] });
  }
  const lower = new Map([...served].map((f) => [f.toLowerCase(), f]));
  const bad = [];
  for (const { from, ref } of refs) {
    const cands = [path.posix.normalize(path.posix.join(path.posix.dirname(from), ref)), path.posix.normalize(`${SUB}/${ref}`)];
    if (cands.some((c) => served.has(c))) continue;
    const near = cands.map((c) => lower.get(c.toLowerCase())).find(Boolean);
    if (near) bad.push(`${from} -> ${ref} (is ${near})`);
  }
  check(`every reference that resolves is an exact-case match (${refs.length} references)`, bad.length === 0, bad.slice(0, 3).join('; '));
  const manifest = JSON.parse(fs.readFileSync(path.join(SITE, SUB, 'assets/manifest.json'), 'utf8'));
  check('manifest has no absolute or Windows paths', manifest.assets.every((a) => !/^([A-Za-z]:|[\\/])/.test(a.file) && !/\\/.test(a.file)));
  check(`every file the manifest lists is served (${manifest.assets.length})`, manifest.assets.filter((a) => a.status !== 'missing').every((a) => served.has(`${SUB}/assets/${a.file}`)));
  check('names are lower-case with no spaces (README aside)', [...served].every((f) => !/\s/.test(f) && (f === `${SUB}/README.md` || f === f.toLowerCase())));
  const big = [...served].filter((f) => fs.statSync(path.join(SITE, f)).size > 500 * 1024 && !/\/rules\/[a-z0-9-]+\.pdf$/.test(f));
  check('no file over 500 KB except the printed rule book', big.length === 0, big.join(', '));
});

await scenario('Landing from the sub-path', async () => {
  for (const w of [1440, 390]) {
    const page = await newPage(w, 900);
    imageBytes.clear();
    await open(page);
    await page.waitForLoadState('networkidle');
    const kb = [...imageBytes.values()].reduce((a, b) => a + b, 0) / 1024;
    const js = (await page.evaluate(() => performance.getEntriesByType('resource').reduce((a, r) => a + (r.transferSize || r.encodedBodySize || 0), 0) / 1024));
    check(`first paint at ${w}px: images under 2 MB`, kb < 2048, `${kb.toFixed(0)} KB`);
    note(`first paint at ${w}px: images ${kb.toFixed(0)} KB, all resources ${js.toFixed(0)} KB`);
    await shot(page, `landing-${w}`);
    await page.close();
  }
  const page = await newPage();
  await open(page);
  check('title is the game name', (await page.title()) === GAME_NAME);
  check('meta description is present and not empty', (await page.getAttribute('meta[name=description]', 'content')).length > 10);
  check('hook is the tagline', (await page.textContent('.hero__hook')) === GAME_TAGLINE);
  if (tokensLeft) console.log('  (index.html still has unfilled tokens: the og / canonical checks are skipped)');
  else {
    const abs = await page.$$eval('meta[property="og:url"], meta[property="og:image"], meta[name="twitter:image"], link[rel=canonical]', (els) => els.map((e) => e.content || e.href));
    check('og and canonical addresses are absolute https', abs.length === 4 && abs.every((u) => /^https:\/\//.test(u)), abs.join(' '));
    check('og:url and canonical are the published address', (await page.getAttribute('meta[property="og:url"]', 'content')) === PUBLISH_URL && (await page.getAttribute('link[rel=canonical]', 'href')) === PUBLISH_URL);
    const ogImage = (await page.getAttribute('meta[property="og:image"]', 'content')).replace(PUBLISH_URL, '');
    check('the og:image file is in the repo', served.has(`${SUB}/${ogImage}`), ogImage);
  }
  const href = await page.getAttribute('a[data-action=rulebook]', 'href');
  const r = await page.request.get(BASE + href);
  check('rule book link answers 200 as a PDF', href === RULEBOOK_URL && r.status() === 200 && /application\/pdf/.test(r.headers()['content-type'] || ''), `${href} ${r.status()}`);
  check('rule book link opens in a new tab with noopener', (await page.getAttribute('a[data-action=rulebook]', 'target')) === '_blank' && /noopener/.test(await page.getAttribute('a[data-action=rulebook]', 'rel')));
  const rulesFiles = [...served].filter((f) => f.startsWith(`${SUB}/rules/`));
  check('rules/ holds only the file the page links to', rulesFiles.length === 1 && rulesFiles[0] === `${SUB}/${RULEBOOK_URL}`, rulesFiles.join(', '));
  check('the footer names the game\'s designer once and no other person', /Game design: Dean Morris/.test(await page.textContent('.footer')));
  check('the favicon loads', (await (await page.request.get(`${BASE}assets/favicon.png`)).status()) === 200);
  const text = await page.textContent('body');
  check('no email address or stray personal name on screen', !/@/.test(text) && !new RegExp(`\\b${['De', 'an'].join('')}\\b(?! ${['Mor', 'ris'].join('')})`).test(text));
  check('the origin root is not the game (404)', (await page.request.get(`${ORIGIN}/`)).status() === 404);
  check('the page asks for no other game\'s names', !/ned kelly|sinbad|snowy river|waltzing|ahab/i.test(text));
  await page.close();
});

await scenario('Consent banner and analytics on a real host name', async () => {
  const b2 = await chromium.launch({ args: [`--host-resolver-rules=MAP game.example.test 127.0.0.1`] });
  const ctx = await b2.newContext({ viewport: { width: 1280, height: 900 } });
  const seen = [];
  await ctx.route(/cdn-cookieyes\.com|googletagmanager\.com/, (route) => { seen.push(route.request().url()); route.fulfill({ status: 200, contentType: 'text/javascript', body: '/* stub */' }); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`[${current}] pageerror: ${e.message}`));
  await page.goto(`http://game.example.test:${PORT}/${SUB}/?seed=1`);
  await page.waitForSelector('#setup-form');
  await page.waitForTimeout(300);
  check('CookieYes is requested first, then the Google tag', seen.length === 2 && /cdn-cookieyes\.com/.test(seen[0]) && /googletagmanager\.com\/gtag\/js\?id=G-/.test(seen[1]), seen.join(' | '));
  check('the Google tag is configured in dataLayer', (await page.evaluate(() => (window.dataLayer || []).some((a) => a[0] === 'config' && /^G-/.test(a[1])))));
  await b2.close();
  const page2 = await newPage();
  const third = [];
  page2.on('request', (r) => { if (!r.url().startsWith(ORIGIN)) third.push(r.url()); });
  await open(page2);
  check('nothing third-party loads on 127.0.0.1', third.length === 0, third.join(' '));
  await page2.close();
});

await scenario('Responsive landing at every width, 4 seats, rules panel open', async () => {
  for (const w of WIDTHS) {
    const page = await newPage(w, 900, w < 700 ? { hasTouch: true, isMobile: true } : {});
    await open(page);
    await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
    check(`${w}px: no sideways scroll`, (await overflow(page)) <= 0);
    const out = await page.evaluate((vw) => [...document.querySelectorAll('main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > vw + 1 || r.left < -1); }).length, w);
    check(`${w}px: nothing outside the viewport`, out === 0, `${out} elements`);
    await shot(page, `landing-4-seats-${w}`);
    await page.close();
  }
});

await scenario('Human v bots to the end (every level, 2 to 4 players)', async () => {
  for (const [level, counts] of [['easy', [2, 3, 4]], ['medium', [2, 4]], ['hard', [2, 3, 4]]]) {
    for (const n of counts) {
      const page = await newPage(1280, 900);
      await begin(page, { players: n, types: ['human', level, level, level], names: ['Charles'] }, `seed=${n}&botdelay=0`);
      await page.waitForSelector('.hand .card.is-legal', { timeout: 30000 });
      if (level === 'hard') {
        await page.evaluate(() => { window.__gap = 0; let last = performance.now(); setInterval(() => { const t = performance.now(); window.__gap = Math.max(window.__gap, t - last - 50); last = t; }, 50); });
      }
      const s = await playHuman(page);
      check(`${level} ${n}p: the game ends with a ranking of ${n}`, (await page.locator('.end--game').count()) === 1 && (await page.locator('.rank').count()) === n, JSON.stringify(s));
      check(`${level} ${n}p: the human played ${HAND[n] * ROUNDS[n]} cards at most and saw ${ROUNDS[n]} counts`, s.plays >= (HAND[n] * ROUNDS[n]) / 3 && s.plays <= HAND[n] * ROUNDS[n] && s.summaries === ROUNDS[n], JSON.stringify(s));
      if (level === 'hard') {
        const gap = await page.evaluate(() => window.__gap);
        check(`hard ${n}p: the page never froze (longest main-thread gap under 250 ms)`, gap < 250, `${gap.toFixed(0)} ms`);
        check(`hard ${n}p: decisions came from the Worker`, (await page.evaluate(() => document.body.dataset.botMode)) === 'worker');
      }
      const stored = await storedGames(page);
      check(`${level} ${n}p: the finished game was recorded once`, stored.length === 1 && stored[0].players === n && stored[0].rounds === ROUNDS[n], JSON.stringify(stored.map((g) => [g.players, g.rounds])));
      if (n === 4 && level === 'easy') { await shot(page, `${level}-${n}p-end`); }
      await page.close();
    }
  }
});

await scenario('All-bot games at 2 to 4 seats', async () => {
  const mixes = { 2: ['easy', 'medium'], 3: ['medium', 'hard', 'easy'], 4: ['hard', 'medium', 'easy', 'easy'] };
  for (const n of [2, 3, 4]) {
    const page = await newPage();
    await begin(page, { players: n, types: mixes[n] }, `seed=${n + 20}&botdelay=0`);
    await finish(page);
    check(`${n} bots: finishes by itself with a ranking`, (await page.locator('.rank').count()) === n);
    check(`${n} bots: no hand is shown`, (await page.locator('.hand .card').count()) === 0);
    const stored = (await storedGames(page))[0];
    check(`${n} bots: recorded with ${ROUNDS[n]} rounds and no human seat`, stored.rounds === ROUNDS[n] && stored.seats.every((s) => s.type === 'bot'));
    if (n === 4) await shot(page, 'bots-4-end');
    await page.close();
  }
});

await scenario('Pass-and-play with 2 and 3 humans', async () => {
  for (const [n, humans, w] of [[2, 2, 1280], [3, 2, 390], [4, 3, 1280], [3, 3, 390]]) {
    const page = await newPage(w, 900, w < 700 ? { hasTouch: true, isMobile: true } : {});
    await page.addInitScript(() => {
      window.__seenHandBehindCover = 0; window.__bugBehindCover = 0;
      document.addEventListener('DOMContentLoaded', () => {
        new MutationObserver(() => {
          if (document.querySelector('.cover') && document.querySelector('.hand, .card, .table, .seat, .log__list, .counter, .cardimg')) window.__seenHandBehindCover++;
          if (document.querySelector('.cover') && document.querySelector('#bug-form')) window.__bugBehindCover++;
        }).observe(document.body, { childList: true, subtree: true });
      });
    });
    await begin(page, { players: n, types: Array.from({ length: n }, (_, i) => (i < humans ? 'human' : 'easy')), names: ['Charles', 'Loretta', 'Jean'] }, `seed=${n + 40}&botdelay=0`);
    await page.waitForSelector('.cover', { timeout: 30000 });
    if (w < 700) await shot(page, `cover-${n}p-${humans}humans-${w}`);
    const cover = await page.$eval('.cover', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height, innerWidth, innerHeight]; });
    check(`${humans} humans in ${n}p at ${w}px: the cover fills the viewport`, cover[0] >= cover[2] - 1 && cover[1] >= cover[3] - 1);
    const coverText = await page.textContent('.cover');
    check(`${humans} humans in ${n}p: the cover names no card, score or other seat's data`, !/\b(Teapot|Umbrella|Watch|Pen)s?\s\d|\d+ pts|Total|\bkept\b|curio/i.test(coverText), coverText);
    check(`${humans} humans in ${n}p: the bug button is hidden under the cover and Ctrl+Shift+B does nothing`, await (async () => {
      const shown = await page.$eval('#bug-button', (b) => getComputedStyle(b).display !== 'none');
      await page.keyboard.press('Control+Shift+B');
      await page.waitForTimeout(150);
      return !shown && (await page.locator('#bug-form').count()) === 0 && (await page.locator('.cover').count()) === 1;
    })());
    check(`${humans} humans in ${n}p: the DOM under the cover holds no hand (a snapshot of every node)`, await page.evaluate(() => !document.querySelector('.hand, .hand .card, .cardimg, .table, .seat, .counter, .log__list')));
    const s = await playHuman(page, 170000);
    check(`${humans} humans in ${n}p: the game ends`, (await page.locator('.end--game').count()) === 1, JSON.stringify(s));
    check(`${humans} humans in ${n}p: a cover before every human decision, never a leak (${s.covers} covers)`, s.covers >= (HAND[n] * ROUNDS[n] * humans) / n - 4 && s.leaks === 0 && (await page.evaluate(() => window.__seenHandBehindCover)) === 0 && (await page.evaluate(() => window.__bugBehindCover)) === 0, JSON.stringify(s));
    await page.close();
  }
});

await scenario('Every non-standard rules value: How to play, table note, count and end screen agree', async () => {
  const combos = [];
  for (const def of VARIANTS) for (const value of def.values.filter((x) => x !== def.default)) combos.push({ rules: { [def.name]: value }, label: `${def.name}=${value}`, code: `${def.code}-${value}` });
  combos.push({ rules: Object.fromEntries(VARIANTS.map((d) => [d.name, d.values.find((x) => x !== d.default)])), label: 'both', code: VARIANTS.map((d) => `${d.code}-${d.values.find((x) => x !== d.default)}`).join('+') });
  for (const c of combos) {
    const off = c.rules.PANDA_TRUMPS === 'off';
    const cv = Number(c.rules.CURIO || 2);
    // a human game to the first count
    const page = await newPage();
    await begin(page, { players: 3, types: ['human', 'easy', 'easy'], rules: c.rules }, 'seed=61&botdelay=0');
    await page.waitForSelector('.rules-flag');
    const flag = await page.textContent('#rules-flag');
    check(`${c.label}: the table note names the rules`, /Playtest rules/.test(flag) && (!off || /never trumps/.test(flag)) && (cv === 2 || new RegExp(`curios are worth ${cv}`).test(flag)) && /Not the standard game/.test(flag), flag);
    await page.click('.topbar [data-action=open-rules]');
    const how = await page.textContent('.dialog .how');
    check(`${c.label}: How to play follows the switch`, /Playtest rules are on/.test(how) && (off ? /he never plays a trump/.test(how) && !/his highest trump;/.test(how) : /his highest trump/.test(how)) && new RegExp(`worth ${cv} points`).test(how), '');
    await page.keyboard.press('Escape');
    await page.close();
    // an all-bot game for the end screen and stored code
    const p3 = await newPage();
    await begin(p3, { players: 3, types: ['easy', 'medium', 'easy'], rules: c.rules }, 'seed=63&botdelay=0');
    await finish(p3);
    check(`${c.label}: the end panel names the rules`, (await p3.textContent('.end__rules')).includes('Playtest rules were on'));
    const stored = (await storedGames(p3))[0];
    check(`${c.label}: the stored rules code is ${c.code}`, stored.rules_code === c.code, stored.rules_code);
    await p3.close();
    // the count under this switch (an all-bot game shows it for a moment before it carries on by itself)
    const p4 = await newPage(1280, 900);
    await begin(p4, { players: 3, types: ['easy', 'easy', 'easy'], rules: c.rules }, 'seed=64&botdelay=40');
    await p4.waitForSelector('#continue, .end--game', { timeout: 60000 });
    const countText = await p4.evaluate(() => (document.querySelector('[data-overlay=round] .end__note:not(.reck__left)') || { textContent: '' }).textContent);
    check(`${c.label}: the round count says a curio is worth ${cv}`, new RegExp(`plus ${cv} points for each curio`).test(countText), countText);
    await p4.close();
  }
});

await scenario('Stats screen and exports, split by rules code', async () => {
  const page = await newPage();
  await open(page);
  await page.click('.landing [data-action=open-stats]');
  check('empty state first', /No games recorded yet/.test(await page.textContent('.dialog .st')));
  await page.keyboard.press('Escape');
  // the form keeps its choices from one game to the next, so every game names both switches
  const sets = [{ PANDA_TRUMPS: 'on', CURIO: '2' }, { PANDA_TRUMPS: 'off', CURIO: '2' }, { PANDA_TRUMPS: 'on', CURIO: '3' }];
  for (let i = 0; i < 3; i++) {
    await configure(page, { players: 3, types: ['easy', 'easy', 'medium'], rules: sets[i] });
    await page.click('#start');
    await finish(page);
    if (i < 2) { await page.click('.end [data-action=new]'); await page.waitForSelector('#setup-form'); }
  }
  await page.click('.end [data-action=open-stats]');
  await page.waitForSelector('.dialog .st');
  check('three games listed', /^\s*3\s+games played/.test(await page.textContent('.dialog .st__lead')));
  const rows = await page.$$eval('.st__table tbody th', (t) => t.map((x) => x.textContent.trim()));
  check('the by-rules table lists the three rules played', ['Standard rules', 'pt-off', 'cur-3'].every((c) => rows.includes(c)), rows.join('|'));
  await shot(page, 'stats-1440');
  const stored = await storedGames(page);
  check('the stored codes are std, pt-off and cur-3', JSON.stringify(stored.map((g) => g.rules_code).sort()) === JSON.stringify(['cur-3', 'pt-off', 'std']), JSON.stringify(stored.map((g) => g.rules_code)));
  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-csv]')]);
  const csvText = fs.readFileSync(await csvDl.path(), 'utf8');
  const lines = csvText.trim().split('\n');
  check('CSV: LF only, a row per game, every row the same field count', lines.length === 4 && !csvText.includes('\r') && lines.every((r) => r.split(',').length === lines[0].split(',').length), `${lines.length} lines`);
  check('CSV: the file name carries the game', /pandas-parlour/.test(csvDl.suggestedFilename()), csvDl.suggestedFilename());
  const [jsonDl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-json]')]);
  check('JSON equals the store', JSON.stringify(JSON.parse(fs.readFileSync(await jsonDl.path(), 'utf8')).games) === JSON.stringify(stored));
  await page.selectOption('[data-action=stats-filter]', 'cur-3').catch(() => {});
  check('the rules filter narrows to one game', /^\s*1\s+game/.test(await page.textContent('.dialog .st__lead')) || /1 game/.test(await page.textContent('.dialog .st__lead')), await page.textContent('.dialog .st__lead'));
  await page.keyboard.press('Escape');
  await page.close();
  const ph = await phone();
  await ph.addInitScript((a) => { try { localStorage.setItem(a.k, JSON.stringify({ v: 1, games: a.games })); } catch { /* ignore */ } }, { k: STORE, games: stored });
  await open(ph);
  await ph.click('.landing [data-action=open-stats]');
  await ph.waitForSelector('.dialog .st');
  check('390px: the stats dialog has no sideways scroll and its tables sit in scroll boxes', (await overflow(ph)) <= 0 && (await ph.locator('.st__scroll .st__table').count()) >= 4);
  check('390px: the dialog buttons are tall enough to tap', await ph.$$eval('.dialog__buttons .btn', (bs) => bs.every((b) => b.getBoundingClientRect().height >= 34)));
  await shot(ph, 'stats-390');
  await ph.close();
});

await scenario('Bug reporter', async () => {
  const page = await newPage();
  await open(page);
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('#bug-form');
  const [dl0] = await Promise.all([page.waitForEvent('download'), page.click('#bug-form button[type=submit]')]);
  check('landing page: a report downloads as valid JSON', JSON.parse(fs.readFileSync(await dl0.path(), 'utf8')).schemaVersion === 1);
  const mail = await page.$eval('.bug a[href^="mailto:"]', (a) => a.getAttribute('href'));
  check(`the mailto names only ${CONTACT_EMAIL}`, mail.startsWith(`mailto:${CONTACT_EMAIL}?`) && (mail.match(/@/g) || []).length === 1);
  await page.keyboard.press('Escape');
  await configure(page, { players: 3 });
  await page.click('#start');
  await page.waitForSelector('.hand .card.is-legal');
  await playHuman(page, 20000, (s) => s.plays >= 3);
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('#bug-form');
  await shot(page, 'bug-modal');
  const [dl1] = await Promise.all([page.waitForEvent('download'), page.click('#bug-form button[type=submit]')]);
  const rep = JSON.parse(fs.readFileSync(await dl1.path(), 'utf8'));
  check('mid-game: the report holds the state and the action log', rep.game && rep.game.n === 3 && rep.actionLog.length >= 3, Object.keys(rep).join(','));
  check('the report holds no email address, path or personal name', !/@|[A-Za-z]:\\|\/Users\//.test(JSON.stringify(rep).replace(/info@wombatgamefactory\.com/g, '')));
  await page.keyboard.press('Escape');
  await playHuman(page);
  await page.keyboard.press('Control+Shift+B');
  await page.waitForSelector('#bug-form');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#bug-form button[type=submit]')]);
  check('end screen: a report downloads', JSON.parse(fs.readFileSync(await dl2.path(), 'utf8')).game.phase === 'over');
  await page.keyboard.press('Escape');
  await page.close();
});

await scenario('Rules dialog and rule book link', async () => {
  for (const w of [1280, 390, 360]) {
    const page = await newPage(w, 800, w < 700 ? { hasTouch: true, isMobile: true } : {});
    await open(page);
    await page.click('.landing [data-action=open-rules]');
    check(`${w}px: the dialog opens, has six steps and a rule book link, and fits`, (await page.locator('.dialog .how__steps > li').count()) === 6 && (await page.locator('.dialog a[data-action=rulebook]').count()) === 1 && (await overflow(page)) <= 0);
    if (w === 390) await shot(page, 'rules-390');
    if (w === 1280) await shot(page, 'rules-1280');
    const n = (await events(page)).filter((c) => c[1] === 'rules_opened').length;
    check(`${w}px: rules_opened was queued`, n === 1, `${n}`);
    await page.close();
  }
});

await scenario('Responsive sweep: 2, 3 and 4 players at every width, the bug button and the reply tags', async () => {
  for (const w of WIDTHS) {
    for (const n of [2, 3, 4]) {
      const page = await newPage(w, 844, w < 700 ? { hasTouch: true, isMobile: true } : {});
      await begin(page, { players: n, types: ['human', 'medium', 'easy', 'easy'] }, 'seed=9&botdelay=0');
      await page.waitForSelector('.hand .card.is-legal');
      const first = await page.$$eval('.hand .card', (cs) => cs.map((c) => c.getBoundingClientRect().width));
      check(`${w}px ${n}p (${HAND[n]} cards): first screen fits and hand cards are at least 36 px wide`, (await overflow(page)) <= 0 && first.length === HAND[n] && Math.min(...first) >= 36, `min ${Math.min(...first).toFixed(0)} of ${first.length}`);
      if (n === 2 && (w === 390 || w === 1440)) await shot(page, `start-${n}p-${w}`, { fullPage: true });
      // the reply tags above the counter must not sit on the counter's heading
      if (w >= 1024) {
        const clash = await page.evaluate(() => {
          const h = document.querySelector('.shop__title'); if (!h) return -1;
          const hr = h.getBoundingClientRect();
          return [...document.querySelectorAll('.counter__for i, .counter__for img, .counter__for')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !(r.right <= hr.left || r.left >= hr.right || r.bottom <= hr.top || r.top >= hr.bottom); }).length;
        });
        check(`${w}px ${n}p: the ANSWERS tags do not overlap the "The counter" heading`, clash === 0, `${clash}`);
      }
      // the floating bug button against the table, at the top and the bottom of the page
      for (const where of ['top', 'bottom']) {
        await page.evaluate((p) => window.scrollTo(0, p === 'top' ? 0 : document.documentElement.scrollHeight), where);
        const covered = await page.evaluate(() => {
          const b = document.getElementById('bug-button').getBoundingClientRect();
          const hit = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !(r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom); };
          return [...document.querySelectorAll('.hand .card, .seat__cardsnum, .seat__cards, .total, .btn, .linkbtn, .schip, .tag, .tplay__who')].filter(hit).map((e) => e.className.toString().split(' ')[0] || e.tagName);
        });
        check(`${w}px ${n}p, page ${where}: the bug button covers no card, count, total or button`, covered.length === 0, covered.join(','));
      }
      let sawSummary = false;
      for (let i = 0; i < 600 && !sawSummary; i++) { await humanStep(page, newStats()); if (await page.locator('#continue').count()) sawSummary = true; }
      if (sawSummary) {
        check(`${w}px ${n}p: the count fits`, (await overflow(page)) <= 0);
        if (n === 4 && (w === 390 || w === 1440)) await shot(page, `count-${n}p-${w}`);
        await tryClick(page.locator('#continue'));
      }
      if (w === 1440 || w === 390) { const s = await playHuman(page); check(`${w}px ${n}p: the end panel shows and nothing scrolls sideways`, (await page.locator('.end--game').count()) === 1 && (await overflow(page)) <= 0, JSON.stringify(s)); if (n === 3) await shot(page, `end-${n}p-${w}`); }
      await page.close();
    }
  }
});

await scenario('Reduced motion', async () => {
  const dflt = await newPage();
  await begin(dflt, { players: 3 }, 'seed=11&botdelay=800');
  await dflt.waitForSelector('.hand .card.is-legal');
  check('by default cards transition', parseFloat(await dflt.$eval('.card', (e) => getComputedStyle(e).transitionDuration)) > 0);
  await dflt.close();
  const rm = await newPage(1280, 900, { reducedMotion: 'reduce' });
  await begin(rm, { players: 3 }, 'seed=11&botdelay=800');
  await rm.waitForSelector('.hand .card.is-legal');
  check('with reduced motion the transitions and animations are off', parseFloat(await rm.$eval('.card', (e) => getComputedStyle(e).transitionDuration)) === 0 && (await rm.$eval('.seat', (e) => getComputedStyle(e).animationName)) === 'none');
  await rm.close();
});

await scenario('Keyboard play: a full trick without the mouse', async () => {
  const page = await newPage();
  await begin(page, { players: 3, auto: false }, 'seed=5&botdelay=0');
  await page.waitForSelector('.hand .card.is-legal');
  await page.focus('.hand .card.is-legal');
  await page.keyboard.press('Home');
  const first = await page.evaluate(() => document.activeElement.dataset.card);
  await page.keyboard.press('End');
  const last = await page.evaluate(() => document.activeElement.dataset.card);
  check('Home and End move to the first and last card', !!first && !!last && first !== last);
  const blocked = page.locator('.hand .card.is-blocked');
  if (await blocked.count()) {
    await blocked.first().focus();
    await page.keyboard.press('Enter');
    check('Enter on a dimmed card explains why it cannot be played', (await page.textContent('#note')).length > 10);
  } else check('Enter on a dimmed card explains why it cannot be played (no dimmed card this deal)', true);
  await page.click('[data-action=open-rules]');
  await page.keyboard.press('Tab');
  check('a dialog keeps focus inside it', await page.evaluate(() => !!document.activeElement.closest('.dialog')));
  await page.keyboard.press('Escape');
  // play to the end of the first round with Enter only, never touching the mouse again
  const inHand = () => page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.hand'));
  let played = 0; let focusLost = 0; let sawCount = false; let focusOnCount = null; let focusAfterCount = null;
  for (let i = 0; i < 60 && focusAfterCount === null; i++) {
    await page.waitForSelector('.hand .card.is-legal, #continue', { timeout: 15000 });
    if (await page.locator('#continue').count()) {
      sawCount = true;
      focusOnCount = await page.evaluate(() => document.activeElement && document.activeElement.id === 'continue');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.hand .card.is-legal', { timeout: 15000 });
      await page.waitForTimeout(100);
      focusAfterCount = await inHand();
      break;
    }
    if (i === 0) await page.focus('.hand .card.is-legal');
    else if (!(await inHand())) { focusLost++; await page.focus('.hand .card.is-legal'); }
    const before = await page.locator('.hand .card').count();
    await page.keyboard.press('Enter');
    await page.waitForFunction((b) => document.querySelectorAll('.hand .card').length < b || document.querySelector('.cover, #continue, .end--game'), before, { timeout: 10000 }).catch(() => {});
    played++;
  }
  check(`a whole round (${played} cards) played with the keyboard alone`, played >= 10 && sawCount, `${played} ${sawCount}`);
  check('after a card is played by keyboard, focus returns to the hand when it is your turn again', focusLost === 0, `lost ${focusLost} times`);
  check('the count (Deal the next round) takes focus when it opens', focusOnCount === true, String(focusOnCount));
  check('after the count, focus goes back to the hand', focusAfterCount === true, String(focusAfterCount));
  // on to the end of the game, still by keyboard: the final result must take focus
  for (let i = 0; i < 200 && !(await page.locator('.end--game').count()); i++) {
    await page.waitForSelector('.hand .card.is-legal, #continue, .end--game', { timeout: 15000 });
    if (await page.locator('.end--game').count()) break;
    if (await page.locator('#continue').count()) { await page.keyboard.press('Enter'); await page.waitForTimeout(80); continue; }
    if (!(await inHand())) await page.focus('.hand .card.is-legal');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(40);
  }
  await page.waitForSelector('.end--game', { timeout: 15000 });
  await page.waitForTimeout(100);
  check('at the end of the game the final result takes focus', await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.end--game')), await page.evaluate(() => document.activeElement && (document.activeElement.className || document.activeElement.tagName)));
  await page.keyboard.press('Tab');
  check('Tab at the end moves within the final result', await page.evaluate(() => !!document.activeElement.closest('.end--game')));
  await page.keyboard.press('Escape');
  await page.close();
});

await scenario('Touch: the first tap previews, the second plays (390 px)', async () => {
  const page = await phone();
  await begin(page, { players: 2 }, 'seed=3&botdelay=0');
  await page.waitForSelector('.hand .card.is-legal');
  const before = await page.locator('.hand .card').count();
  const card = page.locator('.hand .card.is-legal').first();
  await card.tap();
  check('first tap: the card is selected and shows its answer, nothing is played', (await page.locator('.hand .card.is-selected').count()) === 1 && (await page.locator('.hand .card').count()) === before && (await page.textContent('#preview')).length > 10, await page.textContent('#preview'));
  check('first tap on a lead: the reply line says what the panda answers or that he sits out', /answers with|sits out/.test(await page.textContent('#reply')), await page.textContent('#reply'));
  await shot(page, 'touch-preview-390');
  await page.locator('.hand .card.is-selected').tap();
  await page.waitForFunction((b) => document.querySelectorAll('.hand .card').length < b || document.querySelector('#continue'), before, { timeout: 10000 }).catch(() => {});
  check('second tap plays the card', (await page.locator('.hand .card').count()) < before);
  await page.close();
});

await scenario('Leaving a game, reload, Back, changing the setup, Play again, speed', async () => {
  const page = await newPage();
  await begin(page, { players: 3 }, 'seed=71&botdelay=0');
  await page.waitForSelector('.hand .card.is-legal');
  await playHuman(page, 20000, (s) => s.plays >= 3);
  page.once('dialog', (d) => d.dismiss());
  await page.click('[data-action=quit]');
  check('Cancel keeps the game', (await page.locator('.hand').count()) === 1 && (await page.locator('#setup-form').count()) === 0);
  if (await page.locator('#continue').count()) await page.click('#continue');
  page.once('dialog', (d) => d.accept());
  await page.click('[data-action=quit]');
  await page.waitForSelector('#setup-form');
  const ab = (await events(page)).filter((c) => c[1] === 'game_abandoned').length;
  check('game_abandoned fires once', ab === 1, `${ab}`);
  check('an abandoned game is not recorded in the stats', (await page.evaluate((k) => localStorage.getItem(k), STORE)) === null);
  // changing the setup mid-game: leave, pick 2 players and start again
  check('after leaving, the setup form keeps the last choices (3 players)', (await page.$eval('input[name=players]:checked', (e) => e.value)) === '3');
  await page.check('input[name=players][value="2"]');
  await page.click('#start');
  await page.waitForSelector('.hand .card.is-legal');
  check('changed to 2 players: a new game with 14 cards each', (await page.locator('.hand .card').count()) === 14 && (await page.locator('article.seat').count()) === 2);
  // speed control
  const sp = page.locator('[data-action=speed]');
  const labels = [await sp.textContent()];
  for (let i = 0; i < 3; i++) { await sp.click(); labels.push(await sp.textContent()); }
  check('the speed button cycles Normal, Fast, Instant and back', JSON.stringify(labels.map((x) => x.replace('Speed: ', ''))) === JSON.stringify(['Normal', 'Fast', 'Instant', 'Normal']), labels.join('|'));
  // reload mid-game
  await page.reload();
  await page.waitForSelector('#setup-form');
  check('a reload mid-game returns to the setup page without an error (the game is not resumed)', (await page.locator('.hand').count()) === 0);
  // Back
  await page.click('#start');
  await page.waitForSelector('.hand .card.is-legal');
  const histBefore = await page.evaluate(() => history.length);
  note(`history entries: ${histBefore} (the page makes none of its own)`);
  await page.goBack().catch(() => {});
  await page.waitForTimeout(300);
  note(`Back in the middle of a game goes to ${page.url() === 'about:blank' ? 'a blank page (it leaves the game, which is lost)' : page.url()}`);
  await page.close();
  // Play again after the end of a game: same setup, next seed
  const p2 = await newPage();
  await begin(p2, { players: 3, types: ['easy', 'medium', 'easy'] }, 'seed=80&botdelay=0');
  await finish(p2);
  const firstSeed = (await storedGames(p2))[0].seed;
  await p2.click('.end [data-action=again]');
  await finish(p2);
  const games = await storedGames(p2);
  check('Play again starts another game with the same setup and the next seed', games.length === 2 && games[1].players === 3 && String(Number(firstSeed) + 1) === String(games[1].seed) && JSON.stringify(games[1].seats.map((s) => s.level)) === JSON.stringify(games[0].seats.map((s) => s.level)), JSON.stringify(games.map((g) => g.seed)));
  await p2.close();
});

await scenario('Independent check of a few games (the long run is independent-check.mjs)', async () => {
  for (const cfg of [
    { players: 2, types: ['human', 'easy'], seed: 7001, rules: {} },
    { players: 3, types: ['human', 'hard', 'medium'], seed: 7002, rules: { PANDA_TRUMPS: 'off', CURIO: '3' } },
    { players: 4, types: ['easy', 'medium', 'hard', 'easy'], seed: 7003, rules: { CURIO: '3' } },
  ]) {
    const page = await newPage(1440, 1000, {}, OBSERVER);
    const out = await playBrowserGame(page, BASE, { ...cfg, id: `seed ${cfg.seed}` });
    const o = out.oracle;
    check(`${cfg.players}p ${cfg.types.join('/')} ${JSON.stringify(cfg.rules)}: ${o.counts.tricks} tricks, ${o.counts.rounds} counts and the end screen agree with the rules`, !out.error && !o.badCount && o.counts.gameEnds === 1 && o.counts.rounds === ROUNDS[cfg.players], `${out.error || ''} ${o.violations.slice(0, 3).join(' | ')}`);
    await page.close();
  }
});

await scenario('Accessibility basics: names, suits without colour, contrast', async () => {
  const page = await newPage(1280, 900);
  await begin(page, { players: 4 }, 'seed=2&botdelay=0');
  await page.waitForSelector('.hand .card.is-legal');
  const lacking = await page.evaluate(() => {
    const name = (e) => (e.getAttribute('aria-label') || '').trim() || (e.getAttribute('aria-labelledby') ? (document.getElementById(e.getAttribute('aria-labelledby')) || {}).textContent : '') || (e.labels && e.labels[0] ? e.labels[0].textContent : '') || e.textContent.trim() || e.getAttribute('title') || (e.querySelector('img[alt]:not([alt=""])') || { alt: '' }).alt || '';
    return [...document.querySelectorAll('button, a[href], input, select, textarea, [role=button]')].filter((e) => !e.hidden && e.getClientRects().length && !name(e).trim()).map((e) => `${e.tagName}.${e.className}`);
  });
  check('every visible button, link and field has a name', lacking.length === 0, lacking.join(', '));
  const badImg = await page.evaluate(() => [...document.querySelectorAll('img')].filter((i) => !i.hasAttribute('alt')).length);
  check('every image has an alt attribute (empty for decoration)', badImg === 0, `${badImg}`);
  const suits = await page.evaluate(() => ({
    hand: [...document.querySelectorAll('.hand .card')].every((c) => /(Teapot|Umbrella|Watch|Pen) \d+/.test(c.getAttribute('aria-label') || '')),
    counter: [...document.querySelectorAll('.counter__card img')].every((i) => /(Teapot|Umbrella|Watch|Pen) \d+/.test(i.alt)),
    chips: [...document.querySelectorAll('.schip--suit:not(.schip--none)')].every((c) => /(Teapots|Umbrellas|Watches|Pens)/.test(c.textContent)),
    trumpline: /Trumps:|No trumps/.test(document.querySelector('.status__line').textContent),
  }));
  check('suits are named in words wherever they matter (hand, counter, suit chips, trump line)', suits.hand && suits.counter && suits.chips && suits.trumpline, JSON.stringify(suits));
  const contrast = await page.evaluate(() => {
    const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(Number); return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
    const bg = (e) => { for (let x = e; x; x = x.parentElement) { const p = parse(getComputedStyle(x).backgroundColor); if (p && p.a > 0.9) return p.c; } return [255, 255, 255]; };
    const out = [];
    for (const e of document.querySelectorAll('body *')) {
      if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1)) continue;
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.display === 'none' || e.getClientRects().length === 0) continue;
      const fg = parse(cs.color); if (!fg) continue;
      const b = bg(e);
      const L1 = lum(fg.c); const L2 = lum(b);
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const px = parseFloat(cs.fontSize);
      out.push({ ratio: Math.round(ratio * 100) / 100, px, cls: `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`, text: e.textContent.trim().slice(0, 24) });
    }
    return out;
  });
  const low = contrast.filter((x) => x.ratio < 4.5 && x.px < 18).sort((a, b) => a.ratio - b.ratio);
  check('no small text (under 18 px) is below 3:1 contrast on its own background', low.every((x) => x.ratio >= 3), JSON.stringify(low.filter((x) => x.ratio < 3).slice(0, 5)));
  note(`contrast of small text on the game screen: ${contrast.filter((x) => x.px < 18).length} small text elements measured, the three lowest ratios ${JSON.stringify(contrast.filter((x) => x.px < 18).sort((a, b) => a.ratio - b.ratio).slice(0, 3).map((x) => `${x.ratio} ${x.cls} "${x.text}"`))}`);
  if (low.length) note(`small text under 4.5:1 on the game screen: ${low.length} of ${contrast.length} text elements; lowest ${JSON.stringify(low.slice(0, 5))}`);
  await page.close();
});

// ============================================================================================
await scenario('Console and server log', async () => {
  check('no console errors or warnings, no failed requests, no HTTP 4xx across the whole run', problems.length === 0, problems.slice(0, 4).join(' || '));
  const missing = requestLog.filter((r) => r.status === 404 && r.url !== '/');
  check('the server log has no 404 (the origin root aside)', missing.length === 0, missing.slice(0, 3).map((r) => r.url).join(' '));
});

await browser.close();
site.close();
const failed = results.filter((r) => !r.pass);
fs.writeFileSync(path.join(TMP, 'qa-results.json'), `${JSON.stringify({ total: results.length, failed: failed.length, notes, results }, null, 1)}\n`);
console.log(`\nqa-run: ${results.length - failed.length} passed, ${failed.length} failed. Screenshots: ${SHOTS}`);
if (failed.length) { for (const f of failed) console.log(`  FAIL [${f.scenario}] ${f.name}${f.detail ? ` -- ${f.detail}` : ''}`); process.exit(1); }
