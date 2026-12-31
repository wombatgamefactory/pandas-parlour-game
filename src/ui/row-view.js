// row-view.js - the game screen's parts for the panda's cards in a row (the PANDA_ROW switch): the points on each card, his row
// with his suit and score, the players' kept cards, and the count at the end of a round. components.js calls these when
// `board.row` is set. Pure string functions, like the rest of components.js; every score comes from the engine's rowScores.

import { SUIT_NAMES, CONSTANTS, cardName, cardPoints, rowScores } from '../engine/index.js';
import { esc, cardImg, badgeImg, trumpCardImg, pileImg } from './assets.js';

const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;
/** 5 -> '+5', -5 -> '−5' (a real minus sign), 0 -> '0'. */
export const signed = (k) => (k > 0 ? `+${k}` : k < 0 ? `−${-k}` : '0');
/** A total: '−3', '4'. */
export const total = (k) => (k < 0 ? `−${-k}` : `${k}`);

/** The points on a card, drawn over the face: they are not on the printed cards. `small` (tiny cards) shows only the +5s and −5s. */
export function ptsHtml(card, small = false) {
  const p = cardPoints(card);
  if (small && p === 1) return '';
  return `<span class="pts pts--${p > 1 ? 'plus' : p < 0 ? 'minus' : 'one'}" data-pts="${p}" aria-hidden="true">${p === 1 ? '1' : signed(p)}</span>`;
}
/** What a screen reader hears after the card's name. */
export const ptsSr = (card) => (cardPoints(card) === 1 ? '' : `, worth ${signed(cardPoints(card))}`);

export const scoresOf = (b) => rowScores(b.suits, b.keptCards, b.row.kept);

/** A small kept card with its points. */
const keptMini = (c) => `<span class="mini mini--kept" title="${esc(cardName(c) + ptsSr(c))}">${cardImg(c, { alt: cardName(c) + ptsSr(c) })}${ptsHtml(c, true)}</span>`;

const suitChip = (suit, fresh, note, attrs) => (suit
  ? `<span class="schip schip--suit${fresh ? ' fx-pop' : ''}" ${attrs} data-suit="${esc(suit)}">${badgeImg(suit, 'schip__badge')}<span class="schip__name"><b>${esc(SUIT_NAMES[suit])}</b><i>${note}</i></span></span>`
  : `<span class="schip schip--suit schip--none" ${attrs}><span class="schip__name"><b>No suit yet</b><i>first win sets it</i></span></span>`);

/** What a player with no tricks scores, in words: "double the panda's 4" / "... shared by 2". */
export const noTricksText = (sc) => `double the panda's ${total(sc.panda)}${sc.sharers > 1 ? `, shared by ${sc.sharers}` : ''}`;

/** A seat's chips: the suit, the cards kept and their points; with no trick won, what that would score now. */
export function rowSeatChips(vm, s) {
  const b = vm.board;
  const fx = b.fx || {};
  const sc = scoresOf(b);
  const suit = b.suits[s];
  if (!suit) {
    return `${suitChip(null, false, '', `data-suit-seat="${s}"`)}<span class="schip schip--none-won" data-none="${s}" title="A player with no tricks at the end of the round scores double the panda's total, shared if several won none"><b>${total(sc.seats[s])}</b><i>if no tricks:<br>${esc(noTricksText(sc))}</i></span>`;
  }
  return `${suitChip(suit, fx.suitSet === s, 'suit', `data-suit-seat="${s}"`)}<span class="schip schip--curios schip--keptrow${fx.kept === s && fx.keptN ? ' fx-pop' : ''}" data-keptcards="${s}">${b.keptCards[s].map(keptMini).join('')}<b data-points="${s}">${total(sc.seats[s])}</b><i>${Math.abs(sc.seats[s]) === 1 ? 'point' : 'points'}</i></span>`;
}

/** The panda's side: his row (one place a trick, so a played card leaves its place empty), his suit, kept cards and score, and the Trump card. */
export function rowShopHtml(vm, pandaAvatar) {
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
    return `<li class="prow__slot${next ? ' is-next' : ''}" data-row="${i}" data-card="${esc(c)}" title="${esc(label)}" aria-label="${esc(label)}">${cardImg(c, { alt: '' })}${ptsHtml(c)}</li>`;
  }).join('');
  const trump = b.trump;
  const trumpFace = trump ? trumpCardImg(trump, 'slot__img') : '<span class="slot__empty">Trump card</span>';
  const pile = (kind, count, name, id, attr) => `<figure class="pile pile--${kind}"><div class="pile__card">${count ? pileImg(Math.min(count, 2), 'slot__img') : '<span class="slot__empty">Empty</span>'}</div><figcaption><b>${name}</b><span id="${id}" ${attr}="${count}">${plural(count, 'card', 'cards')}</span></figcaption></figure>`;
  return `<section class="shop shop--row area-shop" aria-label="The panda's row">
    <div class="shop__panda">${pandaAvatar()}<div class="shop__id"><b>The panda</b><small>plays second in every trick</small></div></div>
    <div class="shop__counter">
      <p class="shop__title">His cards <small>played left to right, whatever is led</small></p>
      <ol class="prow" id="prow" aria-label="The panda's cards, in the order he plays them">${slots}</ol>
    </div>
    <div class="shop__his" id="pandascore">
      ${suitChip(b.row.suit, !!fx.trumps, 'his suit: trumps', 'data-suit-seat="-1"')}
      <span class="schip schip--curios schip--keptrow${fx.kept === -1 && fx.keptN ? ' fx-pop' : ''}" data-keptcards="-1">${b.row.kept.map(keptMini).join('')}<b data-points="-1">${total(sc.panda)}</b><i>${Math.abs(sc.panda) === 1 ? 'point' : 'points'}</i></span>
      <span class="shop__double">Win no tricks and you score double this: <b>${total(CONSTANTS.ROW.TIMES * sc.panda)}</b>${sc.sharers > 1 ? `, shared if several win none` : ''}</span>
    </div>
    <div class="shop__piles">
      <figure class="pile pile--trump${trump ? ' is-set' : ''}${fx.trumps ? ' fx-pop' : ''}" data-trump="${trump ? esc(trump) : 'none'}"><div class="pile__card pile__card--trump">${trumpFace}</div><figcaption><b>Trumps</b><span id="trumpnote">${trump ? esc(SUIT_NAMES[trump]) : 'his highest card decides'}</span></figcaption></figure>
      ${b.stockCount ? pile('stock', b.stockCount, 'Set aside', 'stockcount', 'data-stock') : ''}
      ${pile('back', b.backRoomCount, 'Back room', 'backcount', 'data-backroom')}
    </div>
  </section>`;
}

/** The count at the end of a round: the panda's cards first, then each player's, or double his total. */
export function rowEndPanel(vm, modal, last, avatar, pandaAvatar) {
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
