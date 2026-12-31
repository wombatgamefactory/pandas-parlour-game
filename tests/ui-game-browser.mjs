// ui-game-browser.mjs - this game's own browser checks: the parts of the screen that are the game's (the panda's side of the table,
// the seats, the hand's order, the panda's-reply marker against the engine's own rule, the staged trick, the curio beat, the wording
// of How to play). The shell checks (landing, levels, bots, pass-and-play, switches, phase mode, motion, responsive, keyboard, touch,
// dialogs, a clean console) are the kit's: tests/kit/ui-browser.mjs, which runs this file when it has finished
// (tests/game-support.mjs GAME_BROWSER_SUITES). It reuses the kit's page helpers (tests/kit/page-kit.mjs).
// Needs Playwright (see tests/kit/browser-lib.mjs); prints SKIPPED without it, or exits 1 with --require.
// Screenshots go to a fresh folder under the system temp folder (the path is printed).
// Run: node tests/ui-game-browser.mjs [--require]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suite } from './lib.mjs';
import { requireChromium, serveRepo } from './kit/browser-lib.mjs';
import { pageKit } from './kit/page-kit.mjs';
import { pandaReply, cardSuit } from '../src/engine/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'card-game-ui-game-shots-'));
// Retired words, written in pieces so this file does not contain them: the tests assert they never reach the page.
const OLD_WORDS = new RegExp(['40 ca', 'rds|1 to 10|in the b', 'ox|take out'].join(''), 'i');
const { check, done } = suite('ui-game-browser');

const chromium = await requireChromium('ui-game-browser');
const { base: BASE, close } = await serveRepo(ROOT);
const browser = await chromium.launch();
const problems = [];
const K = pageKit({ browser, base: BASE, problems, shots: SHOTS });
const { newPage, shot, tryClick, tryPress, overflow, humanStep, playHuman, newStats } = K;
/** This file is about the earlier game (the panda at his counter); row-browser.mjs has the standard one. */
const setup = (page, o) => K.setup(page, { ...o, rules: { PANDA_ROW: 'off', ...(o.rules || {}) } });
const levels = await K.levelsOffered();

const MARKS = { good: 0, bad: 0 }; // every reply-marker comparison made anywhere in the run
const bump = (stats, key) => { stats[key] = (stats[key] || 0) + 1; };

/**
 * The game's side of one human decision, for the kit's humanStep: at every lead the first playable card is hovered (or tapped on a
 * touch screen) and the panda's-reply marker is compared with the engine's own rule, applied here to the counter and trump read
 * off the page; the hand's order, the panda's side of the table and the would-win marks are counted; the count at a round end must
 * fit without sideways scroll.
 */
function stepOpts({ pandaTrumps = true } = {}) {
  return {
    onSummary: async (page, stats) => { if ((await overflow(page)) > 0) bump(stats, 'summaryOverflow'); },
    beforePlay: async (page, stats, legal) => {
      // the kit has just clicked a dimmed card (up to four times a game): the reason it shows must be the follow-suit rule
      if (stats.illegalTried > (stats.noteChecked || 0)) {
        stats.noteChecked = stats.illegalTried;
        const note = (await page.textContent('#note')) || '';
        if (/must follow/.test(note)) bump(stats, 'mustFollow');
      }
      if (await page.locator('.hand .card__hint').count()) bump(stats, 'hints');
      const state = await page.evaluate(() => ({
        shop: !!document.querySelector('.shop .counter') && !!document.querySelector('.pile--stock') && !!document.querySelector('.pile--trump') && !!document.querySelector('.pile--back'),
        lead: !!document.getElementById('leadguide'),
        hand: [...document.querySelectorAll('.hand .card')].map((c) => c.dataset.card),
      })).catch(() => null);
      if (!state) return null;
      if (!state.shop) bump(stats, 'shopMissing');
      const order = ['teapot', 'umbrella', 'watch', 'pen'];
      const key = (c) => order.indexOf(c.split('-')[0]) * 100 + Number(c.split('-')[1]);
      if (state.hand.every((c, i) => i === 0 || key(state.hand[i - 1]) < key(c))) bump(stats, 'sorted'); else bump(stats, 'unsorted');
      if (!state.lead) return null;
      bump(stats, 'leads');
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
        if (ok) { bump(stats, 'markGood'); MARKS.good++; if (!expected) bump(stats, 'markSit'); } else { bump(stats, 'markBad'); MARKS.bad++; }
        if (!ok && (stats.markBad || 0) < 3) console.log(`  marker mismatch [${page.viewportSize().width}px${page.__touch ? ' touch' : ''}, hand ${state.hand.length}]: led ${card}, counter ${m.counter}, trump ${m.trump}, expected ${expected}, ring ${m.ring}, text "${m.text}"`);
      }
      return card;
    },
  };
}
const n0 = (v) => v || 0;

// ---------- landing: this game's How to play and its strip, names and rules wording ----------
{
  const page = await newPage();
  await page.goto(`${BASE}?seed=1`);
  await page.waitForSelector('#setup-form');
  check('landing: pills 2-4 players, 20 minutes, ages 8+', /2-4[\s\S]*Players[\s\S]*20[\s\S]*Minutes[\s\S]*8\+[\s\S]*Ages/.test(await page.textContent('.stats')));
  check('landing: the seats are named Charles, Loretta, Jean and Alan, and editable', JSON.stringify(await page.$$eval('input[name^=name]', (e) => e.map((x) => x.value))) === '["Charles","Loretta","Jean","Alan"]');
  check('landing: no 5-player option', (await page.locator('input[name=players][value="5"]').count()) === 0);
  check('landing: the Playtest rules panel has three switches', (await page.locator('.rule').count()) === 3);
  await shot(page, 'landing-1280');
  // How to play follows the switches, live, on the page itself
  const how = () => page.textContent('#how-body');
  check('landing: the page opens on the standard game, with no Playtest note', /whole hand is face up/.test(await how()) && !(await page.isVisible('#rules-note')));
  await page.check('input[name="which-panda"][value="off"]');
  const t0 = await how();
  check('landing: How to play (the earlier game) says 48 cards, 1 to 12, hands 14 / 12 / 10, curio 2, no Playtest note, nothing about the retired deck or the box', /48 cards in four suits, numbered 1 to 12/.test(t0) && /14 cards at 2 players, 12 at 3, 10 at 4/.test(t0) && /worth 2 points/.test(t0) && !/Playtest rules are on/.test(t0) && !OLD_WORDS.test(t0));
  await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
  await page.selectOption('select[name="rule-CURIO"]', '3');
  await page.selectOption('select[name="rule-PANDA_TRUMPS"]', 'off');
  const t1 = await how();
  check('landing: changing the switches rewrites How to play (3 points, no panda trump)', /worth 3 points/.test(t1) && !/his highest trump/.test(t1) && /Playtest rules are on/.test(t1));
  check('landing: the panel summary and note say what is switched', /the panda never trumps/.test(await page.textContent('#rules-summary')) && (await page.isVisible('#rules-note')) && /without the Playtest rules/.test(await page.textContent('.how__link')));
  await shot(page, 'landing-playtest-open');
  await page.click('[data-action=reset-rules]');
  check('landing: the reset puts the standard rules back (and How to play with them)', !(await page.isVisible('#rules-note')) && /whole hand is face up/.test(await how()) && (await page.textContent('#rules-summary')) === 'standard');
  await page.click('[data-action=open-rules]');
  check('landing: the How to play dialog says "A round, in six steps"', /A round, in six steps/.test(await page.textContent('.dialog')));
  await page.close();
}

// ---------- human v Easy, 4 players: the panda's side, the seats, the hints and the reply marker ----------
{
  const page = await newPage();
  await setup(page, { names: ['West'] });
  await page.waitForSelector('.hand .card.is-legal');
  const trumpNow = await page.getAttribute('.pile--trump', 'data-trump');
  check('4p: four seats, the counter with four slots, the stock, the round\'s Trump card and the back room', (await page.locator('.seat').count()) === 4 && (await page.locator('.counter > li').count()) === 4 && (await page.locator('.pile--stock').count()) === 1 && ['teapot', 'umbrella', 'watch', 'pen'].includes(trumpNow) && (await page.locator('.pile--back').count()) === 1);
  check('4p: trumps are on the table from the first lead: the Trump card of the suit, the card that decided it (on the counter, the highest there) and the line in the log', (await page.locator(`.pile--trump img[data-asset="card-trump-${trumpNow}"]`).count()) === 1
    && (await page.evaluate(() => { const from = document.getElementById('trumpfrom').dataset.trumpFrom; const cs = [...document.querySelectorAll('.counter__card')].map((e) => e.dataset.counter); const r = (c) => Number(c.split('-')[1]); return cs.includes(from) && cs.every((c) => r(c) <= r(from)) && from.startsWith(document.querySelector('.pile--trump').dataset.trump); }))
    && /are trumps for this round\./.test(await page.locator('.log__list').innerText()) && /Trumps:/.test(await page.locator('#trumpline').innerText()));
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
  const s = await playHuman(page, 170000, stepOpts());
  check('4p: the panda\'s-reply marker matched the engine at every lead (and there were leads)', n0(s.leads) >= 3 && n0(s.markBad) === 0 && n0(s.markGood) === n0(s.leads), JSON.stringify(s));
  check('4p: the hand is always sorted Teapots, Umbrellas, Watches, Pens, then rank', n0(s.sorted) >= 10 && n0(s.unsorted) === 0, JSON.stringify(s));
  check('4p: the panda\'s side was on the table at every decision', n0(s.shopMissing) === 0, JSON.stringify(s));
  check('4p: following, the cards carry the would-it-win mark', n0(s.hints) > 3);
  check('4p: a dimmed card explains itself with the follow-suit rule (the note says "must follow", every time one was tried)', n0(s.noteChecked) > 0 && n0(s.mustFollow) === n0(s.noteChecked), `${n0(s.mustFollow)} of ${n0(s.noteChecked)}`);
  check('4p: the count fits without sideways scroll', n0(s.summaryOverflow) === 0);
  check('4p: the log has trick lines (the panel shows the newest 60 entries)', (await page.locator('.log__item--trick').count()) > 8, `${await page.locator('.log__item--trick').count()}`);
  await shot(page, 'end-1280');
  await page.click('.end--game [data-action=again]');
  await page.waitForSelector('.hand .card.is-legal');
  check('play again starts a new game with the same setup (the table, an empty trick log, the typed name)', (await page.locator('.seat').count()) === 4 && (await page.locator('.log__item--trick').count()) === 0 && /West/.test(await page.textContent('.area-me')));
  await page.close();
}

// ---------- every registered level, and 2 / 3 / 4 players: the marker matches the engine ----------
for (const level of levels.filter((l) => ['easy', 'medium', 'hard'].includes(l))) {
  for (const n of [2, 3, 4]) {
    if (level !== 'easy' && n === 3) continue; // keep the run short: every level meets 2 and 4 players, Easy meets 3 too
    const page = await newPage();
    await setup(page, { players: n, types: ['human', level, level, level], q: 'seed=21' });
    await page.waitForSelector('.hand .card.is-legal', { timeout: 30000 });
    const s = await playHuman(page, 170000, stepOpts());
    check(`${n}p v ${level}: the human played at least one card a trick, and the marker matched the engine`, s.plays >= (n === 2 ? 14 : n === 3 ? 12 : 10) && n0(s.markBad) === 0, JSON.stringify(s));
    await page.close();
  }
}

// ---------- pass and play: the marker matches the engine for both humans ----------
{
  const page = await newPage();
  await setup(page, { players: 3, types: ['human', 'human', 'easy'], names: ['North', 'East'], q: 'seed=5' });
  await page.waitForSelector('.cover', { timeout: 30000 });
  const s = await playHuman(page, 150000, stepOpts());
  check('pass-and-play: the panda\'s-reply marker matched the engine for both humans', n0(s.markBad) === 0 && n0(s.leads) > 5, JSON.stringify(s));
  await page.close();
}

// ---------- Playtest switches: the marker follows the rule of the switch; the words the table uses ----------
for (const [label, rules, trumps] of [['the panda never trumps', { PANDA_TRUMPS: 'off' }, false], ['curios worth 3', { CURIO: '3' }, true], ['both switches', { PANDA_TRUMPS: 'off', CURIO: '3' }, false]]) {
  const n = label === 'both switches' ? 2 : 3;
  const page = await newPage();
  await setup(page, { players: n, types: ['human', 'easy', 'easy'], rules, q: 'seed=17' });
  await page.waitForSelector('.hand .card.is-legal', { timeout: 30000 });
  check(`switches (${label}): the table says the Playtest rules are on, in words`, (await page.locator('#rules-flag').count()) === 1 && /Playtest rules/.test(await page.textContent('#rules-flag')) && /Not the standard game/.test(await page.textContent('#rules-flag')));
  if (n === 2) check('switches: a two-player hand has 14 cards', (await page.locator('.hand .card').count()) === 14);
  const s = await playHuman(page, 170000, stepOpts({ pandaTrumps: trumps }));
  check(`switches (${label}): the game ends and the marker matched the engine's rule for the switch`, (await page.locator('.end--game').count()) === 1 && n0(s.markBad) === 0 && n0(s.leads) > 5, JSON.stringify(s));
  if (rules.CURIO === '3') check(`switches (${label}): the end screen says the rules were Playtest rules`, /Playtest rules were on/.test(await page.textContent('.end__rules')));
  if (label === 'both switches') await shot(page, 'end-both-switches');
  await page.close();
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
          if (!window.__snap[st]) window.__snap[st] = { msg: txt('#trick-msg'), why: txt('#trick-why'), steps: [...document.querySelectorAll('#steps .step')].map((e) => e.textContent), pandaCard: !!document.querySelector('.tplay--panda .cardimg'), pandaOut: !!document.querySelector('.tplay--panda.is-out'), ghost: !!document.querySelector('.counter__ghost'), trick: document.querySelectorAll('.tplays .tplay__card').length, winners: document.querySelectorAll('.tplay.is-winner').length, backroom: (document.getElementById('backcount') || {}).textContent || '', suits: document.querySelectorAll('.schip--suit[data-suit]').length };
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
  });
  await setup(page, { players: 4, q: 'seed=11', delay: 400 });
  await page.waitForSelector('.hand .card.is-legal');
  await page.locator('.hand .card.is-legal').first().click();
  const need = ['panda-plays', 'decided', 'resolve', 'suit-set', 'kept', 'back-room', 'restock'];
  const t0 = Date.now();
  while (Date.now() - t0 < 90000 && !(await page.evaluate((n) => n.every((k) => window.__stages.includes(k) || (k === 'panda-plays' && window.__stages.includes('panda-sits-out'))), need))) {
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
  check('staged trick: no step after a trick ever sets trumps (they were fixed at the deal)', Object.values(snap).every((x) => !x.steps.some((y) => /are trumps|Trump card/.test(y))), JSON.stringify(Object.keys(snap)));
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
  // the floating report button must not sit on a seat's "cards in hand" number or total, at the top or the bottom of the page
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
  const s = await playHuman(page, 120000, stepOpts());
  check('390px: the whole two-player game (14-card hands) plays to the end, the marker matching the engine on touch', (await page.locator('.end--game').count()) === 1 && n0(s.markBad) === 0, JSON.stringify(s));
  await page.close();
}

// ---------- responsive: the hero picture and the table's gutters ----------
for (const [w, h] of [[1440, 900], [1024, 800], [390, 844]]) {
  for (const n of [2, 3, 4]) {
    const page = await newPage(w, h, w < 700 ? { hasTouch: true, isMobile: true } : {});
    await page.goto(`${BASE}?seed=1`);
    await page.waitForSelector('#setup-form');
    if (n === 4) {
      await page.waitForFunction(() => [...document.querySelectorAll('.hero__art img')].every((i) => i.complete && i.naturalWidth > 0));
      check(`responsive ${w}px: the right hero picture is used (${w >= 700 ? 'wide' : '4:3'})`, await page.evaluate((wide) => (wide ? /hero-wide-web/ : /hero-web/).test(document.querySelector('.hero__art img').currentSrc), w >= 700));
      await shot(page, `landing-${w}`);
    }
    await setup(page, { players: n, types: ['human', 'medium', 'easy', 'easy'], q: 'seed=9' });
    await page.waitForSelector('.hand .card.is-legal');
    if (n === 4) await shot(page, `start-${w}`);
    const stats = newStats();
    for (let i = 0; i < 30 && stats.plays < 6; i++) await humanStep(page, stats, stepOpts());
    const box = await page.$eval('.table', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; });
    check(`responsive ${w}px ${n}p: mid-game the table fits with gutters`, box[0] >= 0 && box[1] <= w, JSON.stringify(box));
    await shot(page, `play-${n}p-${w}`);
    if ((w === 390 && n === 4) || (w === 1024 && n === 3) || (w === 1440 && n === 2)) {
      await playHuman(page, 170000, stepOpts());
      if (n === 4) await shot(page, `end-${w}`);
    }
    await page.close();
  }
}

// ---------- keyboard: focusing a card shows the marker ----------
{
  const page = await newPage();
  await setup(page, { q: 'seed=11' });
  await page.waitForSelector('.hand .card.is-legal');
  await page.focus('.hand .card.is-legal');
  check('keyboard: focusing a card shows its hint and the marker', (await page.textContent('#preview')).length > 10 && (((await page.locator('.counter__card.is-reply').count()) === 1) || /sits out/.test(await page.textContent('#reply'))));
  await page.close();
}

check('reply marker: across the whole run, every lead compared (hover or tap, every width, every level and switch) matched the engine rule', MARKS.good > 60 && MARKS.bad === 0, JSON.stringify(MARKS));
check('console is clean (no errors, warnings, failed requests)', problems.length === 0, problems.slice(0, 5).join(' || '));

await browser.close();
close();
console.log(`screenshots: ${SHOTS}`);
done();
