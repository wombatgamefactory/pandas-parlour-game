// board.js - the presentation model: what the table looks like, and how it changes event by event.
//
// One call of applyAction can play the lead, the panda's reply, forced follows, win the last trick, end
// the round, deal the next one and even end the game. So the screen cannot simply draw `state` after each
// action: it would jump over the panda's play and the last trick of every round. Instead the UI keeps a
// small "board" (everything that is drawn) and walks the returned events over it, one frame per beat.
//
//   boardFromState(state, humanSeats)    the board for a live state
//   reduceBoard(board, event, ctx)       the board after one engine event (a fresh copy)
//   buildFrames(board, events, ctx)      the frames to show, in order, for one action's events
//
// No rules live here: every number comes from an event. tests/ui-node.mjs replays thousands of actions
// and requires that walking the events over the board before an action gives exactly
// boardFromState(state after the action). Pure and DOM-free: runs in Node.

const copy = (x) => JSON.parse(JSON.stringify(x));

/** Fields that only exist while a frame is on screen (excluded from the live-board equality test). */
export const TRANSIENT = ['fx', 'last', 'banner', 'steps'];

function trickFrom(t) {
  return {
    n: t.n, leader: t.leader, seats: [...t.seats], ledSuit: t.ledSuit,
    plays: t.plays.map((p) => ({ seat: p.seat, card: p.card })),
    panda: t.panda, pandaSatOut: t.pandaSatOut,
    winner: null, winningCard: null, byPanda: false, byTrump: false, done: false,
    ...(t.job ? { job: t.job, place: t.place } : {}),
  };
}

/**
 * @param {object} state        the live engine state
 * @param {number[]} humanSeats seats whose hand the UI may need to show (others get null)
 */
export function boardFromState(state, humanSeats = []) {
  return {
    n: state.n,
    rules: copy(state.rules),
    curioValue: state.params.curioValue,
    roundsPerGame: state.params.roundsPerGame,
    roundNo: state.roundNo,
    handSize: state.handSize,
    phase: state.phase,
    dealer: state.dealer,
    toAct: state.toAct,
    trickNo: state.trickNo, // completed tricks this round
    handCounts: state.hands.map((h) => h.length),
    counter: [...state.counter],
    stockCount: state.stock.length,
    trump: state.trump,
    trumpCard: state.trumpCard,
    walk: state.walk ? copy(state.walk) : null, // the walking panda: { jobs, pos }
    params: copy(state.params),
    suits: [...state.suits],
    firstWins: [...state.firstWins],
    curios: state.curios.map((c) => [...c]),
    kept: state.piles.map((p, s) => p.length + (state.firstWins[s] ? 1 : 0)),
    backRoomCount: state.backRoom.length,
    totals: [...state.totals],
    curioTotals: [...state.curioTotals],
    trick: state.trick ? trickFrom(state.trick) : null,
    hands: state.hands.map((h, s) => (humanSeats.includes(s) ? [...h] : null)),
    fx: null,
    last: null,
    banner: null,
    steps: [],
  };
}

/**
 * The board after one engine event. `ctx`:
 *   liveHands(seat)   the live state's hand for a human seat (used when a round is dealt)
 */
export function reduceBoard(board, ev, ctx = {}) {
  const b = copy(board);
  b.fx = null;
  b.banner = null;
  if (!Array.isArray(b.steps)) b.steps = [];
  const n = b.n;
  switch (ev.type) {
    case 'game-start':
      return b;
    case 'round-start':
      b.roundNo = ev.roundNo;
      b.dealer = ev.dealer;
      b.handSize = ev.handSize;
      b.phase = 'play';
      b.toAct = ev.leader;
      b.trickNo = 0;
      b.handCounts = Array.from({ length: n }, () => ev.handSize);
      b.counter = [...ev.counter];
      b.stockCount = ev.stockCount;
      b.trump = null;
      b.trumpCard = null;
      b.walk = ev.walk ? copy(ev.walk) : null;
      b.suits = Array.from({ length: n }, () => null);
      b.firstWins = Array.from({ length: n }, () => null);
      b.curios = Array.from({ length: n }, () => []);
      b.kept = Array.from({ length: n }, () => 0);
      b.backRoomCount = 0;
      b.trick = null;
      b.last = null;
      b.steps = [];
      b.hands = b.hands.map((h, s) => (h === null ? null : (ctx.liveHands ? [...ctx.liveHands(s)] : [])));
      b.fx = { dealt: true };
      return b;
    case 'card-played': {
      if (ev.asLeader) {
        b.trick = {
          n: ev.trickNo, leader: ev.seat, seats: Array.from({ length: n }, (_, k) => (ev.seat + k) % n), ledSuit: ev.ledSuit, plays: [],
          panda: null, pandaSatOut: false, winner: null, winningCard: null, byPanda: false, byTrump: false, done: false,
          ...(b.walk ? { job: b.walk.jobs[b.walk.pos], place: b.walk.pos } : {}),
        };
      }
      const t = b.trick;
      if (ev.asLeader) { b.last = null; b.steps = []; }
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
    case 'panda-sits-out':
      b.trick.pandaSatOut = true;
      b.fx = { pandaSatOut: true };
      return b;
    case 'trick-won': {
      const decided = copy(b.trick);
      Object.assign(decided, { winner: ev.winner, winningCard: ev.card, byPanda: ev.byPanda, byTrump: ev.byTrump, done: true });
      decided.nextLeader = ev.nextLeader;
      b.last = { trick: decided, event: copy(ev) };
      b.steps = [];
      b.fx = { won: ev.winner };
      b.trick = null;
      b.trickNo = ev.trickNo;
      b.toAct = ev.nextLeader;
      return b;
    }
    case 'trumps-set': // straight after the deal: the round's Trump card goes down beside the counter
      b.trump = ev.suit;
      b.trumpCard = ev.card;
      b.fx = { trumps: ev.suit, trumpsEvent: copy(ev) };
      return b;
    case 'suit-set':
      b.suits[ev.seat] = ev.suit;
      if (!ev.walk) b.firstWins[ev.seat] = ev.card; // the walking panda: the first card taken is among the curios
      b.fx = { suitSet: ev.seat };
      b.steps.push(copy(ev));
      return b;
    case 'kept':
      b.kept[ev.seat] = ev.keptCount;
      b.fx = { kept: ev.seat, keptN: ev.cards.length };
      b.steps.push(copy(ev));
      return b;
    case 'curio-taken':
      b.curios[ev.seat].push(ev.card);
      b.fx = { curio: ev.seat };
      b.steps.push(copy(ev));
      return b;
    case 'back-room':
      b.backRoomCount = ev.count;
      b.fx = { backRoom: ev.cards.length };
      b.steps.push(copy(ev));
      return b;
    case 'restock':
      b.counter = [...ev.counter];
      b.stockCount = ev.stockCount;
      b.fx = { restock: ev.card };
      b.steps.push(copy(ev));
      return b;
    case 'panda-walks':
      b.walk.pos = ev.to;
      b.fx = { walked: ev.to };
      b.steps.push(copy(ev));
      return b;
    case 'no-restock':
      b.steps.push(copy(ev));
      return b;
    case 'round-end':
      b.totals = [...ev.totals];
      b.curioTotals = [...ev.curioTotals];
      b.roundNo = ev.roundNo + 1;
      b.trick = null;
      b.toAct = null;
      b.fx = { roundEnded: true };
      return b;
    case 'game-end':
      b.phase = 'over';
      b.toAct = null;
      return b;
    default:
      return b;
  }
}

/** Compares two boards ignoring transient display fields. */
export function sameBoard(a, b) {
  const strip = (x) => { const c = copy(x); for (const k of TRANSIENT) delete c[k]; return JSON.stringify(c); };
  return strip(a) === strip(b);
}

/** Events that get a beat of their own with a log line (one beat per consequence, R5.7). */
const BEATS = { 'panda-plays': 900, 'panda-sits-out': 700, 'trumps-set': 1500, 'suit-set': 800, kept: 600, 'curio-taken': 800, 'back-room': 600, restock: 700, 'no-restock': 450, 'panda-walks': 1300 };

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
        // The lead is a beat of its own (the panda answers it next); a follower's card is shown by the next beat.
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
      case 'round-end': {
        const modal = { kind: 'round', roundNo: ev.roundNo, event: copy(ev) };
        push(copy(b), { kind: 'round-end', hold: Infinity, modal });
        push(reduceBoard(b, ev, ctx), { kind: 'plain', hold: 0 });
        break;
      }
      case 'game-end':
        push(reduceBoard(b, ev, ctx), { kind: 'over', hold: 0, log: ctx.describe(ev, ctx.names), logKind: 'round' });
        break;
      default:
        if (BEATS[ev.type] !== undefined) {
          // The walking panda's card was on show before the lead, so it needs no beat or log line of its own.
          if (b.walk && ev.type === 'panda-plays') { push(reduceBoard(b, ev, ctx), { kind: ev.type, hold: 0 }); break; }
          const line = ctx.describe(ev, ctx.names);
          push(reduceBoard(b, ev, ctx), { kind: ev.type, hold: line ? BEATS[ev.type] : 0, ...(line ? { log: line, logKind: 'info' } : {}) });
        }
        break;
    }
  });
  return frames;
}
