// describe.js - plain-English text for actions and events (log lines, button labels).
//
// Pure: takes data, returns strings. `names` is an optional per-seat label array supplied by the UI
// (e.g. ['You', 'Loretta', 'Easy bot 3']); without it seats are 'Seat 1', 'Seat 2', ... A seat called
// "You" gets second-person verbs. Every line is safe to show to the whole table: nothing names a card
// in a hand, in the stock or face down in a pile beyond what was played face up.

import { SUIT_NAMES } from './rules.js';
import { cardName, cardValue, listCardNames } from './cards.js';

export function seatName(seat, names) {
  if (seat === -1) return 'The panda';
  return names && names[seat] ? names[seat] : `Seat ${seat + 1}`;
}

/** 'wins' -> 'win' when the subject is "You". */
function verb(subject, v) {
  if (!/^You\b/.test(subject)) return v;
  if (v === 'has') return 'have';
  if (v === 'is') return 'are';
  if (v === 'takes') return 'take';
  return v.replace(/s$/, '');
}

function plural(k, one, many) {
  return `${k} ${k === 1 ? one : many}`;
}

export function describeAction(action) {
  if (!action) return '';
  if (action.type === 'play') return `Play ${cardName(action.card)}`;
  return JSON.stringify(action);
}

/**
 * One log line per event, or null for events not worth a line.
 * @param {object} ev
 * @param {string[]} [names]
 */
export function describeEvent(ev, names) {
  const who = (s) => seatName(s, names);
  switch (ev.type) {
    case 'game-start':
      return `New game for ${ev.players} players, ${plural(ev.roundsPerGame, 'round', 'rounds')}.`;
    case 'round-start': {
      const d = who(ev.dealer);
      const l = who(ev.leader);
      return `Round ${ev.roundNo + 1} of ${ev.roundsPerGame}: ${d} ${verb(d, 'deals')} ${ev.handSize} cards each, and ${ev.counter.length} face up in a row for the panda. ${ev.stockCount ? `${ev.stockCount} are set aside. ` : ''}${l} ${verb(l, 'leads')}.`;
    }
    case 'card-played': {
      const s = who(ev.seat);
      if (ev.asLeader) return `${s} ${verb(s, 'leads')} ${cardName(ev.card)}.`;
      if (ev.trump) return `${s} ${verb(s, 'has')} no ${SUIT_NAMES[ev.ledSuit]} and ${verb(s, 'trumps')} with ${cardName(ev.card)}.`;
      if (ev.offSuit) return `${s} ${verb(s, 'has')} no ${SUIT_NAMES[ev.ledSuit]} and ${verb(s, 'plays')} ${cardName(ev.card)}.`;
      return `${s} ${verb(s, 'plays')} ${cardName(ev.card)}.`;
    }
    case 'panda-plays':
      return `The panda plays ${cardName(ev.card)}.`;
    case 'trick-won': {
      const s = who(ev.winner);
      return `${s} ${verb(s, 'wins')} trick ${ev.trickNo} with ${cardName(ev.card)}.`;
    }
    case 'trumps-set': {
      const end = `so ${SUIT_NAMES[ev.suit]} are his scoring suit, and trumps for this round.`;
      if (!ev.level.length) return `The panda has ${ev.count} ${SUIT_NAMES[ev.suit]} in his row, more than any other suit, ${end}`;
      const same = [ev.suit, ...ev.level.map((x) => x.suit)].map((x) => `${ev.count} ${SUIT_NAMES[x]}`);
      const tie = ev.level.some((x) => cardValue(x.card) === cardValue(ev.card));
      return `The panda has ${same.slice(0, -1).join(', ')} and ${same[same.length - 1]}. ${cardName(ev.card)} is ${tie ? 'the first of the highest' : 'the highest'} of them, ${end}`;
    }
    case 'suit-set': {
      const s = who(ev.seat);
      return `${s} ${verb(s, 'wins')} for the first time, with ${cardName(ev.card)}: ${SUIT_NAMES[ev.suit]} are ${s === 'You' ? 'your' : 'their'} scoring suit.`;
    }
    case 'kept': {
      const s = who(ev.seat);
      if (!ev.cards.length) return `${s} ${verb(s, 'keeps')} nothing from this trick.`;
      return `${s} ${verb(s, 'keeps')} ${listCardNames(ev.cards)}.`;
    }
    case 'back-room':
      return `${plural(ev.cards.length, 'card goes', 'cards go')} to the back room.`;
    case 'round-end': {
      const scores = ev.scores.map((x, s) => `${who(s)} ${x}`).join(', ');
      return `Round ${ev.roundNo + 1} is over. Scores: ${scores}.`;
    }
    case 'game-end': {
      const names2 = ev.winners.map(who);
      if (ev.shared) return `Shared win: ${names2.join(' and ')} on ${ev.winningScore}.`;
      const w = names2[0];
      return `${w} ${verb(w, 'wins')} with ${plural(ev.winningScore, 'point', 'points')}, ${ev.margin} ahead.`;
    }
    default:
      return null;
  }
}
