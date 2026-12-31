// board.js - the presentation model: what the table looks like, and how it changes event by event.
//
// One call of applyAction can play the lead, the panda's card, forced follows, win the last trick, end the round, deal the next
// one and even end the game. So the screen cannot simply draw `state` after each action: it would jump over the panda's play and
// the last trick of every round. Instead the UI keeps a small "board" (everything that is drawn) and walks the returned events
// over it, one frame per beat.
//
//   boardFromState(state, humanSeats)    the board for a live state
//   reduceBoard(board, event, ctx)       the board after one engine event (a fresh copy)
//   buildFrames(board, events, ctx)      the frames to show, in order, for one action's events
//
// No rules live here: every number comes from an event. The tests replay thousands of actions and require that walking the events
// over the board before an action gives exactly boardFromState(state after the action). Pure and DOM-free: runs in Node.

const copy = (x) => JSON.parse(JSON.stringify(x));

/** Fields that only exist while a frame is on screen (excluded from the live-board equality test). */
export const TRANSIENT = ['fx', 'last', 'banner', 'steps'];

const OPEN = { winner: null, winningCard: null, byPanda: false, byTrump: false, done: false };

/**
 * @param {object} state        the live engine state
 * @param {number[]} humanSeats seats whose hand the UI may need to show (others get null)
 */
export function boardFromState(state, humanSeats = []) {
  const t = state.trick;
  return {
    n: state.n,
    roundsPerGame: state.params.roundsPerGame,
    roundNo: state.roundNo,
    handSize: state.handSize,
    phase: state.phase,
    dealer: state.dealer,
    toAct: state.toAct,
    trickNo: state.trickNo, // completed tricks this round
    handCounts: state.hands.map((h) => h.length),
    counter: [...state.counter], // the panda's row: the cards he has not played yet
    stockCount: state.stock.length, // the cards set aside
    trump: state.trump,
    row: copy(state.row), // the panda's suit and the cards he keeps: { suit, kept }
    suits: [...state.suits],
    keptCards: state.piles.map((p, s) => [...(state.firstWins[s] ? [state.firstWins[s]] : []), ...p]), // the players' kept cards, face up
    backRoomCount: state.backRoom.length,
    totals: [...state.totals],
    trick: t ? { n: t.n, leader: t.leader, seats: [...t.seats], ledSuit: t.ledSuit, plays: copy(t.plays), panda: t.panda, ...OPEN } : null,
    hands: state.hands.map((h, s) => (humanSeats.includes(s) ? [...h] : null)),
    fx: null,
    last: null,
    banner: null,
    steps: [],
  };
}

/**
 * The board after one engine event. `ctx.liveHands(seat)` is the live state's hand for a human seat (used when a round is dealt).
 */
export function reduceBoard(board, ev, ctx = {}) {
  const b = copy(board);
  b.fx = null;
  b.banner = null;
  if (!Array.isArray(b.steps)) b.steps = [];
  const n = b.n;
  const each = (f) => Array.from({ length: n }, f);
  switch (ev.type) {
    case 'round-start':
      return {
        ...b, roundNo: ev.roundNo, dealer: ev.dealer, handSize: ev.handSize, phase: 'play', toAct: ev.leader, trickNo: 0,
        handCounts: each(() => ev.handSize), counter: [...ev.counter], stockCount: ev.stockCount, trump: null, row: { suit: null, kept: [] },
        suits: each(() => null), keptCards: each(() => []), backRoomCount: 0, trick: null, last: null, steps: [],
        hands: b.hands.map((h, s) => (h === null ? null : (ctx.liveHands ? [...ctx.liveHands(s)] : []))), fx: { dealt: true },
      };
    case 'trumps-set': // straight after the deal: the panda's suit, which is trumps
      b.trump = ev.suit;
      b.row.suit = ev.suit;
      b.fx = { trumps: ev.suit, trumpsEvent: copy(ev) };
      return b;
    case 'card-played': {
      if (ev.asLeader) {
        b.trick = { n: ev.trickNo, leader: ev.seat, seats: each((_, k) => (ev.seat + k) % n), ledSuit: ev.ledSuit, plays: [], panda: null, ...OPEN };
        b.steps = [];
      }
      const t = b.trick;
      t.plays.push({ seat: ev.seat, card: ev.card });
      b.handCounts[ev.seat]--;
      if (b.hands[ev.seat]) b.hands[ev.seat] = b.hands[ev.seat].filter((c) => c !== ev.card);
      const i = t.seats.indexOf(ev.seat);
      b.toAct = i < t.seats.length - 1 ? t.seats[i + 1] : null;
      b.last = null;
      return b;
    }
    case 'panda-plays':
      b.trick.panda = ev.card;
      b.counter = [...ev.counter];
      b.fx = { panda: ev.card };
      return b;
    case 'trick-won': {
      const decided = { ...b.trick, winner: ev.winner, winningCard: ev.card, byPanda: ev.byPanda, byTrump: ev.byTrump, done: true, nextLeader: ev.nextLeader };
      return { ...b, last: { trick: decided, event: copy(ev) }, steps: [], fx: { won: ev.winner }, trick: null, trickNo: ev.trickNo, toAct: ev.nextLeader };
    }
    case 'suit-set':
      b.suits[ev.seat] = ev.suit;
      b.keptCards[ev.seat].push(ev.card);
      b.fx = { suitSet: ev.seat };
      b.steps.push(copy(ev));
      return b;
    case 'kept': {
      const own = ev.seat === -1 ? b.row.kept : b.keptCards[ev.seat];
      own.push(...ev.cards.filter((c) => !own.includes(c)));
      b.fx = { kept: ev.seat, keptN: ev.cards.length };
      b.steps.push(copy(ev));
      return b;
    }
    case 'back-room':
      b.backRoomCount = ev.count;
      b.fx = { backRoom: ev.cards.length };
      return b;
    case 'round-end':
      return { ...b, totals: [...ev.totals], roundNo: ev.roundNo + 1, trick: null, toAct: null, fx: { roundEnded: true } };
    case 'game-end':
      return { ...b, phase: 'over', toAct: null };
    default:
      return b;
  }
}

/** Compares two boards ignoring transient display fields. */
export function sameBoard(a, b) {
  const strip = (x) => JSON.stringify(Object.keys(x).filter((k) => !TRANSIENT.includes(k)).sort().map((k) => [k, x[k]]));
  return strip(a) === strip(b);
}

/** Events that get a beat of their own with a log line: how long each stays, in ms. */
const BEATS = { 'panda-plays': 900, 'trumps-set': 1800, 'suit-set': 800, kept: 900, 'back-room': 250 };

/**
 * Frames for the events of ONE action, starting from `board` (what is on screen now).
 * A frame: { board, hold, kind, log?, logKind?, modal? }
 *   hold   ms to stay on the frame before the next one, BEFORE pacing scale (the UI multiplies);
 *          `Infinity` = wait for the player (a modal). 0 = go straight on.
 * ctx adds `names` (seat labels), `trickText(trick, event, names)` for the trick sentence and
 * `describe(ev, names)` for the other log lines.
 */
export function buildFrames(board, events, ctx) {
  const frames = [];
  let b = board;
  const push = (board2, extra) => { frames.push({ board: board2, hold: 0, kind: 'plain', ...extra }); b = board2; };
  events.forEach((ev) => {
    switch (ev.type) {
      case 'round-start':
        push(reduceBoard(b, ev, ctx), { kind: 'deal', hold: 450, log: ctx.describe(ev, ctx.names), logKind: 'round' });
        break;
      case 'card-played':
        // The lead is a beat of its own (the panda plays next); a follower's card is shown by the next beat.
        push(reduceBoard(b, ev, ctx), { kind: 'card', hold: ev.auto ? 450 : (ev.asLeader ? 520 : 0) });
        break;
      case 'trick-won': {
        // Beat 1: all the cards are down and the winner is marked; beat 2: the trick is taken.
        const decided = copy(b);
        Object.assign(decided.trick, { winner: ev.winner, winningCard: ev.card, byPanda: ev.byPanda, byTrump: ev.byTrump, done: true, nextLeader: ev.nextLeader });
        decided.banner = { winner: ev.winner, card: ev.card, byTrump: ev.byTrump };
        push(decided, { kind: 'decided', hold: 1250 });
        const nb = reduceBoard(b, ev, ctx);
        push(nb, { kind: 'resolve', hold: 500, log: ctx.trickText(nb.last.trick, ev, ctx.names), logKind: 'trick' });
        break;
      }
      case 'round-end':
        push(copy(b), { kind: 'round-end', hold: Infinity, modal: { kind: 'round', roundNo: ev.roundNo, event: copy(ev) } });
        push(reduceBoard(b, ev, ctx), { kind: 'plain', hold: 0 });
        break;
      case 'game-end':
        push(reduceBoard(b, ev, ctx), { kind: 'over', hold: 0, log: ctx.describe(ev, ctx.names), logKind: 'round' });
        break;
      default:
        if (BEATS[ev.type] !== undefined) push(reduceBoard(b, ev, ctx), { kind: ev.type, hold: BEATS[ev.type], log: ctx.describe(ev, ctx.names), logKind: 'info' });
        break;
    }
  });
  return frames;
}
