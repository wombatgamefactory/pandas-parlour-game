// stats.js - Panda's Parlour's stats spec: its record fields, CSV columns, summary sums and its own
// section of the stats screen. The kit's stats modules (src/kit/stats-store.js and stats-view.js) write
// everything else: the record head and tail, the seat columns, the common tables, the store.
// This file is imported by port.js; it may import src/kit/stats-fields.js and nothing else from the kit.
//
// The stored record is { v, id, date, players, seed, rules, rules_code, seats, <recordFields below>,
// seconds }. The word is "round" throughout, never "hand". A record is JSON, so every value is too.

import { VARIANTS } from '../engine/index.js';
import { resultFields, RESULT_COLUMNS, scoresCell, joinCell } from '../kit/stats-fields.js';

/** One round's breakdown from a state.roundLog entry (counts only: no card lists). */
export function roundRecord(r) {
  const m = r.measures;
  const tricks = Array.isArray(r.tricks) ? r.tricks : [];
  return {
    round: r.roundNo + 1,
    tricks: tricks.length,
    panda_tricks: m.pandaTricks,
    trump: r.trump || '',
    curios: m.curios,
    zero_score_seats: m.zeroScoreSeats,
    shared_suit: !!m.sharedSuit,
    stock_out: m.stockOutTrick !== null && m.stockOutTrick !== undefined,
    seats: r.seats.map((s) => ({ suit: s.suit || '', kept: s.kept, curios: s.curioCount, score: s.score, ...(s.noTricks ? { no_tricks: true } : {}) })),
    ...(r.panda ? { panda_score: r.panda.score } : {}),
  };
}

/** Every rules_code the switches can make, so a record with any other code is known to be foreign. */
function knownCodes() {
  let combos = [[]];
  for (const v of VARIANTS) combos = combos.flatMap((c) => v.values.map((val) => [...c, [v, val]]));
  return new Set(combos.map((c) => {
    const parts = c.filter(([v, val]) => val !== v.default).map(([v, val]) => `${v.code}-${val}`);
    if (c.some(([v, val]) => v.name === 'PANDA_ROW' && val === 'on')) return 'std'; // its other switches do nothing (rulesCode)
    return parts.length ? parts.join('+') : 'std';
  }));
}
const CODES = knownCodes();
/**
 * Results saved before 31/12/2026, when the earlier game was the standard one, get today's names as they are read: 'std' and its
 * switches become 'row-off...', and 'row-on' becomes 'std'. A round of the row always has the panda's score, one of the earlier
 * game never has. Nothing else in the record changes, and a record already named is left alone.
 */
const OLD_NAMES = ['std', 'pt-off', 'cur-3', 'pt-off+cur-3', 'row-on'];
function renameOld(g) {
  if (!OLD_NAMES.includes(g.rules_code)) return;
  const row = g.round_log.length > 0 && g.round_log.every((r) => r && r.panda_score !== undefined);
  if (row) g.rules_code = 'std';
  else if (g.rules_code !== 'row-on') g.rules_code = g.rules_code === 'std' ? 'row-off' : `row-off+${g.rules_code}`;
  if (g.rules && typeof g.rules === 'object') g.rules = { ...g.rules, PANDA_ROW: row ? 'on' : 'off' };
}

CODES.add('walk-on'); // a version tried in December 2026 and taken out: results saved under it stay on the stats screen

/** The <p> and <ul> of the panda's section over s.all (the kit supplies the <h3> and the line breaks around it). */
function pandaSection(s, h) {
  const a = s.all;
  const x = a.sums;
  return `<p class="st__muted">Over ${h.plural(a.deals, 'round', 'rounds')} and ${h.plural(x.tricks, 'trick', 'tricks')}.${h.small(a.games)}</p>
    <ul class="st__list">
      <li>The panda won <b>${x.pandaTricks}</b> of ${x.tricks} tricks (${h.pct(x.pandaTricks, x.tricks)}).</li>
      <li>A trump won <b>${x.trumpTricks}</b> of ${x.tricks} tricks (${h.pct(x.trumpTricks, x.tricks)}).</li>
      <li>Curios taken: <b>${x.curios}</b>, ${h.per(x.curios, a.games)} a game.</li>
      <li>Scored nothing in a round: <b>${x.zero}</b> of ${a.seatDeals} seat-rounds (${h.pct(x.zero, a.seatDeals)}).</li>
      <li>Two players shared a suit in <b>${x.sharedSuitRounds}</b> rounds (${h.pct(x.sharedSuitRounds, a.deals)}); the stock ran out in <b>${x.stockOutRounds}</b> (${h.pct(x.stockOutRounds, a.deals)}).</li>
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
      curio_totals: [...res.curioTotals],
      ...resultFields(res, 'curios'),
      rounds: st.roundLog.length,
      tricks: m.tricks,
      trump_tricks: m.pandaTrumpWins + m.playerTrumpWins,
      panda_tricks: m.pandaTricks,
      curios: m.curios,
      zero_rounds: m.zeroScoreSeatRounds,
      shared_suit_rounds: m.sharedSuitRounds,
      stock_out_rounds: m.stockOutRounds,
    };
  },

  /** The game's CSV columns, between the seat columns and duration_seconds. */
  csvColumns: [
    ['rounds', (r) => r.rounds],
    ['round_scores', (r) => scoresCell(r.round_scores)],
    ['totals', (r) => joinCell(r.totals)],
    ['curio_totals', (r) => joinCell(r.curio_totals)],
    ...RESULT_COLUMNS, // ranks, winner_seats, shared_win, tiebreak_used, tied_on_total, winning_score, margin
    ['tricks', (r) => r.tricks], ['trump_tricks', (r) => r.trump_tricks], ['panda_tricks', (r) => r.panda_tricks],
    ['curios', (r) => r.curios], ['zero_rounds', (r) => r.zero_rounds],
    ['shared_suit_rounds', (r) => r.shared_suit_rounds], ['stock_out_rounds', (r) => r.stock_out_rounds],
    ['round_trumps', (r) => (r.round_log || []).map((h) => h.trump || '-').join(' ')],
  ],

  /**
   * A stored record read back is trusted only as far as the summary needs; a foreign or older shape is dropped.
   * A record that carries `trumps_set` was played under the first rules (trumps set by the panda's first win): its
   * figures do not compare with the game as it is now (trumps fixed at the deal), so it is dropped too.
   */
  isRecord: (g) => g.v === 1 && Array.isArray(g.round_log) && Array.isArray(g.round_scores) && (renameOld(g), true)
    && CODES.has(g.rules_code) && Number.isInteger(g.rounds) && Number.isInteger(g.tricks) && g.trumps_set === undefined,

  tiebreak: { rule: 'A tie is a shared win. In the earlier version the most curios over the game decide it first.', decided: 'Curios decided it' },

  /** What one record adds to the summary's sums. */
  sums: (g) => ({
    curios: g.curios || 0, tricks: g.tricks || 0, pandaTricks: g.panda_tricks || 0,
    zero: g.zero_rounds || 0, sharedSuitRounds: g.shared_suit_rounds || 0, stockOutRounds: g.stock_out_rounds || 0, trumpTricks: g.trump_tricks || 0,
  }),

  lead: (s, h) => `Average score per round <b>${h.num(h.ratio(s.all.scoreSum, s.all.seatDeals))}</b>, average curios per player per game <b>${h.num(h.ratio(s.all.sums.curios, s.all.seatGames))}</b>, average winning margin <b>${h.num(s.avgMargin)}</b>.`,

  columns: {
    players: [
      ['Players', (p) => `${p.n} players`], ['Games', (p) => p.games], ['Avg score per round', (p, h) => h.per(p.scoreSum, p.seatDeals)],
      ['Avg curios per player', (p, h) => h.per(p.sums.curios, p.seatGames)], ['Avg margin', (p, h) => h.per(p.marginSum, p.games)], ['Avg winning score', (p, h) => h.per(p.winSum, p.games)],
    ],
    rules: [
      ['Rules', (r, h) => h.esc(h.codeLabel(r.code))], ['Games', (r) => r.games], ['Avg score per round', (r, h) => h.per(r.scoreSum, r.seatDeals)],
      ['Avg curios per player', (r, h) => h.per(r.sums.curios, r.seatGames)], ['Panda tricks', (r, h) => h.pct(r.sums.pandaTricks, r.sums.tricks)],
      ['Won by a trump', (r, h) => h.pct(r.sums.trumpTricks, r.sums.tricks)], ['Scored nothing', (r, h) => h.pct(r.sums.zero, r.seatDeals)],
      ['Level on top', (r, h) => h.pct(r.tied, r.games)], ['Curios decided', (r, h) => h.pct(r.tiebreak, r.games)], ['Shared win', (r, h) => h.pct(r.shared, r.games)],
    ],
  },

  section: { title: 'The panda and the shop', html: (s, h) => pandaSection(s, h) },

  rulesNote: 'Standard rules: the panda\'s cards in a row. row-off: the earlier version, with the panda at his counter, so its scores do not compare. pt-off: the panda never trumps. cur-3: a curio is worth 3. walk-on: the walking panda, a version that is no longer in the game.',
};
