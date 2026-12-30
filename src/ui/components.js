// components.js - HTML string builders for the game screen: the panda's side of the table (the counter, the
// stock, the Trump card, the back room), the seats, the staged trick with the steps that follow it, the hand
// with its reply guide, the score pad and the log, and the bodies of the kit's deal-end and game-end frames (the
// count at the end of a round, a ranking row's total, the final score pad). The pass-and-play cover, the frames
// themselves and the end bar are the kit's (src/kit/overlays.js). Pure string functions of a view-model `vm` (the
// kit's, plus this game's additions from vm-extra.js); no DOM access, no game logic: every rule answer comes from
// the engine through the board, the preview and the view.
//
// vm = { board, names, types, humanSeats, me, shown, hand, reasons, hints, myTurn, leading, replies, view,
//        ui, log, state (a public slice: phase, rules, params, roundLog, tricks, result), frame ({ kind } or null) }
//
// The table in short:
//   * the panda's side runs along the top: his avatar, the counter (up to four face-up cards; when you are to
//     lead, each card says which suits it would answer), the stock (a face-down pile and its size), the Trump
//     card (the one of the four that shows the round's trump suit, put down straight after the deal, with the
//     suit named and the card that decided it) and the back room (a face-down pile and its size);
//   * every seat shows its cards in hand, its suit (once set) with the first winning card face up, the cards it
//     has kept, its curios face up, this round's points so far and its total;
//   * the trick is staged by board.js frames: the lead, the panda's card (or "sits out"), the follows, the
//     winner and why, then each consequence as a line under the trick (a first win, what is kept, what goes
//     to the back room, the curio, the restock). Straight after a deal one frame says which card on the counter
//     is highest and so which suit is trumps.

import { SUIT_NAMES, SUIT_ANIMALS, DISPLAY_SUIT_ORDER, CONSTANTS, cardSuit, cardValue, cardName, describeEvent, JOB_NAMES, JOB_RULES, bellsOn, countBells, cardWorth, cardKey, curioPoints } from '../engine/index.js';
import { esc, cardImg, cardBackImg, badgeImg, iconImg, pileImg, trumpCardImg, img, avatarId, PANDA_AVATAR } from './assets.js';
import { turnPrompt, waitingText, winnerBanner, whyText, stepText, points } from './text.js';

export { esc };

/** The bell on a low card, in the walking-panda game only: it is not on the printed face, so it is drawn over it. */
const BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a2 2 0 0 0-2 2v.6A6.5 6.5 0 0 0 5.5 11v5L3.5 18.5v1h17v-1L18.5 16v-5A6.5 6.5 0 0 0 14 4.6V4a2 2 0 0 0-2-2zM9.5 20.5a2.5 2.5 0 0 0 5 0z"/></svg>';
const bellOn = (vm, card) => (vm.board.walk && bellsOn(card) ? `<span class="bell" title="A bell: it walks the panda on one place">${BELL}</span>` : '');
const bellSr = (vm, card) => (vm.board.walk && bellsOn(card) ? ', with a bell' : '');
/** One player's points this round so far. */
const pointsSoFar = (b, s) => b.kept[s] + curioPoints(b.params, b.suits[s], b.curios[s]);
/** The drawing on a job card: who gets the panda's card. */
const JOB_ART = { best: '<i>1</i><i></i><i></i>', lowest: '<i></i><i></i><i>1</i>', second: '<i></i><i>1</i><i></i>' };
const jobBars = (job) => `<span class="jobbars jobbars--${job}" aria-hidden="true">${JOB_ART[job].replace('>1<', '>&#9733;<')}</span>`;
const JOB_SHORT = { best: 'highest takes it', lowest: 'lowest takes it', second: 'second takes it' };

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

export function avatar(s, cls = 'seat__avatar') {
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

/**
 * The counter: always four slots, the cards in display order. `vm.replies` (when you lead) says which suits each answers.
 * `data-turned` is each card's place in the order the cards came onto the counter (0 = the first turned), which is what
 * decides a tie for the highest card at the deal.
 */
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
    items.push(`<li class="counter__card" data-counter="${esc(c)}" data-turned="${b.counter.indexOf(c)}">${cardImg(c, { alt: cardName(c) })}${note}</li>`);
  }
  if (b.fx && b.fx.panda) items.push(`<li class="counter__ghost" aria-hidden="true"><span>played</span></li>`);
  while (items.length < slots) items.push('<li class="counter__slot" aria-hidden="true"></li>');
  return `<ol class="counter" id="counter" aria-label="The counter: the panda's face-up cards">${items.join('')}</ol>`;
}

function pileSlot(kind, count, title, sub, extra = '') {
  const card = count ? `${pileImg(Math.min(count, 3), 'slot__img')}<span class="count" aria-hidden="true">${count}</span>` : '<span class="slot__empty">Empty</span>';
  return `<figure class="pile pile--${kind}${extra}"><div class="pile__card">${card}</div><figcaption><b>${esc(title)}</b><span>${sub}</span></figcaption></figure>`;
}

/** The walking panda's ring: six jobs, each with its card. On a phone the second row runs backwards, so the ring reads clockwise. */
function ringHtml(vm) {
  const b = vm.board;
  const { jobs, pos } = b.walk;
  const items = jobs.map((job, i) => {
    const here = i === pos;
    const c = b.counter[i];
    const face = c ? `${cardImg(c, { alt: '' })}${bellOn(vm, c)}` : '<span class="counter__ghost"><span>played</span></span>';
    const label = `Place ${i + 1}: ${JOB_NAMES[job]}, ${JOB_RULES[job]}. ${c ? cardName(c) + bellSr(vm, c) : 'His card is in the trick'}.${here ? ' The panda is here.' : ''}`;
    return `<li class="place place--${job}${here ? ' is-here' : ''}${b.fx && b.fx.walked === i ? ' fx-pop' : ''}" data-place="${i}" data-job="${job}"${c ? ` data-counter="${esc(c)}"` : ''} aria-label="${esc(label)}" title="${esc(label)}">
        <span class="place__job">${jobBars(job)}<b>${esc(JOB_NAMES[job])}</b><small>${JOB_SHORT[job]}</small></span>
        <span class="place__card">${face}${here ? pandaAvatar('place__panda') : ''}</span>
      </li>`;
  }).join('');
  return `<ol class="ring" id="ring" aria-label="The panda's six jobs, in a ring">${items}</ol>`;
}

/** The panda's side: his avatar, the counter, the stock, the Trump card and the back room. */
export function shopHtml(vm) {
  const b = vm.board;
  const fx = b.fx || {};
  const trumpSet = !!b.trump;
  const sit = vm.leading ? [...vm.replies].filter(([, c]) => !c).map(([s]) => s) : [];
  const sitNote = sit.length ? `<span class="shop__sit" id="sitnote">He would sit out for ${sit.map((s) => suitLabel(s, 'suitlabel--small')).join(' and ')}.</span>` : '';
  // The round's Trump card. Between the deal and the frame that names trumps the place is empty for a moment.
  const trumpSub = trumpSet ? `Trumps: ${suitLabel(b.trump, 'suitlabel--small')}` : 'the highest card decides';
  const trumpFrom = trumpSet && b.trumpCard ? `<small class="pile__from" id="trumpfrom" data-trump-from="${esc(b.trumpCard)}" title="${esc(`${cardName(b.trumpCard)} was the highest card on the counter at the deal`)}">from ${esc(cardName(b.trumpCard))}</small>` : '';
  const trumpFace = trumpSet ? trumpCardImg(b.trump, 'slot__img') : '<span class="slot__empty">Trump card</span>';
  const trump = `<figure class="pile pile--trump${trumpSet ? ' is-set' : ''}${fx.trumps ? ' fx-pop' : ''}" data-trump="${trumpSet ? esc(b.trump) : 'none'}"><div class="pile__card pile__card--trump">${trumpFace}</div><figcaption><b>Trump card</b><span id="trumpnote">${trumpSub}</span>${trumpFrom}</figcaption></figure>`;
  if (b.walk) {
    return `<section class="shop shop--walk area-shop" aria-label="The walking panda" data-pos="${b.walk.pos}">
    <div class="shop__panda">${pandaAvatar()}<div class="shop__id"><b>The panda</b><small>plays the card where he stands</small></div></div>
    <div class="shop__counter">
      <p class="shop__title">His jobs <small>each bell in a trick walks him on one</small></p>
      ${ringHtml(vm)}
    </div>
    <div class="shop__piles">
      ${pileSlot('stock', b.stockCount, 'Stock', `<span id="stockcount" data-stock="${b.stockCount}">${plural(b.stockCount, 'card', 'cards')}</span>, face down`, fx.restock ? ' fx-pop' : '')}
      ${trump}
      ${pileSlot('back', b.backRoomCount, 'Back room', `<span id="backcount" data-backroom="${b.backRoomCount}">${plural(b.backRoomCount, 'card', 'cards')}</span>, face down`, fx.backRoom ? ' fx-pop' : '')}
    </div>
  </section>`;
  }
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
  const roundPts = pointsSoFar(b, s);
  const suitChip = suit
    ? `<span class="schip schip--suit${fx.suitSet === s ? ' fx-pop' : ''}" data-suit-seat="${s}" data-suit="${esc(suit)}" title="${esc(`${poss(name)} suit: what ${youName(name) ? 'you' : name} came in for`)}">${badgeImg(suit, 'schip__badge')}<span class="schip__name"><b>${esc(SUIT_NAMES[suit])}</b><i>${youName(name) ? 'your suit' : 'suit'}</i></span>${b.firstWins[s] ? mini(b.firstWins[s], 'mini mini--first') : ''}</span>`
    : `<span class="schip schip--suit schip--none" title="${b.walk ? 'No card from the panda yet: no suit' : 'No win yet this round: no suit'}"><span class="schip__name"><b>No suit yet</b><i>${b.walk ? 'first card sets it' : 'first win sets it'}</i></span></span>`;
  const keptChip = b.walk ? '' : `<span class="schip schip--kept${fx.kept === s && fx.keptN ? ' fx-bump' : ''}" data-kept="${s}" title="Cards of your suit kept this round (the face-up card included): 1 point each"><b>${b.kept[s]}</b><i>kept</i></span>`;
  const curios = b.curios[s].length
    ? `<span class="schip schip--curios${fx.curio === s ? ' fx-pop' : ''}" data-curios="${s}" title="${esc(b.walk ? 'Cards taken from the panda: 3 points for each of your suit, 1 for each other' : `Curios: ${points(b.curioValue)} each`)}">${img('curio-marker', { cls: 'curio__mark', alt: '', label: '', w: 24, h: 24, fallback: '<span class="curio__mark" aria-hidden="true">&#9733;</span>' })}<i>curios</i>${b.curios[s].map((c) => mini(c, `mini mini--curio${b.walk && cardWorth(b.params, suit, c) === b.params.ownValue ? ' mini--own' : ''}`)).join('')}</span>`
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
    const trumps = b.trump ? `Trumps: ${suitLabel(b.trump, 'suitlabel--small')}` : 'Finding trumps';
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
    const isTrump = !!(t.job !== 'lowest' && trumpAtStart && idx > 0 && cardSuit(p.card) === trumpAtStart && cardSuit(p.card) !== t.ledSuit);
    if (isTrump) tags.push(['trump', 'trump']);
    if (win) tags.push(t.job ? ['wins', 'takes it'] : ['wins', 'wins']);
    if (decided && winner === -1 && nextLeader === s) tags.push(['next', 'leads next']);
    return `<li class="tplay${win ? ' is-winner' : ''}${isTrump ? ' is-trump' : ''}${decided && !win ? ' is-lost' : ''}" data-seat="${s}"><span class="tplay__card">${cardImg(p.card, { alt: cardName(p.card) })}${bellOn(vm, p.card)}</span><span class="tplay__who">${esc(names[s])}</span><span class="tplay__tags">${tags.map(([k, x]) => `<i class="mark mark--${k}">${x}</i>`).join('')}</span></li>`;
  };
  const pandaSlot = () => {
    const who = `<span class="tplay__who tplay__who--panda">${pandaAvatar('tplay__avatar')}The panda</span>`;
    if (t.plays.length === 0 && !t.job) return `<li class="tplay tplay--empty tplay--panda"><span class="tplay__slot"></span>${who}<span class="tplay__tags"></span></li>`;
    if (!t.panda) return `<li class="tplay tplay--panda is-out" data-panda="out"><span class="tplay__slot tplay__slot--out">sits out</span>${who}<span class="tplay__tags"><i class="mark">sits out</i></span></li>`;
    const win = decided && winner === -1;
    const gone = !t.job && decided && !win && vm.board.curios.some((c) => c.includes(t.panda)) ? ['curio', 'curio'] : null;
    const tags = [];
    if (win) tags.push(t.job ? ['wins', 'keeps it'] : ['wins', 'wins']);
    if (gone) tags.push(gone);
    return `<li class="tplay tplay--panda${win ? ' is-winner' : ''}${decided && !win && !t.job ? ' is-lost' : ''}${t.job ? ' is-prize' : ''}${b.fx && b.fx.panda && !t.job ? ' fx-slide' : ''}" data-panda="${esc(t.panda)}"><span class="tplay__card">${cardImg(t.panda, { alt: cardName(t.panda) })}${bellOn(vm, t.panda)}</span>${who}<span class="tplay__tags">${tags.map(([k, x]) => `<i class="mark mark--${k}">${x}</i>`).join('')}</span></li>`;
  };
  return `<ol class="tplays${recap ? ' tplays--recap' : ''}">${order.map((s, i) => (i !== 0 ? slotOf(s) : t.job ? pandaSlot() + slotOf(s) : slotOf(s) + pandaSlot())).join('')}</ol>`;
}

/** The steps after a trick, one line each, building up as the frames play (R5.7 order). */
function stepsHtml(vm) {
  const b = vm.board;
  const last = vm.frame && b.last ? b.last.trick : null;
  if (!last || !b.steps.length) return '';
  const ctx = { names: vm.names, winner: last.winner, suits: b.suits, curioValue: b.curioValue, walks: !!b.walk };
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
  const how = t.job ? (t.winner === -1 ? `kept his ${cardName(t.panda)}` : `took the panda's ${cardName(t.panda)} with ${cardName(t.winningCard)}`) : `won with ${cardName(t.winningCard)}`;
  return `<div class="recap" id="recap"><p class="recap__title">Last trick (${t.n}): <b>${esc(w)}</b> ${esc(how)}</p>${playsHtml(vm, rec, { recap: true })}</div>`;
}

export function trickHtml(vm) {
  const b = vm.board;
  const names = vm.names;
  const live = b.trick;
  const done = !live && vm.frame && b.last ? b.last.trick : null;
  // The walking panda's card is on the table before anyone leads, so an idle table shows it with the empty places.
  const dealing = !!vm.frame && ['deal', 'round-end'].includes(vm.frame.kind);
  const waiting = !live && !done && b.walk && b.toAct !== null && !dealing && b.counter[b.walk.pos]
    ? { n: b.trickNo + 1, seats: Array.from({ length: b.n }, (_, k) => (b.toAct + k) % b.n), ledSuit: null, plays: [], panda: b.counter[b.walk.pos], job: b.walk.jobs[b.walk.pos] }
    : null;
  const t = live || done || waiting;
  let title;
  if (!t) title = `Trick ${Math.min(b.trickNo + 1, b.handSize)}`;
  else if (!t.ledSuit) title = `Trick ${t.n}`;
  else title = `Trick ${t.n} &middot; <span class="led led--${t.ledSuit}">${badgeImg(t.ledSuit, 'led__badge')}${esc(`${SUIT_NAMES[t.ledSuit]} led`)}</span>`;
  let msg = '';
  let why = '';
  const dec = (live && live.done) ? live : done;
  if (dec && dec.done) {
    msg = winnerBanner({ winner: dec.winner, card: dec.winningCard, byTrump: dec.byTrump, job: dec.job, panda: dec.panda }, names);
    const inRunning = [...dec.plays.map((p) => p.card), dec.panda].filter((c) => c && cardKey(c, dec.ledSuit, b.trump) >= 0).length;
    why = whyText(dec.winningCard, dec.ledSuit, dec.byTrump, dec.winner === -1, dec.job, inRunning);
  } else if (live && live.job) {
    const k = countBells([...live.plays.map((p) => p.card), live.panda]);
    msg = `${plural(k, 'bell', 'bells')} so far.`;
  } else if (t && t.panda && t.plays.length === 1) {
    msg = `The panda answers ${cardName(t.panda)}.`;
  } else if (t && t.pandaSatOut && t.plays.length === 1) {
    msg = 'The panda sits out: nothing in his counter answers that lead.';
  } else if (!live && !done && vm.frame && vm.frame.kind === 'trumps-set' && b.fx && b.fx.trumpsEvent) {
    msg = describeEvent(b.fx.trumpsEvent, names); // the frame straight after the deal: why this suit is trumps
  } else if (!live && !done && b.toAct !== null) {
    msg = `${names[b.toAct]} ${youName(names[b.toAct]) ? 'lead' : 'leads'} the ${b.trickNo === 0 ? 'first' : 'next'} trick.`;
  }
  const body = t ? playsHtml(vm, t) : '';
  const jobLine = t && t.job ? `<p class="trick__job trick__job--${t.job}" id="trick-job">${jobBars(t.job)}<span><b>${esc(JOB_NAMES[t.job])}:</b> ${esc(JOB_RULES[t.job])}.</span></p>` : '';
  return `<div class="trick"><p class="trick__title">${title}</p>${jobLine}${body}<p class="trick__msg${dec && dec.done ? ' is-banner' : ''}" id="trick-msg">${esc(msg)}</p>${why ? `<p class="trick__why" id="trick-why">${esc(why)}</p>` : ''}${stepsHtml(vm)}${!live && !done && !vm.frame ? recapHtml(vm) : ''}</div>`;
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
    if (legal && hint && hint.walk) {
      mark = `<span class="card__hint ${hint.wins ? 'is-win' : 'is-lose'}" aria-hidden="true">${hint.wins ? '&#10003;' : '&#10007;'}</span>`;
      hintSr = hint.wins ? ' (would take his card as it stands)' : ' (would not take his card)';
    } else if (legal && hint && hint.kind === 'follow') {
      mark = `<span class="card__hint ${hint.wins ? 'is-win' : 'is-lose'}" aria-hidden="true">${hint.wins ? '&#10003;' : '&#10007;'}</span>`;
      hintSr = hint.wins ? ' (would win the trick as it stands)' : ' (would not win)';
    } else if (legal && hint && hint.kind === 'lead') {
      mark = `<span class="card__hint ${hint.feeds ? 'is-lose' : 'is-win'}" aria-hidden="true">${hint.feeds ? '&#10007;' : '&#10003;'}</span>`;
      hintSr = hint.pandaReply ? (hint.feeds ? ` (the panda answers with ${cardName(hint.pandaReply)}, which beats it)` : ` (the panda answers with ${cardName(hint.pandaReply)}, which does not beat it)`) : ' (the panda sits out)';
    }
    const title = !vm.myTurn ? `${cardName(card)}: wait for your turn` : (reason || `Play ${cardName(card)}`);
    return `<button type="button" class="${cls.join(' ')}" data-action="play" data-card="${card}" title="${esc(title)}" aria-label="${esc(cardName(card) + bellSr(vm, card) + hintSr)}"${legal ? '' : ' aria-disabled="true"'}>${cardImg(card)}${bellOn(vm, card)}${mark}</button>`;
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
  if (playing && vm.board.walk) {
    legend = `<p class="legend" id="walkguide"><span class="hint-dot is-win">&#10003;</span> would take his card as it stands <span class="hint-dot is-lose">&#10007;</span> would not. <span class="bell bell--inline">${BELL}</span> a bell walks him on one place. ${matchesTouch() ? 'Tap' : 'Hover or focus'} a card to see where he would go.</p>`;
  } else if (playing && vm.view.trick && vm.view.trick.ledSuit) {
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
      rows.push(`<tr><th scope="row">Round ${h + 1}</th>${rec.scores.map((x, s) => `<td title="${esc(`${b.walk ? '' : `${rec.seats[s].kept} kept, `}${plural(rec.seats[s].curioCount, 'curio', 'curios')}`)}">${x}</td>`).join('')}</tr>`);
    } else if (h === b.roundNo && b.phase !== 'over') {
      rows.push(`<tr class="is-now"><th scope="row">Round ${h + 1} <small>so far</small></th>${names.map((_, s) => `<td title="Points so far">${pointsSoFar(b, s)}</td>`).join('')}</tr>`);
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

// ---------- the bodies of the kit's deal-end and game-end frames ----------
// The kit writes the frames (the overlay, the kicker, the title, the Continue button, the ranking, the four end buttons);
// this game gives the contents: the count at the end of a round, what goes inside each ranking row, and the score pad.

/** The end-of-round count (R7.1, Q10): each seat's suit, kept cards, curios with their cards, score and total. For ui.dealEndPanel. */
export function dealEndPanel(vm, modal) {
  if (!modal) return null;
  const ev = modal.event;
  const rec = ev.record;
  const names = vm.names;
  const cv = vm.state.params.curioValue;
  const last = vm.state.phase === 'over' && modal.roundNo === vm.state.roundLog.length - 1;
  if (vm.state.params.walks) return walkEndPanel(vm, modal, last);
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
  const left = rec.counterLeft || [];
  const leftover = `<p class="end__note reck__left" id="leftover">${left.length ? `Left on the counter: ${esc(left.map(cardName).join(', '))}. ` : 'The counter is empty. '}${plural(rec.stockLeftCount, 'card', 'cards')} left in the stock and ${plural(rec.backRoomCount, 'card', 'cards')} in the back room: they score for nobody.</p>`;
  const trumpNote = rec.trump ? `Trumps were ${esc(SUIT_NAMES[rec.trump])}${rec.trumpCard ? `, from the ${esc(cardName(rec.trumpCard))} on the counter at the deal` : ''}.` : '';
  const html = `<ol class="reck" aria-label="Scores this round">${rows}</ol>
    ${leftover}
    <p class="end__note">Score = 1 point for each card of your suit you kept, plus ${points(cv)} for each curio. Nothing is subtracted. ${trumpNote}</p>`;
  return { kicker: 'The count', title: `Round ${modal.roundNo + 1} of ${vm.board.roundsPerGame} is over`, html, last };
}

/** The same count in the walking-panda game: his cards of your suit at 3, the others at 1. */
function walkEndPanel(vm, modal, last) {
  const ev = modal.event;
  const rec = ev.record;
  const { ownValue, otherValue } = vm.state.params;
  const rows = vm.names.map((n, s) => {
    const x = rec.seats[s];
    const own = x.curios.filter((c) => cardSuit(c) === x.suit).length;
    const rest = x.curios.length - own;
    return `<li class="reck__row">
      <div class="reck__who">${avatar(s, 'pad__avatar')}<b>${esc(n)}</b></div>
      <div class="reck__suit">${x.suit ? suitLabel(x.suit, 'suitlabel--small') : '<span class="muted">no card: no points</span>'}</div>
      <div class="reck__curio"><span class="reck__curios">${x.curios.map((c) => mini(c, `mini mini--curio${cardSuit(c) === x.suit ? ' mini--own' : ''}`)).join('')}</span></div>
      <div class="reck__sum"><span class="term"><b>${own * ownValue}</b><small>${own} &times; ${ownValue}</small></span><span class="op" aria-hidden="true">+</span><span class="term"><b>${rest * otherValue}</b><small>${rest} &times; ${otherValue}</small></span><span class="op" aria-hidden="true">=</span><span class="term term--score"><b>${ev.scores[s]}</b><small>score</small></span></div>
      <div class="reck__total">Total <b>${ev.totals[s]}</b></div>
    </li>`;
  }).join('');
  const html = `<ol class="reck" aria-label="Scores this round">${rows}</ol>
    <p class="end__note">Score = ${ownValue} points for each of the panda's cards of your suit, and ${points(otherValue)} for each other. Your suit is the suit of the first one you took. ${rec.trump ? `Trumps were ${esc(SUIT_NAMES[rec.trump])}.` : ''}</p>`;
  return { kicker: 'The count', title: `Round ${modal.roundNo + 1} of ${vm.board.roundsPerGame} is over`, html, last };
}

/** What goes inside .rank__total on the game-end frame. For ui.rankTotalHtml. */
export function rankTotalHtml(vm, entry) {
  return `<b>${entry.total}</b> pts <small>${plural(entry.curios, 'curio', 'curios')}</small>`;
}

/** The score pad on the game-end frame. For ui.scorePadHtml. */
export function scorePadHtml(vm) {
  const result = vm.state.result;
  const names = vm.names;
  const padRows = vm.state.roundLog.map((h, i) => `<tr><th scope="row">Round ${i + 1}</th>${h.scores.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('');
  return `<details class="panel"><summary>Score pad</summary><table class="pad pad--end"><thead><tr><th></th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${padRows}</tbody><tfoot><tr><th>Total</th>${result.totals.map((t) => `<td>${t}</td>`).join('')}</tr><tr class="pad__curios"><th>Curios</th>${result.curioTotals.map((c) => `<td>${c}</td>`).join('')}</tr></tfoot></table></details>`;
}
