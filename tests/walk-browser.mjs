// walk-browser.mjs - the walking panda (PANDA_WALKS) on the real page: the choice on the setup page, and whole games played by
// clicking, on a desktop and on a touch phone. At every human turn the page is read on its own (no engine): the panda's place,
// his card in the trick, the bells on the table, the place he is shown walking to and the would-take marks.
// Needs Playwright; prints SKIPPED without it, or exits 1 with --require. Screenshots go to a folder under the system temp folder.
// Run: node tests/walk-browser.mjs [--require] [--part=choice,desk2,desk3,desk4,phone3,phone4]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suite } from './lib.mjs';
import { requireChromium, serveRepo, partFilter } from './kit/browser-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'card-game-walk-shots-'));
const { check, done } = suite('walk-browser');
const part = partFilter();
const chromium = await requireChromium('walk-browser');
const { base, close } = await serveRepo(ROOT);
const browser = await chromium.launch();

async function open(size, touch, query = 'seed=17&botdelay=5') {
  const ctx = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') page.problems.push(m.text()); });
  await page.goto(`${base}?${query}`);
  await page.waitForSelector('#setup-form');
  return page;
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

if (part('choice')) {
  const page = await open({ width: 1280, height: 900 }, false);
  const read = () => page.evaluate(() => ({
    radio: document.querySelector('input[name="which-panda"]:checked').value, select: document.getElementById('rule-PANDA_WALKS').value,
    how: document.getElementById('how-body').textContent, off: ['PANDA_TRUMPS', 'CURIO'].map((n) => document.querySelector(`.rule[data-rule="${n}"]`).hidden),
    summary: document.getElementById('rules-summary').textContent,
  }));
  const a = await read();
  check('choice: the page opens on the standard game', a.radio === 'off' && a.select === 'off' && /worth 2 points/.test(a.how) && a.off.every((x) => !x));
  await page.check('input[name="which-panda"][value="on"]');
  const b = await read();
  check('choice: Walking sets the switch, rewrites How to play and hides the switches that do nothing', b.select === 'on' && /Look where the panda is standing/.test(b.how) && b.off.every(Boolean) && /walking panda/.test(b.summary), JSON.stringify({ ...b, how: b.how.slice(0, 60) }));
  await page.screenshot({ path: path.join(SHOTS, 'setup.png'), fullPage: true });
  await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
  await page.click('[data-action=reset-rules]');
  const c = await read();
  check('choice: Standard rules puts both back', c.radio === 'off' && c.select === 'off' && /worth 2 points/.test(c.how) && c.off.every((x) => !x), JSON.stringify({ ...c, how: '' }));
  await page.selectOption('#rule-PANDA_WALKS', 'on');
  check('choice: the Playtest switch moves the choice too', (await read()).radio === 'on');
  check('choice: no sideways scroll, no errors', (await overflow(page)) <= 0 && page.problems.length === 0, page.problems.join('; '));
  await page.context().close();
}

const val = (c) => Number(c.split('-')[1]);
const suitOf = (c) => c.split('-')[0];

async function playGame(name, n, size, touch) {
  const page = await open(size, touch);
  await page.check(`input[name=players][value="${n}"]`, { force: true });
  for (let i = 1; i < n; i++) await page.selectOption(`select[name=type${i}]`, i === 1 ? 'medium' : 'easy');
  await page.check('input[name="which-panda"][value="on"]');
  await page.click('#start');
  page.setDefaultTimeout(4000);
  const bad = [];
  const t = { turns: 0, leads: 0, next: 0, marks: 0, rounds: 0, wide: 0 };
  const end = Date.now() + 150000;
  while (Date.now() < end) {
    const s = await page.evaluate(() => {
      const q = (x) => document.querySelector(x);
      if (q('.end--game')) return { over: true };
      const go = q('.end [data-action="continue"], .end .btn--primary');
      if (go) return { modal: true };
      const legal = [...document.querySelectorAll('.hand .card.is-legal')].map((e) => ({ card: e.dataset.card, win: !!e.querySelector('.card__hint.is-win') }));
      if (!legal.length) return {};
      const played = [...document.querySelectorAll('.trick > .tplays .tplay[data-seat] .cardimg')].map((e) => e.getAttribute('alt') || e.getAttribute('aria-label'));
      return {
        legal, played, here: [...document.querySelectorAll('.place.is-here')].map((e) => ({ place: Number(e.dataset.place), job: e.dataset.job, card: e.dataset.counter || null })),
        places: document.querySelectorAll('.place').length, his: (q('.trick > .tplays .tplay--panda') || { dataset: {} }).dataset.panda,
        jobline: (q('#trick-job') || {}).textContent || '', first: (q('.trick > .tplays li') || { className: '' }).className,
        trump: q('.pile--trump').dataset.trump, trickNo: Number((q('.status__line').textContent.match(/Trick (\d+) of/) || [])[1]), of: Number((q('.status__line').textContent.match(/Trick \d+ of (\d+)/) || [])[1]),
        bells: document.querySelectorAll('.hand .bell').length, low: [...document.querySelectorAll('.hand .card')].filter((e) => Number(e.dataset.card.split('-')[1]) <= 3).length,
      };
    }).catch(() => ({}));
    if (s.over) break;
    if (s.modal) {
      t.rounds++;
      if ((await overflow(page)) > 0) t.wide++;
      if (t.rounds === 1) await page.screenshot({ path: path.join(SHOTS, `${name}-count.png`) });
      await page.evaluate(() => { const b = document.querySelector('.end [data-action="continue"], .end .btn--primary'); if (b) b.click(); });
      await page.waitForTimeout(30);
      continue;
    }
    if (!s.legal) { await page.waitForTimeout(15); continue; }
    t.turns++;
    const played = s.played.map((x) => { const [k, v] = x.split(' '); return `${k.toLowerCase()}-${v}`; });
    const here = s.here[0];
    if (s.here.length !== 1 || s.places !== 6) bad.push('one panda, six places');
    if (!s.his || !/tplay--panda/.test(s.first)) bad.push('his card is first in the trick');
    if (!played.length) { t.leads++; if (here.card !== s.his) bad.push(`before a lead his card is ${s.his}, his place holds ${here.card}`); }
    if (!{ best: /highest/, lowest: /lowest/, second: /second/ }[here.job].test(s.jobline)) bad.push(`job line "${s.jobline}" at ${here.job}`);
    if (s.bells !== s.low) bad.push(`${s.bells} bells on ${s.low} low cards`);
    // The rule, written again here from the page: who would have his card if this one were played.
    const takes = (card) => {
      const all = [...played, card]; const led = suitOf(all[0]);
      const list = [...all.map((c, i) => ({ c, me: i === all.length - 1 })), { c: s.his, me: false }];
      const power = (c) => (suitOf(c) === s.trump ? 100 + val(c) : suitOf(c) === led ? val(c) : 0);
      if (here.job === 'lowest') return list.filter((x) => suitOf(x.c) === led).sort((x, y) => val(x.c) - val(y.c))[0].me;
      const order = list.filter((x) => power(x.c) > 0).sort((x, y) => power(y.c) - power(x.c));
      return (here.job === 'second' ? (order[1] || order[0]) : order[0]).me;
    };
    for (const l of s.legal) { t.marks++; if (takes(l.card) !== l.win) bad.push(`mark on ${l.card} (${here.job}, his ${s.his}, trump ${s.trump}, played ${played})`); }
    const pick = s.legal[t.turns % s.legal.length].card;
    const btn = page.locator(`.hand .card[data-card="${pick}"]`);
    if (touch) await btn.tap().catch(() => {}); else await btn.hover().catch(() => {});
    if (s.trickNo < s.of) {
      const bells = [...played, pick, s.his].filter((c) => val(c) <= 3).length;
      const m = await page.waitForFunction(() => { const e = document.querySelector('.place.is-next'); return e ? e.dataset.place : null; }, null, { timeout: 1500 }).then((h) => h.jsonValue()).catch(() => null);
      t.next++;
      if (Number(m) !== (here.place + bells) % 6 || m === null) bad.push(`next place ${m}, expected ${(here.place + bells) % 6} (${bells} bells from ${here.place})`);
    }
    if ((await overflow(page)) > 0) t.wide++;
    if (t.turns === 2) await page.screenshot({ path: path.join(SHOTS, `${name}-turn.png`), fullPage: true });
    await (touch ? btn.tap() : btn.click()).catch((e) => bad.push(`could not play ${pick}: ${String(e).split('\n').filter((l) => /intercept|visible|stable|Timeout/.test(l)).slice(0, 3).join(' ')}`));
    await page.waitForTimeout(10);
  }
  const over = await page.locator('.end--game').count();
  await page.screenshot({ path: path.join(SHOTS, `${name}-end.png`) });
  const rounds = { 2: 4, 3: 3, 4: 4 }[n];
  check(`${name}: a whole game plays to the end by hand (${t.turns} turns, ${t.leads} leads, ${t.rounds} counts)`, over === 1 && t.turns === rounds * { 2: 14, 3: 10, 4: 8 }[n] && t.rounds === rounds, JSON.stringify(t));
  check(`${name}: his place, card, job, the marks (${t.marks}) and the next place (${t.next}) are right every time`, bad.length === 0 && t.next > 10, [...new Set(bad)].slice(0, 5).join(' | '));
  check(`${name}: no sideways scroll, no page errors`, t.wide === 0 && page.problems.length === 0, `${t.wide} ${page.problems.slice(0, 3).join('; ')}`);
  await page.context().close();
}
const runs = [];
for (const [name, n, size, touch] of [
  ['desk2', 2, { width: 1440, height: 900 }, false], ['desk3', 3, { width: 1280, height: 900 }, false], ['desk4', 4, { width: 1024, height: 768 }, false],
  ['phone3', 3, { width: 390, height: 844 }, true], ['phone4', 4, { width: 360, height: 740 }, true],
]) if (part(name)) runs.push(playGame(name, n, size, touch));
await Promise.all(runs);
await browser.close();
close();
console.log(`screenshots: ${SHOTS}`);
done();
