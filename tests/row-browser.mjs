// row-browser.mjs - the panda's cards in a row (PANDA_ROW) on the real page: the choice on the setup page, and whole games played
// by clicking, on a desktop and on a touch phone. At every human turn the page is read on its own (no engine): his row and the
// card he plays next, the points on every card, everybody's score so far, the would-win marks, and who the hint says would win
// the trick and what it is worth to them.
// Needs Playwright; prints SKIPPED without it, or exits 1 with --require. Screenshots go to a folder under the system temp folder.
// Run: node tests/row-browser.mjs [--require] [--part=choice,edge,desk2,desk3,desk4,fives3,tablet2,phone3,phone4]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suite } from './lib.mjs';
import { requireChromium, serveRepo, partFilter } from './kit/browser-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'card-game-row-shots-'));
const { check, done } = suite('row-browser');
const part = partFilter();
const chromium = await requireChromium('row-browser');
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
    radio: document.querySelector('input[name="which-panda"]:checked').value, select: document.getElementById('rule-PANDA_ROW').value,
    how: document.getElementById('how-body').textContent,
    summary: document.getElementById('rules-summary').textContent,
  }));
  const a = await read();
  check('choice: the page opens on the cards in a row', a.radio === 'on' && a.select === 'on' && /whole hand is face up/.test(a.how) && a.summary === 'standard', JSON.stringify({ ...a, how: a.how.slice(0, 60) }));
  await page.screenshot({ path: path.join(SHOTS, 'setup.png'), fullPage: true });
  await page.check('input[name="which-panda"][value="off"]');
  const b = await read();
  check('choice: At his counter sets the switch and rewrites How to play', b.select === 'off' && /worth 2 points/.test(b.how) && /This is the earlier version/.test(b.how) && /earlier version/.test(b.summary), JSON.stringify({ ...b, how: b.how.slice(0, 60) }));
  await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
  await page.click('[data-action=reset-rules]');
  const c = await read();
  check('choice: Standard rules puts both back', c.radio === 'on' && c.select === 'on' && /whole hand is face up/.test(c.how), JSON.stringify({ ...c, how: '' }));
  await page.selectOption('#rule-PANDA_ROW', 'off');
  check('choice: the Playtest switch moves the choice too', (await read()).radio === 'off');
  await page.check('input[name="which-panda"][value="on"]');
  await page.selectOption('#rule-CURIO', '3');
  const d = await read();
  check('choice: changing a switch of the earlier version chooses that version, and says so', d.radio === 'off' && d.select === 'off' && /worth 3 points/.test(d.how) && /earlier version.*curios are worth 3/.test(d.summary), d.summary);
  await page.check('input[name="which-panda"][value="on"]');
  const e = await read();
  check('choice: going back to the row puts that switch back', e.select === 'on' && e.summary === 'standard' && (await page.inputValue('#rule-CURIO')) === '2' && /whole hand is face up/.test(e.how), e.summary);
  check('choice: no sideways scroll, no errors', (await overflow(page)) <= 0 && page.problems.length === 0, page.problems.join('; '));
  await page.context().close();
}

const val = (c) => Number(c.split('-')[1]);
const suitOf = (c) => c.split('-')[0];
const points = (c) => ({ 14: 5, 2: -5 }[val(c)] || 1);
const sum = (cards) => cards.reduce((a, c) => a + points(c), 0);
const num = (x) => Number(String(x).replace('−', '-').replace('+', ''));

async function playGame(name, n, size, touch, fives = false) {
  const page = await open(size, touch);
  await page.check(`input[name=players][value="${n}"]`, { force: true });
  for (let i = 1; i < n; i++) await page.selectOption(`select[name=type${i}]`, i === 1 ? 'medium' : 'easy');
  await page.check('input[name="which-panda"][value="on"]');
  if (fives) { await page.evaluate(() => { document.getElementById('rules-panel').open = true; }); await page.selectOption('#rule-FIVES', 'all'); }
  await page.click('#start');
  // Every height a part of the table ever has, read after every change to the page: one each, or the page jumps.
  await page.evaluate(() => {
    const parts = ['.table', '.shop', '.area-centre', '.area-me', '.area-r1', '.area-r2', '.area-r3', '.handbox', '.hand-wrap', '#preview', '#note'];
    const text = ['.status__prompt', '.status__line', '.trick__title', '.trick__say', '#preview', '#note', '.hold__none', '.shop__double', '.tplay__who', '.tplay__tags', '.seat__tags', '.hold__top', '.handbox__title'];
    window.__heights = {}; window.__cut = {};
    const wide = window.innerWidth;
    const look = () => {
      if (window.innerWidth !== wide) return; // a full-page screenshot resizes the window for a moment
      for (const q of parts) { const e = document.querySelector(q); if (e) (window.__heights[q] = window.__heights[q] || {})[Math.round(e.getBoundingClientRect().height)] = 1; }
      for (const q of text) for (const e of document.querySelectorAll(q)) if (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2) window.__cut[`${q}: ${e.textContent.trim().slice(0, 90)}`] = 1;
    };
    new MutationObserver(look).observe(document.getElementById('app'), { childList: true, subtree: true, characterData: true });
    look();
  });
  if (touch) await page.mouse.move(0, 0); // the clicks above left a mouse pointer behind; a phone has none, and a card sliding under it would take over the hint
  page.setDefaultTimeout(4000);
  const bad = [];
  const t = { turns: 0, leads: 0, hints: 0, marks: 0, rounds: 0, none: 0, wide: 0 };
  const end = Date.now() + 150000;
  let row = null; let roundNo = 0;
  while (Date.now() < end) {
    const s = await page.evaluate(() => {
      const q = (x) => document.querySelector(x);
      const all = (x, el = document) => [...el.querySelectorAll(x)];
      const id = (e) => { const [k, v] = (e.getAttribute('alt') || e.getAttribute('aria-label')).split(',')[0].split(' '); return `${k.toLowerCase()}-${v}`; };
      if (q('.end--game')) return { over: true };
      if (q('.end [data-action="continue"], .end .btn--primary')) {
        return { modal: true, count: all('.reck--row .reck__row').map((r) => ({ cards: all('.reck__curios .cardimg', r).map(id), score: r.querySelector('.term--score b').textContent, none: !!r.querySelector('.reck__none') })) };
      }
      const legal = all('.hand .card.is-legal').map((e) => ({ card: e.dataset.card, win: !!e.querySelector('.card__hint.is-win') }));
      if (!legal.length) return {};
      return {
        legal, plays: all('.trick > .tplays .tplay[data-seat]').map((e) => ({ seat: Number(e.dataset.seat), card: id(e.querySelector('.cardimg')) })),
        his: (q('.trick > .tplays .tplay--panda') || { dataset: {} }).dataset.panda || null,
        row: all('#prow [data-row]').map((e) => e.dataset.card), next: all('#prow .is-next').map((e) => e.dataset.card), gone: all('#prow .is-gone').length,
        trump: q('.pile--trump').dataset.trump, round: q('.status__line').textContent.match(/Round (\d+)/)[1],
        kept: Object.fromEntries(all('[data-keptcards]').map((e) => [e.dataset.keptcards, { cards: all('.cardimg', e).map(id), points: e.querySelector('[data-points]').textContent }])),
        none: Object.fromEntries(all('[data-none]').map((e) => [e.dataset.none, e.querySelector('[data-points]').textContent])),
        suits: Object.fromEntries(all('[data-suit-seat][data-suit]').map((e) => [e.dataset.suitSeat, e.dataset.suit])),
        badges: all('.hand .card').map((e) => [e.dataset.card, e.querySelector('.pts').dataset.pts]).concat(all('#prow [data-row]').map((e) => [e.dataset.card, e.querySelector('.pts').dataset.pts])),
      };
    }).catch(() => ({}));
    if (s.over) break;
    if (s.modal) {
      t.rounds++;
      const [p, ...players] = s.count;
      const out = players.filter((x) => x.none).length;
      t.none += out;
      if (num(p.score) !== sum(p.cards)) bad.push(`count: the panda ${p.score} for ${p.cards}`);
      players.forEach((x) => { const want = x.none ? Math.trunc((2 * num(p.score)) / out) + 0 : sum(x.cards); if (num(x.score) !== want) bad.push(`count: ${x.score}, expected ${want}`); });
      if ((await overflow(page)) > 0) t.wide++;
      if (t.rounds === 1) await page.screenshot({ path: path.join(SHOTS, `${name}-count.png`) });
      await page.evaluate(() => { const b = document.querySelector('.end [data-action="continue"], .end .btn--primary'); if (b) b.click(); });
      await page.waitForTimeout(30);
      continue;
    }
    if (!s.legal) { await page.waitForTimeout(15); continue; }
    t.turns++;
    // his row: twelve places, the played ones empty, the first left is next, and he has played them strictly left to right
    if (s.round !== roundNo) { roundNo = s.round; row = null; }
    const whole = s.his ? [s.his, ...s.row] : s.row;
    if (row === null) row = whole; // the first look at this round (a leader is dealt it whole)
    if (row.slice(row.length - whole.length).join() !== whole.join()) bad.push(`row ${whole} after ${row}`);
    if (s.row.length + s.gone !== 12 || (s.row.length && (s.next.length !== 1 || s.next[0] !== s.row[0]))) bad.push(`row: ${s.row.length} left, ${s.gone} gone, next ${s.next}`);
    if (!!s.his !== s.plays.length > 0) bad.push('he plays second');
    for (const [c, p] of s.badges) if (Number(p) !== points(c)) bad.push(`${c} shows ${p}`);
    // everybody's score so far
    const none = Object.keys(s.none).length;
    const panda = sum(s.kept['-1'].cards);
    if (Object.keys(s.kept).length + none !== n + 1) bad.push('a score is missing');
    for (const [seat, k] of Object.entries(s.kept)) if (num(k.points) !== sum(k.cards) || k.cards.some((c) => suitOf(c) !== s.suits[seat] && !(fives && points(c) !== 1))) bad.push(`seat ${seat} shows ${k.points} for ${k.cards} (${s.suits[seat]})`);
    for (const x of Object.values(s.none)) if (num(x) !== Math.trunc((2 * panda) / none) + 0) bad.push(`no tricks shows ${x}, the panda has ${panda}, ${none} share`);
    if (!s.plays.length) t.leads++;
    // The rule, written again here from the page: who would be winning if this card were played, and what it is worth to them.
    const outcome = (card) => {
      const list = [...s.plays, { seat: 0, card }];
      list.push({ seat: -1, card: s.his || s.row[0] });
      const led = suitOf(list[0].card);
      const power = (c) => (suitOf(c) === s.trump ? 100 + val(c) : suitOf(c) === led ? val(c) : 0);
      const top = list.reduce((a, x) => (power(x.card) > power(a.card) ? x : a));
      const suit = s.suits[top.seat] || suitOf(top.card);
      return { seat: top.seat, worth: sum(list.map((x) => x.card).filter((c) => suitOf(c) === suit || (fives && points(c) !== 1))) };
    };
    for (const l of s.legal) { t.marks++; if ((outcome(l.card).seat === 0) !== l.win) bad.push(`mark on ${l.card} (his ${s.his || s.row[0]}, trump ${s.trump})`); }
    const pick = s.legal[t.turns % s.legal.length].card;
    const btn = page.locator(`.hand .card[data-card="${pick}"]`);
    if (touch) await btn.tap().catch(() => {}); else await btn.hover().catch(() => {});
    const name1 = pick.replace('-', ' ').replace(/^./, (x) => x.toUpperCase());
    const said = await page.waitForFunction((x) => { const e = document.querySelector('#preview'); return e && e.textContent.startsWith(x) ? e.textContent : null; }, name1, { timeout: 1500 }).then((h) => h.jsonValue()).catch(() => null);
    const want = outcome(pick);
    const m = said && said.match(/It is worth ([+−]?\d+) to (you|the panda|[A-Z]\w+)/);
    t.hints++;
    if (!m || num(m[1]) !== want.worth || (want.seat === -1) !== (m[2] === 'the panda') || (want.seat === 0) !== /(would win|wins) the trick/.test(said)) bad.push(`hint "${said}" for ${pick}, expected ${want.worth} to seat ${want.seat}; the page says ${JSON.stringify(await page.evaluate((c) => ({ preview: document.querySelector('#preview')?.textContent, picked: [...document.querySelectorAll('.is-selected')].map((e) => e.dataset.card), here: !!document.querySelector(`.hand .card[data-card="${c}"]`) }), pick))}`);
    if ((await overflow(page)) > 0) {
      t.wide++;
      t.widest = await page.evaluate(() => [...document.querySelectorAll('#app *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > document.documentElement.clientWidth + 0.5; }).slice(0, 4).map((e) => `${e.className} to ${Math.round(e.getBoundingClientRect().right)}`).join(', '));
    }
    if (t.turns === 1 || t.turns === 7) await page.screenshot({ path: path.join(SHOTS, `${name}-turn${t.turns}.png`), fullPage: true });
    await (touch ? btn.tap() : btn.click()).catch((e) => bad.push(`could not play ${pick}: ${String(e).split('\n').filter((l) => /intercept|visible|stable|Timeout/.test(l)).slice(0, 3).join(' ')}`));
    await page.waitForTimeout(10);
  }
  const seen = await page.evaluate(() => ({ heights: window.__heights, cut: Object.keys(window.__cut) }));
  const moved = Object.entries(seen.heights).filter(([, h]) => Object.keys(h).length > 1).map(([q, h]) => `${q} ${Object.keys(h).join('/')}`);
  const over = await page.locator('.end--game').count();
  await page.screenshot({ path: path.join(SHOTS, `${name}-end.png`) });
  const rounds = { 2: 4, 3: 3, 4: 4 }[n];
  check(`${name}: a whole game plays to the end by hand (${t.turns} turns, ${t.leads} leads, ${t.rounds} counts)`, over === 1 && t.turns === rounds * 12 && t.rounds === rounds, JSON.stringify(t));
  check(`${name}: his row, the points, every score so far, the marks (${t.marks}), the hints (${t.hints}) and the counts are right every time`, bad.length === 0 && t.hints > 30, [...new Set(bad)].slice(0, 5).join(' | '));
  check(`${name}: nothing on the table changes height all game, and no words are cut off`, Object.keys(seen.heights).length >= 9 && moved.length === 0 && seen.cut.length === 0, `${moved.join(', ')} ${seen.cut.slice(0, 4).join(' | ')}`);
  check(`${name}: no sideways scroll, no page errors`, t.wide === 0 && page.problems.length === 0, `${t.wide} ${t.widest || ''} ${page.problems.slice(0, 3).join('; ')}`);
  await page.context().close();
}
if (part('edge')) {
  // A pointer resting on the bottom edge of a card: the lifted card must stay lifted, not drop and rise on every frame.
  const page = await open({ width: 1280, height: 900 }, false);
  await page.check('input[name="which-panda"][value="on"]');
  await page.click('#start');
  const card = page.locator('.hand .card.is-legal').first();
  await card.waitFor({ timeout: 60000 });
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 3);
  await page.waitForTimeout(200);
  const tops = await card.evaluate(async (e) => { const out = []; for (let k = 0; k < 20; k++) { await new Promise(requestAnimationFrame); out.push(Math.round(e.getBoundingClientRect().top)); } return [...new Set(out)]; });
  check('edge: a card stays lifted while the pointer rests on its bottom edge', tops.length === 1 && tops[0] < box.y - 4, `tops ${tops}, at rest ${box.y}`);
  await page.context().close();
}
const runs = [];
for (const [name, n, size, touch, fives] of [
  ['desk2', 2, { width: 1440, height: 900 }, false], ['desk3', 3, { width: 1280, height: 900 }, false], ['desk4', 4, { width: 1024, height: 768 }, false],
  ['fives3', 3, { width: 1280, height: 900 }, false, true], ['tablet2', 2, { width: 820, height: 1100 }, true],
  ['phone3', 3, { width: 390, height: 844 }, true], ['phone4', 4, { width: 360, height: 740 }, true],
]) if (part(name)) runs.push(playGame(name, n, size, touch, fives));
await Promise.all(runs);
await browser.close();
close();
console.log(`screenshots: ${SHOTS}`);
done();
