// qa-lib.mjs - shared by the release QA scripts (qa-run.mjs, independent-check.mjs, designed-positions.mjs).
//
//   makeSite()            copies the files that would be published into <system temp>/<tag>/site/<slug>-game/ and serves
//                         them on a CASE-SENSITIVE static server (a request must match a real file name exactly, as GitHub
//                         Pages does; the origin root is a 404). Returns { ORIGIN, BASE, SUB, served, requestLog, close }.
//   OBSERVER              an init script: a MutationObserver that records a compact snapshot of the screen after every
//                         change (the staged trick, the counter, every seat, the hand, the overlays) in window.__snaps.
//   Oracle                the rules of the game written out again from the rule book, independently of the engine. It
//                         reads the snapshots of a whole game and reports every disagreement between what the page
//                         showed and what the rules say.
//   playBrowserGame()     plays one whole game in a page (humans click random legal cards) and returns the verdict.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIME } from '../kit/browser-lib.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SUB = 'pandas-parlour-game';
const SKIP_DIRS = new Set(['.git', 'node_modules', 'bug-reports', 'test-results']);

// ---------- the sub-path site ----------
export async function makeSite(tag = 'qa') {
  const TMP = path.join(os.tmpdir(), `${SUB}-${tag}`);
  const SITE = path.join(TMP, 'site');
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(path.join(TMP, 'shots'), { recursive: true });
  const served = new Set(); // exact-case relative paths under SITE
  (function copy(dir) {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && rel !== 'tests/tmp') copy(rel); continue; }
      const dst = path.join(SITE, SUB, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.join(ROOT, rel), dst);
      served.add(`${SUB}/${rel}`);
    }
  })('');
  const requestLog = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (rel.endsWith('/')) rel += 'index.html';
    if (!served.has(rel) && served.has(`${rel}/index.html`)) rel += '/index.html';
    const ok = served.has(rel);
    requestLog.push({ url: url.pathname, status: ok ? 200 : 404 });
    if (!ok) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(rel)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(path.join(SITE, rel)).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const PORT = server.address().port;
  const ORIGIN = `http://127.0.0.1:${PORT}`;
  return { TMP, SITE, SHOTS: path.join(TMP, 'shots'), served, requestLog, server, PORT, ORIGIN, BASE: `${ORIGIN}/${SUB}/`, SUB, close: () => server.close() };
}

// ---------- in-page snapshotter ----------
export const OBSERVER = () => {
  window.__snaps = [];
  const q = (s, r = document) => r.querySelector(s);
  const qa = (s, r = document) => [...r.querySelectorAll(s)];
  const txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : null);
  const cardOf = (e) => { if (!e) return null; const i = e.matches && e.matches('img[data-asset]') ? e : e.querySelector('img[data-asset]'); return i ? i.dataset.asset.replace(/^card-/, '') : null; };
  const num = (e) => (e ? Number(e.textContent.trim()) : null);
  const snap = () => {
    const centre = q('.area-centre');
    const o = {
      screen: document.body.dataset.screen, covered: document.body.dataset.covered, busy: document.body.dataset.busy,
      leak: !!q('.cover') && !!q('.hand, .table, .log__list, .seat, .trick, .counter'),
      cover: !!q('.cover'),
      stage: centre ? centre.dataset.stage : null,
      status: txt(q('.status__line')), prompt: txt(q('#prompt')),
      counter: qa('.counter__card').map((e) => e.dataset.counter),
      counterTurned: qa('.counter__card').sort((a, b) => Number(a.dataset.turned) - Number(b.dataset.turned)).map((e) => e.dataset.counter),
      counterFor: qa('.counter__card').map((e) => ({ card: e.dataset.counter, label: (e.querySelector('.counter__for[aria-label]') || { getAttribute: () => null }).getAttribute('aria-label') })),
      ring: qa('.counter__card.is-reply').map((e) => e.dataset.counter),
      reply: txt(q('#reply')), sitnote: txt(q('#sitnote')),
      stock: q('#stockcount') ? Number(q('#stockcount').dataset.stock) : null,
      back: q('#backcount') ? Number(q('#backcount').dataset.backroom) : null,
      trump: q('.pile--trump') ? q('.pile--trump').dataset.trump : null,
      trumpFrom: (q('#trumpfrom') || { dataset: {} }).dataset.trumpFrom || null,
      trumpAsset: (q('.pile--trump img[data-asset]') || { dataset: {} }).dataset.asset || null,
      trumpNote: txt(q('#trumpnote')),
      title: txt(q('.trick__title')), msg: txt(q('#trick-msg')), why: txt(q('#trick-why')),
      steps: qa('#steps .step').map((e) => e.textContent.trim()),
      plays: qa('.trick > .tplays .tplay[data-seat]').filter((e) => e.querySelector('.tplay__card')).map((e) => ({ seat: Number(e.dataset.seat), card: cardOf(e), win: e.classList.contains('is-winner'), marks: qa('.mark', e).map((m) => m.textContent.trim()) })),
      panda: (() => { const e = q('.trick > .tplays .tplay--panda'); if (!e) return null; return { card: e.dataset.panda || null, empty: !e.dataset.panda, win: e.classList.contains('is-winner'), marks: qa('.mark', e).map((m) => m.textContent.trim()) }; })(),
      recap: q('#recap') ? { title: txt(q('.recap__title')), plays: qa('#recap .tplay[data-seat]').filter((e) => e.querySelector('.tplay__card')).map((e) => ({ seat: Number(e.dataset.seat), card: cardOf(e), win: e.classList.contains('is-winner') })), panda: (() => { const e = q('#recap .tplay--panda'); return e ? { card: e.dataset.panda || null, win: e.classList.contains('is-winner') } : null; })() } : null,
      seats: qa('article.seat').map((s) => ({
        seat: Number(s.dataset.seat), name: txt(q('.seat__name', s)), cards: num(q('.seat__cardsnum', s)),
        suit: (q('.schip--suit[data-suit]', s) || { dataset: {} }).dataset.suit || null, first: cardOf(q('.mini--first', s)),
        kept: num(q('.schip--kept b', s)), curios: qa('.mini--curio', s).map((m) => cardOf(m)),
        total: num(q('.total b', s)), turn: !!q('.tag--turn', s), dealer: !!q('.tag--dealer', s), leader: !!q('.tag--lead', s), winning: s.classList.contains('is-winning'),
      })),
      hand: qa('.hand .card').map((c) => ({ id: c.dataset.card, state: c.classList.contains('is-legal') ? 'legal' : c.classList.contains('is-blocked') ? 'blocked' : 'wait', hint: c.querySelector('.card__hint') ? (c.querySelector('.card__hint').classList.contains('is-win') ? 'win' : 'lose') : null, aria: c.getAttribute('aria-label') })),
      reck: q('[data-overlay=round]') ? {
        title: txt(q('#round-title')), left: txt(q('#leftover')), btn: txt(q('#continue')),
        note: txt(q('[data-overlay=round] .end__note:not(.reck__left)')),
        rows: qa('.reck__row').map((r) => ({
          name: txt(q('.reck__who b', r)), suit: txt(q('.reck__suit .suitlabel b', r)) || txt(q('.reck__suit .muted', r)), kept: num(q('.reck__kept b', r)), curios: num(q('.reck__curio > span > b', r)),
          terms: qa('.reck__sum .term b', r).map((b) => Number(b.textContent)), total: num(q('.reck__total b', r)), sr: txt(q('.reck__sum .sr-only', r)),
        })),
      } : null,
      end: q('.end--game') ? {
        head: txt(q('#end-title')), tb: txt(q('#tiebreak')), rules: txt(q('.end__rules')),
        rows: qa('.rank').map((r) => ({ pos: txt(q('.rank__pos', r)), name: txt(q('.rank__who b', r)), crown: txt(q('.crown', r)), total: num(q('.rank__total b', r)), curios: txt(q('.rank__total small', r)) })),
        padTotal: qa('.pad--end tfoot tr:first-child td').map((t) => Number(t.textContent)), padCurios: qa('.pad--end .pad__curios td').map((t) => Number(t.textContent)),
        padRows: qa('.pad--end tbody tr').map((r) => qa('td', r).map((t) => Number(t.textContent))),
      } : null,
      pad: qa('.side table.pad tbody tr').map((r) => qa('th,td', r).map((c) => c.textContent.replace(/\s+/g, ' ').trim())),
      padTotals: qa('.side table.pad tfoot tr:first-child td').map((t) => Number(t.textContent)),
      padCurios: qa('.side table.pad .pad__curios td').map((t) => Number(t.textContent)),
      rulesFlag: txt(q('#rules-flag')),
      bodyBad: /undefined|NaN|\[object|null\b/.test(document.body.innerText),
    };
    const last = window.__snaps[window.__snaps.length - 1];
    const j = JSON.stringify(o);
    if (!last || last.j !== j) window.__snaps.push({ j, o, t: Math.round(performance.now()) });
  };
  window.__snap = snap;
  const start = () => { new MutationObserver(snap).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true }); snap(); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
};

// ---------- the rules, written out again (not imported from the engine) ----------
const HAND = { 2: 14, 3: 12, 4: 10 };
const ROUNDS = { 2: 4, 3: 3, 4: 4 };
const SUIT_WORD = { teapot: 'Teapots', umbrella: 'Umbrellas', watch: 'Watches', pen: 'Pens' };
const SUIT_ONE = { teapot: 'Teapot', umbrella: 'Umbrella', watch: 'Watch', pen: 'Pen' };
export const suitOf = (c) => c.split('-')[0];
export const rankOf = (c) => Number(c.split('-')[1]);
export const cardLabel = (c) => `${SUIT_ONE[suitOf(c)]} ${rankOf(c)}`;
const ALL = ['teapot', 'umbrella', 'watch', 'pen'].flatMap((s) => Array.from({ length: 12 }, (_, i) => `${s}-${i + 1}`));

/** Trumps at the deal: the suit of the highest card on the counter; of equals, the first turned. `turned` is the counter in the order turned. */
export function trumpsAtDeal(turned) {
  const top = Math.max(...turned.map(rankOf));
  const tied = turned.filter((c) => rankOf(c) === top);
  return { card: tied[0], suit: suitOf(tied[0]), tie: tied.length > 1 };
}
/** The panda's card for a lead of `led`: highest of the led suit; else (he may trump) highest trump; else null. */
export function pandaPlays(counter, led, trump, pandaMayTrump) {
  const best = (suit) => counter.filter((c) => suitOf(c) === suit).sort((a, b) => (PLANT === 'panda-lowest' ? rankOf(a) - rankOf(b) : rankOf(b) - rankOf(a)))[0] || null;
  return best(led) || (trump && pandaMayTrump ? best(trump) : null);
}
/** The strength of a card in a trick: trump 32 + rank, led suit 16 + rank, anything else cannot win. */
// QA_PLANT is for proving the checker can fail: it breaks one rule in the oracle only, and the run must then go red.
const PLANT = process.env.QA_PLANT || '';
export const strength = (card, led, trump) => (suitOf(card) === trump ? (PLANT === 'trump-weak' ? 8 : 32) + rankOf(card) : suitOf(card) === led ? 16 + rankOf(card) : -1);

export class Oracle {
  /** opts: { n, pandaTrumps (bool), curio (2|3), names (by seat) } */
  constructor(opts) {
    Object.assign(this, { pandaTrumps: true, curio: 2, names: [], violations: [], tags: new Map(), counts: { tricks: 0, snaps: 0, settled: 0, rounds: 0, handChecks: 0, markChecks: 0, gameEnds: 0 } }, opts);
    this.hand = HAND[this.n];
    this.rounds = ROUNDS[this.n];
    this.roundNo = -1;
    this.totals = Array(this.n).fill(0);
    this.curioTotals = Array(this.n).fill(0);
    this.roundScores = [];
    this.firstDealer = null;
    this.doneTricks = new Set();
    this.doneRounds = new Set();
    this.over = false;
  }
  bad(what, extra = '') {
    if (this.violations.length < 40) this.violations.push(`${this.id ? `[${this.id}] ` : ''}round ${this.roundNo + 1} trick ${this.trickNo + 1}: ${what}${extra ? ` (${extra})` : ''}`);
    this.badCount = (this.badCount || 0) + 1;
  }
  tag(name) { this.tags.set(name, (this.tags.get(name) || 0) + 1); if (!this.firstAt) this.firstAt = {}; if (!this.firstAt[name]) this.firstAt[name] = { round: this.roundNo, trick: this.trickNo + 1 }; }

  // ----- a new round dealt -----
  startRound(s, round) {
    const n = this.n;
    this.roundNo = round;
    this.trickNo = 0;
    this.counter = [...s.counter];
    this.stock = s.stock;
    // trumps are fixed now, by the highest card on the counter (the first turned of equals), and never change in the round
    const named = trumpsAtDeal(s.counterTurned && s.counterTurned.length ? s.counterTurned : s.counter);
    this.trump = named.suit; this.trumpCard = named.card; this.back = 0;
    if (named.tie) this.tag('trumps-tie-at-the-deal');
    this.suit = Array(n).fill(null); this.first = Array(n).fill(null); this.kept = Array(n).fill(0); this.curios = Array.from({ length: n }, () => []);
    this.seen = new Set(this.counter);
    this.playedAll = new Set();
    this.lastConseq = null;
    this.voids = Array.from({ length: n }, () => new Set());
    const dealerSeat = s.seats.findIndex((x) => x.dealer);
    if (this.firstDealer === null) this.firstDealer = dealerSeat;
    const wantDealer = (this.firstDealer + round) % n;
    if (dealerSeat !== wantDealer) this.bad('the dealer did not pass left', `dealer seat ${dealerSeat}, expected ${wantDealer}`);
    this.leader = (wantDealer + 1) % n;
    const turn = s.seats.findIndex((x) => x.turn);
    if (turn !== this.leader) this.bad('the player on the dealer\'s left does not lead the first trick', `to act ${turn}, expected ${this.leader}`);
    if (this.counter.length !== 4 || new Set(this.counter).size !== 4) this.bad('the counter is not four different cards', this.counter.join(','));
    if (this.stock !== 48 - 4 - n * this.hand) this.bad('wrong stock size at the deal', `${this.stock}, expected ${48 - 4 - n * this.hand}`);
    for (const x of s.seats) if (x.cards !== this.hand) this.bad('wrong hand size at the deal', `seat ${x.seat} has ${x.cards}, expected ${this.hand}`);
    if (s.back !== 0) this.bad('the table is not clean at the deal', `back ${s.back}`);
    // the frame of the deal itself may not show trumps yet; any other first sight of the round must show the right ones
    if (s.trump !== 'none' && s.trump !== this.trump) this.bad('the wrong trumps at the deal', `${s.trump} v ${this.trump} (counter in the order turned: ${(s.counterTurned || []).map(cardLabel).join('/')})`);
    if (s.trump === 'none' && s.stage !== 'deal') this.bad('no trumps on the table at the deal');
    if (s.seats.some((x) => x.suit || x.first || x.kept || x.curios.length)) this.bad('a seat holds something at the deal');
    this.dealt = true;
  }

  // ----- one decided trick (all cards down, the winner marked) -----
  decideTrick(s, round, trickNo1) {
    const n = this.n;
    const t = trickNo1; // 1-based
    this.trickNo = t - 1;
    const plays = s.plays.map((p) => ({ seat: p.seat, card: p.card }));
    const pandaCard = s.panda && s.panda.card && s.panda.card !== 'out' ? s.panda.card : null;
    if (plays.length !== n) { this.bad('the decided trick does not hold one card from every seat', `${plays.length} cards`); return; }
    if (plays[0].seat !== this.leader) this.bad('the wrong seat led', `seat ${plays[0].seat}, expected ${this.leader}`);
    plays.forEach((p, i) => { if (p.seat !== (plays[0].seat + i) % n) this.bad('the cards are not in clockwise order', `position ${i} is seat ${p.seat}`); });
    const led = suitOf(plays[0].card);
    for (const c of [...plays.map((p) => p.card), ...(pandaCard ? [pandaCard] : [])]) {
      if (!c) { this.bad('a card could not be read from the trick'); return; }
      if (this.playedAll && this.playedAll.has(c)) this.bad('a card was played twice in a round', c);
      (this.playedAll = this.playedAll || new Set()).add(c);
    }
    // the panda's rule, from the counter as the oracle knew it before the trick
    const want = pandaPlays(this.counter, led, this.trump, this.pandaTrumps);
    if ((want || null) !== pandaCard) this.bad('the panda played the wrong card', `led ${cardLabel(plays[0].card)}, counter ${this.counter.map(cardLabel).join('/')}, trumps ${this.trump}, expected ${want ? cardLabel(want) : 'sits out'}, page shows ${pandaCard ? cardLabel(pandaCard) : (s.panda && s.panda.card === 'out' ? 'sits out' : 'nothing')}`);
    if (!s.panda || (s.panda.empty)) this.bad('no place for the panda in a decided trick');
    // follow suit: a seat that showed a void in this suit before must not play it now
    plays.slice(1).forEach((p) => { if (suitOf(p.card) === led && this.voids[p.seat].has(led)) this.bad('a seat that had shown a void followed suit', `${this.names[p.seat]} ${cardLabel(p.card)}`); });
    plays.slice(1).forEach((p) => { if (suitOf(p.card) !== led) this.voids[p.seat].add(led); });
    // who wins (R: highest trump, else highest of the led suit; the panda's card counts)
    const trumpStart = this.trump;
    const cands = [...plays.map((p) => ({ seat: p.seat, card: p.card })), ...(pandaCard ? [{ seat: -1, card: pandaCard }] : [])];
    const keyed = cands.map((c) => ({ ...c, k: strength(c.card, led, trumpStart) }));
    const winner = keyed.reduce((a, b) => (b.k > a.k ? b : a));
    const bestPlayer = keyed.filter((c) => c.seat >= 0).reduce((a, b) => (b.k > a.k ? b : a));
    if (new Set(keyed.filter((c) => c.k >= 0).map((c) => c.k)).size !== keyed.filter((c) => c.k >= 0).length) this.bad('two cards have the same strength (a tie)');
    const shown = s.plays.find((p) => p.win);
    const shownWinner = s.panda && s.panda.win ? -1 : (shown ? shown.seat : null);
    if (shownWinner !== winner.seat) this.bad('the page marks the wrong winner', `expected ${winner.seat === -1 ? 'the panda' : this.names[winner.seat]} with ${cardLabel(winner.card)}, shown ${shownWinner === -1 ? 'the panda' : this.names[shownWinner]}`);
    const wantMsg = `${winner.seat === -1 ? 'The panda' : this.names[winner.seat]} ${winner.seat === -1 || this.names[winner.seat] !== 'You' ? 'wins' : 'win'} with ${cardLabel(winner.card)}${winner.seat !== -1 && suitOf(winner.card) === trumpStart && suitOf(winner.card) !== led ? ' (trump)' : (winner.seat === -1 && suitOf(winner.card) === trumpStart && suitOf(winner.card) !== led ? ' (trump)' : '')}`;
    if (s.msg !== wantMsg) this.bad('the banner under the trick is wrong', `"${s.msg}" v "${wantMsg}"`);
    if (this.hand - t !== s.seats[0].cards || s.seats.some((x) => x.cards !== this.hand - t)) this.bad('a seat does not hold the right number of cards after the trick', s.seats.map((x) => x.cards).join(','));
    // tags for the designed positions
    const isLast = t === this.hand;
    if (winner.seat === -1 && t === 1 && suitOf(winner.card) !== led) this.tag('panda-trumps-first-trick');
    if (winner.seat === -1 && pandaCard === this.trumpCard) this.tag('panda-wins-with-the-card-that-named-trumps');
    if (winner.seat >= 0 && pandaCard && suitOf(pandaCard) === trumpStart && suitOf(pandaCard) !== led) this.tag('player-over-trumps-panda-trump');
    if (winner.seat >= 0 && trumpStart && suitOf(winner.card) === trumpStart && suitOf(winner.card) !== led) this.tag('player-trumps-in');
    if (!pandaCard && this.counter.length === 0) this.tag('counter-empty-panda-sits-out');
    if (!pandaCard && this.counter.length > 0) this.tag('panda-sits-out-with-counter');
    if (winner.seat === -1) this.tag('panda-win-all-to-back-room');
    // consequences
    const consequences = { winner: winner.seat, led, trumpStart, pandaCard, isLast, plays };
    let backAdd = 0; let keptNow = 0;
    this.nextLeader = null;
    if (winner.seat === -1) {
      backAdd = plays.length + 1; // the whole trick, his own card too; his win sets nothing
      this.nextLeader = bestPlayer.seat;
    } else {
      const w = winner.seat;
      if (this.suit[w] === null) { this.suit[w] = suitOf(winner.card); this.first[w] = winner.card; this.tag('first-win'); if (suitOf(winner.card) !== led) this.tag('first-win-by-trumping'); }
      keptNow = plays.filter((p) => suitOf(p.card) === this.suit[w]).length;
      this.kept[w] += keptNow;
      backAdd = plays.length - keptNow;
      if (keptNow === 0) this.tag('winner-keeps-nothing');
      if (pandaCard) { this.curios[w].push(pandaCard); if (suitOf(pandaCard) === this.suit[w]) this.tag('curio-of-own-suit'); this.tag('curio-taken'); }
      this.nextLeader = w;
    }
    this.back += backAdd;
    // the panda's card leaves the counter; the restock is learned from the next settled snapshot
    this.counter = this.counter.filter((c) => c !== pandaCard);
    consequences.restock = !!pandaCard && !isLast && this.stock > 0;
    if (consequences.restock) this.stock -= 1;
    if (pandaCard && !isLast && this.stock === 0 && consequences.restock) this.tag('stock-ran-out');
    this.pending = consequences;
    this.leader = this.nextLeader;
    this.trickNo = t;
    this.counts.tricks++;
  }

  /** Settles the trick before this one from the last frame that showed its consequences (the table may never rest between two bot tricks). */
  flush() {
    if (this.pending && this.lastConseq) this.settle(this.lastConseq, true);
    this.lastConseq = null;
  }

  // ----- compare the settled table with the oracle's belief -----
  settle(s, frame = false) {
    const n = this.n;
    this.counts.settled++;
    if (this.pending) {
      const p = this.pending;
      // the counter: what is left plus one new, never-seen card when a restock was due
      const base = this.counter;
      const extra = s.counter.filter((c) => !base.includes(c));
      const missing = base.filter((c) => !s.counter.includes(c));
      if (missing.length) this.bad('a card left the counter that should still be there', missing.join(','));
      if (p.restock) {
        if (extra.length !== 1) this.bad('the restock did not add exactly one card to the counter', `${extra.length}`);
        else {
          if (this.seen.has(extra[0]) || (this.playedAll && this.playedAll.has(extra[0]))) this.bad('the restocked card had already been seen', extra[0]);
          this.seen.add(extra[0]); this.counter.push(extra[0]);
        }
      } else if (extra.length) this.bad('a card joined the counter although no restock was due', extra.join(','));
      this.pending = null;
      this.doneTricksCount = (this.doneTricksCount || 0) + 1;
    }
    if (!this.dealt) return;
    const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    if (!sameSet(s.counter, this.counter)) this.bad('the counter on the page is not the oracle\'s counter', `page ${s.counter.map(cardLabel).join('/')} v ${this.counter.map(cardLabel).join('/')}`);
    if (s.stock !== this.stock) this.bad('the stock count is wrong', `${s.stock} v ${this.stock}`);
    if (s.back !== this.back) this.bad('the back-room count is wrong', `${s.back} v ${this.back}`);
    if ((s.trump === 'none' ? null : s.trump) !== this.trump) this.bad('the trump suit is wrong', `${s.trump} v ${this.trump}`);
    if ((s.trumpFrom || null) !== this.trumpCard) this.bad('the Trump card names the wrong deciding card', `${s.trumpFrom} v ${this.trumpCard}`);
    if (s.trumpAsset !== `card-trump-${this.trump}`) this.bad('the wrong Trump card is on the table', `${s.trumpAsset} v card-trump-${this.trump}`);
    for (const x of s.seats) {
      const q = x.seat;
      if ((x.suit || null) !== this.suit[q]) this.bad('a seat\'s suit is wrong', `${this.names[q]}: ${x.suit} v ${this.suit[q]}`);
      if ((x.first || null) !== this.first[q]) this.bad('a seat\'s first winning card is wrong', `${this.names[q]}: ${x.first} v ${this.first[q]}`);
      if (x.kept !== this.kept[q]) this.bad('a seat\'s kept count is wrong', `${this.names[q]}: ${x.kept} v ${this.kept[q]}`);
      if (!sameSet(x.curios, this.curios[q])) this.bad('a seat\'s curios are wrong', `${this.names[q]}: ${x.curios.join(',')} v ${this.curios[q].join(',')}`);
      if (x.cards !== this.hand - this.trickNo) this.bad('a seat\'s hand size is wrong', `${this.names[q]}: ${x.cards} v ${this.hand - this.trickNo}`);
      if (x.total !== this.totals[q]) this.bad('a seat\'s total is wrong', `${this.names[q]}: ${x.total} v ${this.totals[q]}`);
    }
    // the 48 cards are all somewhere (no trick is in progress at a settled table)
    const keptAll = this.kept.reduce((a, b) => a + b, 0) + this.curios.reduce((a, c) => a + c.length, 0);
    const total = s.counter.length + s.stock + s.back + s.seats.reduce((a, x) => a + x.kept + x.curios.length + x.cards, 0);
    if (total !== 48) this.bad('the 48 cards do not add up on the page', `${total}: counter ${s.counter.length} stock ${s.stock} back ${s.back} kept+curios ${keptAll} hands ${s.seats.reduce((a, x) => a + x.cards, 0)}`);
    // who is to act
    if (this.trickNo < this.hand) {
      const turn = s.seats.findIndex((x) => x.turn);
      const playedInTrick = s.plays.length;
      if ((frame || playedInTrick === 0) && turn !== this.leader) this.bad('the wrong seat is to lead', `to act ${turn} v ${this.leader}`);
    }
    if (!s.trumpNote || !new RegExp(SUIT_WORD[this.trump]).test(s.trumpNote)) this.bad('the Trump card does not name the trump suit', s.trumpNote);
    const wantStatus = `Trumps: ${SUIT_WORD[this.trump]}`;
    if (s.status && !s.status.includes(wantStatus.replace(/\s+/g, ' '))) this.bad('the status line names the wrong trumps', `"${s.status}" v ${wantStatus}`);
  }

  // ----- the round count (a modal) -----
  roundEnd(s) {
    const n = this.n;
    this.counts.rounds++;
    const r = s.reck;
    if (!r) return;
    const scores = this.kept.map((k, q) => k + this.curio * this.curios[q].length);
    const suits = this.suit.filter(Boolean);
    if (new Set(suits).size !== suits.length) this.tag('two-seats-share-a-suit');
    if (this.suit.some((x) => x === null)) this.tag('a-seat-has-no-suit');
    if (this.stock === 0) this.tag('stock-empty-at-round-end');
    r.rows.forEach((row, q) => {
      const wantTotal = this.totals[q] + scores[q];
      if (row.name !== this.names[q]) this.bad('count row names the wrong seat', `${row.name} v ${this.names[q]}`);
      if (row.kept !== this.kept[q]) this.bad('the count shows the wrong kept cards', `${row.name}: ${row.kept} v ${this.kept[q]}`);
      if (row.curios !== this.curios[q].length) this.bad('the count shows the wrong number of curios', `${row.name}: ${row.curios} v ${this.curios[q].length}`);
      if (row.terms[2] !== scores[q] || row.terms[0] !== this.kept[q] || row.terms[1] !== this.curio * this.curios[q].length) this.bad('the count arithmetic is wrong', `${row.name}: ${row.terms.join(',')} v ${this.kept[q]},${this.curio * this.curios[q].length},${scores[q]}`);
      if (row.total !== wantTotal) this.bad('the count shows the wrong running total', `${row.name}: ${row.total} v ${wantTotal}`);
      const wantSuit = this.suit[q] ? SUIT_WORD[this.suit[q]] : null;
      if (wantSuit ? row.suit !== wantSuit : !/no suit/.test(row.suit || '')) this.bad('the count names the wrong suit', `${row.name}: ${row.suit} v ${wantSuit}`);
    });
    if (r.note && !r.note.includes(`Trumps were ${SUIT_WORD[this.trump]}, from the ${cardLabel(this.trumpCard)} on the counter at the deal`)) this.bad('the count says the wrong thing about trumps', r.note);
    if (r.left) {
      const want = `${this.stock === 1 ? '1 card' : `${this.stock} cards`} left in the stock and ${this.back === 1 ? '1 card' : `${this.back} cards`} in the back room`;
      if (!r.left.includes(want)) this.bad('the count gives the wrong stock and back-room figures', `"${r.left}" v "${want}"`);
      if (this.counter.length === 0 ? !/The counter is empty/.test(r.left) : !this.counter.every((c) => r.left.includes(cardLabel(c)))) this.bad('the count lists the wrong cards left on the counter', r.left);
    }
    // the pad's count of this round's scores happens at the next settled table; roll the totals now
    scores.forEach((x, q) => { this.totals[q] += x; this.curioTotals[q] += this.curios[q].length; });
    this.roundScores.push(scores);
    this.counter0Left = [...this.counter];
  }

  // ----- the end of the game -----
  gameEnd(s) {
    if (this.over) return;
    this.over = true;
    this.counts.gameEnds++;
    const e = s.end;
    const n = this.n;
    if (this.roundScores.length !== this.rounds) this.bad('the game ended after the wrong number of rounds', `${this.roundScores.length} v ${this.rounds}`);
    const top = Math.max(...this.totals);
    const tied = this.totals.map((t, q) => (t === top ? q : -1)).filter((q) => q >= 0);
    let winners = tied;
    let tiebreakUsed = false;
    if (tied.length > 1) {
      const most = Math.max(...tied.map((q) => this.curioTotals[q]));
      winners = tied.filter((q) => this.curioTotals[q] === most);
      tiebreakUsed = winners.length < tied.length;
      this.tag(winners.length > 1 ? 'game-shared-win' : 'game-decided-by-curio-tiebreak');
    }
    // ranking by total then curios, equal on both = equal rank
    const order = [...Array(n).keys()].sort((a, b) => this.totals[b] - this.totals[a] || this.curioTotals[b] - this.curioTotals[a]);
    const rankOfSeat = [];
    order.forEach((q, i) => { rankOfSeat[q] = i > 0 && this.totals[order[i - 1]] === this.totals[q] && this.curioTotals[order[i - 1]] === this.curioTotals[q] ? rankOfSeat[order[i - 1]] : i + 1; });
    if (!e) { this.bad('no end screen'); return; }
    const byName = new Map(e.rows.map((r) => [r.name, r]));
    for (let q = 0; q < n; q++) {
      const row = byName.get(this.names[q]);
      if (!row) { this.bad('a seat is missing from the final ranking', this.names[q]); continue; }
      if (row.total !== this.totals[q]) this.bad('the final total is wrong', `${this.names[q]}: ${row.total} v ${this.totals[q]}`);
      const eq = rankOfSeat.filter((x) => x === rankOfSeat[q]).length > 1 ? '=' : '';
      if (row.pos !== `${eq}${rankOfSeat[q]}`) this.bad('the rank position is wrong', `${this.names[q]}: ${row.pos} v ${eq}${rankOfSeat[q]}`);
      const wantCurios = `${this.curioTotals[q]} curio${this.curioTotals[q] === 1 ? '' : 's'}`;
      if (row.curios !== wantCurios) this.bad('the final curio count is wrong', `${this.names[q]}: ${row.curios} v ${wantCurios}`);
      const isWinner = winners.includes(q);
      if (isWinner !== !!row.crown) this.bad('the crown is on the wrong seat', this.names[q]);
      if (isWinner && row.crown !== (winners.length > 1 ? 'Shared win' : 'Winner')) this.bad('the crown says the wrong thing', row.crown);
    }
    const nm = winners.map((q) => this.names[q]);
    const wantHead = winners.length > 1 ? `Shared win: ${nm.slice(0, -1).join(', ')} and ${nm[nm.length - 1]}` : `${nm[0]} ${nm[0] === 'You' ? 'win' : 'wins'}!`;
    if (e.head !== wantHead) this.bad('the headline is wrong', `"${e.head}" v "${wantHead}"`);
    if (tied.length > 1) {
      const want = `${tied.length === 2 ? `${this.names[tied[0]]} and ${this.names[tied[1]]}` : `${tied.slice(0, -1).map((q) => this.names[q]).join(', ')} and ${this.names[tied[tied.length - 1]]}`} tied on ${top}.`;
      if (!e.tb || !e.tb.startsWith(want)) this.bad('the tiebreak line is missing or wrong', `"${e.tb}" v starts "${want}"`);
      if (tied.every((q) => winners.includes(q)) ? !/Still level, so the win is shared/.test(e.tb || '') : !/Tiebreak: most curios/.test(e.tb || '')) this.bad('the tiebreak line says the wrong rule', e.tb);
      for (const q of tied) if (!(e.tb || '').includes(`${this.names[q]} ${this.curioTotals[q]}`)) this.bad('the tiebreak line gives the wrong curio count', `${this.names[q]} ${this.curioTotals[q]} in "${e.tb}"`);
    } else if (e.tb) this.bad('a tiebreak line was shown although nobody tied', e.tb);
    if (JSON.stringify(e.padTotal) !== JSON.stringify(this.totals)) this.bad('the end score pad totals are wrong', `${e.padTotal} v ${this.totals}`);
    if (JSON.stringify(e.padCurios) !== JSON.stringify(this.curioTotals)) this.bad('the end score pad curios are wrong', `${e.padCurios} v ${this.curioTotals}`);
    if (JSON.stringify(e.padRows) !== JSON.stringify(this.roundScores)) this.bad('the end score pad rows are wrong', `${JSON.stringify(e.padRows)} v ${JSON.stringify(this.roundScores)}`);
    this.result = { totals: [...this.totals], curioTotals: [...this.curioTotals], winners, tied, tiebreakUsed };
  }

  // ----- what a human sees while choosing a card -----
  handChecks(s) {
    if (!s.hand.length || !this.dealt) return;
    const live = s.plays.length > 0 || s.stage === 'idle';
    if (s.stage !== 'idle' || s.busy === '1') return;
    const mine = s.hand.map((c) => c.id);
    const trickPlays = s.plays.map((p) => p.card);
    const led = trickPlays.length ? suitOf(trickPlays[0]) : null;
    const pandaCard = s.panda && s.panda.card && s.panda.card !== 'out' ? s.panda.card : null;
    const waiting = s.hand.every((c) => c.state === 'wait');
    if (waiting) return;
    this.counts.handChecks++;
    const legalWant = led && mine.some((c) => suitOf(c) === led) ? mine.filter((c) => suitOf(c) === led) : mine;
    for (const c of s.hand) {
      const isLegal = legalWant.includes(c.id);
      if ((c.state === 'legal') !== isLegal) this.bad('a card is marked playable or blocked wrongly', `${cardLabel(c.id)} state ${c.state}, led ${led}`);
      if (!isLegal) { if (c.hint) this.bad('a blocked card carries a would-win mark', cardLabel(c.id)); continue; }
      this.counts.markChecks++;
      let want;
      if (led === null) { // a lead: the check mark means his answer does not beat the card
        const reply = pandaPlays(this.counter, suitOf(c.id), this.trump, this.pandaTrumps);
        const beats = reply ? strength(reply, suitOf(c.id), this.trump) > strength(c.id, suitOf(c.id), this.trump) : false;
        want = beats ? 'lose' : 'win';
      } else {
        const cur = Math.max(-1, ...trickPlays.map((x) => strength(x, led, this.trump)), pandaCard ? strength(pandaCard, led, this.trump) : -1);
        want = strength(c.id, led, this.trump) > cur ? 'win' : 'lose';
      }
      if (c.hint !== want) this.bad('a would-win mark is wrong', `${cardLabel(c.id)} ${led ? `following ${led}` : 'leading'}: page ${c.hint}, rules ${want}`);
    }
    if (led === null && s.counterFor) {
      // the counter says which suits each card would answer, and which suits make him sit out
      for (const suit of ['teapot', 'umbrella', 'watch', 'pen']) {
        if (!mine.some((c) => suitOf(c) === suit)) continue; // the page answers only for the suits you hold
        const reply = pandaPlays(this.counter, suit, this.trump, this.pandaTrumps);
        const entry = s.counterFor.find((x) => x.label && new RegExp(`lead of (?:[A-Za-z]+ or )*${SUIT_WORD[suit]}(?: or [A-Za-z]+)* with`).test(x.label));
        if (reply) {
          if (!entry || entry.card !== reply) this.bad('the counter names the wrong answer to a suit', `${SUIT_WORD[suit]}: page ${entry ? cardLabel(entry.card) : 'none'} v ${cardLabel(reply)}`);
        } else {
          if (entry) this.bad('the counter names an answer to a suit the panda sits out on', `${SUIT_WORD[suit]}: ${cardLabel(entry.card)}`);
          if (!s.sitnote || !s.sitnote.includes(SUIT_WORD[suit])) this.bad('the sit-out note does not name a suit he sits out on', `${SUIT_WORD[suit]}: "${s.sitnote}"`);
        }
      }
    }
  }

  // ----- feed one snapshot -----
  feed(snap) {
    const s = snap.o;
    s.seats.sort((a, b) => a.seat - b.seat); // the page lists the seats starting from the shown hand
    this.counts.snaps++;
    if (s.leak) this.bad('a hand or table is in the page behind the pass-and-play cover');
    if (s.screen !== 'game' || s.cover) return;
    if (s.bodyBad) this.bad('the page shows undefined, NaN, null or [object]');
    if (s.end) { this.gameEnd(s); return; }
    if (!s.status) return;
    const m = /Round (\d+) of (\d+) · Trick (\d+) of (\d+)/.exec(s.status);
    if (!m) return;
    const round = Number(m[1]) - 1;
    const trick1 = Number(m[3]);
    if (Number(m[2]) !== this.rounds) this.bad('the status line shows the wrong number of rounds', s.status);
    if (Number(m[4]) !== this.hand) this.bad('the status line shows the wrong number of tricks', s.status);
    if (s.reck) {
      const key = `r${round}`;
      if (!this.doneRounds.has(key)) this.flush();
      if (!this.doneRounds.has(key)) {
        // the modal shows the round just played, with the table behind it as it stood after the last trick
        this.doneRounds.add(key);
        this.settle(s);
        this.roundEnd(s);
      }
      return;
    }
    if (round !== this.roundNo) {
      if (round !== this.roundNo + 1 || trick1 !== 1) this.bad('the table jumped to a new round out of order', `now round ${round + 1} trick ${trick1}`);
      this.flush();
      if (this.pending) this.bad('a trick was never settled before the next round');
      this.startRound(s, round);
      return;
    }
    // a decided trick, shown whole
    if (s.stage === 'decided' && s.title && s.plays.length === this.n) {
      const key = `${round}:${trick1}`;
      if (!this.doneTricks.has(key)) { this.flush(); this.doneTricks.add(key); this.decideTrick(s, round, trick1); }
      return;
    }
    if (this.pending && ['resolve', 'suit-set', 'kept', 'curio-taken', 'back-room', 'restock', 'no-restock'].includes(s.stage) && s.busy === '1') { this.lastConseq = s; return; }
    // frames between the decision and the settled table, and the settled table itself
    if (s.stage === 'idle' && s.busy !== '1') {
      if (s.plays.length === 0 && !(s.panda && !s.panda.empty)) { this.flush(); this.settle(s); }
      this.handChecks(s);
    }
  }
}

// ---------- plays a whole game in a page ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * Sets up and plays one game in `page` (already created with the OBSERVER init script), checks every frame with the
 * Oracle, and returns { oracle, ok, ms, error? }. config: { players, types, names, rules, seed, delay, humanSeed,
 * hoverEvery (hover a lead card to check the reply marker, 0 = never) }.
 */
export async function playBrowserGame(page, BASE, config) {
  const { players, types, rules: asked = {}, seed, delay = 12, humanSeed = seed, hoverEvery = 2, forced = false, limitMs = 240000 } = config;
  const names = config.names || ['Charles', 'Loretta', 'Jean', 'Alan'].slice(0, players);
  const t0 = Date.now();
  await page.goto(`${BASE}?botdelay=${delay}&seed=${seed}`);
  await page.waitForSelector('#setup-form');
  await page.check(`input[name=players][value="${players}"]`);
  for (let i = 0; i < players; i++) {
    await page.selectOption(`select[name=type${i}]`, types[i]);
    await page.fill(`input[name=name${i}]`, names[i]);
  }
  const rules = { PANDA_ROW: 'off', ...asked }; // this Oracle knows the earlier game, the panda at his counter
  const rulesNow = {};
  if (Object.keys(rules).length) {
    await page.evaluate(() => { document.getElementById('rules-panel').open = true; });
    for (const [k, v] of Object.entries(rules)) { await page.selectOption(`select[name="rule-${k}"]`, String(v)); rulesNow[k] = String(v); }
  }
  if (forced) await page.check('#autoPlayForced');
  await page.evaluate(() => { window.__snaps.length = 0; });
  await page.click('#start');
  const oracle = new Oracle({ n: players, pandaTrumps: rulesNow.PANDA_TRUMPS !== 'off', curio: Number(rulesNow.CURIO || 2), names, id: config.id || `seed ${seed}` });
  const rnd = mulberry(humanSeed * 7919 + 13);
  const humans = types.filter((t) => t === 'human').length;
  const deadline = Date.now() + limitMs;
  let leads = 0; let markChecks = 0; let markBad = 0; let error = null;
  let fed = 0;
  const drain = async () => {
    const snaps = await page.evaluate((from) => window.__snaps.slice(from).map((x) => x.o), fed);
    fed += snaps.length;
    for (const o of snaps) oracle.feed({ o });
  };
  while (Date.now() < deadline) {
    if (await page.locator('.end--game').count()) break;
    if (await page.locator('.cover').count()) { await page.locator('.cover .btn--primary').click({ timeout: 4000 }).catch(() => {}); continue; }
    if (await page.locator('#continue').count()) { await page.locator('#continue').click({ timeout: 4000 }).catch(() => {}); continue; }
    const legal = page.locator('.hand .card.is-legal');
    if (humans && await legal.count()) {
      const ids = await legal.evaluateAll((els) => els.map((e) => e.dataset.card));
      const isLead = await page.locator('#leadguide').count();
      let pick = ids[Math.floor(rnd() * ids.length)];
      if (isLead && hoverEvery && ((leads++) % hoverEvery) === 0) {
        await page.mouse.move(2, 2);
        await page.locator(`.hand .card[data-card="${pick}"]`).hover({ timeout: 3000 }).catch(() => {});
        await page.waitForFunction(() => ((document.getElementById('reply') || {}).textContent || '').length > 0, null, { timeout: 800 }).catch(() => {});
        const m = await page.evaluate(() => ({ ring: [...document.querySelectorAll('.counter__card.is-reply')].map((e) => e.dataset.counter), text: (document.getElementById('reply') || {}).textContent || '', counter: [...document.querySelectorAll('.counter__card')].map((e) => e.dataset.counter), trump: (document.querySelector('.pile--trump') || { dataset: {} }).dataset.trump, sit: !!document.querySelector('.shop.is-sitting-out'), ans: !!document.querySelector('.shop.is-answering') })).catch(() => null);
        if (m) {
          markChecks++;
          const want = pandaPlays(m.counter, suitOf(pick), m.trump === 'none' ? null : m.trump, oracle.pandaTrumps);
          const ok = want ? (m.ring.length === 1 && m.ring[0] === want && m.text.includes(`he answers with ${cardLabel(want)}`)) : (m.ring.length === 0 && /sits out/.test(m.text));
          if (want) {
            const beats = strength(want, suitOf(pick), m.trump === 'none' ? null : m.trump) > strength(pick, suitOf(pick), m.trump === 'none' ? null : m.trump);
            if (!m.text.includes(beats ? 'which beats it' : 'which does not beat it')) { markBad++; oracle.bad('the reply marker says the wrong thing about whether his card beats the lead', m.text); }
          }
          if (!ok) { markBad++; oracle.bad('the reply marker is wrong', `led ${cardLabel(pick)}, counter ${m.counter.map(cardLabel).join('/')}, trump ${m.trump}, expected ${want ? cardLabel(want) : 'sits out'}, ring ${m.ring.join(',')}, text "${m.text}"`); }
        }
      }
      await page.locator(`.hand .card[data-card="${pick}"]`).click({ timeout: 4000 }).catch(() => {});
    } else await sleep(15);
    if (fed % 1 === 0) await drain();
  }
  if (!(await page.locator('.end--game').count())) error = 'the game did not reach its end screen in time';
  await sleep(60);
  await drain();
  oracle.counts.hoverChecks = markChecks;
  oracle.counts.hoverBad = markBad;
  return { oracle, error, ms: Date.now() - t0, snaps: fed };
}
