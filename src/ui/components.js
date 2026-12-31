// components.js - HTML string builders for the game screen: the panda's side of the table, the seats, the trick, the hand, the score
// pad and the log, and the bodies of the kit's deal-end and game-end frames. The pass-and-play cover, the frames themselves and the
// end bar are the kit's (src/kit/overlays.js). Pure string functions of a view-model `vm` (the kit's, plus this game's additions
// from vm-extra.js); no DOM access, no game logic: every rule answer comes from the engine through the board, the preview and the view.
//
// Nothing on the table changes height during a game: every line and row of cards has a place of its own, empty or not
// (style.css; tests/row-browser.mjs measures it).

import { DISPLAY_SUIT_ORDER, SUIT_NAMES, CONSTANTS, cardSuit, cardName, cardPoints, rowScores, describeEvent } from '../engine/index.js';
import { esc, cardImg, cardBackImg, badgeImg, pileImg, trumpCardImg, img, avatarId, PANDA_AVATAR } from './assets.js';
import { turnPrompt, waitingText, winnerBanner, stepText, signed, total } from './text.js';

const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;

function badge(vm, s) {
  const t = vm.types[s];
  return `<span class="badge badge--${t === 'human' ? 'human' : 'bot'}">${t === 'human' ? 'Human' : `${t.charAt(0).toUpperCase()}${t.slice(1)} bot`}</span>`;
}

export function avatar(s, cls = 'seat__avatar') {
  return img(avatarId(s), { cls, alt: '', label: '', w: 96, h: 96, fallback: `<span class="${esc(cls)} avatar-chip avatar-chip--${(s % 4) + 1}" aria-hidden="true">${s + 1}</span>` });
}

function pandaAvatar(cls = 'shop__avatar') {
  return img(PANDA_AVATAR, { cls, alt: '', label: '', w: 96, h: 96, fallback: `<span class="${esc(cls)} avatar-chip avatar-chip--panda" aria-hidden="true">P</span>` });
}

// ---------- cards with their points ----------

/** Who a card's points count for: the symbol on its tab, and the words for it (How to play, the key, a screen reader). */
export const WHO = { suit: 'if this is your scoring suit', all: 'for everyone' };
const whoOf = (card) => (cardPoints(card) < 0 ? 'all' : 'suit');
/** A score symbol: a suit's icon ("if this is your scoring suit") or the crowd, 'everyone'. The same two as on the printed cards. */
export const symbol = (name) => `<i class="sym sym--${name}" aria-hidden="true"></i>`;

/** A card with its scoring tab at the foot: the points, and the symbol for who they count for. `alt` '' leaves the name to what is around the card. */
export function faceHtml(card, { alt = cardName(card) + ptsSr(card), cls = '' } = {}) {
  const p = cardPoints(card);
  const who = whoOf(card) === 'all' ? 'everyone' : cardSuit(card);
  return `<span class="face">${cardImg(card, { cls, alt })}<span class="score score--${p < 0 ? 'minus' : p > 1 ? 'plus' : 'one'}" data-pts="${p}" data-who="${who}" aria-hidden="true"><b>${signed(p)}</b>${symbol(who)}</span></span>`;
}
/** What a screen reader hears after the card's name. */
export const ptsSr = (card) => (cardPoints(card) === 1 ? '' : `, worth ${signed(cardPoints(card))} ${WHO[whoOf(card)]}`);

export const scoresOf = (b) => rowScores(b.suits, b.keptCards, b.row.kept);

/** A small kept card with its points. */
const keptMini = (c) => `<span class="mini mini--kept" title="${esc(cardName(c) + ptsSr(c))}">${cardImg(c, { alt: cardName(c) + ptsSr(c) })}${cardPoints(c) === 1 ? '' : `<span class="pts pts--${cardPoints(c) > 0 ? 'plus' : 'minus'}" data-pts="${cardPoints(c)}" aria-hidden="true">${signed(cardPoints(c))}</span>`}</span>`;

const suitChip = (suit, fresh, note, attrs) => (suit
  ? `<span class="schip schip--suit${fresh ? ' fx-pop' : ''}" ${attrs} data-suit="${esc(suit)}">${badgeImg(suit, 'schip__badge')}<span class="schip__name"><b>${esc(SUIT_NAMES[suit])}</b><i>${note}</i></span></span>`
  : `<span class="schip schip--suit schip--none" ${attrs}><span class="schip__name"><b>No suit yet</b><i>first win sets it</i></span></span>`);

/** Kept cards in one row that never wraps: they overlap as they grow in number. The special cards come last, so they stay in view. */
const keptRow = (cards, fresh) => `<span class="keptrow${fresh ? ' fx-new' : ''}">${[...cards].sort((a, b) => Math.abs(cardPoints(a)) - Math.abs(cardPoints(b))).map(keptMini).join('')}</span>`;
const pointsHtml = (k, s) => `<span class="holdpts"><b data-points="${s}">${total(k)}</b><i>${Math.abs(k) === 1 ? 'pt' : 'pts'}</i></span>`;

/** A seat's suit, points this round and kept cards, in two rows of fixed height; with no trick won, what that would score now. */
function heldHtml(vm, s) {
  const b = vm.board;
  const fx = b.fx || {};
  const sc = scoresOf(b);
  const suit = b.suits[s];
  if (!suit) {
    return `<div class="hold" data-none="${s}" title="A player with no tricks at the end of the round scores double the panda's total, shared if several won none">
      <div class="hold__top">${suitChip(null, false, '', `data-suit-seat="${s}"`)}${pointsHtml(sc.seats[s], s)}</div>
      <p class="hold__none">No tricks: double the panda's ${total(sc.panda)}${sc.sharers > 1 ? `, shared by ${sc.sharers}` : ''}</p>
    </div>`;
  }
  return `<div class="hold" data-keptcards="${s}">
      <div class="hold__top">${suitChip(suit, fx.suitSet === s, 'scoring suit', `data-suit-seat="${s}"`)}${pointsHtml(sc.seats[s], s)}</div>
      ${keptRow(b.keptCards[s], fx.kept === s && fx.keptN)}
    </div>`;
}

/** The panda's side: his row (one place a trick, so a played card leaves its place empty), his suit, kept cards and score, and the Trump card. */
function shopHtml(vm) {
  const b = vm.board;
  const fx = b.fx || {};
  const sc = scoresOf(b);
  const gone = b.handSize - b.counter.length;
  const over = b.phase === 'over';
  const slots = Array.from({ length: b.handSize }, (_, i) => {
    const c = b.counter[i - gone];
    if (i < gone) return `<li class="prow__slot is-gone" aria-hidden="true"><span>${i + 1}</span></li>`;
    const next = i === gone && !over;
    const label = `Trick ${i + 1}: ${cardName(c)}${ptsSr(c)}${next ? '. He plays this next' : ''}`;
    return `<li class="prow__slot${next ? ' is-next' : ''}" data-row="${i}" data-card="${esc(c)}" title="${esc(label)}" aria-label="${esc(label)}">${faceHtml(c, { alt: '' })}</li>`;
  }).join('');
  const trump = b.trump;
  const trumpFace = trump ? trumpCardImg(trump, 'slot__img') : '<span class="slot__empty">Trump card</span>';
  const pile = (kind, count, name, id, attr) => `<figure class="pile pile--${kind}"><div class="pile__card">${count ? pileImg(Math.min(count, 2), 'slot__img') : '<span class="slot__empty">Empty</span>'}</div><figcaption><b>${name}</b><span id="${id}" ${attr}="${count}">${plural(count, 'card', 'cards')}</span></figcaption></figure>`;
  return `<section class="shop shop--row area-shop" aria-label="The panda's row">
    <div class="shop__panda">${pandaAvatar()}<div class="shop__id"><b>The panda</b><small>plays these left to right</small></div></div>
    <div class="shop__piles">
      <figure class="pile pile--trump${trump ? ' is-set' : ''}${fx.trumps ? ' fx-pop' : ''}" data-trump="${trump ? esc(trump) : 'none'}"><div class="pile__card pile__card--trump">${trumpFace}</div><figcaption><b>Trumps</b><span id="trumpnote">${trump ? esc(SUIT_NAMES[trump]) : '&nbsp;'}</span></figcaption></figure>
      ${b.stockCount ? pile('stock', b.stockCount, 'Set aside', 'stockcount', 'data-stock') : ''}
      ${pile('back', b.backRoomCount, 'Back room', 'backcount', 'data-backroom')}
    </div>
    <div class="shop__counter"><ol class="prow" id="prow" aria-label="The panda's cards, in the order he plays them">${slots}</ol></div>
    <div class="shop__his" id="pandascore" data-keptcards="-1">
      ${suitChip(b.row.suit, !!fx.trumps, 'scoring suit, trumps', 'data-suit-seat="-1"')}
      ${pointsHtml(sc.panda, -1)}
      <span class="shop__double">Win no tricks, score double: <b>${total(CONSTANTS.NO_TRICKS_TIMES * sc.panda)}</b></span>
      ${keptRow(b.row.kept, fx.kept === -1 && fx.keptN)}
    </div>
  </section>`;
}

// ---------- the seats and the table ----------

function seatHtml(vm, s, area) {
  const b = vm.board;
  const name = vm.names[s];
  const toAct = b.toAct === s && b.phase !== 'over';
  const leader = b.phase !== 'over' && (b.trick ? b.trick.leader : b.toAct) === s;
  const tags = [];
  if (b.phase !== 'over' && b.dealer === s) tags.push('<span class="tag tag--dealer" title="Dealer this round">Dealer</span>');
  if (leader && !toAct) tags.push('<span class="tag tag--lead" title="Leads the trick">Leader</span>');
  if (toAct) tags.push(`<span class="tag tag--turn">${vm.types[s] === 'human' && vm.humanSeats.length === 1 ? 'Your turn' : 'To play'}</span>`);
  const cards = b.handCounts[s];
  const winning = (b.trick && b.trick.winner === s) || (vm.frame && b.last && b.last.trick.winner === s);
  return `<article class="seat area-${area}${toAct ? ' is-turn' : ''}${winning ? ' is-winning' : ''}" data-seat="${s}" aria-label="${esc(name)}">
    <header class="seat__head">
      ${avatar(s)}
      <div class="seat__id"><b class="seat__name">${esc(name)}</b>${badge(vm, s)}</div>
      <div class="seat__tags">${tags.join('')}</div>
      <div class="seat__cards" title="Cards in hand" aria-label="${plural(cards, 'card', 'cards')} in hand"><b class="seat__cardsnum" data-cards="${s}">${cards}</b><small>cards in hand</small></div>
    </header>
    <div class="seat__chips">${heldHtml(vm, s)}</div>
    <footer class="seat__score">
      <span class="total" title="Total over finished rounds">Total <b>${total(b.totals[s])}</b></span>
    </footer>
  </article>`;
}

/** The table: the panda's side on top, the seats round the trick. */
export function tableHtml(vm) {
  const n = vm.board.n;
  const seats = Array.from({ length: n }, (_, k) => seatHtml(vm, (vm.me + k) % n, k === 0 ? 'me' : `r${k}`));
  return `<div class="table table--row" data-n="${n}">
    ${shopHtml(vm)}
    ${seats.slice(1).join('')}
    <div class="area-centre" data-stage="${esc(vm.frame ? vm.frame.kind : 'idle')}">${centreHtml(vm)}</div>
    ${seats[0]}
  </div>`;
}

/** The cards of one trick as a row, the panda's card after the leader's. `t` is a trick of the board or a trick record. */
function playsHtml(vm, t, { recap = false } = {}) {
  const b = vm.board;
  const names = vm.names;
  const order = t.seats;
  const decided = t.done === true || recap;
  const winner = t.winner === undefined ? null : t.winner;
  const nextLeader = t.nextLeader === undefined ? null : t.nextLeader;
  const trumpAtStart = recap ? (t.trumpAtStart || null) : b.trump;
  const slotOf = (s) => {
    const idx = t.plays.findIndex((x) => x.seat === s);
    const p = idx >= 0 ? t.plays[idx] : null;
    if (!p) return `<li class="tplay tplay--empty"><span class="tplay__slot"></span><span class="tplay__who">${esc(names[s])}</span><span class="tplay__tags"></span></li>`;
    const win = decided && winner === s;
    const tags = [];
    if (idx === 0) tags.push(['led', 'led']);
    const isTrump = !!(trumpAtStart && idx > 0 && cardSuit(p.card) === trumpAtStart && cardSuit(p.card) !== t.ledSuit);
    if (isTrump) tags.push(['trump', 'trump']);
    if (win) tags.push(['wins', 'wins']);
    if (decided && winner === -1 && nextLeader === s) tags.push(['next', 'leads next']);
    return `<li class="tplay${win ? ' is-winner' : ''}${isTrump ? ' is-trump' : ''}${decided && !win ? ' is-lost' : ''}" data-seat="${s}"><span class="tplay__card">${faceHtml(p.card)}</span><span class="tplay__who">${esc(names[s])}</span><span class="tplay__tags">${tags.map(([k, x]) => `<i class="mark mark--${k}">${x}</i>`).join('')}</span></li>`;
  };
  const pandaSlot = () => {
    const who = `<span class="tplay__who tplay__who--panda">The panda</span>`;
    if (!t.panda) return `<li class="tplay tplay--empty tplay--panda"><span class="tplay__slot"></span>${who}<span class="tplay__tags"></span></li>`;
    const win = decided && winner === -1;
    return `<li class="tplay tplay--panda${win ? ' is-winner' : ''}${decided && !win ? ' is-lost' : ''}${b.fx && b.fx.panda ? ' fx-slide' : ''}" data-panda="${esc(t.panda)}"><span class="tplay__card">${faceHtml(t.panda)}</span>${who}<span class="tplay__tags">${win ? '<i class="mark mark--wins">wins</i>' : ''}</span></li>`;
  };
  return `<ol class="tplays${recap ? ' tplays--recap' : ''}">${order.map((s, i) => (i === 0 ? slotOf(s) + pandaSlot() : slotOf(s))).join('')}</ol>`;
}

/**
 * The middle of the table. Everything in it has a place of its own whose size never changes: the round line, two lines for what
 * to do now, the trick's title, one row of cards (the trick, or the last one while the next is waited for) and the space for
 * what happened.
 */
function centreHtml(vm) {
  const b = vm.board;
  const names = vm.names;
  const over = b.phase === 'over';
  const line = over ? 'Game over' : `Round ${Math.min(b.roundNo + 1, b.roundsPerGame)} of ${b.roundsPerGame} &middot; Trick ${Math.min(b.trickNo + 1, b.handSize)} of ${b.handSize} &middot; Dealer: ${esc(names[b.dealer])}`;
  const prompt = vm.myTurn && vm.view && !vm.frame ? turnPrompt(vm.view) : waitingText(b, names, vm.types);
  const t = b.trick || (vm.frame && b.last ? b.last.trick : null);
  const past = vm.state.tricks;
  const rest = !t && !vm.frame && past.length ? past[past.length - 1] : null;
  let title = over ? '&nbsp;' : `Trick ${Math.min(b.trickNo + 1, b.handSize)}`;
  let cards;
  if (t) {
    title = `Trick ${t.n} &middot; <span class="led led--${t.ledSuit}">${badgeImg(t.ledSuit, 'led__badge')}${esc(`${SUIT_NAMES[t.ledSuit]} led`)}</span>`;
    cards = playsHtml(vm, t);
  } else if (rest) {
    title = `Last trick: ${esc(`${rest.winner === -1 ? 'the panda' : names[rest.winner]}, ${cardName(rest.winningCard)}`)}`;
    cards = `<div class="recap" id="recap">${playsHtml(vm, { ...rest, done: true }, { recap: true })}</div>`;
  } else {
    const first = b.toAct === null ? 0 : b.toAct;
    cards = playsHtml(vm, { n: b.trickNo + 1, seats: Array.from({ length: b.n }, (_, k) => (first + k) % b.n), ledSuit: null, plays: [], panda: null });
  }
  let msg = '';
  let steps = '';
  if (t && t.done) {
    msg = winnerBanner({ winner: t.winner, card: t.winningCard, byTrump: t.byTrump }, names);
    steps = b.steps.map((x) => `<li class="step step--${x.type}">${esc(stepText(x, names))}</li>`).join('');
  } else if (vm.frame && vm.frame.kind === 'trumps-set' && b.fx && b.fx.trumpsEvent) {
    steps = `<li class="step step--trumps-set">${esc(describeEvent(b.fx.trumpsEvent, names))}</li>`;
  }
  return `<div class="status" role="status"><p class="status__line">${line}</p><p class="status__prompt" id="prompt">${esc(prompt)}</p></div>
    <div class="trick"><p class="trick__title">${title}</p>${cards}
      <div class="trick__say"><p class="trick__msg${msg ? ' is-banner' : ''}" id="trick-msg">${esc(msg)}</p>${steps ? `<ol class="steps" id="steps" aria-label="What happens to the cards">${steps}</ol>` : ''}</div>
    </div>`;
}

function handHtml(vm) {
  const hand = vm.hand;
  if (!hand) return '';
  const items = hand.map((card, i) => {
    const reason = vm.reasons.get(card) || null;
    const hint = vm.hints.get(card) || null;
    const legal = vm.myTurn && vm.state.phase === 'play' && !reason;
    const suit = cardSuit(card);
    const cls = ['card', `card--${suit}`];
    if (!vm.myTurn || vm.state.phase !== 'play') cls.push('is-wait');
    else if (legal) cls.push('is-legal'); else cls.push('is-blocked');
    if (i === 0 || cardSuit(hand[i - 1]) !== suit) cls.push('is-first');
    if (vm.ui.selected === card) cls.push('is-selected');
    let mark = '';
    let hintSr = '';
    if (legal && hint) {
      mark = `<span class="card__hint ${hint.wins ? 'is-win' : 'is-lose'}" aria-hidden="true">${hint.wins ? '&#10003;' : '&#10007;'}</span>`;
      hintSr = hint.wins ? ' (would win the trick as it stands)' : ' (would not win)';
    }
    const title = !vm.myTurn ? `${cardName(card)}: wait for your turn` : (reason || `Play ${cardName(card)}`);
    return `<button type="button" class="${cls.join(' ')}" data-action="play" data-card="${card}" title="${esc(title)}" aria-label="${esc(cardName(card) + ptsSr(card) + hintSr)}"${legal ? '' : ' aria-disabled="true"'}>${faceHtml(card, { alt: '' })}${mark}</button>`;
  }).join('');
  return `<div class="hand" role="group" aria-label="Your hand, sorted by suit">${items}</div>`;
}

/** The hand: one row (two on a phone) that keeps its height as cards are played, then the key to the marks, the hint and the note, each in its own space. */
/** What the two symbols on the cards mean, above the hand. */
const SCORE_KEY = `<p class="scorekey"><span>${DISPLAY_SUIT_ORDER.map(symbol).join('')} ${WHO.suit}</span> <span class="is-all">${symbol('everyone')} ${WHO.all}</span></p>`;

export function handBoxHtml(vm) {
  if (vm.hand === null && vm.humanSeats.length === 0) return '';
  const hidden = vm.hand === null; // pass-and-play and it is not this human's decision: never show a hand
  const playing = vm.myTurn && vm.state.phase === 'play';
  const who = hidden ? 'Hands are hidden' : vm.humanSeats.length > 1 ? `${esc(vm.names[vm.shown])}'s hand` : 'Your hand';
  return `<div class="handbox handbox--row${vm.myTurn ? ' is-turn' : ''}${hidden ? ' handbox--hidden' : ''}">
    <p class="handbox__title">${who}<span class="legend${playing ? '' : ' is-off'}" id="leadguide"><span class="hint-dot is-win">&#10003;</span> would win <span class="hint-dot is-lose">&#10007;</span> would not</span></p>
    ${SCORE_KEY}
    <div class="hand-wrap">${hidden ? `<div class="hand">${cardBackImg('handbox__back')}</div>` : handHtml(vm)}</div>
    <p class="preview" id="preview" aria-live="polite"></p>
    <p class="note" id="note" role="status">${esc(vm.ui.note || '')}</p>
  </div>`;
}

/** The count at the end of a round: the panda's cards first, then each player's, or double his total. */
export function dealEndPanel(vm, modal) {
  if (!modal) return null;
  const last = vm.state.phase === 'over' && modal.roundNo === vm.state.roundLog.length - 1;
  const ev = modal.event;
  const rec = ev.record;
  const p = rec.panda;
  const suit = (s) => `<span class="suitlabel suitlabel--small">${badgeImg(s, 'suitlabel__badge')}<b>${esc(SUIT_NAMES[s])}</b></span>`;
  const row = (who, x, score, tot, note = '') => `<li class="reck__row">
      <div class="reck__who">${who}</div>
      <div class="reck__suit">${x.suit ? suit(x.suit) : '<span class="muted">no tricks</span>'}</div>
      <div class="reck__curio">${note || `<span class="reck__curios">${x.cards.map(keptMini).join('')}</span>`}</div>
      <div class="reck__sum"><span class="term term--score"><b>${total(score)}</b><small>${Math.abs(score) === 1 ? 'point' : 'points'}</small></span></div>
      <div class="reck__total">${tot}</div>
    </li>`;
  const half = p.sharers > 1 ? `, shared by the ${p.sharers} players who won none` : '';
  const none = `<span class="reck__none">No tricks: double the panda's ${total(p.score)}${half}.</span>`;
  const rows = vm.names.map((n, s) => {
    const x = rec.seats[s];
    return row(`${avatar(s, 'pad__avatar')}<b>${esc(n)}</b>`, x, ev.scores[s], `Total <b>${total(ev.totals[s])}</b>`, x.noTricks ? none : '');
  }).join('');
  const html = `<ol class="reck reck--row" aria-label="Scores this round">${row(`${pandaAvatar('pad__avatar')}<b>The panda</b>`, p, p.score, '')}${rows}</ol>
    <p class="end__note">Add up the points on the cards you kept. A player who won no tricks scores double the panda's total${p.sharers > 1 ? ', shared if several won none' : ''}. ${rec.trump ? `Trumps were ${esc(SUIT_NAMES[rec.trump])}.` : ''}</p>`;
  return { kicker: 'The count', title: `Round ${modal.roundNo + 1} of ${vm.board.roundsPerGame} is over`, html, last };
}

/** What goes inside .rank__total on the game-end frame. For ui.rankTotalHtml. */
export function rankTotalHtml(vm, entry) {
  return `<b>${total(entry.total)}</b> ${Math.abs(entry.total) === 1 ? 'pt' : 'pts'}`;
}

/** The score pad on the game-end frame. For ui.scorePadHtml. */
export function scorePadHtml(vm) {
  const result = vm.state.result;
  const names = vm.names;
  const padRows = vm.state.roundLog.map((h, i) => `<tr><th scope="row">Round ${i + 1}</th>${h.scores.map((x) => `<td>${total(x)}</td>`).join('')}</tr>`).join('');
  return `<details class="panel"><summary>Score pad</summary><table class="pad pad--end"><thead><tr><th></th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${padRows}</tbody><tfoot><tr><th>Total</th>${result.totals.map((t) => `<td>${total(t)}</td>`).join('')}</tr></tfoot></table></details>`;
}

// ---------- score pad and log ----------

function padHtml(vm) {
  const b = vm.board;
  const log = vm.state.roundLog;
  const names = vm.names;
  const sc = scoresOf(b);
  const rows = [];
  for (let h = 0; h < b.roundsPerGame; h++) {
    if (h < log.length && (h < b.roundNo || b.phase === 'over')) {
      const rec = log[h];
      rows.push(`<tr><th scope="row">Round ${h + 1}</th>${rec.scores.map((x, s) => `<td title="${rec.seats[s].kept} kept">${total(x)}</td>`).join('')}</tr>`);
    } else if (h === b.roundNo && b.phase !== 'over') {
      rows.push(`<tr class="is-now"><th scope="row">Round ${h + 1} <small>so far</small></th>${names.map((_, s) => `<td title="Points so far">${total(sc.seats[s])}</td>`).join('')}</tr>`);
    } else {
      rows.push(`<tr class="is-todo"><th scope="row">Round ${h + 1}</th>${names.map(() => '<td>&middot;</td>').join('')}</tr>`);
    }
  }
  return `<table class="pad"><caption class="sr-only">Score pad</caption>
    <thead><tr><th scope="col"></th>${names.map((n, s) => `<th scope="col" title="${esc(n)}">${avatar(s, 'pad__avatar')}<span class="pad__name">${esc(n)}</span></th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody>
    <tfoot><tr><th scope="row">Total</th>${b.totals.map((t) => `<td>${total(t)}</td>`).join('')}</tr></tfoot></table>`;
}

function logHtml(vm) {
  const items = vm.log.slice().reverse().slice(0, 60).map((l) => `<li class="log__item log__item--${l.kind || 'info'}">${esc(l.text)}</li>`).join('');
  return `<ol class="log__list" id="log" aria-label="What has happened, newest first">${items || '<li class="log__item">Nothing yet.</li>'}</ol>`;
}

export function sideHtml(vm) {
  const open = (k, d = true) => (vm.ui.panels[k] === undefined ? d : vm.ui.panels[k]) ? ' open' : '';
  return `<aside class="side">
    <details class="panel" data-panel="pad"${open('pad')}><summary>Score pad</summary>${padHtml(vm)}</details>
    <details class="panel" data-panel="log"${open('log')}><summary>Trick log</summary>${logHtml(vm)}</details>
  </aside>`;
}
