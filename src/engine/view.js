// view.js - what one seat may know (R10), and the helpers a search bot builds worlds from.
//
// viewFor(state, seat) is the ONLY thing a bot receives (R10.5). It holds the seat's own hand and
// everything public: every seat's card count, the counter, the stock's SIZE, the trump suit and the
// card on the counter that named it, every seat's suit, first winning card and curios, the counts of each pile and
// of the back room, the current trick (the panda's card included), this round's completed tricks (the
// public log, R10.3), the finished rounds, the totals. Never: another seat's hand, the stock's order, a
// pile's or the back room's contents (other than what the log shows, R10.3).
//
//   viewFor(state, seat)                the view
//   legalActionsFromView(view)          the seat's legal actions, from the view alone
//   seenCards(view)                     every card face up at some point this round (R10.5 `seen`)
//   shownVoids(view)                    suits each seat has shown it lacks this round (R10.4)
//   unknownCards(view)                  cards the viewer cannot place: other hands and the stock
//   dealRespectingVoids(...)            deals a pool of unknown cards to seats, honouring voids
//   determinise(view, rng)              a complete state consistent with the view, for search bots

import { SUIT_ORDER } from './rules.js';
import { cardSuit, fullDeck, sortCards } from './cards.js';
import { legalActionsFor } from './legality.js';
import { forkRng, shuffle } from './rng.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

function copyTrick(t) {
  const c = { ...t, seats: [...t.seats], plays: t.plays.map((p) => ({ seat: p.seat, card: p.card })) };
  if (t.kept) c.kept = [...t.kept];
  if (t.toBackRoom) c.toBackRoom = [...t.toBackRoom];
  if (t.counterAfter) c.counterAfter = [...t.counterAfter];
  return c;
}

function copyMeasures(m) {
  const out = { ...m };
  for (const k of Object.keys(m)) if (Array.isArray(m[k])) out[k] = [...m[k]];
  return out;
}

function copyRoundRecord(h) {
  return { ...clone({ ...h, tricks: [] }), tricks: h.tricks.map(copyTrick) };
}

/** The view of `seat` (0..n-1). Plain JSON; a fresh copy each call. */
export function viewFor(state, seat) {
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.n) throw new Error(`viewFor needs a seat 0..${state.n - 1}, got ${seat}`);
  const v = {
    kind: 'view',
    seat,
    n: state.n,
    rules: { ...state.rules },
    params: { ...state.params },
    rulesCode: state.rulesCode,
    phase: state.phase, // 'play' | 'over'
    toAct: state.toAct,
    hand: [...state.hands[seat]],
    handCounts: state.hands.map((h) => h.length),
    counter: [...state.counter],
    stockCount: state.stock.length,
    trump: state.trump,
    trumpCard: state.trumpCard,
    row: state.row ? { suit: state.row.suit, kept: [...state.row.kept] } : null,
    ...(state.row ? { keptCards: state.piles.map((p) => [...p]) } : {}), // the piles, which are face up with the row and hidden in the earlier game
    suits: [...state.suits],
    firstWins: [...state.firstWins],
    curios: state.curios.map((c) => [...c]),
    pileCounts: state.piles.map((p) => p.length),
    kept: state.piles.map((p, s) => p.length + (state.firstWins[s] ? 1 : 0)),
    backRoomCount: state.backRoom.length,
    firstDealer: state.firstDealer,
    dealer: state.dealer,
    leader: state.leader,
    roundNo: state.roundNo,
    roundsPerGame: state.params.roundsPerGame,
    handSize: state.handSize,
    trickNo: state.trickNo,
    tricksTotal: state.handSize,
    trick: state.trick ? copyTrick(state.trick) : null,
    tricks: state.tricks.map(copyTrick),
    roundLog: state.roundLog.map(copyRoundRecord),
    totals: [...state.totals],
    curioTotals: [...state.curioTotals],
    measures: copyMeasures(state.measures),
    result: state.result ? clone(state.result) : null,
  };
  v.seen = seenCards(v);
  v.voids = shownVoids(v);
  return v;
}

/** The legal actions for the viewing seat, computed from the view alone (empty if not its turn). */
export function legalActionsFromView(view) {
  if (view.toAct !== view.seat) return [];
  return legalActionsFor(view.phase, view.hand, view.trick);
}

/**
 * Every card that has been face up this round (R10.5 `seen`): the counter now, and every card played
 * in this round's tricks (players' and the panda's, the current trick included). A card on the counter
 * at the deal or restocked is either still on the counter or was played by the panda, so this is the
 * whole set. Sorted in engine order. Works on a state too.
 */
export function seenCards(v) {
  const seen = new Set(v.counter);
  const add = (t) => { for (const p of t.plays) seen.add(p.card); if (t.panda) seen.add(t.panda); };
  for (const t of v.tricks) add(t);
  if (v.trick) add(v.trick);
  return sortCards([...seen]);
}

/**
 * Suits each seat has SHOWN it lacks this round (R10.4): a follower's card off the led suit shows a void
 * in the led suit (a trump play included). The leader never shows one; the panda has none. Voids last
 * the round (players never draw). Works on a state too.
 * @returns {string[][]} by seat, in suit order
 */
export function shownVoids(v) {
  const out = Array.from({ length: v.n }, () => new Set());
  const scan = (t) => {
    for (let i = 1; i < t.plays.length; i++) if (cardSuit(t.plays[i].card) !== t.ledSuit) out[t.plays[i].seat].add(t.ledSuit);
  };
  for (const t of v.tricks) scan(t);
  if (v.trick) scan(v.trick);
  return out.map((set) => SUIT_ORDER.filter((s) => set.has(s)));
}

/** Cards the viewer cannot place: the other seats' hands plus the stock. Sorted. */
export function unknownCards(view) {
  const known = new Set([...(view.seen || seenCards(view)), ...view.hand]);
  return fullDeck(view.params.deckRanks).filter((c) => !known.has(c));
}

/**
 * Deals `pool` (cards nobody can place) to `seats`, `need[s]` cards each, giving no seat a card of a
 * suit it has shown it lacks. Retries with fresh shuffles (the most constrained seat first on the later
 * attempts); if no deal honours every void it ignores them (should not happen for a consistent view).
 * Returns { hands, leftover }: hands by seat (empty for seats not in `seats`) and the cards nobody got.
 * @param {string[]} pool
 * @param {number[]} need   cards wanted per seat (index = seat)
 * @param {Set<string>[]} voids   per seat, suits it lacks
 * @param {{s:number}} rng
 * @param {number[]} seats  seats to deal to
 */
export function dealRespectingVoids(pool, need, voids, rng, seats, suitOf = cardSuit) {
  const n = need.length;
  for (let attempt = 0; attempt < 40; attempt++) {
    const cards = shuffle(rng, [...pool]);
    const hands = Array.from({ length: n }, () => []);
    const order = attempt < 20 ? seats : [...seats].sort((a, b) => voids[b].size - voids[a].size);
    let ok = true;
    for (const s of order) {
      for (let i = 0; i < cards.length && hands[s].length < need[s];) {
        if (voids[s].has(suitOf(cards[i]))) { i++; continue; }
        hands[s].push(cards[i]);
        cards.splice(i, 1);
      }
      if (hands[s].length < need[s]) { ok = false; break; }
    }
    if (ok) return { hands, leftover: cards };
  }
  const cards = shuffle(rng, [...pool]);
  const hands = Array.from({ length: n }, () => []);
  for (const s of seats) hands[s].push(...cards.splice(0, need[s]));
  return { hands, leftover: cards };
}

/**
 * A complete game state consistent with the view, for search bots (clone it and play on with
 * applyAction). The unknown cards are dealt uniformly to the other seats' hands (their current sizes,
 * honouring shown voids); the rest form the stock in a random order (its public size). Piles and the
 * back room are rebuilt exactly from the public log. The world's own rng is forked from `rng`; earlier
 * rounds' trick detail is dropped from roundLog (scores and totals are kept).
 */
export function determinise(view, rng) {
  const n = view.n;
  const me = view.seat;
  const unknown = unknownCards(view);
  const voids = (view.voids || shownVoids(view)).map((v) => new Set(v));
  const others = Array.from({ length: n }, (_, s) => s).filter((s) => s !== me);
  const need = Array.from({ length: n }, (_, s) => (s === me ? 0 : view.handCounts[s]));
  const dealt = dealRespectingVoids(unknown, need, voids, rng, others);
  const hands = dealt.hands;
  hands[me] = [...view.hand];
  const stock = shuffle(rng, dealt.leftover);

  const tricks = view.tricks.map(copyTrick);
  const piles = Array.from({ length: n }, () => []);
  const backRoom = [];
  for (const t of tricks) {
    if (t.keptBy !== null && t.keptBy !== undefined && t.keptBy >= 0) for (const c of t.kept) if (c !== view.firstWins[t.keptBy]) piles[t.keptBy].push(c);
    backRoom.push(...t.toBackRoom);
  }
  return {
    kind: 'game',
    schema: 1,
    seed: 'determinised',
    n,
    rules: { ...view.rules },
    params: { ...view.params },
    rulesCode: view.rulesCode,
    rng: forkRng(rng),
    deals: null,
    manualSeats: [],
    firstDealer: view.firstDealer,
    dealer: view.dealer,
    roundNo: view.roundNo,
    handSize: view.handSize,
    phase: view.phase,
    toAct: view.toAct,
    leader: view.leader,
    hands: hands.map((h) => sortCards(h)),
    counter: [...view.counter],
    stock,
    trump: view.trump,
    trumpCard: view.trumpCard,
    row: view.row ? { suit: view.row.suit, kept: [...view.row.kept] } : null,
    suits: [...view.suits],
    firstWins: [...view.firstWins],
    piles,
    curios: view.curios.map((c) => [...c]),
    backRoom,
    trickNo: view.trickNo,
    trick: view.trick ? copyTrick(view.trick) : null,
    tricks,
    roundLog: view.roundLog.map((h) => ({ ...h, tricks: [] })),
    totals: [...view.totals],
    curioTotals: [...view.curioTotals],
    measures: clone(view.measures),
    result: view.result ? clone(view.result) : null,
  };
}
