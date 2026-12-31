// qa-game.mjs - this game's own browser QA scenarios, on the sub-path site: what is true of its rules, its words and its markup.
// The shell QA (paths, landing, consent, widths, every level, pass-and-play, stats, the report button, dialogs, keyboard, the
// checklist, accessibility, console) is the kit's: tests/kit/qa/qa-run.mjs, which runs this file when it has finished
// (tests/game-support.mjs GAME_BROWSER_SUITES). It builds on the kit's tests/kit/qa/qa-lib.mjs; the independent oracle that
// judges the rules from the page alone is this game's own tests/qa/qa-lib.mjs.
// Run: node tests/qa/qa-game.mjs [--only=<scenario substring>]

import fs from 'node:fs';
import { createQa } from '../kit/qa/qa-lib.mjs';
import { STORED_NAMES } from '../game-support.mjs';
import { VARIANTS } from '../../src/engine/index.js';
import { OBSERVER, playBrowserGame } from './qa-lib.mjs';

const qa = await createQa('game');
const { check, shot, scenario, newPage, tryClick, overflow, events, storedGames, begin, configure, humanStep, newStats, playHuman, finish, open, BASE } = qa;
const STORE = STORED_NAMES.storeKey;
const ROUNDS = { 2: 4, 3: 3, 4: 4 };
const HAND = { 2: 12, 3: 12, 4: 12 };
const EARLIER = { PANDA_ROW: 'off' }; // the panda at his counter, 48 cards

await scenario('Landing from the sub-path: no other game\'s names', async () => {
  const page = await newPage();
  await open(page);
  const text = await page.textContent('body');
  check('the rendered landing page names no other game', !/ned kelly|sinbad|snowy river|waltzing|ahab/i.test(text));
  await page.close();
});

await scenario('Human v bots to the end (every level, 2 to 4 players): this game\'s counts', async () => {
  for (const [level, counts] of [['easy', [2, 3, 4]], ['medium', [2, 4]], ['hard', [2, 3, 4]]]) {
    for (const n of counts) {
      const page = await newPage(1280, 900);
      await begin(page, { players: n, types: ['human', level, level, level], names: ['Charles'] }, `seed=${n}&botdelay=0`);
      await page.waitForSelector('.hand .card.is-legal', { timeout: 30000 });
      const s = await playHuman(page);
      check(`${level} ${n}p: the human played ${HAND[n] * ROUNDS[n]} cards at most and saw ${ROUNDS[n]} counts`, s.plays >= (HAND[n] * ROUNDS[n]) / 3 && s.plays <= HAND[n] * ROUNDS[n] && s.summaries === ROUNDS[n], JSON.stringify(s));
      const stored = await storedGames(page, STORE);
      check(`${level} ${n}p: the finished game was recorded once, with ${n} players and ${ROUNDS[n]} rounds`, stored.length === 1 && stored[0].players === n && stored[0].rounds === ROUNDS[n], JSON.stringify(stored.map((g) => [g.players, g.rounds])));
      await page.close();
    }
  }
});

await scenario('All-bot games at 2 to 4 seats record their rounds', async () => {
  const mixes = { 2: ['easy', 'medium'], 3: ['medium', 'hard', 'easy'], 4: ['hard', 'medium', 'easy', 'easy'] };
  for (const n of [2, 3, 4]) {
    const page = await newPage();
    await begin(page, { players: n, types: mixes[n] }, `seed=${n + 20}&botdelay=0`);
    await finish(page);
    const stored = (await storedGames(page, STORE))[0];
    check(`${n} bots: recorded with ${ROUNDS[n]} rounds and no human seat`, stored.rounds === ROUNDS[n] && stored.seats.every((s) => s.type === 'bot'));
    await page.close();
  }
});

await scenario('Pass-and-play: the cover names no card, score or other seat\'s data', async () => {
  for (const [n, humans, w] of [[2, 2, 1280], [3, 2, 390], [4, 3, 1280], [3, 3, 390]]) {
    const page = await newPage(w, 900, w < 700 ? { hasTouch: true, isMobile: true } : {});
    await begin(page, { players: n, types: Array.from({ length: n }, (_, i) => (i < humans ? 'human' : 'easy')), names: ['Charles', 'Loretta', 'Jean'] }, `seed=${n + 40}&botdelay=0`);
    await page.waitForSelector('.cover', { timeout: 30000 });
    const coverText = await page.textContent('.cover');
    check(`${humans} humans in ${n}p: the cover names no card, score or other seat's data`, !/\b(Teapot|Umbrella|Watch|Pen)s?\s\d|\d+ pts|Total|\bkept\b|curio/i.test(coverText), coverText);
    await page.close();
  }
});

await scenario('Every non-standard rules value: How to play, table note, count and end screen agree', async () => {
  const combos = [];
  const own = VARIANTS.filter((d) => !['PANDA_ROW', 'FIVES'].includes(d.name)); // the switches of the earlier game; the standard one is the next scenario
  combos.push({ rules: EARLIER, label: 'the earlier game', code: 'row-off' });
  for (const def of own) for (const value of def.values.filter((x) => x !== def.default)) combos.push({ rules: { ...EARLIER, [def.name]: value }, label: `${def.name}=${value}`, code: `row-off+${def.code}-${value}` });
  combos.push({ rules: { ...EARLIER, ...Object.fromEntries(own.map((d) => [d.name, d.values.find((x) => x !== d.default)])) }, label: 'both', code: `row-off+${own.map((d) => `${d.code}-${d.values.find((x) => x !== d.default)}`).join('+')}` });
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
    check(`${c.label}: How to play follows the switch`, (c.code === 'row-off' ? /This is the earlier version/ : /Playtest rules are on/).test(how) && (off ? /he never plays a trump/.test(how) && !/his highest trump;/.test(how) : /his highest trump/.test(how)) && new RegExp(`worth ${cv} points`).test(how), '');
    await page.keyboard.press('Escape');
    await page.close();
    // an all-bot game for the end screen and stored code
    const p3 = await newPage();
    await begin(p3, { players: 3, types: ['easy', 'medium', 'easy'], rules: c.rules }, 'seed=63&botdelay=0');
    await finish(p3);
    check(`${c.label}: the end panel names the rules`, (await p3.textContent('.end__rules')).includes('Playtest rules were on'));
    const stored = (await storedGames(p3, STORE))[0];
    check(`${c.label}: the stored rules code is ${c.code}`, stored.rules_code === c.code, stored.rules_code);
    await p3.close();
    // the count under this switch (an all-bot game shows it for a moment before it carries on by itself)
    const p4 = await newPage(1280, 900);
    await begin(p4, { players: 3, types: ['easy', 'easy', 'easy'], rules: c.rules }, 'seed=64&botdelay=40');
    // read in the same instant it appears: a second look can come after the page has carried on
    const countText = await p4.waitForFunction(() => { const e = document.querySelector('[data-overlay=round] .end__note:not(.reck__left)'); return e ? e.textContent : null; }, null, { timeout: 60000 }).then((h) => h.jsonValue());
    check(`${c.label}: the round count says a curio is worth ${cv}`, new RegExp(`plus ${cv} points for each curio`).test(countText), countText);
    await p4.close();
  }
});

await scenario('The standard game: How to play, no table note, count, end screen and record agree', async () => {
  const rules = {};
  const page = await newPage();
  await begin(page, { players: 3, types: ['human', 'easy', 'easy'], rules }, 'seed=61&botdelay=0');
  await page.waitForSelector('.hand .card');
  check('row: no Playtest note on the table', (await page.locator('#rules-flag').count()) === 0);
  await page.click('.topbar [data-action=open-rules]');
  const how = await page.textContent('.dialog .how');
  check('row: How to play is its own, with its hand sizes and points', /whole hand is face up/.test(how) && /60 cards in four suits, numbered 1 to 15/.test(how) && /Deal 12 cards to each player/.test(how) && /double the panda's total/.test(how) && !/sits out/.test(how));
  await page.close();
  const p3 = await newPage();
  await begin(p3, { players: 3, types: ['easy', 'medium', 'hard'], rules }, 'seed=63&botdelay=0');
  await finish(p3);
  check('row: the end panel says nothing of Playtest rules', !/Playtest/.test(await p3.textContent('.end--game')));
  const stored = (await storedGames(p3, STORE))[0];
  check('row: the stored rules code is std, 36 tricks, with the panda\'s score each round', stored.rules_code === 'std' && stored.tricks === 36 && stored.round_log.every((r) => Number.isInteger(r.panda_score)), `${stored.rules_code} ${stored.tricks}`);
  await p3.close();
  const p4 = await newPage(1280, 900);
  await begin(p4, { players: 3, types: ['easy', 'easy', 'easy'], rules }, 'seed=64&botdelay=40');
  const countText = await p4.waitForFunction(() => { const e = document.querySelector('[data-overlay=round] .end__note'); return e ? e.textContent : null; }, null, { timeout: 60000 }).then((h) => h.jsonValue());
  check('row: the round count says how to add up, and what no tricks scores', /Add up the points on the cards you kept. A player who won no tricks scores double the panda's total/.test(countText), countText);
  await p4.close();
});

await scenario('Stats screen, split by rules code', async () => {
  const page = await newPage();
  await open(page);
  // the form keeps its choices from one game to the next, so every game names the version and both switches
  const sets = [{ PANDA_ROW: 'on' }, { ...EARLIER, PANDA_TRUMPS: 'off', CURIO: '2' }, { ...EARLIER, PANDA_TRUMPS: 'on', CURIO: '3' }];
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
  check('the by-rules table lists the three rules played', ['Standard rules', 'row-off+pt-off', 'row-off+cur-3'].every((c) => rows.includes(c)), rows.join('|'));
  const stored = await storedGames(page, STORE);
  check('the stored codes are std, row-off+pt-off and row-off+cur-3', JSON.stringify(stored.map((g) => g.rules_code).sort()) === JSON.stringify(['row-off+cur-3', 'row-off+pt-off', 'std']), JSON.stringify(stored.map((g) => g.rules_code)));
  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-csv]')]);
  const csvText = fs.readFileSync(await csvDl.path(), 'utf8');
  const lines = csvText.trim().split('\n');
  check('CSV: LF only, a row per game, every row the same field count', lines.length === 4 && !csvText.includes('\r') && lines.every((r) => r.split(',').length === lines[0].split(',').length), `${lines.length} lines`);
  await page.selectOption('[data-action=stats-filter]', 'row-off+cur-3').catch(() => {});
  check('the rules filter narrows to one game', /^\s*1\s+game/.test(await page.textContent('.dialog .st__lead')) || /1 game/.test(await page.textContent('.dialog .st__lead')), await page.textContent('.dialog .st__lead'));
  await page.keyboard.press('Escape');
  await page.close();
});

await scenario('Changing the setup mid-game: a new game at the new player count', async () => {
  const page = await newPage();
  await begin(page, { players: 3 }, 'seed=71&botdelay=0');
  await page.waitForSelector('.hand .card.is-legal');
  await playHuman(page, 20000, (s) => s.plays >= 3);
  if (await page.locator('#continue').count()) await page.click('#continue');
  page.once('dialog', (d) => d.accept());
  await page.click('[data-action=quit]');
  await page.waitForSelector('#setup-form');
  await page.check('input[name=players][value="2"]');
  await page.click('#start');
  await page.waitForSelector('.hand .card.is-legal');
  check('changed to 2 players: a new game with 12 cards each and exactly two seat panels', (await page.locator('.hand .card').count()) === HAND[2] && (await page.locator('article.seat').count()) === 2);
  await page.close();
});

await scenario('Rules dialog: the six steps and the rule book link', async () => {
  for (const w of [1280, 390, 360]) {
    const page = await newPage(w, 800, w < 700 ? { hasTouch: true, isMobile: true } : {});
    await open(page);
    await page.click('.landing [data-action=open-rules]');
    check(`${w}px: the dialog has six steps and a rule book link, and fits`, (await page.locator('.dialog .how__steps > li').count()) === 6 && (await page.locator('.dialog a[data-action=rulebook]').count()) === 1 && (await overflow(page)) <= 0);
    if (w === 390) await shot(page, 'rules-390');
    if (w === 1280) await shot(page, 'rules-1280');
    const n = (await events(page)).filter((c) => c[1] === 'rules_opened').length;
    check(`${w}px: rules_opened was queued`, n === 1, `${n}`);
    await page.close();
  }
});

await scenario('The earlier game: the reply tags above the counter do not sit on its heading', async () => {
  for (const w of qa.WIDTHS.filter((x) => x >= 1024)) {
    for (const n of [2, 3, 4]) {
      const page = await newPage(w, 844);
      await begin(page, { players: n, types: ['human', 'medium', 'easy', 'easy'], rules: EARLIER }, 'seed=9&botdelay=0');
      await page.waitForSelector('.hand .card.is-legal');
      const clash = await page.evaluate(() => {
        const h = document.querySelector('.shop__title'); if (!h) return -1;
        const hr = h.getBoundingClientRect();
        return [...document.querySelectorAll('.counter__for i, .counter__for img, .counter__for')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !(r.right <= hr.left || r.left >= hr.right || r.bottom <= hr.top || r.top >= hr.bottom); }).length;
      });
      check(`${w}px ${n}p: the ANSWERS tags do not overlap the "The counter" heading, and nothing scrolls sideways`, clash === 0 && (await overflow(page)) <= 0, `${clash}`);
      await page.close();
    }
  }
});

await scenario('Responsive sweep: the hand cards and the report button against the table', async () => {
  for (const w of qa.WIDTHS) {
    for (const n of [2, 3, 4]) {
      const page = await newPage(w, 844, w < 700 ? { hasTouch: true, isMobile: true } : {});
      await begin(page, { players: n, types: ['human', 'medium', 'easy', 'easy'] }, 'seed=9&botdelay=0');
      await page.waitForSelector('.hand .card.is-legal');
      const first = await page.$$eval('.hand .card', (cs) => cs.map((c) => c.getBoundingClientRect().width));
      check(`${w}px ${n}p (${HAND[n]} cards): first screen fits and hand cards are at least 36 px wide`, (await overflow(page)) <= 0 && first.length === HAND[n] && Math.min(...first) >= 36, `min ${Math.min(...first).toFixed(0)} of ${first.length}`);
      if (n === 2 && (w === 390 || w === 1440)) await shot(page, `start-${n}p-${w}`, { fullPage: true });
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

await scenario('Reduced motion: the seats do not animate', async () => {
  const rm = await newPage(1280, 900, { reducedMotion: 'reduce' });
  await begin(rm, { players: 3 }, 'seed=11&botdelay=800');
  await rm.waitForSelector('.hand .card.is-legal');
  check('with reduced motion a seat has no animation', (await rm.$eval('.seat', (e) => getComputedStyle(e).animationName)) === 'none');
  await rm.close();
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

await scenario('Accessibility: suits are named in words wherever they matter', async () => {
  for (const [label, rules] of [['the standard game', {}], ['the earlier game', EARLIER]]) {
    const page = await newPage(1280, 900);
    await begin(page, { players: 4, rules }, 'seed=2&botdelay=0');
    await page.waitForSelector('.hand .card.is-legal');
    const suits = await page.evaluate(() => {
      const named = /(Teapot|Umbrella|Watch|Pen) \d+/;
      const his = [...document.querySelectorAll('.counter__card img')].map((i) => i.alt).concat([...document.querySelectorAll('#prow [data-row]')].map((e) => e.getAttribute('aria-label')));
      return {
        hand: [...document.querySelectorAll('.hand .card')].every((c) => named.test(c.getAttribute('aria-label') || '')),
        his: his.length > 0 && his.every((x) => named.test(x)),
        chips: [...document.querySelectorAll('.schip--suit:not(.schip--none)')].every((c) => /(Teapots|Umbrellas|Watches|Pens)/.test(c.textContent)),
        trumps: /Trumps/.test(document.querySelector('.pile--trump').textContent) && /(Teapots|Umbrellas|Watches|Pens)/.test(document.querySelector('#trumpnote').textContent),
      };
    });
    check(`${label}: suits are named in words wherever they matter (hand, the panda's cards, suit chips, trumps)`, Object.values(suits).every(Boolean), JSON.stringify(suits));
    await page.close();
  }
});

await scenario('Console and server log', async () => {
  check('no console errors or warnings, no failed requests, no HTTP 4xx across the whole run', qa.problems.length === 0, qa.problems.slice(0, 4).join(' || '));
});

await qa.report('qa-game');
