// state.js - createGame / startGame, dealing a round (R3), and cloneState.
//
// SERIALISABILITY IS LOAD-BEARING: every state survives JSON.parse(JSON.stringify(state)) unchanged.
// Plain JSON only, null never undefined, no functions or class instances.
//
// Seats are 0..n-1 clockwise; "left of X" is (X + 1) mod n (R2.4). Who is human or bot is a UI concern
// and is NOT in the engine state. Everything "per player" is an array indexed by seat. The panda is
// not a seat (R4.1): he has no hand, no index, no score.
//
// The state, field by field (HIDDEN = never in viewFor; see view.js):
//   kind 'game', schema, seed, n, rules (resolved switches), params (deriveParams), rulesCode,
//   rng          the game's RNG stream (HIDDEN)
//   deals        fixed deals for replays and tests, or null (HIDDEN)
//   manualSeats  seats whose single-option plays are not auto-applied (the learner option)
//   firstDealer, dealer, roundNo (0-based), handSize (cards dealt to each seat this round)
//   phase        'play' | 'over'
//   toAct        the seat to play a card; null when the game is over. Never the panda.
//   leader       the leader of the current (or next) trick
//   hands        [seat][cards], kept sorted in engine order (HIDDEN except the viewer's own)
//   counter      the panda's face-up cards, in the order they arrived (R4.2; public)
//   row          the panda's cards in a row (RV3, row.js): { suit, kept: [cards] }, his suit and the cards he keeps, else null;
//                public. The counter is then his row, left to right, the stock is the cards set aside, and piles are face up
//   stock        the panda's face-down draw pile, index 0 = the top card (HIDDEN order; size public)
//   trump        the trump suit of the round, fixed at the deal (R3.1 step 5, R4.6; public)
//   trumpCard    the card on the counter that named trumps at the deal: the highest, the first turned of equals
//                (R3.1 step 5; public). A record only: the card itself is on the counter or wherever play took it.
//   suits        [seat] each seat's suit (from its first winning card) or null (R6.1; public)
//   firstWins    [seat] the first winning card, face up, or null (R6.1; public)
//   piles        [seat][cards] the other kept cards, face down (R6.2; contents HIDDEN, count public)
//   curios       [seat][cards] the panda's cards taken, face up (R6.3; public)
//   backRoom     the shared face-down pile of cards nobody keeps (R4.6, R4.7, R6.2; contents HIDDEN,
//                count public)
//   trickNo      tricks completed this round
//   trick        null between tricks; else the trick in play:
//                { n, leader, seats, ledSuit, plays: [{ seat, card }], panda: card|null,
//                  pandaSatOut: boolean, trumpAtStart: suit|null }
//                (the panda's card is set in the same applyAction as the lead, R4.3)
//   tricks       this round's completed trick records (actions.js), the public log (R10.3)
//   roundLog     one record per finished round (actions.js endRound)
//   totals       points by seat over finished rounds
//   curioTotals  curios by seat over finished rounds (the tiebreak, R8.2)
//   measures     per-game counters (emptyMeasures; spec N1)
//   result       the game result once over (scoring.js gameResult), else null

import { resolveVariants, rulesCode, deriveParams } from './rules.js';
import { makeRng, rngInt, shuffle } from './rng.js';
import { fullDeck, sortCards } from './cards.js';
import { trumpFromCounter } from './legality.js';
import { rowSuit } from './row.js';

const filled = (n, f) => Array.from({ length: n }, f);

/** Counters kept for stats, analytics and balance work, over the whole game (spec N1). */
export function emptyMeasures(n) {
  return {
    rounds: 0, // completed rounds
    tricks: 0, // completed tricks
    leaderWins: 0, // tricks won by their leader (a player)
    pandaTricks: 0, // tricks the panda won
    pandaTrumpWins: 0, // tricks the panda won with a trump (no card of the led suit)
    pandaSitOuts: 0, // tricks in which the panda played no card
    playerTrumpWins: 0, // tricks a player won with a trump when another suit was led
    trumpTieRounds: 0, // rounds in which two or more cards on the counter tied for highest at the deal
    feedingLeads: 0, // leads the panda's reply beat (a higher card of the led suit, or a trump)
    feedingLeadsPandaWon: 0, // ... of which the panda then won the trick
    curios: 0, // curios taken
    restocks: 0, // cards turned from the stock
    restocksDenied: 0, // the panda played, it was not the last trick, and the stock was empty
    stockOutRounds: 0, // rounds in which the stock ran out
    counterEmptyRounds: 0, // rounds in which the counter was empty at some lead
    zeroScoreSeatRounds: 0, // seat-rounds that scored 0
    sharedSuitRounds: 0, // rounds in which two or more seats had the same suit
    noSuitSeatRounds: 0, // seat-rounds in which a seat won no trick
    tricksWon: filled(n, () => 0), // by seat, over the game
    curiosBy: filled(n, () => 0),
    leadsBy: filled(n, () => 0),
  };
}

/**
 * Validates a fixed deal: { hands: [seat][cards], counter: [cards], stock: [cards, top first] } must
 * hold every card of the deck exactly once, with the sizes of R3.1.
 */
function checkDeal(deal, state) {
  const { n, params } = state;
  const k = params.handSize;
  if (!deal || !Array.isArray(deal.hands) || deal.hands.length !== n || deal.hands.some((h) => !Array.isArray(h) || h.length !== k)) {
    throw new Error(`A fixed deal needs ${n} hands of ${k} cards`);
  }
  if (!Array.isArray(deal.counter) || deal.counter.length !== params.counterSize) throw new Error(`A fixed deal needs a counter of ${params.counterSize} cards`);
  if (!Array.isArray(deal.stock) || deal.stock.length !== params.stockSize) throw new Error(`A fixed deal needs a stock of ${params.stockSize} cards`);
  const all = [...deal.hands.flat(), ...deal.counter, ...deal.stock];
  const deck = new Set(fullDeck(params.deckRanks));
  if (all.some((c) => !deck.has(c))) throw new Error('A fixed deal holds a card that is not in the deck');
  if (new Set(all).size !== all.length) throw new Error('A fixed deal contains a card twice');
}

/**
 * Deals round `state.roundNo` (R2.4, R2.6, R3): sets the dealer and first leader, gathers everything,
 * shuffles the deck, deals `handSize` to each seat, turns the next COUNTER_SIZE face up as the
 * counter and leaves the rest face down as the stock (top = first), then finds trumps: the suit of the
 * highest card on the counter (step 5). One shuffle per round and nothing else random (R3.4). Pushes a
 * 'round-start' and then a 'trumps-set' event when `events` is an array.
 */
export function dealRound(state, events) {
  const { n, params } = state;
  const r = state.roundNo;
  const k = params.handSize;
  state.dealer = (state.firstDealer + r) % n; // R2.4
  state.leader = (state.dealer + 1) % n; // R2.4: left of the dealer leads

  const fixed = state.deals && state.deals[r] ? state.deals[r] : null;
  let hands; let counter; let stock;
  if (fixed) {
    checkDeal(fixed, state);
    hands = fixed.hands.map((x) => [...x]);
    counter = [...fixed.counter];
    stock = [...fixed.stock];
  } else {
    const deck = shuffle(state.rng, fullDeck(params.deckRanks)); // R3.1 step 1
    hands = filled(n, (_, s) => deck.slice(s * k, (s + 1) * k)); // step 2
    counter = deck.slice(n * k, n * k + params.counterSize); // step 3
    stock = deck.slice(n * k + params.counterSize); // step 4
  }
  state.hands = hands.map((h) => sortCards(h));
  state.counter = counter;
  state.stock = stock;
  // step 5: the highest card on the counter names trumps for the round; with the row, they are the suit he has most of
  const named = params.row ? { ...rowSuit(counter), tied: [] } : trumpFromCounter(counter);
  state.trump = named ? named.suit : null;
  state.trumpCard = named ? named.card : null;
  state.row = params.row ? { suit: state.trump, kept: [] } : null; // the row: trumps are the panda's own suit
  if (named && named.tied.length) state.measures.trumpTieRounds++;
  state.suits = filled(n, () => null);
  state.firstWins = filled(n, () => null);
  state.piles = filled(n, () => []);
  state.curios = filled(n, () => []);
  state.backRoom = [];
  state.trick = null;
  state.tricks = [];
  state.trickNo = 0;
  state.handSize = k;
  state.phase = 'play';
  state.toAct = state.leader; // R3.5: the first action of a round is the lead
  if (events) {
    events.push({
      type: 'round-start', roundNo: r, roundsPerGame: params.roundsPerGame, dealer: state.dealer, leader: state.leader,
      handSize: k, counter: [...state.counter], stockCount: state.stock.length, ...(state.row ? { row: true } : {}),
    });
    // suit: trumps for the round; card: the card on the counter that named them; tied: the other cards on the counter of its number
    if (named) events.push({ type: 'trumps-set', roundNo: r, suit: named.suit, card: named.card, tied: [...named.tied], ...(state.row ? { row: true, count: named.count, level: named.level } : {}) });
  }
}

/**
 * A new game, dealt and ready for the first lead, plus the events of the start.
 * @param {object} opts
 * @param {number|string} opts.seed        drives the first dealer (if random) and every shuffle
 * @param {number} opts.players            2 to 4
 * @param {object} [opts.rules]            variant overrides (rules.js VARIANTS)
 * @param {number|null} [opts.firstDealer] seat of the first dealer; default drawn from the seed (R2.3)
 * @param {Array<{hands:string[][], counter:string[], stock:string[]}>|null} [opts.deals]
 *        fixed deals by round index (replays, tests); rounds without an entry are shuffled from the seed
 * @param {number[]} [opts.manualSeats]    seats whose single-option card plays are NOT auto-applied
 *        (learners click even a forced card). Not a rule: never in `rules` or the rules code.
 * @returns {{ state: object, events: object[] }}
 */
export function startGame(opts = {}) {
  const { seed, players: n, firstDealer = null, deals = null } = opts;
  if (seed === undefined || seed === null) throw new Error('startGame needs a seed');
  const rules = resolveVariants(opts.rules || {});
  const params = deriveParams(rules, n);
  const rng = makeRng(seed);
  let dealer0;
  if (firstDealer === null || firstDealer === undefined) dealer0 = rngInt(rng, n); // R2.3
  else if (Number.isInteger(firstDealer) && firstDealer >= 0 && firstDealer < n) dealer0 = firstDealer;
  else throw new Error(`firstDealer must be a seat 0..${n - 1} or null, got ${firstDealer}`);
  const manualSeats = Array.isArray(opts.manualSeats) ? [...new Set(opts.manualSeats)].sort((a, b) => a - b) : [];
  if (manualSeats.some((s) => !Number.isInteger(s) || s < 0 || s >= n)) throw new Error(`manualSeats must be seats 0..${n - 1}`);

  const state = {
    kind: 'game',
    schema: 1,
    seed: String(seed),
    n,
    rules,
    params,
    rulesCode: rulesCode(rules, n),
    rng,
    deals: deals ? JSON.parse(JSON.stringify(deals)) : null,
    manualSeats,
    firstDealer: dealer0,
    dealer: dealer0,
    roundNo: 0,
    handSize: 0,
    phase: 'play',
    toAct: null,
    leader: null,
    hands: filled(n, () => []),
    counter: [],
    stock: [],
    trump: null,
    trumpCard: null,
    row: null,
    suits: filled(n, () => null),
    firstWins: filled(n, () => null),
    piles: filled(n, () => []),
    curios: filled(n, () => []),
    backRoom: [],
    trickNo: 0,
    trick: null,
    tricks: [],
    roundLog: [],
    totals: filled(n, () => 0),
    curioTotals: filled(n, () => 0),
    measures: emptyMeasures(n),
    result: null,
  };
  const events = [{ type: 'game-start', players: n, firstDealer: dealer0, rules: { ...rules }, rulesCode: state.rulesCode, roundsPerGame: params.roundsPerGame, handSize: params.handSize }];
  dealRound(state, events);
  return { state, events };
}

/** startGame without the events. */
export function createGame(opts = {}) {
  return startGame(opts).state;
}

/**
 * A deep copy of a state (or of a determinised world) that applyAction can mutate without touching the
 * original. Plain JSON copied by recursion: faster than a JSON round trip.
 */
export function cloneState(x) {
  if (Array.isArray(x)) {
    const out = new Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = cloneState(x[i]);
    return out;
  }
  if (x && typeof x === 'object') {
    const out = {};
    for (const k of Object.keys(x)) out[k] = cloneState(x[k]);
    return out;
  }
  return x;
}
