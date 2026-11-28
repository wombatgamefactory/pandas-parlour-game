// base-policy.js - the Medium bot's whole decision, as pure functions of plain data.
//
// Medium is a decision-for-decision port of the reference heuristic ("the base policy"): no search, no
// randomness, nothing but the public information a seated player has. Hard's rollouts call this same
// module for every seat, so it takes a small context object that either a view (what a real bot sees) or a
// full state (a rollout, no viewFor per step) can supply:
//
//   ctx = { seat, hand, counter, trump, suit, params, trick, seen, voids }
//     seat    the seat deciding
//     hand    its cards
//     counter the panda's face-up cards NOW (at a lead his reply card is still on it; at a follow his card has
//             already left it and is trick.panda)
//     trump   the trump suit (set at the end of the trick that sets it, so it is also the trump of this trick)
//     suit    the seat's own suit (its first winning card's suit), or null: Medium's "mode" is set / unset
//     params  the rules in force: pandaTrumps (RV1), curioValue (RV2), deckRanks (RV3)
//     trick   null at a lead, else { ledSuit, plays: [{seat, card}], panda, seats }
//     seen    every card that has been face up this round (view.seen); read only at a lead
//     voids   per seat, the suits it has shown it lacks (view.voids); read only at a lead
//
// The policy, in words (every rank tie is broken by the card integer suit*16 + rank, suits in the order
// umbrella, watch, pen, teapot, as the engine's cardInt gives it):
//
//   LEAD   Never lead a card the panda's reply would beat, unless every card is like that. A card is "sure"
//          when the panda's reply does not beat it, no unseen card of its suit is higher, and it cannot be
//          ruffed (the suit is not "risky": trumps are set, it is not trumps, a rival has shown a void in it
//          and trumps are still unseen). With no suit yet, lead the lowest sure card of the suit held most of
//          (a curio first), else play low in another suit. With a suit, lead the lowest sure card of it
//          (a curio first), else a sure card that takes a curio, else play low in another suit.
//   FOLLOW Win with the cheapest card that wins as the trick stands if the win is worth something, else play
//          low. With no suit yet, a win is worth it only in the suit held most of. With a suit, a win is worth
//          it when it keeps a card of my suit (my own, the cards already in the trick, and the followers still
//          to play when my suit is led) or takes the panda's card (a curio, worth CURIO points). Not winning:
//          follow with the lowest card; void, dump the lowest card, keeping my suit (or the suit held most of)
//          and trumps if possible.
//
// Everything about the panda's reply and the strength of a card comes from the engine (pandaReply, cardKey,
// cardInt): this file never re-derives his rule.

import { SUITS, pandaReply, cardKey, cardInt, fullDeck } from '../engine/index.js';

const SUIT_INDEX = Object.fromEntries(SUITS.map((s, i) => [s, i]));

/** Per card: { card, s (suit index), r (rank), i (card integer suit*16 + rank) }, built once. */
const INFO = new Map();
function info(card) {
  let x = INFO.get(card);
  if (x === undefined) {
    const d = card.indexOf('-');
    x = { card, s: SUIT_INDEX[card.slice(0, d)], r: Number(card.slice(d + 1)), i: cardInt(card) };
    INFO.set(card, x);
  }
  return x;
}

/** Lexicographic comparison of two equal-length number arrays. */
function cmp(a, b) {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k];
  return 0;
}

/** The element with the smallest key (keys are total orders, so there are no ties). */
function minBy(list, key) {
  let best = null; let bestKey = null;
  for (const x of list) {
    const k = key(x);
    if (best === null || cmp(k, bestKey) < 0) { best = x; bestKey = k; }
  }
  return best;
}

/** The element with the largest key. */
function maxBy(list, key) {
  let best = null; let bestKey = null;
  for (const x of list) {
    const k = key(x);
    if (best === null || cmp(k, bestKey) > 0) { best = x; bestKey = k; }
  }
  return best;
}

function popcount(x) {
  let n = 0;
  for (let v = x >>> 0; v !== 0; v &= v - 1) n++;
  return n;
}

/** The suit held in the greatest number, then with the highest rank sum; ties go to the lower suit number. */
export function bestSuit(hand) {
  const cnt = [0, 0, 0, 0];
  const sum = [0, 0, 0, 0];
  for (const c of hand) { const x = info(c); cnt[x.s]++; sum[x.s] += x.r; }
  let best = 0;
  for (let s = 1; s < 4; s++) {
    if (cnt[s] > cnt[best] || (cnt[s] === cnt[best] && sum[s] > sum[best])) best = s;
  }
  return best;
}

const DECKS = new Map();
/** The deck in play (a shared array: never mutate it). */
function deckCards(ranks) {
  let d = DECKS.get(ranks);
  if (d === undefined) { d = fullDeck(ranks); DECKS.set(ranks, d); }
  return d;
}

/** Bit masks (bit = rank), by suit index, of the deck's cards not yet face up, and of the seat's own cards. */
function masks(ctx) {
  const seen = new Set(ctx.seen);
  const rem = [0, 0, 0, 0];
  for (const c of deckCards(ctx.params.deckRanks)) {
    if (!seen.has(c)) { const x = info(c); rem[x.s] |= 1 << x.r; }
  }
  const own = [0, 0, 0, 0];
  for (const c of ctx.hand) { const x = info(c); own[x.s] |= 1 << x.r; }
  return { rem, own };
}

/**
 * A suit is risky to lead when trumps are set, it is not trumps, a rival has shown a void in it and
 * trumps are still unseen (the lead can be ruffed). Returns four booleans by suit index.
 */
function riskyList(ctx, rem, own) {
  const none = [false, false, false, false];
  if (ctx.trump === null || ctx.trump === undefined) return none;
  const t = SUIT_INDEX[ctx.trump];
  if ((rem[t] & ~own[t]) === 0) return none;
  const out = [false, false, false, false];
  for (let s = 0; s < 4; s++) {
    if (s === t) continue;
    for (let q = 0; q < ctx.voids.length; q++) {
      if (q !== ctx.seat && ctx.voids[q].includes(SUITS[s])) { out[s] = true; break; }
    }
  }
  return out;
}

/** The card (an id) Medium leads. */
export function baseLead(ctx) {
  const hand = ctx.hand;
  if (hand.length === 1) return hand[0];
  const { rem, own } = masks(ctx);
  const risky = riskyList(ctx, rem, own);
  const mySuit = ctx.suit === null || ctx.suit === undefined ? null : SUIT_INDEX[ctx.suit];
  const reply = [undefined, undefined, undefined, undefined]; // the panda's reply by led suit index, filled when first needed
  const rows = [];
  for (const card of hand) {
    const x = info(card);
    if (reply[x.s] === undefined) reply[x.s] = pandaReply(ctx.counter, SUITS[x.s], ctx.trump, ctx.params.pandaTrumps);
    const pc = reply[x.s];
    const feeds = pc !== null && cardKey(pc, SUITS[x.s], ctx.trump) > cardKey(card, SUITS[x.s], ctx.trump);
    const k = popcount((rem[x.s] & ~own[x.s]) >>> (x.r + 1)); // unseen cards of my suit above this one
    rows.push({ x, feeds, curio: pc !== null && !feeds, k, sure: !feeds && k === 0 && !risky[x.s] });
  }
  const nf = rows.filter((w) => !w.feeds);
  const pool = nf.length ? nf : rows;
  const sures = pool.filter((w) => w.sure);
  const lowCurioFirst = (w) => [w.curio ? 0 : 1, w.x.r, w.x.i];
  const playLow = (w) => [w.k, -w.x.r, -w.x.i];
  if (mySuit === null) {
    const star = bestSuit(hand);
    const pref = sures.filter((w) => w.x.s === star);
    if (pref.length) return minBy(pref, lowCurioFirst).x.card;
    const others = pool.filter((w) => w.x.s !== star);
    return maxBy(others.length ? others : pool, playLow).x.card;
  }
  const pref = sures.filter((w) => w.x.s === mySuit);
  if (pref.length) return minBy(pref, lowCurioFirst).x.card;
  const cur = sures.filter((w) => w.curio);
  if (cur.length) return minBy(cur, (w) => [w.x.r, w.x.i]).x.card;
  const others = pool.filter((w) => w.x.s !== mySuit);
  return maxBy(others.length ? others : pool, playLow).x.card;
}

/** The card (an id) Medium follows with. `ctx.trick` holds the cards already played. */
export function baseFollow(ctx) {
  const hand = ctx.hand;
  const t = ctx.trick;
  const led = t.ledSuit;
  const ledIdx = SUIT_INDEX[led];
  const followCards = hand.filter((c) => info(c).s === ledIdx);
  const following = followCards.length > 0;
  const legal = following ? followCards : hand;
  if (legal.length === 1) return legal[0];
  const trump = ctx.trump === undefined ? null : ctx.trump;
  const mySuit = ctx.suit === null || ctx.suit === undefined ? null : SUIT_INDEX[ctx.suit];
  let cur = -1;
  for (const p of t.plays) cur = Math.max(cur, cardKey(p.card, led, trump));
  if (t.panda !== null && t.panda !== undefined) cur = Math.max(cur, cardKey(t.panda, led, trump));
  const win = legal.filter((c) => cardKey(c, led, trump) > cur).sort((a, b) => cardKey(a, led, trump) - cardKey(b, led, trump));
  let star = null;
  if (win.length) {
    if (mySuit === null) {
      star = bestSuit(hand);
      for (const c of win) if (info(c).s === star) return c;
    } else {
      const c = win[0];
      let pts = info(c).s === mySuit ? 1 : 0;
      for (const p of t.plays) if (info(p.card).s === mySuit) pts++;
      if (ledIdx === mySuit) pts += t.seats.length - 1 - t.plays.length; // followers still to play after me
      if (t.panda !== null && t.panda !== undefined) pts += ctx.params.curioValue;
      if (pts > 0) return c;
    }
  }
  if (following) return minBy(legal, (c) => [info(c).i]);
  if (mySuit === null && star === null) star = bestSuit(hand);
  const trumpIdx = trump === null ? -1 : SUIT_INDEX[trump];
  return minBy(legal, (c) => {
    const x = info(c);
    const wanted = mySuit === null ? x.s === star : x.s === mySuit;
    return [wanted ? 1 : 0, x.s === trumpIdx ? 1 : 0, x.r, x.i];
  });
}

/** The card Medium plays from a context: a lead when no card is on the table, else a follow. */
export function baseChoose(ctx) {
  const t = ctx.trick;
  return !t || t.plays.length === 0 ? baseLead(ctx) : baseFollow(ctx);
}
