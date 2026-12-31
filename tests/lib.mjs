// lib.mjs - this game's test helpers (position, play, conservation, the short card codes). The check
// harness itself (suite, roundTrip, same, throws) is the kit's, tests/kit/lib.mjs, and is re-exported
// below so a game suite keeps importing everything from './lib.mjs'.

import { createGame, applyAction, fullDeck, sortCards } from '../src/engine/index.js';

export { suite, roundTrip, same, throws } from './kit/lib.mjs';

/** Card ids from short codes: 'P10 T4' -> ['pen-10', 'teapot-4'] (U W P T = umbrella, watch, pen, teapot). */
const LETTER = { U: 'umbrella', W: 'watch', P: 'pen', T: 'teapot' };
export const cards = (s) => (s ? s.trim().split(/\s+/).map((x) => `${LETTER[x[0]]}-${x.slice(1)}`) : []);
export const card = (x) => cards(x)[0];

/**
 * A hand-built position in the middle of a round, phase 'play', no trick started. Cards not placed anywhere go to the back room
 * (as if played earlier), so every card is somewhere.
 * @param {object} o
 * @param {string[][]} o.hands     cards in hand by seat (any sizes)
 * @param {string[]} o.row         the panda's cards still to come, left to right (as many as the biggest hand)
 * @param {string} [o.trump]       the panda's suit (default pen)
 * @param {string[]} [o.pandaKept] the cards he keeps
 * @param {(string|null)[]} [o.suits]  by seat
 * @param {string[][]} [o.kept]    by seat, the first being the card they first won with
 * @param {number} [o.leader]      seat to lead (default 0)
 * @param {boolean} [o.manual]     default true: every seat is manual, so forced cards are NOT auto-played
 */
export function position({ hands, row, trump = 'pen', pandaKept = [], suits = null, kept = null, leader = 0, manual = true }) {
  const n = hands.length;
  const g = createGame({ seed: 1, players: n, firstDealer: (leader - 1 + n) % n });
  g.hands = hands.map((h) => sortCards(h));
  g.counter = [...row];
  g.stock = [];
  g.trump = trump;
  g.row = { suit: trump, kept: [...pandaKept] };
  g.suits = suits ? [...suits] : Array(n).fill(null);
  g.firstWins = (kept || Array(n).fill([])).map((k) => k[0] || null);
  g.piles = (kept || Array(n).fill([])).map((k) => k.slice(1));
  const used = new Set([...g.hands.flat(), ...g.counter, ...g.row.kept, ...g.piles.flat(), ...g.firstWins]);
  g.backRoom = fullDeck().filter((c) => !used.has(c));
  g.trickNo = g.handSize - Math.max(...hands.map((h) => h.length));
  Object.assign(g, { phase: 'play', leader, toAct: leader, trick: null, tricks: [], manualSeats: manual ? Array.from({ length: n }, (_, s) => s) : [] });
  return g;
}

/**
 * Plays actions in order, each by whoever is to act. A string is a card id or a short code ('P10'); a
 * card that the engine already auto-played (single legal option) is skipped. Returns all events.
 */
export function play(state, ...moves) {
  let events = [];
  for (const m of moves) {
    const c = /^[UWPT]\d+$/.test(m) ? card(m) : m;
    const auto = events.find((e) => e.type === 'card-played' && e.auto && !e._used && e.card === c);
    if (auto) { auto._used = true; continue; }
    events = events.concat(applyAction(state, { type: 'play', card: c }));
  }
  return events;
}

/**
 * Every card's location: returns { ok, problem }. Each of the 60 cards is in exactly one place: a hand, the current trick, the
 * panda's row, the cards he keeps, the cards set aside, a player's kept cards, or the back room.
 */
export function conservation(state) {
  const seen = new Map();
  const places = [];
  state.hands.forEach((h, s) => h.forEach((c) => places.push([c, `hand ${s}`])));
  if (state.trick) {
    state.trick.plays.forEach((p) => places.push([p.card, 'trick']));
    if (state.trick.panda) places.push([state.trick.panda, 'panda in trick']);
  }
  state.counter.forEach((c) => places.push([c, 'his row']));
  state.row.kept.forEach((c) => places.push([c, 'kept by the panda']));
  state.stock.forEach((c) => places.push([c, 'set aside']));
  state.firstWins.forEach((c, s) => { if (c) places.push([c, `first win ${s}`]); });
  state.piles.forEach((p, s) => p.forEach((c) => places.push([c, `pile ${s}`])));
  state.backRoom.forEach((c) => places.push([c, 'back room']));
  for (const [c, w] of places) {
    if (seen.has(c)) return { ok: false, problem: `${c} in ${seen.get(c)} and ${w}` };
    seen.set(c, w);
  }
  const deck = new Set(fullDeck(state.params.deckRanks));
  if (seen.size !== deck.size) {
    const missing = [...deck].filter((c) => !seen.has(c));
    return { ok: false, problem: `${seen.size} cards placed, deck has ${deck.size}; missing ${missing.slice(0, 5).join(' ')}` };
  }
  for (const c of seen.keys()) if (!deck.has(c)) return { ok: false, problem: `${c} is not in the deck` };
  if (state.trumpCard !== null && (state.trump === null || !state.trumpCard.startsWith(`${state.trump}-`))) return { ok: false, problem: 'the card that named trumps is not of the trump suit' };
  return { ok: true, problem: '' };
}
