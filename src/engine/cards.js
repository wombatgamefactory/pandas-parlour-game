// cards.js - card ids, the deck, sorting and display names (R1.1, R1.4).
//
// A card id is a string `<suit>-<rank>`: 'umbrella-1' ... 'teapot-12'. Suits in engine order
// (umbrella, watch, pen, teapot). The deck is ranks 1..12 in four suits: 48 cards (R1.1); the row version has 1..15.
// Face assets: manifest id `card-<suit>-<rank>` (cardFace()); missing art falls back to a text chip.

import { SUITS, SUIT_ORDER, SUIT_SINGULAR, CONSTANTS } from './rules.js';

export function cardSuit(card) {
  return card.slice(0, card.indexOf('-'));
}

/** The card's rank (its number). */
export function cardValue(card) {
  return Number(card.slice(card.indexOf('-') + 1));
}

export function makeCard(suit, rank) {
  return `${suit}-${rank}`;
}

/** True if `card` is a well-formed id of a card of the deck (ranks 1..RANK_MAX), or of `ranks` ranks per suit. */
export function isCard(card, ranks = CONSTANTS.RANK_MAX) {
  if (typeof card !== 'string' || !/^[a-z]+-\d{1,2}$/.test(card)) return false;
  const s = cardSuit(card);
  const k = cardValue(card);
  return SUITS.includes(s) && k >= CONSTANTS.RANK_MIN && k <= ranks;
}

const DECKS = new Map();

/** The deck (default: CONSTANTS.DECK_RANKS = 12 ranks, 48 cards), suit order then rank. A fresh array. */
export function fullDeck(ranks = CONSTANTS.DECK_RANKS) {
  let d = DECKS.get(ranks);
  if (!d) {
    d = [];
    for (const s of SUITS) for (let r = CONSTANTS.RANK_MIN; r <= ranks; r++) d.push(makeCard(s, r));
    DECKS.set(ranks, d);
  }
  return [...d];
}

/** The deck a state or view plays with (params.deckRanks). */
export function deckOf(stateOrView) {
  return fullDeck(stateOrView.params.deckRanks);
}

/** Sort key: engine suit order, then ascending rank (R1.4). */
export function compareCards(a, b) {
  const ds = SUIT_ORDER.indexOf(cardSuit(a)) - SUIT_ORDER.indexOf(cardSuit(b));
  if (ds !== 0) return ds;
  return cardValue(a) - cardValue(b);
}

export function sortCards(cards) {
  return [...cards].sort(compareCards);
}

/** The reference simulator's card integer, suit*16 + rank (R1.4): the tie-break order of a ported bot. */
export function cardInt(card) {
  return SUITS.indexOf(cardSuit(card)) * 16 + cardValue(card);
}

/** 'pen-7' -> 'Pen 7'. */
export function cardName(card) {
  return `${SUIT_SINGULAR[cardSuit(card)]} ${cardValue(card)}`;
}

/** ['pen-3', 'teapot-4'] -> 'Pen 3 and Teapot 4'; three or more use commas. */
export function listCardNames(cards) {
  const names = cards.map(cardName);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The face asset id of a card: 'card-pen-7'. */
export function cardFace(card) {
  return `card-${card}`;
}
