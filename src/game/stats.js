// stats.js - Panda's Parlour's stats spec: its record fields, CSV columns, summary sums and its own
// section of the stats screen. The kit's stats modules (src/kit/stats-store.js and stats-view.js) write
// everything else: the record head and tail, the seat columns, the common tables, the store.
// This file is imported by port.js; it may import src/kit/stats-fields.js and nothing else from the kit.
//
// The stored record is { v, id, date, players, seed, rules, rules_code, seats, <recordFields below>,
// seconds }. The word is "round" throughout, never "hand". A record is JSON, so every value is too.

import { resultFields, RESULT_COLUMNS, scoresCell, joinCell } from '../kit/stats-fields.js';

/** One round's breakdown from a state.roundLog entry (counts only: no card lists). */
export function roundRecord(r) {
  const m = r.measures;
  return {
    round: r.roundNo + 1,
    tricks: r.tricks.length,
    panda_tricks: m.pandaTricks,
    panda_score: r.panda.score,
    trump: r.trump,
    zero_score_seats: m.zeroScoreSeats,
    shared_suit: !!m.sharedSuit,
    seats: r.seats.map((s) => ({ suit: s.suit || '', kept: s.kept, score: s.score, ...(s.noTricks ? { no_tricks: true } : {}) })),
  };
}

/**
 * Earlier versions of the game, whose saved results stay on the stats screen under a name of their own. They had switches, so
 * their records carry `rules`; a record of the game as it is now has none.
 *   row-on       the panda's cards in a row, but +5 and -5 counted only in your own suit and there was no +3
 *   fives-all    the same, with +5 and -5 counting for whoever won them
 *   row-off...   the panda at his counter, 48 cards (pt-off: he never trumped; cur-3: a curio was worth 3)
 *   walk-on      the walking panda
 */
const EARLIER = ['row-on', 'fives-all', 'row-off', 'row-off+pt-off', 'row-off+cur-3', 'row-off+pt-off+cur-3', 'walk-on'];
const COUNTER_NAMES = { std: 'row-off', 'pt-off': 'row-off+pt-off', 'cur-3': 'row-off+cur-3', 'pt-off+cur-3': 'row-off+pt-off+cur-3' };

/** Gives a record of an earlier version its name (see EARLIER). A record already named, or of the game as it is now, is left alone. */
function renameOld(g) {
  if (!g.rules || Object.keys(g.rules).length === 0 || EARLIER.includes(g.rules_code)) return;
  const row = g.round_log.length > 0 && g.round_log.every((r) => r && r.panda_score !== undefined);
  if (row && g.rules_code === 'std') g.rules_code = 'row-on';
  else if (!row && COUNTER_NAMES[g.rules_code]) g.rules_code = COUNTER_NAMES[g.rules_code];
}

/** The <p> and <ul> of the panda's section over s.all (the kit supplies the <h3> and the line breaks around it). */
function pandaSection(s, h) {
  const a = s.all;
  const x = a.sums;
  return `<p class="st__muted">Over ${h.plural(a.deals, 'round', 'rounds')} and ${h.plural(x.tricks, 'trick', 'tricks')}.${h.small(a.games)}</p>
    <ul class="st__list">
      <li>The panda won <b>${x.pandaTricks}</b> of ${x.tricks} tricks (${h.pct(x.pandaTricks, x.tricks)}).</li>
      <li>A trump won <b>${x.trumpTricks}</b> of ${x.tricks} tricks (${h.pct(x.trumpTricks, x.tricks)}).</li>
      <li>Won no tricks in a round: <b>${x.noTricks}</b> of ${a.seatDeals} seat-rounds (${h.pct(x.noTricks, a.seatDeals)}).</li>
      <li>Scored nothing in a round: <b>${x.zero}</b> of ${a.seatDeals} seat-rounds (${h.pct(x.zero, a.seatDeals)}).</li>
      <li>Two players shared a suit in <b>${x.sharedSuitRounds}</b> rounds (${h.pct(x.sharedSuitRounds, a.deals)}).</li>
    </ul>`;
}

export const stats = {
  /** The record's field names for the per-deal score lists and for the deal count. */
  keys: { scores: 'round_scores', deals: 'rounds' },

  /** Every record field between `seats` and `seconds`, in order. `res` is the engine's game result (state.result). */
  recordFields(st, res) {
    const m = st.measures;
    return {
      round_scores: st.roundLog.map((r) => [...r.scores]),
      round_log: st.roundLog.map(roundRecord),
      totals: [...res.totals],
      ...resultFields(res, 'tricks'),
      rounds: st.roundLog.length,
      tricks: m.tricks,
      trump_tricks: m.pandaTrumpWins + m.playerTrumpWins,
      panda_tricks: m.pandaTricks,
      no_trick_rounds: m.noTrickSeatRounds,
      zero_rounds: m.zeroScoreSeatRounds,
      shared_suit_rounds: m.sharedSuitRounds,
    };
  },

  /** The game's CSV columns, between the seat columns and duration_seconds. */
  csvColumns: [
    ['rounds', (r) => r.rounds],
    ['round_scores', (r) => scoresCell(r.round_scores)],
    ['totals', (r) => joinCell(r.totals)],
    ...RESULT_COLUMNS, // ranks, winner_seats, shared_win, tiebreak_used, tied_on_total, winning_score, margin
    ['tricks', (r) => r.tricks], ['trump_tricks', (r) => r.trump_tricks], ['panda_tricks', (r) => r.panda_tricks],
    ['no_trick_rounds', (r) => r.no_trick_rounds], ['zero_rounds', (r) => r.zero_rounds], ['shared_suit_rounds', (r) => r.shared_suit_rounds],
    ['round_trumps', (r) => (r.round_log || []).map((h) => h.trump || '-').join(' ')],
    ['panda_scores', (r) => (r.round_log || []).map((h) => (h.panda_score === undefined ? '-' : h.panda_score)).join(' ')],
  ],

  /**
   * A stored record read back is trusted only as far as the summary needs; a foreign or older shape is dropped. A record that
   * carries `trumps_set` was played under the very first rules (trumps set by the panda's first win) and is dropped too, and so is
   * one from before the deck had a fixed size.
   */
  isRecord: (g) => g.v === 1 && Array.isArray(g.round_log) && Array.isArray(g.round_scores) && (renameOld(g), true)
    && !g.rules_code.includes('deck-') && Number.isInteger(g.rounds) && Number.isInteger(g.tricks) && g.trumps_set === undefined,

  tiebreak: { rule: 'A tie is a shared win.', decided: 'A tiebreak decided it' },

  /** What one record adds to the summary's sums. */
  sums: (g) => ({
    tricks: g.tricks || 0, pandaTricks: g.panda_tricks || 0, trumpTricks: g.trump_tricks || 0, zero: g.zero_rounds || 0, sharedSuitRounds: g.shared_suit_rounds || 0,
    noTricks: g.no_trick_rounds !== undefined ? g.no_trick_rounds : g.round_log.reduce((a, r) => a + ((r && r.seats) || []).filter((s) => !s.suit).length, 0),
  }),

  lead: (s, h) => `Average score per round <b>${h.num(h.ratio(s.all.scoreSum, s.all.seatDeals))}</b>, average winning margin <b>${h.num(s.avgMargin)}</b>.`,

  columns: {
    players: [
      ['Players', (p) => `${p.n} players`], ['Games', (p) => p.games], ['Avg score per round', (p, h) => h.per(p.scoreSum, p.seatDeals)],
      ['Avg margin', (p, h) => h.per(p.marginSum, p.games)], ['Avg winning score', (p, h) => h.per(p.winSum, p.games)],
    ],
    rules: [
      ['Version', (r, h) => h.esc(h.codeLabel(r.code))], ['Games', (r) => r.games], ['Avg score per round', (r, h) => h.per(r.scoreSum, r.seatDeals)],
      ['Panda tricks', (r, h) => h.pct(r.sums.pandaTricks, r.sums.tricks)], ['Won by a trump', (r, h) => h.pct(r.sums.trumpTricks, r.sums.tricks)],
      ['No tricks', (r, h) => h.pct(r.sums.noTricks, r.seatDeals)], ['Scored nothing', (r, h) => h.pct(r.sums.zero, r.seatDeals)], ['Shared win', (r, h) => h.pct(r.shared, r.games)],
    ],
  },

  section: { title: 'The panda', html: (s, h) => pandaSection(s, h) },

  rulesNote: 'Standard rules: the game as it is now. The others are earlier versions, so their scores do not compare. row-on: +5 and −5 counted only in your own suit, with no +3. fives-all: both counted for whoever won them. row-off: the panda at his counter (pt-off: he never trumped; cur-3: a curio was worth 3). walk-on: the walking panda.',
};
