// stats-store.js - local play statistics. Results stay in the browser (localStorage); nothing
// here is ever sent anywhere. No DOM. Every storage access is inside try/catch, so the game
// works unchanged when storage is blocked, full or throwing: the store then just forgets.
//
// One key, `pandas-parlour-stats-v1`, holds { v: 1, games: [...] }, newest last, capped at MAX_GAMES
// (oldest dropped). A record read back is passed through migrate(): records of an older or foreign
// shape (an older demo shape, an unknown rules code) are dropped, never half-read.
//
// Game record (schema 1), one per finished game. The word is "round" throughout (never "hand"):
//   v, id, date (ISO), players, seed (string),
//   rules {PANDA_TRUMPS, CURIO}, rules_code ('std', 'pt-off', 'cur-3' or 'pt-off+cur-3'),
//   seats [{ seat, type: 'human'|'bot', level: null|'easy'|'medium'|'hard', name? }]  (name only for a
//     human who typed one that differs from the default seat name),
//   round_scores [[score by seat] by round],
//   round_log [per round: { round (1-based), tricks, panda_tricks, trump (suit or ''), trump_trick (the trick
//     that set trumps, or null), curios (all seats), zero_score_seats, shared_suit (two seats share a suit),
//     stock_out (the stock ran out), seats: [{ suit, kept, curios, score }] by seat }],
//   totals [by seat], curio_totals [by seat], ranking [{ seat, total, curios, rank }],
//   winners [seats], shared, tiebreak_used (the most curios separated seats tied on the top total),
//   tied_on_total (two or more seats level on the top total),
//   winning_score, margin, rounds, tricks, trump_tricks (tricks won by a trump, the panda's included),
//   panda_tricks, curios (all seats, whole game), trumps_set (rounds in which trumps were set),
//   zero_rounds (seat-rounds that scored 0), shared_suit_rounds, stock_out_rounds, seconds

import { VARIANTS, DEFAULT_RULES } from '../engine/index.js';
import { STORE_PREFIX } from '../game-config.js';

export const STORE_KEY = `${STORE_PREFIX}-stats-v1`;
export const STORE_VERSION = 1;
export const RECORD_VERSION = 1;
export const MAX_GAMES = 2000;

const empty = () => ({ v: STORE_VERSION, games: [] });

function defaultStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Every rules_code the switches can make, so a record with any other code is known to be foreign. */
function knownCodes() {
  let combos = [[]];
  for (const v of VARIANTS) combos = combos.flatMap((c) => v.values.map((val) => [...c, [v, val]]));
  return new Set(combos.map((c) => {
    const parts = c.filter(([v, val]) => val !== v.default).map(([v, val]) => `${v.code}-${val}`);
    return parts.length ? parts.join('+') : 'std';
  }));
}
const CODES = knownCodes();

/** getStorage: () => Storage-like (getItem/setItem/removeItem); may throw or return null. */
export function createStatsStore(getStorage = defaultStorage) {
  function load() {
    try {
      const s = getStorage();
      if (!s) return empty();
      const raw = s.getItem(STORE_KEY);
      if (!raw) return empty();
      const data = JSON.parse(raw);
      if (!data || data.v !== STORE_VERSION) return empty();
      return { v: STORE_VERSION, games: migrate(Array.isArray(data.games) ? data.games : []) };
    } catch { return empty(); }
  }

  function save(data) {
    for (const keep of [MAX_GAMES, 800, 200]) {
      try {
        const s = getStorage();
        if (!s) return false;
        s.setItem(STORE_KEY, JSON.stringify({ ...data, games: data.games.slice(-keep) }));
        return true;
      } catch { /* quota or blocked: retry smaller, then give up */ }
    }
    return false;
  }

  return {
    load,
    addGame(rec) {
      const data = load();
      data.games.push(rec);
      if (data.games.length > MAX_GAMES) data.games = data.games.slice(-MAX_GAMES);
      return save(data);
    },
    clear() {
      try { const s = getStorage(); if (s) s.removeItem(STORE_KEY); return true; } catch { return false; }
    },
  };
}

/** A record read back from storage is trusted only as far as the summary needs. */
function isRecord(g) {
  return !!g && typeof g === 'object' && g.v === RECORD_VERSION && Array.isArray(g.seats) && Array.isArray(g.totals)
    && Array.isArray(g.winners) && Array.isArray(g.round_log) && Array.isArray(g.round_scores)
    && typeof g.rules_code === 'string' && CODES.has(g.rules_code) && Number.isInteger(g.players)
    && Number.isInteger(g.rounds) && Number.isInteger(g.tricks);
}

/**
 * Keeps the records this version can read and drops the rest: older demo records (they use
 * `hand_log` and `hand_scores`, with no per-round measures to relabel them from), records with a rules
 * code the game no longer has, and anything malformed. Pure; never throws.
 */
export function migrate(games) {
  try { return (Array.isArray(games) ? games : []).filter(isRecord); } catch { return []; }
}

// ---------- recording ----------

/** 'human' or the bot level: the "seat kind" the stats are split by. */
export const seatKind = (s) => (s.type === 'human' ? 'human' : (s.level || 'bot'));

/** One round's breakdown from a state.roundLog entry (counts only: no card lists). */
export function roundRecord(r) {
  const m = r.measures;
  const tricks = Array.isArray(r.tricks) ? r.tricks : [];
  return {
    round: r.roundNo + 1,
    tricks: tricks.length,
    panda_tricks: m.pandaTricks,
    trump: r.trump || '',
    trump_trick: m.trumpTrick === undefined ? null : m.trumpTrick,
    curios: m.curios,
    zero_score_seats: m.zeroScoreSeats,
    shared_suit: !!m.sharedSuit,
    stock_out: m.stockOutTrick !== null && m.stockOutTrick !== undefined,
    seats: r.seats.map((s) => ({ suit: s.suit || '', kept: s.kept, curios: s.curioCount, score: s.score })),
  };
}

/** The name a human typed, if it is not the default seat name ('You', 'Seat 2' ...). */
function typedName(s, i, defaults) {
  const n = s && s.name ? String(s.name).trim() : '';
  if (!n || (defaults && defaults[i] === n)) return '';
  return n.slice(0, 16);
}

/**
 * Turns the session hooks into records. `now` is injectable for tests. The record is built from the
 * finished game state (info.state) and the seat setup (info.seats: [{ type: 'human'|level, name }]).
 * `info.defaultNames` (optional) lists the default seat names, so a name is stored only when typed.
 */
export function createRecorder(store, now = () => Date.now()) {
  let gameStartedAt = null;
  return {
    gameStart() { gameStartedAt = now(); },
    gameEnd(info) {
      const st = info.state;
      const res = st && st.result;
      if (!st || !res) return null;
      const m = st.measures;
      const d = new Date(now());
      const rec = {
        v: RECORD_VERSION,
        id: `g${d.getTime().toString(36)}-${String(info.seed).slice(0, 12)}`,
        date: d.toISOString(),
        players: st.n,
        seed: String(info.seed),
        rules: { ...st.rules },
        rules_code: st.rulesCode,
        seats: info.seats.map((s, i) => {
          const human = s.type === 'human';
          const seat = { seat: i, type: human ? 'human' : 'bot', level: human ? null : s.type };
          const name = human ? typedName(s, i, info.defaultNames) : '';
          if (name) seat.name = name;
          return seat;
        }),
        round_scores: st.roundLog.map((r) => [...r.scores]),
        round_log: st.roundLog.map(roundRecord),
        totals: [...res.totals],
        curio_totals: [...res.curioTotals],
        ranking: res.ranking.map((r) => ({ seat: r.seat, total: r.total, curios: r.curios, rank: r.rank })),
        winners: [...res.winners],
        shared: !!res.shared,
        tiebreak_used: !!res.tiebreakUsed,
        tied_on_total: res.tiedOnTotal.length > 1,
        winning_score: res.winningScore,
        margin: res.margin,
        rounds: st.roundLog.length,
        tricks: m.tricks,
        trump_tricks: m.pandaTrumpWins + m.playerTrumpWins,
        panda_tricks: m.pandaTricks,
        curios: m.curios,
        trumps_set: m.roundsWithTrumps,
        zero_rounds: m.zeroScoreSeatRounds,
        shared_suit_rounds: m.sharedSuitRounds,
        stock_out_rounds: m.stockOutRounds,
        seconds: gameStartedAt === null ? 0 : Math.max(0, Math.round((now() - gameStartedAt) / 1000)),
      };
      store.addGame(rec);
      return rec;
    },
  };
}

// ---------- export ----------

const SEAT_COLS = [1, 2, 3, 4].flatMap((n) => [`seat${n}_type`, `seat${n}_name`]);
/** This game's own CSV columns after the shared ones (and the matching cells in gameToRow). */
const GAME_COLUMNS = ['tricks', 'trump_tricks', 'panda_tricks', 'curios', 'trumps_set', 'zero_rounds', 'shared_suit_rounds', 'stock_out_rounds'];
export const CSV_COLUMNS = [
  'date', 'id', 'seed', 'players', 'rules_code',
  ...VARIANTS.map((v) => `rule_${v.name.toLowerCase()}`),
  ...SEAT_COLS,
  'rounds', 'round_scores', 'totals', 'curio_totals', 'ranks', 'winner_seats', 'shared_win', 'tiebreak_used', 'tied_on_total',
  'winning_score', 'margin', ...GAME_COLUMNS, 'round_trump_tricks', 'duration_seconds',
];

export function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const bool = (b) => (b ? 'yes' : 'no');
const join = (a) => (Array.isArray(a) ? a.join(' ') : '');

/** Seats are 1-based in the CSV (Seat 1 ... Seat 4, as on screen). Seat type is human, easy, medium or hard. */
export function gameToRow(r) {
  const seatCells = [0, 1, 2, 3].flatMap((i) => {
    const s = r.seats[i];
    return s ? [seatKind(s), s.name || ''] : ['', ''];
  });
  const rules = r.rules || {};
  const ranks = [...(r.ranking || [])].sort((a, b) => a.seat - b.seat).map((x) => x.rank);
  return [
    r.date, r.id, r.seed, r.players, r.rules_code,
    ...VARIANTS.map((v) => (rules[v.name] !== undefined ? rules[v.name] : DEFAULT_RULES[v.name])),
    ...seatCells,
    r.rounds, (r.round_scores || []).map((h) => h.join(' ')).join('|'), join(r.totals), join(r.curio_totals), ranks.join(' '),
    r.winners.map((s) => s + 1).join(' '), bool(r.shared), bool(r.tiebreak_used), bool(r.tied_on_total),
    r.winning_score, r.margin,
    r.tricks, r.trump_tricks, r.panda_tricks, r.curios, r.trumps_set, r.zero_rounds, r.shared_suit_rounds, r.stock_out_rounds,
    (r.round_log || []).map((h) => (h.trump_trick === null || h.trump_trick === undefined ? '-' : h.trump_trick)).join(' '),
    r.seconds,
  ];
}

/** One header row plus one row per game; LF only so it is safe to paste into URLs and tools. */
export function toCsv(games) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const g of games) lines.push(gameToRow(g).map(csvCell).join(','));
  return `${lines.join('\n')}\n`;
}

export function toJson(data) {
  return JSON.stringify({ exported: new Date().toISOString(), game: STORE_PREFIX, schema: STORE_VERSION, ...data }, null, 2);
}

/** `pandas-parlour-stats-2026-11-04.csv`, local date. */
export function exportFilename(ext, d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${STORE_PREFIX}-stats-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.${ext}`;
}

// ---------- summary ----------

export const KINDS = ['human', 'easy', 'medium', 'hard'];

const tally = () => ({ seats: 0, wins: 0 });
const newRules = (code) => ({
  code, games: 0, seatRounds: 0, scoreSum: 0, marginSum: 0, seatGames: 0, curios: 0, tricks: 0, pandaTricks: 0,
  rounds: 0, trumpsSet: 0, zero: 0, tied: 0, tiebreak: 0, shared: 0,
});

/** Adds one game to a by-rules style tally. */
function addTo(r, g) {
  r.games++;
  r.rounds += g.rounds || 0;
  r.seatRounds += (g.rounds || 0) * g.players;
  r.seatGames += g.players;
  for (const h of g.round_scores || []) for (const x of h) r.scoreSum += x;
  r.marginSum += g.margin || 0;
  r.curios += g.curios || 0;
  r.tricks += g.tricks || 0;
  r.pandaTricks += g.panda_tricks || 0;
  r.trumpsSet += g.trumps_set || 0;
  r.zero += g.zero_rounds || 0;
  if (g.tied_on_total) r.tied++;
  if (g.tiebreak_used) r.tiebreak++;
  if (g.shared) r.shared++;
}

/**
 * Pure aggregation for the stats screen. `filter` is 'all' or a rules_code; the by-rules table
 * always covers every game so the codes can be compared side by side. `extra` holds the game's own
 * totals (the panda's tricks, trumps, curios, zero-score seat-rounds ...).
 */
export function summarise(allGames, filter = 'all') {
  const games = (allGames || []).filter(isRecord);
  const sel = filter === 'all' ? games : games.filter((g) => g.rules_code === filter);

  const byKind = Object.fromEntries(KINDS.map((k) => [k, tally()]));
  const bySeat = Array.from({ length: 4 }, tally);
  const humanVs = Object.fromEntries(['easy', 'medium', 'hard'].map((l) => [l, { games: 0, humanSeats: 0, humanWins: 0, botSeats: 0, botWins: 0 }]));
  const byPlayers = {};
  const all = newRules('all');
  const extra = { sharedSuitRounds: 0, stockOutRounds: 0, trumpTricks: 0 };

  for (const g of sel) {
    const won = new Set(g.winners);
    const kinds = g.seats.map(seatKind);
    g.seats.forEach((s, i) => {
      const k = kinds[i];
      if (byKind[k]) { byKind[k].seats++; if (won.has(i)) byKind[k].wins++; }
      if (bySeat[i]) { bySeat[i].seats++; if (won.has(i)) bySeat[i].wins++; }
    });
    const humans = kinds.map((k, i) => (k === 'human' ? i : -1)).filter((i) => i >= 0);
    for (const level of Object.keys(humanVs)) {
      const bots = kinds.map((k, i) => (k === level ? i : -1)).filter((i) => i >= 0);
      if (!humans.length || !bots.length) continue;
      const h = humanVs[level];
      h.games++;
      h.humanSeats += humans.length; h.humanWins += humans.filter((i) => won.has(i)).length;
      h.botSeats += bots.length; h.botWins += bots.filter((i) => won.has(i)).length;
    }
    const p = byPlayers[g.players] || (byPlayers[g.players] = { games: 0, seatRounds: 0, scoreSum: 0, marginSum: 0, winSum: 0, seatGames: 0, curios: 0 });
    p.games++;
    p.marginSum += g.margin || 0; p.winSum += g.winning_score || 0;
    p.seatGames += g.players; p.curios += g.curios || 0;
    p.seatRounds += (g.rounds || 0) * g.players;
    for (const h of g.round_scores || []) for (const x of h) p.scoreSum += x;
    addTo(all, g);
    extra.sharedSuitRounds += g.shared_suit_rounds || 0;
    extra.stockOutRounds += g.stock_out_rounds || 0;
    extra.trumpTricks += g.trump_tricks || 0;
  }

  const rows = new Map();
  for (const g of games) {
    const r = rows.get(g.rules_code) || newRules(g.rules_code);
    addTo(r, g);
    rows.set(g.rules_code, r);
  }
  const byRules = [...rows.values()].sort((a, b) => (a.code === 'std' ? -1 : b.code === 'std' ? 1 : b.games - a.games));

  return {
    total: sel.length,
    allTotal: games.length,
    filter,
    codes: byRules.map((r) => ({ code: r.code, games: r.games })),
    byKind, bySeat, humanVs, byPlayers, byRules,
    ties: { games: sel.length, tied: all.tied, tiebreak: all.tiebreak, shared: all.shared },
    extra: {
      rounds: all.rounds, tricks: all.tricks, pandaTricks: all.pandaTricks, curios: all.curios, trumpsSet: all.trumpsSet,
      zeroSeatRounds: all.zero, seatRounds: all.seatRounds, seatGames: all.seatGames, ...extra,
    },
    avgScorePerRound: all.seatRounds ? all.scoreSum / all.seatRounds : null,
    avgCuriosPerSeat: all.seatGames ? all.curios / all.seatGames : null,
    avgMargin: sel.length ? all.marginSum / sel.length : null,
  };
}

export const statsStore = createStatsStore();
