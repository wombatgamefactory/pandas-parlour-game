// components.js - HTML string builders for the game screen: the panda's side of the table (the counter, the
// stock, the Trump card, the back room), the seats, the staged trick with the steps that follow it, the hand
// with its reply guide, the score pad and the log, and the overlays (pass-and-play cover, the count at the end
// of a round, the end of the game). Pure string functions of a view-model `vm` built in viewmodel.js; no DOM
// access, no game logic: every rule answer comes from the engine through the board, the preview and the view.
//
// vm = { board, names, types, humanSeats, me, shown, hand, reasons, hints, myTurn, leading, replies, view,
//        ui, log, state (a public slice: phase, rules, params, roundLog, tricks, result), frame ({ kind } or null) }
//
// The table in short:
//   * the panda's side runs along the top: his avatar, the counter (up to four face-up cards; when you are to
//     lead, each card says which suits it would answer), the stock (a face-down pile and its size), the Trump
//     card (empty, then the panda's first winning card laid on it with TRUMP showing, and the suit named) and
//     the back room (a face-down pile and its size);
//   * every seat shows its cards in hand, its suit (once set) with the first winning card face up, the cards it
//     has kept, its curios face up, this round's points so far and its total;
//   * the trick is staged by board.js frames: the lead, the panda's card (or "sits out"), the follows, the
//     winner and why, then each consequence as a line under the trick (trumps set, a first win, what is kept,
//     what goes to the back room, the curio, the restock).

import { SUIT_NAMES, SUIT_ANIMALS, DISPLAY_SUIT_ORDER, CONSTANTS, cardSuit, cardValue, cardName } from '../engine/index.js';
import { esc, cardImg, cardBackImg, badgeImg, iconImg, pileImg, trumpCardImg, img, avatarId, PANDA_AVATAR } from './assets.js';
import { turnPrompt, waitingText, winnerBanner, whyText, tiebreakText, stepText, points, variantNote } from './text.js';

export { esc };

const youName = (n) => n === 'You';
const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;
const poss = (name) => (youName(name) ? 'your' : `${name}'s`);

export function typeLabel(type) {
  if (type === 'human') return 'Human';
  return `${type.charAt(0).toUpperCase()}${type.slice(1)} bot`;
}

function badge(vm, s) {
  const t = vm.types[s];
  return `<span class="badge badge--${t === 'human' ? 'human' : 'bot'}">${esc(typeLabel(t))}</span>`;
}

function avatar(s, cls = 'seat__avatar') {
  return img(avatarId(s), { cls, alt: '', label: '', w: 96, h: 96, fallback: `<span class="${esc(cls)} avatar-chip avatar-chip--${(s % 4) + 1}" aria-hidden="true">${s + 1}</span>` });
}

function pandaAvatar(cls = 'shop__avatar') {
  return img(PANDA_AVATAR, { cls, alt: '', label: '', w: 96, h: 96, fallback: `<span class="${esc(cls)} avatar-chip avatar-chip--panda" aria-hidden="true">P</span>` });
}

/** A small card face for the table (first winning card, curios). */
function mini(card, cls = 'mini') {
  return `<span class="${cls}" title="${esc(cardName(card))}">${cardImg(card, { alt: cardName(card) })}</span>`;
}

/** A suit as its icon and its name, so a suit never relies on colour alone. */
const suitLabel = (suit, cls = '') => `<span class="suitlabel suitlabel--${suit} ${cls}">${badgeImg(suit, 'suitlabel__badge')}<b>${esc(SUIT_NAMES[suit])}</b></span>`;

/** Cards in display order: suit order of the printed sheet, then rank. */
const byDisplay = (cards) => [...cards].sort((a, b) => DISPLAY_SUIT_ORDER.indexOf(cardSuit(a)) - DISPLAY_SUIT_ORDER.indexOf(cardSuit(b)) || cardValue(a) - cardValue(b));

// ---------- the panda's side of the table ----------

/** The counter: always four slots, the cards in display order. `vm.replies` (when you lead) says which suits each answers. */
function counterHtml(vm) {
  const b = vm.board;
  const cards = byDisplay(b.counter);
  const answers = new Map();
  if (vm.leading) for (const [suit, card] of vm.replies) if (card) answers.set(card, [...(answers.get(card) || []), suit]);
  const slots = Math.max(CONSTANTS.COUNTER_SIZE, cards.length);
  const items = [];
  for (const c of cards) {
    const forSuits = answers.get(c) || [];
    const note = forSuits.length
      ? `<span class="counter__for" aria-label="He answers a lead of ${esc(forSuits.map((s) => SUIT_NAMES[s]).join(' or '))} with this card"><i>answers</i>${forSuits.map((s) => iconImg(s, 'counter__icon')).join('')}</span>`
      : '<span class="counter__for"></span>';
    items.push(`<li class="counter__card" data-counter="${esc(c)}">${cardImg(c, { alt: cardName(c) })}${note}</li>`);
  }
  if (b.fx && b.fx.panda) items.push(`<li class="counter__ghost" aria-hidden="true"><span>played</span></li>`);
  while (items.length < slots) items.push('<li class="counter__slot" aria-hidden="true"></li>');
  return `<ol class="counter" id="counter" aria-label="The counter: the panda's face-up cards">${items.join('')}</ol>`;
}

function pileSlot(kind, count, title, sub, extra = '') {
  const card = count ? `${pileImg(Math.min(count, 3), 'slot__img')}<span class="count" aria-hidden="true">${count}</span>` : '<span class="slot__empty">Empty</span>';
  return `<figure class="pile pile--${kind}${extra}"><div class="pile__card">${card}</div><figcaption><b>${esc(title)}</b><span>${sub}</span></figcaption></figure>`;
}

/** The panda's side: his avatar, the counter, the stock, the Trump card and the back room. */
export function shopHtml(vm) {
  const b = vm.board;
  const fx = b.fx || {};
  const trumpSet = !!b.trumpCard;
  const sit = vm.leading ? [...vm.replies].filter(([, c]) => !c).map(([s]) => s) : [];
  const sitNote = sit.length ? `<span class="shop__sit" id="sitnote">He would sit out for ${sit.map((s) => suitLabel(s, 'suitlabel--small')).join(' and ')}.</span>` : '';
  const trumpSub = trumpSet ? `Trumps: ${suitLabel(b.trump, 'suitlabel--small')}` : 'empty: no trumps yet';
  const trump = `<figure class="pile pile--trump${trumpSet ? ' is-set' : ''}${fx.trumps ? ' fx-pop' : ''}" data-trump="${trumpSet ? esc(b.trump) : 'none'}"><div class="pile__card pile__card--trump">${trumpCardImg(b.trumpCard, 'slot__img')}</div><figcaption><b>Trump card</b><span id="trumpnote">${trumpSub}</span></figcaption></figure>`;
  return `<section class="shop area-shop" aria-label="The panda's counter" data-sitout="${vm.leading && sit.length ? 1 : 0}">
    <div class="shop__panda">${pandaAvatar()}<div class="shop__id"><b>The panda</b><small>plays second in every trick</small></div></div>
    <div class="shop__counter">
      <p class="shop__title">The counter <small>his cards, face up</small></p>
      ${counterHtml(vm)}
      <p class="shop__reply" id="reply" aria-live="polite"></p>
      ${sitNote}
    </div>
    <div class="shop__piles">
      ${pileSlot('stock', b.stockCount, 'Stock', `<span id="stockcount" data-stock="${b.stockCount}">${plural(b.stockCount, 'card', 'cards')}</span>, face down`, fx.restock ? ' fx-pop' : '')}
      ${trump}
      ${pileSlot('back', b.backRoomCount, 'Back room', `<span id="backcount" data-backroom="${b.backRoomCount}">${plural(b.backRoomCount, 'card', 'cards')}</span>, face down`, fx.backRoom ? ' fx-pop' : '')}
    </div>
  </section>`;
}

// ---------- seats ----------

export function seatHtml(vm, s, area) {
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
  const suit = b.suits[s];
  const fx = b.fx || {};
  const roundPts = b.kept[s] + b.curios[s].length * b.curioValue;
  const suitChip = suit
    ? `<span class="schip schip--suit${fx.suitSet === s ? ' fx-pop' : ''}" data-suit-seat="${s}" data-suit="${esc(suit)}" title="${esc(`${poss(name)} suit: what ${youName(name) ? 'you' : name} came in for`)}">${badgeImg(suit, 'schip__badge')}<span class="schip__name"><b>${esc(SUIT_NAMES[suit])}</b><i>${youName(name) ? 'your suit' : 'suit'}</i></span>${b.firstWins[s] ? mini(b.firstWins[s], 'mini mini--first') : ''}</span>`
    : '<span class="schip schip--suit schip--none" title="No win yet this round: no suit"><span class="schip__name"><b>No suit yet</b><i>first win sets it</i></span></span>';
  const keptChip = `<span class="schip schip--kept${fx.kept === s && fx.keptN ? ' fx-bump' : ''}" data-kept="${s}" title="Cards of your suit kept this round (the face-up card included): 1 point each"><b>${b.kept[s]}</b><i>kept</i></span>`;
  const curios = b.curios[s].length
    ? `<span class="schip schip--curios${fx.curio === s ? ' fx-pop' : ''}" data-curios="${s}" title="${esc(`Curios: ${points(b.curioValue)} each`)}">${img('curio-marker', { cls: 'curio__mark', alt: '', label: '', w: 24, h: 24, fallback: '<span class="curio__mark" aria-hidden="true">&#9733;</span>' })}<i>curios</i>${b.curios[s].map((c) => mini(c, 'mini mini--curio')).join('')}</span>`
    : '';
  return `<article class="seat area-${area}${toAct ? ' is-turn' : ''}${winning ? ' is-winning' : ''}" data-seat="${s}" aria-label="${esc(name)}">
    <header class="seat__head">
      ${avatar(s)}
      <div class="seat__id"><b class="seat__name">${esc(name)}</b>${badge(vm, s)}</div>
      <div class="seat__tags">${tags.join('')}</div>
      <div class="seat__cards" title="Cards in hand" aria-label="${plural(cards, 'card', 'cards')} in hand"><b class="seat__cardsnum" data-cards="${s}">${cards}</b><small>cards in hand</small></div>
    </header>
    <div class="seat__chips">${suitChip}${keptChip}${curios}</div>
    <footer class="seat__score">
      <span class="total" title="Total over finished rounds. This round so far: ${plural(roundPts, 'point', 'points')}">Total <b>${b.totals[s]}</b>${roundPts && b.phase !== 'over' ? `<small class="plus"> +${roundPts} this round</small>` : ''}</span>
    </footer>
  </article>`;
}

// ---------- the table: the panda's side on top, seats round the trick ----------

export function tableHtml(vm) {
  const n = vm.board.n;
  const seats = [];
  for (let k = 0; k < n; k++) {
    const s = (vm.me + k) % n;
    seats.push(seatHtml(vm, s, k === 0 ? 'me' : `r${k}`));
  }
  return `<div class="table" data-n="${n}">
    ${shopHtml(vm)}
    ${seats.slice(1).join('')}
    <div class="area-centre" data-stage="${esc(vm.frame ? vm.frame.kind : 'idle')}">${centreHtml(vm)}</div>
    ${seats[0]}
  </div>`;
}

// ---------- status and trick ----------

export function statusHtml(vm) {
  const b = vm.board;
  const names = vm.names;
  let line1;
  if (b.phase === 'over') line1 = 'Game over';
  else {
    const round = `Round ${Math.min(b.roundNo + 1, b.roundsPerGame)} of ${b.roundsPerGame}`;
    const trick = `Trick ${Math.min(b.trickNo + 1, b.handSize)} of ${b.handSize}`;
    const trumps = b.trump ? `Trumps: ${suitLabel(b.trump, 'suitlabel--small')}` : 'No trumps yet';
    line1 = `${round} &middot; ${trick} &middot; Dealer: ${esc(names[b.dealer])} &middot; <span id="trumpline">${trumps}</span>`;
  }
  let prompt = '';
  if (vm.myTurn && vm.view && !vm.frame) prompt = turnPrompt(vm.view);
  else prompt = waitingText(b, names, vm.types);
  return `<div class="status" role="status"><p class="status__line">${line1}</p><p class="status__prompt" id="prompt">${esc(prompt)}</p></div>`;
}

/** The cards of one trick as a row, the panda's card (or his empty place) after the leader's. `t` is a trick of the board or a trick record. */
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
    return `<li class="tplay${win ? ' is-winner' : ''}${isTrump ? ' is-trump' : ''}${decided && !win ? ' is-lost' : ''}" data-seat="${s}"><span class="tplay__card">${cardImg(p.card, { alt: cardName(p.card) })}</span><span class="tplay__who">${esc(names[s])}</span><span class="tplay__tags">${tags.map(([k, x]) => `<i class="mark mark--${k}">${x}</i>`).join('')}</span></li>`;
  };
  const pandaSlot = () => {
    const who = `<span class="tplay__who tplay__who--panda">${pandaAvatar('tplay__avatar')}The panda</span>`;
    if (t.plays.length === 0) return `<li class="tplay tplay--empty tplay--panda"><span class="tplay__slot"></span>${who}<span class="tplay__tags"></span></li>`;
    if (!t.panda) return `<li class="tplay tplay--panda is-out" data-panda="out"><span class="tplay__slot tplay__slot--out">sits out</span>${who}<span class="tplay__tags"><i class="mark">sits out</i></span></li>`;
    const win = decided && winner === -1;
    const gone = decided && !win && vm.board.curios.some((c) => c.includes(t.panda)) ? ['curio', 'curio'] : null;
    const tags = [];
    if (win) tags.push(['wins', 'wins']);
    if (gone) tags.push(gone);
    return `<li class="tplay tplay--panda${win ? ' is-winner' : ''}${decided && !win ? ' is-lost' : ''}${b.fx && b.fx.panda ? ' fx-slide' : ''}" data-panda="${esc(t.panda)}"><span class="tplay__card">${cardImg(t.panda, { alt: cardName(t.panda) })}</span>${who}<span class="tplay__tags">${tags.map(([k, x]) => `<i class="mark mark--${k}">${x}</i>`).join('')}</span></li>`;
  };
  return `<ol class="tplays${recap ? ' tplays--recap' : ''}">${order.map((s, i) => (i === 0 ? slotOf(s) + pandaSlot() : slotOf(s))).join('')}</ol>`;
}

/** The steps after a trick, one line each, building up as the frames play (R5.7 order). */
function stepsHtml(vm) {
  const b = vm.board;
  const last = vm.frame && b.last ? b.last.trick : null;
  if (!last || !b.steps.length) return '';
  const ctx = { names: vm.names, winner: last.winner, suits: b.suits, curioValue: b.curioValue };
  const items = b.steps.map((st) => ({ st, text: stepText(st, ctx) })).filter((x) => x.text);
  if (!items.length) return '';
  return `<ol class="steps" id="steps" aria-label="What happens to the cards">${items.map(({ st, text }) => `<li class="step step--${st.type}">${esc(text)}</li>`).join('')}</ol>`;
}

/** The last finished trick of the round, shown again at rest (public: every card was face up). */
function recapHtml(vm) {
  const tricks = vm.state.tricks;
  if (!tricks.length) return '';
  const t = tricks[tricks.length - 1];
  const w = t.winner === -1 ? 'The panda' : vm.names[t.winner];
  const rec = { ...t, done: true, winner: t.winner, nextLeader: t.nextLeader };
  return `<div class="recap" id="recap"><p class="recap__title">Last trick (${t.n}): <b>${esc(w)}</b> ${youName(w) ? 'won' : 'won'} with ${esc(cardName(t.winningCard))}</p>${playsHtml(vm, rec, { recap: true })}</div>`;
}

export function trickHtml(vm) {
  const b = vm.board;
  const names = vm.names;
  const live = b.trick;
  const done = !live && vm.frame && b.last ? b.last.trick : null;
  const t = live || done;
  let title;
  if (!t) title = `Trick ${Math.min(b.trickNo + 1, b.handSize)}`;
  else title = `Trick ${t.n} &middot; <span class="led led--${t.ledSuit}">${badgeImg(t.ledSuit, 'led__badge')}${esc(`${SUIT_NAMES[t.ledSuit]} led`)}</span>`;
  let msg = '';
  let why = '';
  const dec = (live && live.done) ? live : done;
  if (dec && dec.done) {
    msg = winnerBanner({ winner: dec.winner, card: dec.winningCard, byTrump: dec.byTrump }, names);
    why = whyText(dec.winningCard, dec.ledSuit, dec.byTrump, dec.winner === -1);
  } else if (t && t.panda && t.plays.length === 1) {
    msg = `The panda answers ${cardName(t.panda)}.`;
  } else if (t && t.pandaSatOut && t.plays.length === 1) {
    msg = 'The panda sits out: nothing in his counter answers that lead.';
  } else if (!t && b.toAct !== null) {
    msg = `${names[b.toAct]} ${youName(names[b.toAct]) ? 'lead' : 'leads'} the next trick.`;
  }
  const body = t ? playsHtml(vm, t) : '';
  return `<div class="trick"><p class="trick__title">${title}</p>${body}<p class="trick__msg${dec && dec.done ? ' is-banner' : ''}" id="trick-msg">${esc(msg)}</p>${why ? `<p class="trick__why" id="trick-why">${esc(why)}</p>` : ''}${stepsHtml(vm)}${!t && !vm.frame ? recapHtml(vm) : ''}</div>`;
}

function centreHtml(vm) {
  const b = vm.board;
  if (b.phase === 'over') return `${statusHtml(vm)}<div class="trick"><p class="trick__title">Game over</p>${recapHtml(vm)}</div>`;
  return `${statusHtml(vm)}${trickHtml(vm)}`;
}

// ---------- the hand ----------

export function handHtml(vm) {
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
    if (legal && hint && hint.kind === 'follow') {
      mark = `<span class="card__hint ${hint.wins ? 'is-win' : 'is-lose'}" aria-hidden="true">${hint.wins ? '&#10003;' : '&#10007;'}</span>`;
      hintSr = hint.wins ? ' (would win the trick as it stands)' : ' (would not win)';
    } else if (legal && hint && hint.kind === 'lead') {
      mark = `<span class="card__hint ${hint.feeds ? 'is-lose' : 'is-win'}" aria-hidden="true">${hint.feeds ? '&#10007;' : '&#10003;'}</span>`;
      hintSr = hint.pandaReply ? (hint.feeds ? ` (the panda answers with ${cardName(hint.pandaReply)}, which beats it)` : ` (the panda answers with ${cardName(hint.pandaReply)}, which does not beat it)`) : ' (the panda sits out)';
    }
    const title = !vm.myTurn ? `${cardName(card)}: wait for your turn` : (reason || `Play ${cardName(card)}`);
    return `<button type="button" class="${cls.join(' ')}" data-action="play" data-card="${card}" title="${esc(title)}" aria-label="${esc(cardName(card) + hintSr)}"${legal ? '' : ' aria-disabled="true"'}>${cardImg(card)}${mark}</button>`;
  }).join('');
  return `<div class="hand" role="group" aria-label="Your hand, sorted by suit" data-cols="${hand.length > 12 ? 7 : 6}">${items}</div>`;
}

/**
 * The panel for a decision that is not a card. This game has none (the card you play is the only
 * decision, R5.9), so it is empty; main.js still routes data-action="decide" if one is ever added.
 */
export function decisionHtml() {
  return '';
}

export function handBoxHtml(vm) {
  const who = vm.humanSeats.length > 1 ? `${esc(vm.names[vm.shown])}'s hand` : 'Your hand';
  if (vm.hand === null) {
    // Pass-and-play and it is not this human's decision (or nobody is human): never show a hand.
    if (vm.humanSeats.length === 0) return '';
    return `<div class="handbox handbox--hidden"><p class="handbox__title">Hands are hidden</p>${cardBackImg('handbox__back')}</div>`;
  }
  const playing = vm.myTurn && vm.state.phase === 'play';
  let legend = '';
  if (playing && vm.view.trick && vm.view.trick.ledSuit) {
    legend = '<p class="legend"><span class="hint-dot is-win">&#10003;</span> would win the trick as it stands <span class="hint-dot is-lose">&#10007;</span> would not. Dimmed cards cannot be played: hover or tap one to see why.</p>';
  } else if (playing) {
    legend = `<p class="legend legend--lead" id="leadguide">You lead: play any card. The panda answers before anyone follows: <span class="hint-dot is-win">&#10003;</span> his answer does not beat that card (or he sits out) <span class="hint-dot is-lose">&#10007;</span> his answer beats it. ${matchesTouch() ? 'Tap a card to see his answer, tap it again to play it.' : 'Hover or focus a card to see his answer on the counter.'}</p>`;
  }
  const title = `${who} <span>sorted by suit</span>`;
  return `<div class="handbox${vm.myTurn ? ' is-turn' : ''}">
    ${vm.myTurn ? decisionHtml(vm) : ''}
    <p class="handbox__title">${title}</p>
    <div class="hand-wrap">${handHtml(vm)}</div>
    ${legend}
    <p class="preview" id="preview" aria-live="polite"></p>
    <p class="note" id="note" role="status">${esc(vm.ui.note || '')}</p>
  </div>`;
}

/** Whether the device has no hover (a touch screen): decides which words the lead guide uses. */
function matchesTouch() {
  try { return typeof matchMedia === 'function' && matchMedia('(hover: none)').matches; } catch { return false; }
}

// ---------- score pad and log ----------

export function padHtml(vm) {
  const b = vm.board;
  const log = vm.state.roundLog;
  const names = vm.names;
  const rows = [];
  for (let h = 0; h < b.roundsPerGame; h++) {
    if (h < log.length && (h < b.roundNo || b.phase === 'over')) {
      const rec = log[h];
      rows.push(`<tr><th scope="row">Round ${h + 1}</th>${rec.scores.map((x, s) => `<td title="${esc(`${rec.seats[s].kept} kept, ${plural(rec.seats[s].curioCount, 'curio', 'curios')}`)}">${x}</td>`).join('')}</tr>`);
    } else if (h === b.roundNo && b.phase !== 'over') {
      rows.push(`<tr class="is-now"><th scope="row">Round ${h + 1} <small>so far</small></th>${names.map((_, s) => `<td title="Kept cards and curios so far">${b.kept[s] + b.curios[s].length * b.curioValue}</td>`).join('')}</tr>`);
    } else {
      rows.push(`<tr class="is-todo"><th scope="row">Round ${h + 1}</th>${names.map(() => '<td>&middot;</td>').join('')}</tr>`);
    }
  }
  return `<table class="pad"><caption class="sr-only">Score pad</caption>
    <thead><tr><th scope="col"></th>${names.map((n, s) => `<th scope="col" title="${esc(n)}">${avatar(s, 'pad__avatar')}<span class="pad__name">${esc(n)}</span></th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody>
    <tfoot><tr><th scope="row">Total</th>${b.totals.map((t) => `<td>${t}</td>`).join('')}</tr>
    <tr class="pad__curios"><th scope="row" title="Curios over the game: the tiebreak">Curios</th>${b.curioTotals.map((c) => `<td>${c}</td>`).join('')}</tr></tfoot></table>`;
}

export function logHtml(vm) {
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

// ---------- overlays ----------

/** Pass-and-play cover: nothing from the game is in the DOM while it is up. */
export function coverHtml(vm, seat) {
  const name = vm.names[seat];
  return `<div class="cover" id="cover" role="dialog" aria-modal="true" aria-labelledby="cover-title">
    <div class="cover__card">
      ${avatar(seat, 'cover__avatar')}
      <p class="cover__kicker">Pass the device</p>
      <h2 id="cover-title">Pass to ${esc(name)}</h2>
      <p class="cover__msg">It is your turn to play. Everyone else look away.</p>
      <button type="button" class="btn btn--primary btn--big" data-action="reveal" data-seat="${seat}">I am ${esc(name)}: show my hand</button>
    </div>
  </div>`;
}

/** The end-of-round count (R7.1, Q10): each seat's suit, kept cards, curios with their cards, score and total. */
export function roundSummaryHtml(vm, modal) {
  const ev = modal.event;
  const rec = ev.record;
  const names = vm.names;
  const cv = vm.state.params.curioValue;
  const last = vm.state.phase === 'over' && modal.roundNo === vm.state.roundLog.length - 1;
  const rows = names.map((n, s) => {
    const x = rec.seats[s];
    const suit = x.suit ? suitLabel(x.suit, 'suitlabel--small') : '<span class="muted">no suit: no points</span>';
    const first = x.firstWin ? mini(x.firstWin, 'mini mini--first') : '';
    const curioCards = x.curios.length ? `<span class="reck__curios">${x.curios.map((c) => mini(c, 'mini mini--curio')).join('')}</span>` : '';
    return `<li class="reck__row">
      <div class="reck__who">${avatar(s, 'pad__avatar')}<b>${esc(n)}</b></div>
      <div class="reck__suit">${suit}${first}<span class="reck__kept"><b>${x.kept}</b> ${x.kept === 1 ? 'card' : 'cards'} kept</span></div>
      <div class="reck__curio"><span><b>${x.curioCount}</b> ${x.curioCount === 1 ? 'curio' : 'curios'}${x.curioCount ? ` &times; ${cv}` : ''}</span>${curioCards}</div>
      <div class="reck__sum"><span class="term"><b>${x.kept}</b><small>kept</small></span><span class="op" aria-hidden="true">+</span><span class="term"><b>${x.curioCount * cv}</b><small>curios</small></span><span class="op" aria-hidden="true">=</span><span class="term term--score"><b>${ev.scores[s]}</b><small>score</small></span><span class="sr-only">${esc(`${x.kept} kept plus ${x.curioCount * cv} for curios is ${ev.scores[s]}`)}</span></div>
      <div class="reck__total">Total <b>${ev.totals[s]}</b></div>
    </li>`;
  }).join('');
  const title = `Round ${modal.roundNo + 1} of ${vm.board.roundsPerGame} is over`;
  const left = rec.counterLeft || [];
  const leftover = `<p class="end__note reck__left" id="leftover">${left.length ? `Left on the counter: ${esc(left.map(cardName).join(', '))}. ` : 'The counter is empty. '}${plural(rec.stockLeftCount, 'card', 'cards')} left in the stock and ${plural(rec.backRoomCount, 'card', 'cards')} in the back room: they score for nobody.</p>`;
  const trumpNote = rec.trump ? `Trumps were ${esc(SUIT_NAMES[rec.trump])}.` : 'The panda never won: no trumps this round.';
  return `<div class="overlay" data-overlay="round"><div class="end end--round" role="dialog" aria-modal="true" aria-labelledby="round-title">
    <p class="end__kicker">The count</p>
    <h2 id="round-title">${esc(title)}</h2>
    <ol class="reck" aria-label="Scores this round">${rows}</ol>
    ${leftover}
    <p class="end__note">Score = 1 point for each card of your suit you kept, plus ${points(cv)} for each curio. Nothing is subtracted. ${trumpNote}</p>
    <div class="end__buttons"><button type="button" class="btn btn--primary btn--big" data-action="continue" id="continue">${last ? 'See the final result' : 'Deal the next round'}</button></div>
  </div></div>`;
}

export function gameEndHtml(vm) {
  const result = vm.state.result;
  const names = vm.names;
  const winners = result.winners;
  const wName = winners.map((s) => names[s]);
  let headline;
  if (result.shared) headline = `Shared win: ${wName.slice(0, -1).join(', ')}${wName.length > 1 ? ' and ' : ''}${wName[wName.length - 1]}`;
  else headline = `${wName[0]} ${youName(wName[0]) ? 'win' : 'wins'}!`;
  const rows = result.ranking.map((r) => {
    const win = winners.includes(r.seat);
    const eq = result.ranking.filter((x) => x.rank === r.rank).length > 1 ? '=' : '';
    return `<li class="rank${win ? ' is-winner' : ''}"><span class="rank__pos">${eq}${r.rank}</span>${avatar(r.seat, 'rank__avatar')}<span class="rank__who"><b>${esc(names[r.seat])}</b>${badge(vm, r.seat)}${win ? `<i class="crown">${result.shared ? 'Shared win' : 'Winner'}</i>` : ''}</span><span class="rank__total"><b>${r.total}</b> pts <small>${plural(r.curios, 'curio', 'curios')}</small></span></li>`;
  }).join('');
  const tb = tiebreakText(result, names);
  const code = vm.state.rulesCode;
  const padRows = vm.state.roundLog.map((h, i) => `<tr><th scope="row">Round ${i + 1}</th>${h.scores.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('');
  return `<div class="overlay" data-overlay="end"><div class="end end--game" role="dialog" aria-modal="true" aria-labelledby="end-title">
    <p class="end__kicker">Game over</p>
    <h2 id="end-title">${esc(headline)}</h2>
    ${tb ? `<p class="end__tiebreak" id="tiebreak">${esc(tb)}</p>` : ''}
    <ol class="ranking" aria-label="Final ranking">${rows}</ol>
    <details class="panel"><summary>Score pad</summary><table class="pad pad--end"><thead><tr><th></th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${padRows}</tbody><tfoot><tr><th>Total</th>${result.totals.map((t) => `<td>${t}</td>`).join('')}</tr><tr class="pad__curios"><th>Curios</th>${result.curioTotals.map((c) => `<td>${c}</td>`).join('')}</tr></tfoot></table></details>
    <p class="end__rules">${code === 'std' ? 'Standard rules.' : `Playtest rules were on: ${esc(variantNote(vm.state.rules))}`}</p>
    <div class="end__buttons" id="end-buttons">
      <button type="button" class="btn btn--primary btn--big" data-action="again">Play again</button>
      <button type="button" class="btn" data-action="new">Change setup</button>
      <button type="button" class="btn btn--quiet" data-action="review">Look at the table</button>
      <button type="button" class="btn btn--quiet" data-action="open-stats">Stats</button>
    </div>
  </div></div>`;
}

export function endBarHtml(vm) {
  const result = vm.state.result;
  const w = result.winners.map((s) => vm.names[s]).join(' and ');
  return `<div class="endbar" role="status"><span><b>Game over.</b> ${esc(result.shared ? `Shared win: ${w}.` : `${w} ${youName(w) ? 'win' : 'wins'}.`)}</span><button type="button" class="btn btn--primary" data-action="again">Play again</button><button type="button" class="btn" data-action="show-end">Show result</button><button type="button" class="btn btn--quiet" data-action="open-stats">Stats</button></div>`;
}
