// text.js - the sentences the UI shows: trick log lines, turn prompts, hover hints, the steps after a trick,
// tiebreak explanations. Pure functions of data (no DOM), so they run in Node tests. Words as the rule book:
// round, the counter, the stock, the back room, curio, your suit, the Trump card.
//
// `names` is the per-seat label array from the controller ('Charles', 'Loretta', 'Easy bot 3' ...). A seat
// called "You" gets second-person verbs. Seat -1 is the panda.

import { DEFAULT_RULES, SUIT_NAMES, SUIT_SINGULAR, cardSuit, cardName, listCardNames, legalActionsFromView, pandaReplyFor, describeEvent, JOB_NAMES, JOB_RULES, jobNow } from '../engine/index.js';

const isYou = (name) => name === 'You';
const nameOf = (names, s) => (s === -1 ? 'The panda' : names[s]);

/** 'Alan' -> "Alan's", 'You' -> 'your'. */
export function poss(name) {
  return isYou(name) ? 'your' : `${name}'s`;
}

/** Third-person verb to the form that agrees with the name ('wins' -> 'win' for You). */
function v(name, third, second) {
  return isYou(name) ? (second || third.replace(/s$/, '')) : third;
}

const suitName = (s) => SUIT_NAMES[s];
const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;

/** "Pens were led". */
export function ledText(suit) {
  return `${suitName(suit)} were led`;
}

/**
 * One plain-English line for a finished trick, e.g.
 * "Charles led Pen 1; the panda played Pen 10 and wins; Loretta followed with Pen 5; ..."
 * @param {{leader:number, ledSuit:string, plays:{seat:number, card:string}[], panda:string|null}} trick
 * @param {object} ev  the trick-won event
 */
export function trickSentence(trick, ev, names) {
  const led = trick.ledSuit;
  const parts = [];
  trick.plays.forEach((p, i) => {
    const who = names[p.seat];
    let clause;
    if (i === 0) clause = `${who} led ${cardName(p.card)}`;
    else if (cardSuit(p.card) === led) clause = `${who} followed with ${cardName(p.card)}`;
    else clause = `${who} had no ${suitName(led)} and played ${cardName(p.card)}`;
    if (p.seat === ev.winner) clause += ev.job ? ` and ${v(who, 'takes', 'take')} it` : ` and ${v(who, 'wins')}`;
    parts.push(clause);
    if (i === 0 && !ev.job) {
      if (trick.panda) parts.push(`the panda played ${cardName(trick.panda)}${ev.winner === -1 ? ' and wins' : ''}`);
      else parts.push('the panda sat out');
    }
  });
  if (ev.job) parts.unshift(`${JOB_NAMES[ev.job]}: the panda played ${cardName(trick.panda)}${ev.winner === -1 ? ' and keeps it' : ''}`);
  const s = `${parts.join('; ')}.`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The short banner under the trick: "Loretta wins with Watch 9" / "The panda wins with Pen 10". */
export function winnerBanner(banner, names) {
  const who = nameOf(names, banner.winner);
  if (banner.job) return banner.winner === -1 ? `The panda keeps his ${cardName(banner.panda)}` : `${who} ${v(who, 'takes', 'take')} the panda's ${cardName(banner.panda)} with ${cardName(banner.card)}`;
  const trump = banner.byTrump ? ' (trump)' : '';
  return `${who} ${v(who, 'wins')} with ${cardName(banner.card)}${trump}`;
}

/** Why that card won (R5.5): the highest trump if any was played, otherwise the highest card of the led suit. */
export function whyText(card, ledSuit, byTrump, byPanda, job = null, inRunning = 2) {
  if (job === 'lowest') return `${cardName(card)} is the lowest ${SUIT_SINGULAR[ledSuit]} in the trick${byPanda ? ', and the panda\'s card counts too' : ''}.`;
  if (job === 'second') return inRunning > 1 ? `${cardName(card)} comes second in the trick${byPanda ? ', and the panda\'s card counts too' : ''}.` : `${cardName(card)} is the only card in the running, so it counts as second best.`;
  const tail = byPanda ? ', and the panda\'s card counts like any other' : '';
  if (byTrump) return `${cardName(card)} is the highest trump in the trick${tail}.`;
  return `${cardName(card)} is the highest ${SUIT_SINGULAR[ledSuit]} in the trick${tail}.`;
}

/** What the panda will answer a lead of `suit` with, from a view: "the panda answers with Pen 10" / "the panda sits out". */
export function pandaAnswerText(view, suit) {
  const reply = pandaReplyFor(view, suit);
  return reply ? `the panda answers with ${cardName(reply)}` : 'the panda sits out';
}

/** What the human should do now, as a sentence. `view` = the seat's view. */
export function turnPrompt(view) {
  const t = view.trick;
  const hand = view.hand;
  const acts = legalActionsFromView(view);
  const led = t ? t.ledSuit : null;
  if (led === null && view.walk) return `You lead: play any card. The panda is playing ${cardName(view.counter[view.walk.pos])}, and ${JOB_RULES[jobNow(view)]}.`;
  if (led === null) return 'You lead. Play any card: the panda answers it at once, from his counter, then everyone else must follow its suit if they can.';
  const follow = hand.filter((c) => cardSuit(c) === led);
  if (follow.length) {
    if (acts.length === 1) return `${ledText(led)}. ${cardName(acts[0].card)} is the only card you can play.`;
    return `${ledText(led)}. You hold ${suitName(led)}, so you must follow suit.`;
  }
  if (acts.length === 1) return `${ledText(led)} and you have none. ${cardName(acts[0].card)} is your last card, so you play it.`;
  if (view.walk && t.job === 'lowest') return `${ledText(led)} and you have none. Play anything: only a ${SUIT_SINGULAR[led]} can take his card here, but a bell still moves the panda.`;
  if (view.trump && hand.some((c) => cardSuit(c) === view.trump)) return `${ledText(led)} and you have none. Play anything. ${suitName(view.trump)} are trumps: they beat every other suit.`;
  return `${ledText(led)} and you have none. Play anything: a card of another suit cannot win this trick.`;
}

/** The sentence for the status line when a bot or another human is to act. */
export function waitingText(board, names, seatTypes) {
  if (board.phase === 'over') return 'Game over.';
  if (board.toAct === null) return '';
  const who = names[board.toAct];
  const bot = seatTypes && seatTypes[board.toAct] !== 'human';
  return `${who} ${isYou(who) ? 'are' : 'is'} ${bot ? 'thinking' : 'to play'}.`;
}

/** "1 point" / "3 points". */
export const points = (k) => `${k} point${k === 1 ? '' : 's'}`;

/** The same hint in the walking-panda game: who would get his card as it stands, and where the bells would take him. */
function walkPreview(pv, names) {
  const w = pv.walk;
  const his = cardName(w.card);
  const who = nameOf(names, pv.winnerSeat);
  let first;
  if (pv.winnerSeat === -1) first = `the panda ${pv.final ? 'keeps' : 'would keep'} his ${his}`;
  else if (pv.wins) first = `${isYou(who) ? 'you' : who} ${pv.final ? v(who, 'takes', 'take') : 'would take'} the panda's ${his}`;
  else first = `${isYou(who) ? 'you' : who} ${pv.final ? v(who, 'takes', 'take') : 'would take'} the panda's ${his} with ${cardName(pv.winnerCard)}`;
  const still = pv.final ? '' : ` as it stands (${pv.remaining} still to play)`;
  if (w.last) return `${cardName(pv.card)}: ${first}${still}.`;
  const bells = w.bells === 0 ? 'No bells, so he would stay' : `${plural(w.bells, 'bell', 'bells')}${pv.final ? '' : ' so far'}: he would walk to ${JOB_NAMES[w.jobTo]}${w.cardTo ? ` with ${cardName(w.cardTo)}` : ''}`;
  return `${cardName(pv.card)}: ${first}${still}. ${bells}.`;
}

/** Hover / tap hint for a card the human may play, from previewCard(). */
export function previewText(pv, names) {
  if (!pv) return '';
  const name = cardName(pv.card);
  if (pv.walk) return walkPreview(pv, names);
  const ahead = (() => {
    if (pv.winnerSeat === null || pv.winnerSeat === undefined) return '';
    const w = nameOf(names, pv.winnerSeat);
    if (pv.winnerSeat === pv.seat) return ` ${isYou(names[pv.seat]) ? 'You' : names[pv.seat]} would be ahead as it stands.`;
    return ` ${w} ${isYou(w) ? 'are' : 'is'} ahead as it stands with ${cardName(pv.winnerCard)}.`;
  })();
  if (pv.kind === 'lead') {
    const led = suitName(cardSuit(pv.card));
    if (!pv.pandaReply) return `${name}: you lead ${led}, and the panda sits out.${ahead}`;
    return `${name}: you lead ${led}, and the panda answers with ${cardName(pv.pandaReply)}${pv.feeds ? ', which beats it' : ', which does not beat it'}.${ahead}`;
  }
  const trumpNote = pv.trump ? ' It is a trump, so it beats every other suit.' : '';
  if (pv.wins) {
    if (pv.final) return `${name} wins the trick.${trumpNote}`;
    return `${name} would win the trick as it stands; ${pv.remaining} still to play.${trumpNote}`;
  }
  const w = nameOf(names, pv.winnerSeat);
  if (pv.final) return `${name} loses: ${w} ${v(w, 'wins')} with ${cardName(pv.winnerCard)}.`;
  return `${name} would not win as it stands (${w} ${isYou(w) ? 'are' : 'is'} ahead with ${cardName(pv.winnerCard)}; ${pv.remaining} still to play).${trumpNote}`;
}

/** Players who share a total, grouped: [[seat, seat], ...] only groups of two or more. */
export function tiedGroups(result) {
  const byTotal = new Map();
  for (const r of result.ranking) {
    if (!byTotal.has(r.total)) byTotal.set(r.total, []);
    byTotal.get(r.total).push(r.seat);
  }
  return [...byTotal.values()].filter((g) => g.length > 1);
}

/**
 * The tiebreak explanation for the end screen (R8.2): most curios over the game, then a shared win. It
 * names only players tied on the top total, or returns '' when nobody was tied at the top.
 */
export function tiebreakText(result, names) {
  const tied = result.tiedOnTotal;
  if (tied.length < 2) return '';
  const label = (s) => names[s];
  const join = (seats) => (seats.length === 1 ? label(seats[0]) : seats.length === 2 ? `${label(seats[0])} and ${label(seats[1])}` : `${seats.slice(0, -1).map(label).join(', ')} and ${label(seats[seats.length - 1])}`);
  const head = `${join(tied)} tied on ${result.winningScore}.`;
  const counts = `Curios over the game: ${tied.map((s) => `${label(s)} ${result.curioTotals[s]}`).join(', ')}.`;
  if (result.shared && !result.tiebreakUsed) return `${head} ${counts} Still level, so the win is shared.`;
  if (result.tiebreakUsed) {
    const w = result.winners;
    return `${head} Tiebreak: most curios. ${counts} ${join(w)} ${w.length > 1 ? 'share the win' : (isYou(label(w[0])) ? 'win' : 'wins')}.`;
  }
  return head;
}

/** One-line summary of the round for the log. */
export function roundEndText(ev, names) {
  const scores = ev.scores.map((x, s) => `${names[s]} ${x}`).join(', ');
  return `Round ${ev.roundNo + 1} scores: ${scores}.`;
}

// ---------- the trick log and the steps after a trick ----------

/**
 * The UI's log line for an event: the engine's own line, except where the screen wants to say a little
 * more (a seat's suit, what goes to the back room). Public information only.
 */
export function describeUi(ev, names) {
  const who = (s) => nameOf(names, s);
  if (ev.type === 'suit-set' && !ev.walk) {
    const s = who(ev.seat);
    return `${s} ${v(s, 'wins')} for the first time: ${cardName(ev.card)} stays face up, and ${suitName(ev.suit)} are ${poss(s)} suit${isYou(s) ? ': what you came in for' : ''}.`;
  }
  if (ev.type === 'back-room') {
    return `${listCardNames(ev.cards)} ${ev.cards.length === 1 ? 'goes' : 'go'} to the back room.`;
  }
  if (ev.type === 'kept' && ev.cards.length) {
    const s = who(ev.seat);
    return `${s} ${v(s, 'keeps')} ${listCardNames(ev.cards)} (${ev.keptCount} kept this round).`;
  }
  return describeEvent(ev, names);
}

/**
 * The line for one consequence step under the trick, with why it happened.
 * ctx: { names, winner (seat or -1), suits (by seat), curioValue }
 */
export function stepText(step, ctx) {
  const { names, winner, suits, curioValue } = ctx;
  const who = (s) => nameOf(names, s);
  switch (step.type) {
    case 'curio-taken': {
      const s = who(step.seat);
      if (ctx.walks) return `${s} ${v(s, 'takes', 'take')} the panda's ${cardName(step.card)}.`;
      return `${s} ${v(s, 'takes')} the panda's ${cardName(step.card)} as a curio: ${points(curioValue)}, whatever its suit.`;
    }
    case 'back-room': {
      const cards = listCardNames(step.cards);
      const verbForm = step.cards.length === 1 ? 'goes' : 'go';
      if (ctx.walks) return `${cards} ${verbForm} to the back room.`;
      if (winner === -1) return `${cards} ${verbForm} to the back room: nobody keeps cards when the panda wins.`;
      const s = who(winner);
      const suit = suits[winner];
      return `${cards} ${verbForm} to the back room: ${step.cards.length === 1 ? 'it is' : 'they are'} not ${poss(s)} suit${suit ? ` (${suitName(suit)})` : ''}.`;
    }
    case 'kept': {
      const s = who(step.seat);
      if (!step.cards.length) return `${s} ${v(s, 'keeps')} nothing from this trick: no card of ${poss(s)} suit was played.`;
      return `${s} ${v(s, 'keeps')} ${listCardNames(step.cards)}: ${step.cards.length === 1 ? 'it is' : 'they are'} of ${poss(s)} suit. ${step.keptCount} kept this round.`;
    }
    default:
      return describeUi(step, names);
  }
}

/** The Playtest switches that are not at standard, in words: "the panda never trumps; curios are worth 3." */
export function variantNote(rules) {
  const r = { ...DEFAULT_RULES, ...rules };
  if (r.PANDA_WALKS === 'on') return 'the walking panda, a new version.';
  const parts = [];
  if (r.PANDA_TRUMPS === 'off') parts.push('the panda never trumps');
  if (String(r.CURIO) !== '2') parts.push(`curios are worth ${r.CURIO}`);
  return parts.length ? `${parts.join('; ')}.` : '';
}
