// ui-browser.mjs - drives the real UI in headless Chromium: the landing page and setup, human v Easy (and every
// level that is registered), 2 / 3 / 4 players, bot v bot, pass-and-play, games under the Playtest switches, the
// panda's-reply marker against the engine's own rule, the staged trick, the no-Worker fallback, reduced motion,
// phone widths (a 14-card hand included), touch, the keyboard and a clean console. Starts its own static server on
// a free port; needs Playwright, which is NOT a dependency of this repo (see tests/browser-lib.mjs). Without it
// the suite prints SKIPPED (exit 0), or exits 1 with --require.
// Screenshots go to a fresh folder under the system temp folder (the path is printed).
// Run: node tests/ui-browser.mjs [--require]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suite } from './lib.mjs';
import { requireChromium, serveRepo } from './browser-lib.mjs';
import { VARIANTS, pandaReply, cardSuit } from '../src/engine/index.js';
import { GAME_NAME, GAME_TAGLINE, PUBLISH_URL, RULEBOOK_URL } from '../src/game-config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// One folder per run: a fixed name would be overwritten by the next run, and on Windows an overwrite can
// fail while a virus scanner or indexer still holds the file from the last run.
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'card-game-ui-shots-'));
// Retired words, written in pieces so this file does not contain them: the tests assert they never reach the page.
const OLD_WORDS = new RegExp(['40 ca', 'rds|1 to 10|in the b', 'ox|take out'].join(''), 'i');
const { check, done } = suite('ui-browser');

const chromium = await requireChromium('ui-browser');
const { base: BASE, close } = await serveRepo(ROOT);
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const tokensLeft = /\{\{[A-Z_]+\}\}/.test(html);

const browser = await chromium.launch();
const problems = [];
async function newPage(w = 1280, h = 900, opts = {}, init = null) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...opts });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${w}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[${w}] pageerror: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`[${w}] request failed: ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`[${w}] HTTP ${r.status()} ${r.url()}`); });
  page.__touch = !!opts.hasTouch;
  return page;
}
// A screenshot is evidence for a human, never a pass/fail check: failing to take one must not end the run.
const shot = (page, name, full = true) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full }).catch((e) => console.log(`  (screenshot ${name} failed: ${String(e.message).slice(0, 80)})`));

/** A click that gives up after a few seconds and says so, instead of waiting out Playwright's 30 s default and throwing. */
async function tryClick(locator, opts = {}) {
  try { await locator.click({ timeout: 5000, ...opts }); return true; } catch { return false; }
}

/** A real finger on a touch page (tap events), a mouse click elsewhere. */
async function tryPress(page, locator, opts = {}) {
  if (!page.__touch) return tryClick(locator, opts);
  try { await locator.tap({ timeout: 5000, ...opts }); return true; } catch { return false; }
}

/** Which bot levels the registry offers (read from the setup page itself). */
let levels = ['easy'];
{
  const page = await newPage();
  await page.goto(`${BASE}?seed=1`);
  await page.waitForSelector('#setup-form');
  levels = await page.$$eval('select[name=type1] option:not([disabled])', (o) => o.map((x) => x.value).filter((v) => v !== 'human'));
  await page.close();
}
console.log(`bot levels offered: ${levels.join(', ')}`);

async function setup(page, { players = 4, types = ['human', 'easy', 'easy', 'easy'], names = [], rules = {}, q = 'seed=11', delay = 40, forced = false } = {}) {
  await page.goto(`${BASE}?botdelay=${delay}&${q}`);
  await page.waitForSelector('#setup-form');
  await page.check(`input[name=players][value="${players}"]`);
  for (let i = 0; i < players; i++) {
    await page.selectOption(`select[name=type${i}]`, types[i]);
    if (names[i]) await page.fill(`input[name=name${i}]`, names[i]);
  }
  if (Object.keys(rules).length) {
    await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
    for (const [k, v] of Object.entries(rules)) await page.selectOption(`select[name="rule-${k}"]`, v);
  }
  if (forced) await page.check('#autoPlayForced');
  await page.click('#start');
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const MARKS = { good: 0, bad: 0 }; // every reply-marker comparison made anywhere in the run
const newStats = () => ({ plays: 0, covers: 0, coverLeaks: 0, summaries: 0, summaryOverflow: 0, illegalTried: 0, tooltipMatches: 0, hints: 0, leads: 0, markGood: 0, markBad: 0, markSit: 0, shopMissing: 0, sorted: 0, unsorted: 0 });

/**
 * One human decision, whatever it is: a cover, the count at a round end or a card (the first few times a dimmed
 * card is clicked first, to see that it explains itself). At every lead the first playable card is hovered (or
 * tapped on a touch screen) and the panda's-reply marker is compared with the engine's own rule, applied in Node
 * to the counter and trump read off the page. Returns what it did.
 */
async function humanStep(page, stats, { pandaTrumps = true } = {}) {
  if (await page.locator('.end--game').count()) return 'end';
  if (await page.locator('.cover').count()) {
    stats.covers++;
    if (await page.locator('.hand, .card, .cardimg, .table, .log__list').count()) stats.coverLeaks++;
    await tryClick(page.locator('.cover .btn--primary'));
    return 'cover';
  }
  if (await page.locator('#continue').count()) {
    if ((await overflow(page)) > 0) stats.summaryOverflow++;
    if (await tryClick(page.locator('#continue'))) stats.summaries++;
    return 'summary';
  }
  const legal = page.locator('.hand .card.is-legal');
  if (await legal.count()) {
    const blocked = page.locator('.hand .card.is-blocked');
    if (stats.illegalTried < 4 && await blocked.count()) {
      const title = await blocked.first().getAttribute('title');
      if (await tryClick(blocked.first(), { force: true })) {
        stats.illegalTried++;
        const note = await page.textContent('#note');
        if (title && /must follow/.test(title) && title === note) stats.tooltipMatches++;
      }
    }
    if (await page.locator('.hand .card__hint').count()) stats.hints++;
    const state = await page.evaluate(() => ({
      shop: !!document.querySelector('.shop .counter') && !!document.querySelector('.pile--stock') && !!document.querySelector('.pile--trump') && !!document.querySelector('.pile--back'),
      lead: !!document.getElementById('leadguide'),
      hand: [...document.querySelectorAll('.hand .card')].map((c) => c.dataset.card),
    })).catch(() => null);
    if (state) {
      if (!state.shop) stats.shopMissing++;
      const order = ['teapot', 'umbrella', 'watch', 'pen'];
      const key = (c) => order.indexOf(c.split('-')[0]) * 100 + Number(c.split('-')[1]);
      if (state.hand.every((c, i) => i === 0 || key(state.hand[i - 1]) < key(c))) stats.sorted++; else stats.unsorted++;
      if (state.lead) {
        stats.leads++;
        const first = legal.first();
        const card = await first.getAttribute('data-card');
        if (page.__touch) await tryPress(page, first); else { await page.mouse.move(2, 2); await first.hover().catch(() => {}); }
        await page.waitForFunction(() => ((document.getElementById('reply') || {}).textContent || '').length > 0, null, { timeout: 600 }).catch(() => {});
        const m = await page.evaluate(() => ({
          ring: [...document.querySelectorAll('.counter__card.is-reply')].map((e) => e.dataset.counter),
          text: (document.getElementById('reply') || {}).textContent || '',
          counter: [...document.querySelectorAll('.counter__card')].map((e) => e.dataset.counter),
          trump: (document.querySelector('.pile--trump') || { dataset: {} }).dataset.trump,
        })).catch(() => null);
        if (m) {
          const expected = pandaReply(m.counter, cardSuit(card), m.trump === 'none' ? null : m.trump, pandaTrumps);
          const ok = expected ? (m.ring.length === 1 && m.ring[0] === expected && /answers with/.test(m.text)) : (m.ring.length === 0 && /sits out/.test(m.text));
          if (ok) { stats.markGood++; MARKS.good++; if (!expected) stats.markSit++; } else { stats.markBad++; MARKS.bad++; }
          if (!ok && stats.markBad < 3) console.log(`  marker mismatch [${page.viewportSize().width}px${page.__touch ? ' touch' : ''}, hand ${state.hand.length}, selected ${await page.locator('.hand .card.is-selected').count()}]: led ${card}, counter ${m.counter}, trump ${m.trump}, expected ${expected}, ring ${m.ring}, text "${m.text}"`);
        }
        stats.plays++;
        if (!(await tryPress(page, page.locator(`.hand .card[data-card="${card}"]`)))) { stats.plays--; return 'retry'; }
        return 'card';
      }
    }
    stats.plays++;
    if (!(await tryPress(page, legal.first()))) { stats.plays--; return 'retry'; }
    if (page.__touch) await tryPress(page, page.locator('.hand .card.is-selected'), { timeout: 1500 });
    return 'card';
  }
  await page.waitForTimeout(30);
  return 'wait';
}

async function playHuman(page, limitMs = 170000, opts = {}) {
  const stats = newStats();
  const deadline = Date.now() + limitMs;
  while (Date.now() < deadline) {
    if ((await humanStep(page, stats, opts)) === 'end') break;
  }
  return stats;
}

// ---------- landing ----------
{
  const page = await newPage();
  await page.goto(`${BASE}?seed=1`);
  await page.waitForSelector('#setup-form');
  check('landing: title is the game name', (await page.title()) === GAME_NAME, await page.title());
  check('landing: the hook is the tagline', (await page.textContent('.hero__hook')) === GAME_TAGLINE);
  check('landing: pills 2-4 players, 20 minutes, ages 8+', /2-4[\s\S]*Players[\s\S]*20[\s\S]*Minutes[\s\S]*8\+[\s\S]*Ages/.test(await page.textContent('.stats')));
  const opts = await page.$$eval('select[name=type1] option', (o) => o.map((x) => x.value));
  check('landing: Human and the three bot levels are on the menu, simulator bots are not', ['human', 'easy', 'medium', 'hard'].every((v) => opts.includes(v)) && !opts.includes('high') && !opts.includes('low'), opts.join(','));
  check('landing: hint to watch bots, and a Watch the bots button', /Set every seat to a bot to watch a game/.test(await page.textContent('.hint')) && (await page.locator('#watch').count()) === 1);
  check('landing: the seats are named Charles, Loretta, Jean and Alan, and editable', JSON.stringify(await page.$$eval('input[name^=name]', (e) => e.map((x) => x.value))) === '["Charles","Loretta","Jean","Alan"]');
  const href = await page.getAttribute('a[data-action=rulebook]', 'href');
  const r = await page.request.get(BASE + href);
  check('landing: the rule book link answers 200', href === RULEBOOK_URL && r.status() === 200, `${href} ${r.status()}`);
  check('landing: the Playtest rules panel is collapsed, one row per switch, with a reset', (await page.locator('#rules-panel').count()) === 1 && !(await page.$eval('#rules-panel', (e) => e.open)) && (await page.locator('.rule').count()) === VARIANTS.length && (await page.locator('[data-action=reset-rules]').count()) === 1);
  await page.check('input[name=players][value="2"]');
  check('landing: 2 players shows 2 seats', (await page.locator('.seatform:visible').count()) === 2);
  await page.check('input[name=players][value="3"]');
  check('landing: 3 players shows 3 seats', (await page.locator('.seatform:visible').count()) === 3);
  check('landing: no 5-player option', (await page.locator('input[name=players][value="5"]').count()) === 0);
  await page.check('input[name=players][value="4"]');
  if (!tokensLeft) check('landing: og:url is the published address', (await page.$eval('meta[property="og:url"]', (m) => m.content)) === PUBLISH_URL);
  check('landing: the favicon is declared and loads', (await (await page.request.get(`${BASE}assets/favicon.png`)).status()) === 200 && (await page.getAttribute('link[rel=icon]', 'href')) === 'assets/favicon.png');
  check('landing: a bug button is on the body', (await page.locator('body > #bug-button').count()) === 1);
  await shot(page, 'landing-1280');
  // How to play follows the switches, live, on the page itself
  const how = () => page.textContent('#how-body');
  const t0 = await how();
  check('landing: How to play (standard) says 48 cards, 1 to 12, hands 14 / 12 / 10, curio 2, no Playtest note, nothing about the retired deck or the box', /48 cards in four suits, numbered 1 to 12/.test(t0) && /14 cards at 2 players, 12 at 3, 10 at 4/.test(t0) && /worth 2 points/.test(t0) && !/Playtest rules are on/.test(t0) && !OLD_WORDS.test(t0));
  await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
  await page.selectOption('select[name="rule-CURIO"]', '3');

  await page.selectOption('select[name="rule-PANDA_TRUMPS"]', 'off');
  const t1 = await how();
  check('landing: changing the switches rewrites How to play (3 points, no panda trump) and there are only two switches', /worth 3 points/.test(t1) && !/his highest trump/.test(t1) && /Playtest rules are on/.test(t1) && (await page.locator('.rule').count()) === 2);
  check('landing: the panel summary and note say what is switched', /the panda never trumps/.test(await page.textContent('#rules-summary')) && (await page.isVisible('#rules-note')) && /standard rules/.test(await page.textContent('.how__link')));
  await shot(page, 'landing-playtest-open');
  await page.click('[data-action=reset-rules]');
  check('landing: the reset puts the standard rules back (and How to play with them)', !(await page.isVisible('#rules-note')) && /worth 2 points/.test(await how()) && (await page.textContent('#rules-summary')) === 'standard');
  await page.click('[data-action=open-rules]');
  check('landing: the How to play dialog opens', (await page.locator('.dialog').count()) === 1 && /A round, in six steps/.test(await page.textContent('.dialog')));
  await page.keyboard.press('Escape');
  check('landing: Escape closes the dialog', (await page.locator('.dialog').count()) === 0);
  await page.close();
}

// ---------- human v Easy, 4 players ----------
{
  const page = await newPage();
  await setup(page, { names: ['West'] });
  await page.waitForSelector('.hand .card.is-legal');
  check('4p: four seats, the counter with four slots, the stock, the Trump card (empty) and the back room', (await page.locator('.seat').count()) === 4 && (await page.locator('.counter > li').count()) === 4 && (await page.locator('.pile--stock').count()) === 1 && (await page.getAttribute('.pile--trump', 'data-trump')) === 'none' && (await page.locator('.pile--back').count()) === 1);
  check('4p: the stock holds 4 cards after the deal and the back room none', (await page.getAttribute('#stockcount', 'data-stock')) === '4' && (await page.getAttribute('#backcount', 'data-backroom')) === '0');
  check('4p: ten cards in the hand', (await page.locator('.hand .card').count()) === 10);
  {
    const counts = await page.$$eval('.seat', (els) => els.map((e) => e.querySelector('.seat__cardsnum') && e.querySelector('.seat__cardsnum').textContent));
    check('4p: every seat shows its cards in hand as a number (10 each), and your own matches the hand', counts.length === 4 && counts.every((t) => t === '10') && Number(await page.textContent('.area-me .seat__cardsnum')) === (await page.locator('.hand .card').count()));
    check('4p: every seat says "No suit yet" before its first win, and shows kept and its total', (await page.locator('.seat .schip--none').count()) === 4 && (await page.locator('.seat [data-kept]').count()) === 4 && (await page.locator('.seat .total').count()) === 4);
    check('4p: the name typed is used, the dealer is tagged, and the turn', /West/.test(await page.textContent('.area-me')) && (await page.locator('.tag--dealer').count()) === 1 && (await page.locator('.area-me .tag--turn').count()) === 1);
    const fs2 = await page.$eval('.area-me .seat__cardsnum', (e) => parseFloat(getComputedStyle(e).fontSize));
    const fsChip = await page.$eval('.area-me .schip b', (e) => parseFloat(getComputedStyle(e).fontSize));
    check('4p: the cards-in-hand number is the biggest number on the seat panel', fs2 > fsChip * 1.6, `${fs2} vs ${fsChip}`);
  }
  await shot(page, 'start-1280');
  check('4p: at the lead the counter says which suits each card answers, and the lead guide is shown', (await page.locator('.counter__for[aria-label]').count()) >= 1 && (await page.locator('#leadguide').count()) === 1);
  // the reply marker, by hand, with a picture
  {
    const card = await page.locator('.hand .card.is-legal').first().getAttribute('data-card');
    await page.locator('.hand .card.is-legal').first().hover();
    await page.waitForTimeout(80);
    check('4p: hovering a lead card rings one card on the counter (or says the panda sits out) and says who is ahead', ((await page.locator('.counter__card.is-reply').count()) === 1 && /answers with/.test(await page.textContent('#reply')) && /ahead/.test(await page.textContent('#reply'))) || (/sits out/.test(await page.textContent('#reply'))), `${card}: ${await page.textContent('#reply')}`);
    await shot(page, 'reply-marker-1280');
    await page.mouse.move(5, 5);
    await page.waitForTimeout(80);
    check('4p: moving away clears the marker', (await page.locator('.counter__card.is-reply').count()) === 0 && (await page.textContent('#reply')) === '');
  }
  await page.locator('.hand .card.is-legal').first().click();
  await page.waitForFunction(() => document.querySelector('.area-me .seat__cardsnum').textContent === '9', null, { timeout: 8000 }).catch(() => {});
  check('4p: playing a card lowers your cards-in-hand number', (await page.textContent('.area-me .seat__cardsnum')) === '9');
  const s = await playHuman(page);
  check('4p: human plays and the game ends', s.plays >= 10 && (await page.locator('.end--game').count()) === 1, JSON.stringify(s));
  check('4p: every round end showed the count and its Continue (4)', s.summaries >= 3, `${s.summaries}`);
  check('4p: the panda\'s-reply marker matched the engine at every lead (and there were leads)', s.leads >= 3 && s.markBad === 0 && s.markGood === s.leads, JSON.stringify(s));
  check('4p: the hand is always sorted Teapots, Umbrellas, Watches, Pens, then rank', s.sorted >= 10 && s.unsorted === 0, JSON.stringify(s));
  check('4p: the panda\'s side was on the table at every decision', s.shopMissing === 0, JSON.stringify(s));
  check('4p: illegal cards explain themselves (tooltip equals the note)', s.illegalTried > 0 && s.tooltipMatches === s.illegalTried, `${s.tooltipMatches}/${s.illegalTried}`);
  check('4p: following, the cards carry the would-it-win mark', s.hints > 3);
  check('4p: the count fits without sideways scroll', s.summaryOverflow === 0);
  check('4p: end screen ranks everyone with seat badges and a winner', (await page.locator('.ranking .rank').count()) === 4 && (await page.locator('.ranking .badge').count()) === 4 && (await page.locator('.rank.is-winner').count()) >= 1);
  check('4p: the log has trick lines (the panel shows the newest 60 entries)', (await page.locator('.log__item--trick').count()) > 8, `${await page.locator('.log__item--trick').count()}`);
  await shot(page, 'end-1280');
  check('4p: no horizontal scroll at the end', (await overflow(page)) <= 0);
  await page.click('.end--game [data-action=again]');
  await page.waitForSelector('.hand .card.is-legal');
  check('play again starts a new game with the same setup', (await page.locator('.seat').count()) === 4 && (await page.locator('.log__item--trick').count()) === 0 && /West/.test(await page.textContent('.area-me')));
  await page.close();
}

// ---------- every registered level, and 2 / 3 / 4 players ----------
for (const level of levels.filter((l) => ['easy', 'medium', 'hard'].includes(l))) {
  for (const n of [2, 3, 4]) {
    if (level !== 'easy' && n === 3) continue; // keep the run short: every level meets 2 and 4 players, Easy meets 3 too
    const page = await newPage();
    await setup(page, { players: n, types: ['human', level, level, level], q: 'seed=21' });
    await page.waitForSelector('.hand .card.is-legal', { timeout: 30000 });
    const s = await playHuman(page);
    check(`${n}p v ${level}: the game ends with a ranking of ${n}`, (await page.locator('.end--game').count()) === 1 && (await page.locator('.rank').count()) === n, JSON.stringify(s));
    check(`${n}p v ${level}: the human played at least one card a trick, and the marker matched the engine`, s.plays >= (n === 2 ? 14 : n === 3 ? 12 : 10) && s.markBad === 0, JSON.stringify(s));
    await page.close();
  }
}

// ---------- bot v bot, with and without Workers ----------
{
  const page = await newPage();
  await setup(page, { players: 3, types: ['easy', levels.includes('medium') ? 'medium' : 'easy', 'easy'], q: 'seed=3' });
  await page.waitForSelector('.end--game', { timeout: 120000 });
  check('bot v bot: finishes by itself', (await page.locator('.rank').count()) === 3);
  check('bot v bot: no hand is shown', (await page.locator('.hand .card').count()) === 0);
  check('bot v bot: the Worker was used', (await page.evaluate(() => document.body.dataset.botMode)) === 'worker');
  await page.close();
  const p2 = await newPage(1280, 900, {}, () => { delete window.Worker; });
  await setup(p2, { players: 3, types: ['easy', 'easy', 'easy'], q: 'seed=4' });
  await p2.waitForSelector('.end--game', { timeout: 120000 });
  check('no Worker: falls back to synchronous bots and still finishes', (await p2.evaluate(() => document.body.dataset.botMode)) === 'sync');
  await p2.close();
  const p3 = await newPage();
  await p3.goto(`${BASE}?botdelay=30&seed=8`);
  await p3.waitForSelector('#setup-form');
  await p3.click('#watch');
  await p3.waitForSelector('.end--game', { timeout: 150000 });
  check('Watch the bots: four bots play a whole game from the landing page', (await p3.locator('.rank').count()) === 4 && (await p3.locator('.hand .card').count()) === 0);
  await p3.close();
}

// ---------- pass and play: two humans, the cover, the bug button ----------
{
  const page = await newPage();
  await setup(page, { players: 3, types: ['human', 'human', 'easy'], names: ['North', 'East'], q: 'seed=5' });
  await page.waitForSelector('.cover', { timeout: 30000 });
  check('pass-and-play: a cover comes first and the body is marked covered', (await page.getAttribute('body', 'data-covered')) === '1' && /Pass to (North|East)/.test(await page.textContent('.cover')));
  check('pass-and-play: nothing of the game is in the DOM under the cover (no hand, table, counter, log)', (await page.locator('.hand, .card, .cardimg, .table, .counter, .log__list, .seat').count()) === 0);
  check('pass-and-play: the bug button is hidden and Ctrl+Shift+B does nothing while the cover is up', !(await page.isVisible('#bug-button')) && await (async () => { await page.keyboard.press('Control+Shift+B'); await page.waitForTimeout(150); return (await page.locator('.bug').count()) === 0 && (await page.locator('.dialog').count()) === 0; })());
  await shot(page, 'cover-1280');
  const s = newStats();
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) { if ((await humanStep(page, s)) === 'end') break; }
  check('pass-and-play: the game ends, with a cover before each human turn and no leak behind it', (await page.locator('.end--game').count()) === 1 && s.covers > 10 && s.coverLeaks === 0, JSON.stringify(s));
  check('pass-and-play: the panda\'s-reply marker matched the engine for both humans', s.markBad === 0 && s.leads > 5, JSON.stringify(s));
  await page.close();
}

// ---------- Playtest switches: a game under each, and both together ----------
for (const [label, rules, trumps] of [['the panda never trumps', { PANDA_TRUMPS: 'off' }, false], ['curios worth 3', { CURIO: '3' }, true], ['both switches', { PANDA_TRUMPS: 'off', CURIO: '3' }, false]]) {
  const n = label === 'both switches' ? 2 : 3;
  const page = await newPage();
  await setup(page, { players: n, types: ['human', 'easy', 'easy'], rules, q: 'seed=17' });
  await page.waitForSelector('.hand .card.is-legal', { timeout: 30000 });
  check(`switches (${label}): the table says the Playtest rules are on, in words`, (await page.locator('#rules-flag').count()) === 1 && /Playtest rules/.test(await page.textContent('#rules-flag')) && /Not the standard game/.test(await page.textContent('#rules-flag')));
  if (n === 2) check('switches: a two-player hand has 14 cards', (await page.locator('.hand .card').count()) === 14);
  const s = await playHuman(page, 170000, { pandaTrumps: trumps });
  check(`switches (${label}): the game ends and the marker matched the engine's rule for the switch`, (await page.locator('.end--game').count()) === 1 && s.markBad === 0 && s.leads > 5, JSON.stringify(s));
  if (rules.CURIO === '3') check(`switches (${label}): the end screen says the rules were Playtest rules`, /Playtest rules were on/.test(await page.textContent('.end__rules')));
  if (label === 'both switches') await shot(page, 'end-both-switches');
  await page.close();
}

// ---------- motion ----------
{
  const page = await newPage(1280, 900);
  await setup(page, { q: 'seed=11', delay: 800 });
  await page.waitForSelector('.hand .card.is-legal');
  check('motion: cards transition by default', parseFloat(await page.$eval('.card', (e) => getComputedStyle(e).transitionDuration)) > 0);
  await page.close();
  const rm = await newPage(1280, 900, { reducedMotion: 'reduce' });
  await setup(rm, { q: 'seed=11', delay: 800 });
  await rm.waitForSelector('.hand .card.is-legal');
  check('motion: prefers-reduced-motion turns the transitions off', parseFloat(await rm.$eval('.card', (e) => getComputedStyle(e).transitionDuration)) === 0);
  await rm.close();
}

// ---------- the staged trick: the lead, the panda, the winner, then each consequence ----------
{
  const page = await newPage(1280, 900);
  await page.addInitScript(() => {
    window.__stages = [];
    window.__snap = {};
    document.addEventListener('DOMContentLoaded', () => {
      new MutationObserver(() => {
        const c = document.querySelector('.area-centre');
        const st = c && c.dataset.stage;
        if (st && window.__stages[window.__stages.length - 1] !== st) {
          window.__stages.push(st);
          const txt = (sel) => (document.querySelector(sel) || {}).textContent || '';
          if (!window.__snap[st]) window.__snap[st] = { msg: txt('#trick-msg'), why: txt('#trick-why'), steps: [...document.querySelectorAll('#steps .step')].map((e) => e.textContent), pandaCard: !!document.querySelector('.tplay--panda .cardimg'), pandaOut: !!document.querySelector('.tplay--panda.is-out'), ghost: !!document.querySelector('.counter__ghost'), trumpOn: !!document.querySelector('.trumpcard__on'), trick: document.querySelectorAll('.tplays .tplay__card').length, winners: document.querySelectorAll('.tplay.is-winner').length, backroom: (document.getElementById('backcount') || {}).textContent || '', suits: document.querySelectorAll('.schip--suit[data-suit]').length };
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
  });
  await setup(page, { players: 4, q: 'seed=11', delay: 400 });
  await page.waitForSelector('.hand .card.is-legal');
  await page.locator('.hand .card.is-legal').first().click();
  const need = ['panda-plays', 'decided', 'resolve', 'trumps-set', 'suit-set', 'kept', 'back-room', 'restock'];
  const t0 = Date.now();
  while (Date.now() - t0 < 90000 && !(await page.evaluate((n) => n.every((k) => window.__stages.includes(k) || (k === 'panda-plays' && window.__stages.includes('panda-sits-out'))), need)) ) {
    const legal = page.locator('.hand .card.is-legal');
    if (await page.locator('#continue').count()) await tryClick(page.locator('#continue'), { timeout: 2000 });
    else if (await legal.count()) await tryClick(legal.first(), { timeout: 2000 }); else await page.waitForTimeout(40);
  }
  const seq = await page.evaluate(() => window.__stages);
  const snap = await page.evaluate(() => window.__snap);
  const iCard = seq.indexOf('card'); const iPanda = Math.min(...['panda-plays', 'panda-sits-out'].map((k) => (seq.indexOf(k) < 0 ? 999 : seq.indexOf(k)))); const iDec = seq.indexOf('decided'); const iRes = seq.indexOf('resolve');
  check('staged trick: the lead lands, THEN the panda plays (his own beat), THEN the winner is marked, THEN the trick is taken', iCard >= 0 && iPanda > iCard && iDec > iPanda && iRes > iDec, seq.slice(0, 14).join(' > '));
  const pp = snap['panda-plays'];
  check('staged trick: at the panda\'s beat his card is in the trick and his place on the counter is left as "played"', !pp || (pp.pandaCard && pp.ghost), JSON.stringify(pp));
  const dec = snap.decided;
  check('staged trick: the decided beat names the winner and why', dec && /wins with/.test(dec.msg) && /is the highest/.test(dec.why) && dec.winners >= 1, JSON.stringify(dec));
  const tr = snap['trumps-set'];
  check('staged trick: the trumps-set beat lays the card on the Trump card and says so under the trick', tr && tr.trumpOn && tr.steps.some((x) => /goes on the Trump card/.test(x)), JSON.stringify(tr));
  const ss = snap['suit-set'];
  check('staged trick: a first win puts the suit on the seat with the card face up and says so', ss && ss.suits >= 1 && ss.steps.some((x) => /for the first time/.test(x)), JSON.stringify(ss));
  const kp = snap.kept; const br = snap['back-room'];
  check('staged trick: what is kept, then what goes to the back room (and why), then the restock', kp && /keeps/.test(kp.steps.join(' ')) && br && /back room/.test(br.steps.join(' ')) && snap.restock && /comes off the stock/.test(snap.restock.steps.join(' ')), JSON.stringify({ kp, br }));
  await page.close();
}

// ---------- the curio is taken as its own beat (a seat holds the card face up) ----------
{
  const page = await newPage(1280, 900);
  await page.addInitScript(() => {
    window.__curio = null;
    document.addEventListener('DOMContentLoaded', () => {
      new MutationObserver(() => {
        const c = document.querySelector('.area-centre');
        if (c && c.dataset.stage === 'curio-taken' && !window.__curio) window.__curio = { steps: [...document.querySelectorAll('#steps .step')].map((e) => e.textContent), chips: document.querySelectorAll('.schip--curios .mini').length, panda: !!document.querySelector('.tplay--panda .mark--curio') };
      }).observe(document.body, { childList: true, subtree: true });
    });
  });
  await setup(page, { players: 3, types: ['human', 'easy', 'easy'], q: 'seed=13', delay: 200 });
  await page.waitForSelector('.hand .card.is-legal');
  const t0 = Date.now();
  while (Date.now() - t0 < 120000 && !(await page.evaluate(() => window.__curio)) && !(await page.locator('.end--game').count())) {
    const legal = page.locator('.hand .card.is-legal');
    if (await page.locator('#continue').count()) await tryClick(page.locator('#continue'), { timeout: 2000 });
    else if (await legal.count()) await tryClick(legal.first(), { timeout: 2000 }); else await page.waitForTimeout(40);
  }
  const cur = await page.evaluate(() => window.__curio);
  if (cur) await shot(page, 'curio-taken', false);
  check('curio: taking one is a beat of its own: a step says so with its value, the card is on the seat, the panda\'s card is marked curio', !!cur && cur.steps.some((x) => /as a curio: 2 points, whatever its suit/.test(x)) && cur.chips >= 1 && cur.panda, JSON.stringify(cur));
  await page.close();
}

// ---------- the 14-card hand at 390, and touch ----------
{
  const page = await newPage(390, 844, { hasTouch: true, isMobile: true });
  await setup(page, { players: 2, types: ['human', 'easy'], q: 'seed=9', delay: 40 });
  await page.waitForSelector('.hand .card.is-legal');
  check('390px: a 14-card hand fits without sideways scroll, in two rows', (await page.locator('.hand .card').count()) === 14 && (await overflow(page)) <= 0 && await page.evaluate(() => { const t = [...document.querySelectorAll('.hand .card')].map((e) => Math.round(e.getBoundingClientRect().top)); return new Set(t).size === 2; }));
  check('390px: every card of the 14 is inside the screen', await page.evaluate(() => [...document.querySelectorAll('.hand .card')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; })));
  // the floating report button must not sit on a seat's "cards in hand" number, at the top or the bottom of the page
  for (const where of ['top', 'bottom']) {
    await page.evaluate((p) => window.scrollTo(0, p === 'top' ? 0 : document.documentElement.scrollHeight), where);
    const covered = await page.evaluate(() => {
      const b = document.getElementById('bug-button').getBoundingClientRect();
      return [...document.querySelectorAll('.seat__cardsnum, .seat__cards, .total')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !(r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom); }).length;
    });
    check(`390px: the report button covers no seat's cards-in-hand number or total (page ${where})`, covered === 0, `${covered}`);
  }
  await page.locator('.hand').scrollIntoViewIfNeeded();
  await shot(page, 'hand-14-390', true);
  // touch: the first tap selects and shows the answer, the second plays
  const first = page.locator('.hand .card.is-legal').first();
  const card = await first.getAttribute('data-card');
  await first.tap();
  await page.waitForTimeout(60);
  check('touch: a first tap selects the card and shows the panda\'s answer (no hover needed), without playing it', (await page.locator(`.hand .card.is-selected[data-card="${card}"]`).count()) === 1 && (((await page.locator('.counter__card.is-reply').count()) === 1) || /sits out/.test(await page.textContent('#reply'))) && /lead/.test(await page.textContent('#preview')) && (await page.locator('.hand .card').count()) === 14);
  await page.locator(`.hand .card[data-card="${card}"]`).tap();
  await page.waitForFunction(() => document.querySelectorAll('.hand .card').length === 13, null, { timeout: 8000 }).catch(() => {});
  check('touch: a second tap plays it', (await page.locator('.hand .card').count()) === 13);
  const s = await playHuman(page, 120000, { pandaTrumps: true });
  check('390px: the whole two-player game (14-card hands) plays to the end with no sideways scroll', (await page.locator('.end--game').count()) === 1 && (await overflow(page)) <= 0, JSON.stringify(s));
  await page.close();
}

// ---------- responsive ----------
for (const [w, h] of [[1440, 900], [1024, 800], [390, 844]]) {
  for (const n of [2, 3, 4]) {
    const page = await newPage(w, h, w < 700 ? { hasTouch: true, isMobile: true } : {});
    await page.goto(`${BASE}?seed=1`);
    await page.waitForSelector('#setup-form');
    if (n === 4) {
      check(`responsive ${w}px: landing has no horizontal scroll`, (await overflow(page)) <= 0);
      await page.waitForFunction(() => [...document.querySelectorAll('.hero__art img')].every((i) => i.complete && i.naturalWidth > 0));
      check(`responsive ${w}px: the right hero picture is used (${w >= 700 ? 'wide' : '4:3'})`, await page.evaluate((wide) => (wide ? /hero-wide-web/ : /hero-web/).test(document.querySelector('.hero__art img').currentSrc), w >= 700));
      await shot(page, `landing-${w}`);
    }
    await setup(page, { players: n, types: ['human', 'medium', 'easy', 'easy'], q: 'seed=9' });
    await page.waitForSelector('.hand .card.is-legal');
    check(`responsive ${w}px ${n}p: first screen has no horizontal scroll`, (await overflow(page)) <= 0);
    if (n === 4) await shot(page, `start-${w}`);
    const stats = newStats();
    for (let i = 0; i < 30 && stats.plays < 6; i++) await humanStep(page, stats);
    const box = await page.$eval('.table', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; });
    check(`responsive ${w}px ${n}p: mid-game has no horizontal scroll, table fits with gutters`, (await overflow(page)) <= 0 && box[0] >= 0 && box[1] <= w, JSON.stringify(box));
    await shot(page, `play-${n}p-${w}`);
    if ((w === 390 && n === 4) || (w === 1024 && n === 3) || (w === 1440 && n === 2)) {
      const s = await playHuman(page);
      check(`responsive ${w}px ${n}p: the whole game plays and ends without sideways scroll`, (await page.locator('.end--game').count()) === 1 && (await overflow(page)) <= 0, JSON.stringify(s));
      if (n === 4) await shot(page, `end-${w}`);
    }
    await page.close();
  }
}

// ---------- keyboard ----------
{
  const page = await newPage();
  await setup(page, { q: 'seed=11' });
  await page.waitForSelector('.hand .card.is-legal');
  await page.focus('.hand .card.is-legal');
  check('keyboard: focusing a card shows its hint and the marker', (await page.textContent('#preview')).length > 10 && (((await page.locator('.counter__card.is-reply').count()) === 1) || /sits out/.test(await page.textContent('#reply'))));
  await page.keyboard.press('ArrowRight');
  check('keyboard: arrow keys move along the hand', await page.evaluate(() => document.activeElement.classList.contains('card')));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check('keyboard: Enter on a focused card plays it or explains why not', (await page.locator('#note').count()) === 1);
  await page.close();
}

// keyboard only through a whole round and on to the end: focus follows the game (the count, the hand, the final result)
{
  const page = await newPage();
  await setup(page, { players: 3, types: ['human', 'easy', 'easy'], q: 'seed=5', delay: 0 });
  await page.waitForSelector('.hand .card.is-legal');
  const inHand = () => page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.hand'));
  let focusAfterCount = null; let focusOnCount = null; let rounds = 0;
  for (let i = 0; i < 300 && !(await page.locator('.end--game').count()); i++) {
    await page.waitForSelector('.hand .card.is-legal, #continue, .end--game', { timeout: 15000 });
    if (await page.locator('.end--game').count()) break;
    if (await page.locator('#continue').count()) {
      if (rounds === 0) focusOnCount = await page.evaluate(() => document.activeElement && document.activeElement.id === 'continue');
      await page.keyboard.press('Enter');
      rounds++;
      if (rounds === 1) { await page.waitForSelector('.hand .card.is-legal', { timeout: 15000 }); await page.waitForTimeout(100); focusAfterCount = await inHand(); }
      continue;
    }
    if (!(await inHand())) await page.focus('.hand .card.is-legal');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(30);
  }
  await page.waitForSelector('.end--game', { timeout: 15000 });
  await page.waitForTimeout(100);
  check('keyboard: the count takes focus, focus returns to the hand after it, and the final result takes focus', focusOnCount === true && focusAfterCount === true && (await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.end--game'))), `${focusOnCount} ${focusAfterCount}`);
  await page.close();
}

check('reply marker: across the whole run, every lead compared (hover or tap, every width, every level and switch) matched the engine rule', MARKS.good > 60 && MARKS.bad === 0, JSON.stringify(MARKS));
check('console is clean (no errors, warnings, failed requests)', problems.length === 0, problems.slice(0, 5).join(' || '));

await browser.close();
close();
console.log(`screenshots: ${SHOTS}`);
done();
