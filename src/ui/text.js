// text.js - the sentences the UI shows: trick log lines, turn prompts, hover hints, the steps after a trick, tie explanations.
// Pure functions of data (no DOM), so they run in Node tests.
//
// `names` is the per-seat label array from the controller ('Charles', 'Loretta', 'Easy bot 3' ...). A seat called "You" gets
// second-person verbs. Seat -1 is the panda.

import { SUIT_NAMES, cardSuit, cardName, listCardNames, legalActionsFromView, describeEvent, cardPoints, sumPoints } from '../engine/index.js';

const isYou = (name) => name === 'You';
const nameOf = (names, s) => (s === -1 ? 'The panda' : names[s]);
const suitName = (s) => SUIT_NAMES[s];

/** 5 -> '+5', -5 -> '−5' (a real minus sign), 0 -> '0'. */
export const signed = (k) => (k > 0 ? `+${k}` : k < 0 ? `−${-k}` : '0');
/** A total: '−3', '4'. */
export const total = (k) => (k < 0 ? `−${-k}` : `${k}`);

/** 'Alan' -> "Alan's", 'You' -> 'your'. */
export const poss = (name) => (isYou(name) ? 'your' : `${name}'s`);

/** Third-person verb to the form that agrees with the name ('wins' -> 'win' for You). */
const v = (name, third) => (isYou(name) ? third.replace(/s$/, '') : third);

/** 'Teapot 14 (+5)': a card with its points, when they are not 1. */
export const withPoints = (card) => (cardPoints(card) === 1 ? cardName(card) : `${cardName(card)} (${signed(cardPoints(card))})`);
const listWithPoints = (cards) => { const x = cards.map(withPoints); return x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`; };

/** One plain-English line for a finished trick: "Charles led Pen 1; the panda played Pen 10 and wins; Loretta followed with Pen 5." */
export function trickSentence(trick, ev, names) {
  const led = trick.ledSuit;
  const parts = [];
  trick.plays.forEach((p, i) => {
    const who = names[p.seat];
    let clause;
    if (i === 0) clause = `${who} led ${cardName(p.card)}`;
    else if (cardSuit(p.card) === led) clause = `${who} followed with ${cardName(p.card)}`;
    else clause = `${who} had no ${suitName(led)} and played ${cardName(p.card)}`;
    if (p.seat === ev.winner) clause += ` and ${v(who, 'wins')}`;
    parts.push(clause);
    if (i === 0) parts.push(`the panda played ${cardName(trick.panda)}${ev.winner === -1 ? ' and wins' : ''}`);
  });
  const s = `${parts.join('; ')}.`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The short banner under the trick: "Loretta wins with Watch 9" / "The panda wins with Pen 10 (trump)". */
export function winnerBanner({ winner, card, byTrump }, names) {
  const who = nameOf(names, winner);
  return `${who} ${v(who, 'wins')} with ${cardName(card)}${byTrump ? ' (trump)' : ''}`;
}

/** What the human should do now, kept short so it always fits the two lines it has. `view` = the seat's view. */
export function turnPrompt(view) {
  const led = view.trick ? view.trick.ledSuit : null;
  if (led === null) return `You lead. The panda plays ${withPoints(view.counter[0])} next.`;
  const acts = legalActionsFromView(view);
  const none = !view.hand.some((c) => cardSuit(c) === led);
  if (acts.length === 1) return none ? `Your last card is ${withPoints(acts[0].card)}.` : `${withPoints(acts[0].card)} is the only card you can play.`;
  if (!none) return `${suitName(led)} were led: you must follow suit.`;
  return `You have no ${suitName(led)}: play anything.${view.hand.some((c) => cardSuit(c) === view.trump) ? ` ${suitName(view.trump)} are trumps.` : ''}`;
}

/** The sentence for the status line when a bot or another human is to act. */
export function waitingText(board, names, seatTypes) {
  if (board.phase === 'over') return 'Game over.';
  if (board.toAct === null) return '';
  const who = names[board.toAct];
  const bot = seatTypes && seatTypes[board.toAct] !== 'human';
  return `${who} ${isYou(who) ? 'are' : 'is'} ${bot ? 'thinking' : 'to play'}.`;
}

/** Hover / tap hint for a card the human may play, from previewCard(): who would win the trick, and what it is worth to them. */
export function previewText(pv, names) {
  if (!pv) return '';
  const w = nameOf(names, pv.winnerSeat);
  const who = isYou(w) ? 'you' : pv.winnerSeat === -1 ? 'the panda' : w;
  const head = pv.wins
    ? `${withPoints(pv.card)} ${pv.final ? 'wins' : 'would win'} the trick`
    : `${withPoints(pv.card)} ${pv.final ? 'loses' : 'would lose'}: ${who} ${pv.final ? v(w, 'wins') : 'would win'} with ${withPoints(pv.winnerCard)}`;
  return `${head}. It is worth ${signed(pv.points)} to ${who}${pv.final ? '' : ` so far (${pv.remaining} to play)`}.`;
}

/** The line for the end screen when the top total is shared, or ''. */
export function tiebreakText(result, names) {
  const tied = result.tiedOnTotal;
  if (tied.length < 2) return '';
  return `${tied.map((s) => names[s]).join(tied.length === 2 ? ' and ' : ', ')} tied on ${total(result.winningScore)}, so the win is shared.`;
}

/** One-line summary of the round for the log. */
export const roundEndText = (ev, names) => `Round ${ev.roundNo + 1} scores: ${ev.scores.map((x, s) => `${names[s]} ${total(x)}`).join(', ')}.`;

/** The UI's log line for an event: the engine's own line, except where the screen wants to say a little more. Public information only. */
export function describeUi(ev, names) {
  if (ev.type === 'back-room') return `${listCardNames(ev.cards)} ${ev.cards.length === 1 ? 'goes' : 'go'} to the back room.`;
  if (ev.type === 'kept') {
    const s = nameOf(names, ev.seat);
    if (!ev.cards.length) return `${s} ${v(s, 'keeps')} nothing: no card of ${ev.seat === -1 ? 'his' : poss(s)} scoring suit was played.`;
    return `${s} ${v(s, 'keeps')} ${listWithPoints(ev.cards)}: ${signed(sumPoints(ev.cards))}.`;
  }
  return describeEvent(ev, names);
}

/** The line for one consequence under the trick. A first win is short: the line above already says who won, and with what. */
export function stepText(step, names) {
  if (step.type === 'suit-set') return `First win: ${suitName(step.suit)} score for ${isYou(nameOf(names, step.seat)) ? 'you' : nameOf(names, step.seat)}.`;
  return describeUi(step, names);
}
