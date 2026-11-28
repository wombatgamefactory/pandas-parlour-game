// lib.mjs - a tiny check harness shared by the suites (no framework), plus game helpers.

import { createGame, applyAction, fullDeck, sortCards } from '../src/engine/index.js';

export function suite(name) {
  let pass = 0;
  const failures = [];
  function check(label, cond, detail = '') {
    if (cond) pass++;
    else failures.push(`${label}${detail ? ` -- ${detail}` : ''}`);
  }
  function done() {
    for (const f of failures) console.log(`  FAIL ${f}`);
    console.log(`${name}: ${pass} passed, ${failures.length} failed`);
    if (failures.length) process.exitCode = 1;
    return failures.length === 0;
  }
  return { check, done };
}

export const roundTrip = (x) => JSON.parse(JSON.stringify(x));
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

/** Card ids from short codes: 'P10 T4' -> ['pen-10', 'teapot-4'] (U W P T = umbrella, watch, pen, teapot). */
const LETTER = { U: 'umbrella', W: 'watch', P: 'pen', T: 'teapot' };
export const cards = (s) => (s ? s.trim().split(/\s+/).map((x) => `${LETTER[x[0]]}-${x.slice(1)}`) : []);
export const card = (x) => cards(x)[0];

/**
 * A hand-built position in the middle of a round, phase 'play', no trick started. Cards not placed
 * anywhere go to the back room (as if played earlier), so card conservation holds.
 * @param {object} o
 * @param {number} [o.players]       default 4
 * @param {string[][]} o.hands       cards in hand by seat (any sizes)
 * @param {string[]} [o.counter]     the panda's face-up cards (default none)
 * @param {string[]} [o.stock]       the stock, top first (default none)
 * @param {string|null} [o.trump]    trump suit already set (its Trump card is `trumpCard`, default any unplaced card of it)
 * @param {string|null} [o.trumpCard]
 * @param {(string|null)[]} [o.suits]      by seat
 * @param {(string|null)[]} [o.firstWins]  by seat (default: a placeholder card of the suit is taken from the unplaced cards)
 * @param {string[][]} [o.piles]     by seat
 * @param {string[][]} [o.curios]    by seat
 * @param {number} [o.leader]        seat to lead (default 0)
 * @param {object} [o.rules]
 * @param {number} [o.trickNo]       tricks already played (default 0); the round has trickNo + hand size tricks
 * @param {boolean} [o.manual]       default true: every seat is manual, so forced cards are NOT auto-played
 */
export function position({
  players = 4, hands, counter = [], stock = [], trump = null, trumpCard = null, suits = null, firstWins = null,
  piles = null, curios = null, leader = 0, rules = {}, trickNo = 0, manual = true,
}) {
  const g = createGame({ seed: 1, players, rules, firstDealer: (leader - 1 + players) % players });
  const n = players;
  g.hands = hands.map((h) => sortCards(h));
  g.counter = [...counter];
  g.stock = [...stock];
  g.suits = suits ? [...suits] : Array(n).fill(null);
  g.piles = piles ? piles.map((p) => [...p]) : Array.from({ length: n }, () => []);
  g.curios = curios ? curios.map((p) => [...p]) : Array.from({ length: n }, () => []);
  const used = new Set([...g.hands.flat(), ...g.counter, ...g.stock, ...g.piles.flat(), ...g.curios.flat()]);
  if (trumpCard) used.add(trumpCard);
  if (firstWins) for (const c of firstWins) if (c) used.add(c);
  const spare = fullDeck(g.params.deckRanks).filter((c) => !used.has(c));
  const take = (suit) => { const i = spare.findIndex((c) => c.startsWith(`${suit}-`)); return i >= 0 ? spare.splice(i, 1)[0] : null; };
  g.trump = trump;
  g.trumpCard = trump ? (trumpCard || take(trump)) : null;
  g.trumpTrick = trump ? 1 : null;
  g.firstWins = firstWins ? [...firstWins] : g.suits.map((s) => (s ? take(s) : null));
  g.backRoom = spare;
  g.handSize = trickNo + Math.max(...g.hands.map((h) => h.length));
  g.trickNo = trickNo;
  g.phase = 'play';
  g.leader = leader;
  g.toAct = leader;
  g.trick = null;
  g.tricks = [];
  g.manualSeats = manual ? Array.from({ length: n }, (_, s) => s) : [];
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
 * Every card's location (R10.6): returns { ok, problem }. Each card of the deck in play is in exactly one
 * of the ten places: a hand, the current trick (players' cards), the panda's card in the trick, the
 * counter, the stock, the Trump card, a first winning card, a pile, a curio list, the back room.
 */
export function conservation(state) {
  const seen = new Map();
  const places = [];
  state.hands.forEach((h, s) => h.forEach((c) => places.push([c, `hand ${s}`])));
  if (state.trick) {
    state.trick.plays.forEach((p) => places.push([p.card, 'trick']));
    if (state.trick.panda) places.push([state.trick.panda, 'panda in trick']);
  }
  state.counter.forEach((c) => places.push([c, 'counter']));
  state.stock.forEach((c) => places.push([c, 'stock']));
  if (state.trumpCard) places.push([state.trumpCard, 'Trump card']);
  state.firstWins.forEach((c, s) => { if (c) places.push([c, `first win ${s}`]); });
  state.piles.forEach((p, s) => p.forEach((c) => places.push([c, `pile ${s}`])));
  state.curios.forEach((p, s) => p.forEach((c) => places.push([c, `curios ${s}`])));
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
  if (state.trump !== null && (state.trumpCard === null || !state.trumpCard.startsWith(`${state.trump}-`))) return { ok: false, problem: 'trump suit without its card on the Trump card' };
  return { ok: true, problem: '' };
}
