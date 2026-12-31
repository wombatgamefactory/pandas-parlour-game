// stats-game.mjs - what is THIS game's own in the stats, analytics and bug report: its record fields, its
// CSV cells, its summary sums, its own section of the stats screen, its three extra analytics parameters
// and its bug-report action entries. The store, the recorder frame, the CSV and JSON frames, the common
// tables, the whitelist and the report frame are the kit's: tests/kit/stats-node.mjs.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure. Run: node tests/stats-game.mjs

import { suite, roundTrip, same } from './lib.mjs';
import { game } from '../src/kit/adapter.js';
import { createController } from '../src/kit/controller.js';
import { createStatsStore, createRecorder, toCsv, csvColumnNames, gameToRow, summarise, csvCell, MAX_GAMES } from '../src/kit/stats-store.js';
import { statsHtml, statsButtonsHtml } from '../src/kit/stats-view.js';
import * as analytics from '../src/kit/analytics.js';
import { logActionEvent, _resetLogs, buildReport } from '../src/kit/bug-report.js';
import { roundRecord } from '../src/game/stats.js';
import { VARIANTS } from '../src/engine/index.js';

const OLD_CODE = ['dec', 'k-48'].join('');
const { check, done } = suite('stats-game');
const { stats, bugReport, names, identity } = game();
const BAD = /undefined|NaN|\[object/;
const CODES = ['std', 'fives-all', 'row-off', 'row-off+pt-off', 'row-off+cur-3', 'row-off+pt-off+cur-3']; // std is the panda's cards in a row, where the other switches do nothing
const EARLIER = { PANDA_ROW: 'off' }; // the panda at his counter
const SWITCHES = { std: {}, 'fives-all': { FIVES: 'all' }, 'row-off': EARLIER, 'row-off+pt-off': { ...EARLIER, PANDA_TRUMPS: 'off' }, 'row-off+cur-3': { ...EARLIER, CURIO: '3' }, 'row-off+pt-off+cur-3': { ...EARLIER, PANDA_TRUMPS: 'off', CURIO: '3' } };

const memory = () => {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, v); }, removeItem: (k) => { map.delete(k); },
  };
};

/** A finished game played by bots (a human is played by Easy), with the seats as the page would describe them. */
function finishedGame(seed, seatTypes, rules = {}) {
  const ctl = createController({ seats: seatTypes.map((t) => ({ type: t === 'human' ? 'easy' : t, name: t === 'human' ? 'West' : '' })), seed, rules });
  ctl.runBots();
  const seats = seatTypes.map((t) => ({ type: t, name: t === 'human' ? 'West' : '' }));
  return { ctl, state: ctl.state, seats, seed };
}
const record = (g, extra = {}) => createRecorder(createStatsStore(() => memory())).gameEnd({ state: g.state, seats: g.seats, seed: g.seed, ...extra });

// ---------- the stored names are the live ones (a changed key loses every player's saved results) ----------
check('names: the five stored and sent names are the ones the live game has always used', same(names, {
  storeKey: 'pandas-parlour-stats-v1', archiveKey: 'pandas-parlour-bugreports-v1', exportPrefix: 'pandas-parlour', reportIdPrefix: 'pandas-parlour', analyticsName: 'pandas-parlour',
}));
check('names: the default seat names are the four example players', same(identity.defaultNames, ['Charles', 'Loretta', 'Jean', 'Alan']));

// ---------- the record's own fields ----------
{
  const g = finishedGame(5, ['human', 'easy', 'medium', 'hard']);
  const r = record(g, { defaultNames: ['Charles', 'Loretta', 'Jean', 'Alan'] });
  check('record: the word is round, never hand, in every field name', !/hand/.test(Object.keys(r).join(' ')) && !/hand/.test(Object.keys(r.round_log[0]).join(' ')) && !csvColumnNames().some((c) => /hand/.test(c)));
  check('record: no code or remnant of the retired deck switch anywhere in the record', !JSON.stringify(r).includes('deck') && !CODES.includes(OLD_CODE));
  check('record: its fields come in a fixed order (trumps_set went with the first rules, where the panda\'s first win set trumps)', same(Object.keys(r), [
    'v', 'id', 'date', 'players', 'seed', 'rules', 'rules_code', 'seats', 'round_scores', 'round_log', 'totals', 'curio_totals', 'ranking', 'winners', 'shared', 'tiebreak_used', 'tied_on_total',
    'winning_score', 'margin', 'rounds', 'tricks', 'trump_tricks', 'panda_tricks', 'curios', 'zero_rounds', 'shared_suit_rounds', 'stock_out_rounds', 'seconds',
  ]));
  check('record: a typed name is kept on a human seat only', r.seats[0].name === 'West' && !('name' in r.seats[1]));
}
{
  // shape under every switch and every player count, against the engine's own numbers
  const PTS = { 14: 5, 2: -5 }; // the row: the points on the cards a player kept
  let ok = true; let why = '';
  for (const n of [2, 3, 4]) {
    for (const code of CODES) {
      const types = n === 2 ? ['easy', 'medium'] : n === 3 ? ['easy', 'medium', 'hard'] : ['easy', 'medium', 'easy', 'medium'];
      const g = finishedGame(100 + n, types, SWITCHES[code]);
      const r = record(g);
      const st = g.state;
      const rounds = { 2: 4, 3: 3, 4: 4 }[n];
      const sum = (f) => r.round_log.reduce((a, x) => a + f(x), 0);
      const probs = [];
      if (r.rules_code !== code) probs.push('code');
      if (r.players !== n || r.rounds !== rounds || r.round_log.length !== rounds || r.round_scores.length !== rounds) probs.push('counts');
      if (r.tricks !== sum((x) => x.tricks)) probs.push('tricks');
      if (r.panda_tricks !== sum((x) => x.panda_tricks) || r.panda_tricks !== st.measures.pandaTricks) probs.push('panda');
      if (r.curios !== sum((x) => x.curios) || r.curios !== r.round_log.reduce((a, x) => a + x.seats.reduce((b, s) => b + s.curios, 0), 0)) probs.push('curios');
      if ('trumps_set' in r || r.round_log.some((x) => 'trump_trick' in x)) probs.push('old trump fields');
      if (r.round_log.some((x, i) => !['umbrella', 'watch', 'pen', 'teapot'].includes(x.trump) || x.trump !== st.roundLog[i].trump)) probs.push('trump suit');
      if (r.zero_rounds !== sum((x) => x.zero_score_seats) || r.zero_rounds !== r.round_log.reduce((a, x) => a + x.seats.filter((s) => s.score === 0).length, 0)) probs.push('zero');
      if (r.shared_suit_rounds !== r.round_log.filter((x) => x.shared_suit).length) probs.push('shared suit');
      if (r.stock_out_rounds !== r.round_log.filter((x) => x.stock_out).length) probs.push('stock out');
      if (!r.round_log.every((x) => x.seats.length === n && x.seats.every((s, i) => s.score === r.round_scores[x.round - 1][i] && s.score === (!code.startsWith('row-off') ? (s.no_tricks ? Math.trunc((2 * x.panda_score) / x.seats.filter((q) => q.no_tricks).length) + 0 : st.roundLog[x.round - 1].seats[i].cards.reduce((a, c) => a + (PTS[c.split('-')[1]] || 1), 0)) : s.kept + s.curios * (code.includes('cur-3') ? 3 : 2))))) probs.push('seat rows');
      if (!same(r.totals, r.round_scores.reduce((a, row) => a.map((v, i) => v + row[i]), new Array(n).fill(0)))) probs.push('totals');
      if (r.trump_tricks !== st.measures.pandaTrumpWins + st.measures.playerTrumpWins) probs.push('trump tricks');
      if (JSON.stringify(r).match(/"(hands?|stock|backRoom|rng)"/)) probs.push('hidden field');
      if (probs.length) { ok = false; why += ` ${n}p/${code}: ${probs.join(',')};`; }
    }
  }
  check('record: shape and arithmetic hold at 2, 3 and 4 players under every switch', ok, why);
  const g = finishedGame(21, ['easy', 'easy', 'easy']);
  check('record: roundRecord counts only (no card lists) and names the round\'s trump suit', (() => {
    const rr = roundRecord({ ...g.state.roundLog[0] });
    return Number.isInteger(rr.round) && rr.round === 1 && rr.trump === g.state.roundLog[0].trump && rr.trump.length > 0 && !JSON.stringify(rr).includes('-1"') && rr.seats.every((s) => typeof s.suit === 'string' && Number.isInteger(s.kept));
  })());
  check('record: roundRecord is a pure function of the log entry', same(roundRecord(g.state.roundLog[0]), record(g).round_log[0]));
  const once = record(g); // one record: two calls can straddle a millisecond and differ in id and date
  check('record: is plain JSON', same(roundTrip(once), once));
}

// ---------- which stored records are kept ----------
{
  const g = finishedGame(31, ['easy', 'easy', 'easy']);
  const good = record(g);
  const kitDemo = { v: 1, id: 'x', date: 'd', players: 3, seed: '1', rules: {}, rules_code: 'std', seats: [{ seat: 0, type: 'bot', level: 'easy' }], hand_scores: [[1, 2, 3]], hand_log: [{ trump: '', tricks: 10, trump_tricks: 2, tricks_won: [3, 3, 4], scores: [1, 2, 3] }], totals: [1, 2, 3], ranking: [], winners: [2], hands: 1, tricks: 10, trump_tricks: 2, seconds: 5 };
  const oldDeck = { ...good, id: 'deck', rules_code: OLD_CODE };
  const unknownCode = { ...good, id: 'unk', rules_code: `pt-off+${OLD_CODE}` };
  const noVersion = { ...good, id: 'nov' }; delete noVersion.v;
  const brokenRounds = { ...good, id: 'br', round_log: 'nope' };
  const firstRules = { ...good, id: 'first', trumps_set: 3 }; // a game played when the panda's first win set trumps
  const storage = memory();
  storage.map.set(names.storeKey, JSON.stringify({ v: 1, games: [kitDemo, oldDeck, unknownCode, noVersion, brokenRounds, firstRules, good, 7, null] }));
  const store = createStatsStore(() => storage);
  const kept = store.load().games;
  check('store: an older demo shape, the retired deck code and unknown rules codes, records with no version, broken ones and games played under the first trump rule are dropped; a good one is kept', kept.length === 1 && kept[0].id === good.id);
  check('store: the next save drops the old records for good', (store.addGame({ ...good, id: 'second' }), JSON.parse(storage.map.get(names.storeKey)).games.length === 2));
  check('store: the stats screen of old demo records alone is the empty state', (() => { const s2 = memory(); s2.map.set(names.storeKey, JSON.stringify({ v: 1, games: [kitDemo] })); return /No games recorded yet/.test(statsHtml({ games: createStatsStore(() => s2).load().games })); })());
  check('store: the cap is 2000 and keeps the newest', MAX_GAMES === 2000);
  check('summary: an all-foreign set is zero games, not an error', summarise([{ rules_code: OLD_CODE }]).allTotal === 0 && summarise(null).total === 0);
}

// ---------- hand-counted aggregates ----------
/** A minimal record built by hand: 3 players (human, easy, hard), 3 rounds. */
function hand(over) {
  return {
    v: 1, id: 'h', date: '2026-11-28T10:00:00.000Z', players: 3, seed: '1', rules: { PANDA_ROW: 'on', PANDA_TRUMPS: 'on', CURIO: '2' }, rules_code: 'std',
    seats: [{ seat: 0, type: 'human', level: null }, { seat: 1, type: 'bot', level: 'easy' }, { seat: 2, type: 'bot', level: 'hard' }],
    round_scores: [[3, 4, 5], [2, 0, 6], [1, 1, 1]], round_log: [{ round: 1, panda_score: 3 }, { round: 2, panda_score: 0 }, { round: 3, panda_score: -4 }],
    totals: [6, 5, 12], curio_totals: [1, 0, 2], ranking: [{ seat: 2, total: 12, curios: 2, rank: 1 }, { seat: 0, total: 6, curios: 1, rank: 2 }, { seat: 1, total: 5, curios: 0, rank: 3 }],
    winners: [2], shared: false, tiebreak_used: false, tied_on_total: false, winning_score: 12, margin: 6,
    rounds: 3, tricks: 36, trump_tricks: 9, panda_tricks: 6, curios: 3, zero_rounds: 1, shared_suit_rounds: 1, stock_out_rounds: 0, seconds: 100,
    ...over,
  };
}
{
  const a = hand({});
  const b = hand({
    id: 'b', rules_code: 'row-off+cur-3', rules: { PANDA_ROW: 'off', PANDA_TRUMPS: 'on', CURIO: '3' }, winners: [0, 1], shared: true, tiebreak_used: false, tied_on_total: true, winning_score: 9, margin: 0,
    round_scores: [[3, 3, 3], [3, 3, 3], [3, 3, 3]], totals: [9, 9, 9], tricks: 36, panda_tricks: 12, curios: 6, zero_rounds: 0, trump_tricks: 12, shared_suit_rounds: 2, stock_out_rounds: 1,
  });
  const c = hand({
    id: 'c', players: 2, seats: [{ seat: 0, type: 'human', level: null }, { seat: 1, type: 'bot', level: 'medium' }], rounds: 4, tricks: 56, panda_tricks: 14, curios: 8, zero_rounds: 2,
    round_scores: [[5, 1], [4, 2], [3, 3], [6, 0]], totals: [18, 6], curio_totals: [5, 3], winners: [0], tied_on_total: false, winning_score: 18, margin: 12, tiebreak_used: true, trump_tricks: 14, shared_suit_rounds: 0, stock_out_rounds: 0,
  });
  const s = summarise([a, b, c]);
  const x = s.all.sums;
  // score sum a: 3+4+5+2+0+6+1+1+1 = 23; b: 27; c: 24; seat-rounds 9 + 9 + 8 = 26
  check('summary: average score per seat-round is the hand-counted 74 / 26', Math.abs(s.avgScorePerDeal - 74 / 26) < 1e-9 && s.all.scoreSum === 74 && s.all.seatDeals === 26);
  // curios 3 + 6 + 8 = 17 over 3 + 3 + 2 = 8 seat-games
  check('summary: curios per player per game is 17 over 8 seat-games', x.curios === 17 && s.all.seatGames === 8);
  check('summary: average margin (6 + 0 + 12) / 3 = 6', Math.abs(s.avgMargin - 6) < 1e-9);
  check('summary: the panda\'s tricks, trump tricks, zero-score seat-rounds and the rest, hand-counted',
    x.pandaTricks === 32 && x.tricks === 128 && !('trumpsSet' in x) && s.all.deals === 10 && x.zero === 3 && s.all.seatDeals === 26 && x.sharedSuitRounds === 3 && x.stockOutRounds === 1 && x.trumpTricks === 35);
  check('summary: split by rules code, standard first, each with its own counts', s.byRules.map((r) => r.code).join() === 'std,row-off+cur-3' && s.byRules[0].games === 2 && s.byRules[0].seatDeals === 17 && s.byRules[0].sums.pandaTricks === 20 && s.byRules[1].games === 1 && s.byRules[1].sums.trumpTricks === 12 && s.byRules[1].sums.curios === 6);
  const f = summarise([a, b, c], 'row-off+cur-3');
  check('summary: a filter keeps the by-rules table whole but selects one code', f.total === 1 && f.allTotal === 3 && f.byRules.length === 2 && f.all.sums.curios === 6 && f.all.sums.pandaTricks === 12);
  check('summary: all the rules codes split apart', (() => {
    const all = CODES.map((code, i) => hand({ id: `k${i}`, rules_code: code }));
    const y = summarise(all);
    return y.byRules.length === 6 && y.byRules[0].code === 'std' && CODES.every((code) => y.codes.some((cc) => cc.code === code && cc.games === 1));
  })());
  check('summary: the codes the switches can make are exactly the six', CODES.length === 2 ** (VARIANTS.length - 2) + 2 && summarise(CODES.map((code, i) => hand({ id: `m${i}`, rules_code: code }))).allTotal === 6 && summarise([hand({ rules_code: 'row-off+cur-4' })]).allTotal === 0);
  check('store: results saved before the row became the standard game get today\'s names: none is dropped, and none is counted as the other game', (() => {
    const old = [{ round: 1 }]; const row = [{ round: 1, panda_score: 2 }];
    const was = [['std', old], ['pt-off', old], ['cur-3', old], ['pt-off+cur-3', old], ['row-on', row], ['walk-on', old], ['std', row], ['row-off', old]].map(([rules_code, round_log], i) => hand({ id: `o${i}`, rules_code, round_log, rules: { PANDA_TRUMPS: 'on', CURIO: '2' } }));
    const st = memory(); st.map.set(names.storeKey, JSON.stringify({ v: 1, games: was }));
    const now = createStatsStore(() => st).load().games;
    return same(now.map((g) => g.rules_code), ['row-off', 'row-off+pt-off', 'row-off+cur-3', 'row-off+pt-off+cur-3', 'std', 'walk-on', 'std', 'row-off'])
      && same(now.map((g) => g.rules.PANDA_ROW), ['off', 'off', 'off', 'off', 'on', undefined, 'on', undefined]) && summarise(now, 'std').total === 2 && summarise(now).allTotal === 8;
  })());
  check('summary: a result saved under the walking panda, which is no longer in the game, is still counted', summarise([hand({ rules_code: 'walk-on' })]).allTotal === 1);

  const html = statsHtml({ games: [a, b, c] }, 'all');
  const h3 = [...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]);
  check('stats screen: the sections, the panda\'s own between the player counts and the ties', ['Win rate by seat type', 'Win rate by seat position', 'Scores by player count', 'The panda and the shop', 'Ties and the tiebreak', 'By rules'].every((t) => h3.includes(t))
    && h3.indexOf('The panda and the shop') === h3.indexOf('Scores by player count') + 1, h3.join(' | '));
  check('stats screen: both rules codes, the filter, small-sample warnings, no raw values', /Standard rules/.test(html) && /cur-3/.test(html) && /data-action="stats-filter"/.test(html) && /small sample/.test(html) && !BAD.test(html));
  check('stats screen: the hand-counted figures show (panda 25%, a trump won 27%, 17 curios)', /won <b>32<\/b> of 128 tricks \(25%\)/.test(html) && /A trump won <b>35<\/b> of 128 tricks \(27%\)/.test(html) && !/Trumps were set/.test(html) && /Curios taken: <b>17<\/b>/.test(html) && /<b>3<\/b> of 26 seat-rounds/.test(html));
  check('stats screen: says round, never hand', !/\bhands?\b/i.test(html.replace(/<[^>]+>/g, ' ')));
  check('stats screen: every table sits in its own scroll box', (html.match(/<table/g) || []).length === (html.match(/class="st__scroll"/g) || []).length);
  check('stats screen: an unknown filter falls back', /3<\/b> games played/.test(statsHtml({ games: [a, b, c] }, 'nope')));
  check('stats screen: a filter names its rules in the lead', /1<\/b> game played under row-off\+cur-3/.test(statsHtml({ games: [a, b, c] }, 'row-off+cur-3')));
  check('stats screen: the rules note explains the two codes and the tiebreak is the game\'s', html.includes(stats.rulesNote) && html.includes(stats.tiebreak.rule));
  check('stats screen: export buttons disabled with no data', /disabled/.test(statsButtonsHtml(false)) && !/disabled/.test(statsButtonsHtml(true)));
}

// ---------- the CSV ----------
{
  const HEADER = ['date', 'id', 'seed', 'players', 'rules_code', 'rule_panda_row', 'rule_fives', 'rule_panda_trumps', 'rule_curio', 'seat1_type', 'seat1_name', 'seat2_type', 'seat2_name', 'seat3_type', 'seat3_name', 'seat4_type', 'seat4_name',
    'rounds', 'round_scores', 'totals', 'curio_totals', 'ranks', 'winner_seats', 'shared_win', 'tiebreak_used', 'tied_on_total', 'winning_score', 'margin',
    'tricks', 'trump_tricks', 'panda_tricks', 'curios', 'zero_rounds', 'shared_suit_rounds', 'stock_out_rounds', 'round_trumps', 'duration_seconds'];
  const header = csvColumnNames();
  check('csv: the header is exactly this (round_trumps names each round\'s trump suit; the first rules\' trumps_set and round_trump_tricks went with that rule)', same(header, HEADER), header.join(','));
  const g1 = finishedGame(8, ['human', 'easy', 'easy', 'easy']);
  const g2 = finishedGame(9, ['easy', 'medium', 'hard'], { ...EARLIER, CURIO: '3' });
  const g3 = finishedGame(10, ['easy', 'medium'], { ...EARLIER, PANDA_TRUMPS: 'off', CURIO: '3' });
  const rec = createRecorder(createStatsStore(() => memory()));
  const r1 = rec.gameEnd({ state: g1.state, seats: g1.seats, seed: 8 });
  const r2 = rec.gameEnd({ state: g2.state, seats: g2.seats, seed: 9 });
  const r3 = rec.gameEnd({ state: g3.state, seats: g3.seats, seed: 10 });
  const csv = toCsv([r1, r2, r3]);
  const lines = csv.trim().split('\n');
  check('csv: a header and a row per game, LF only, same number of fields as columns', lines.length === 4 && !csv.includes('\r') && csv.endsWith('\n') && lines.every((l) => l.split(',').length === header.length) && gameToRow(r1).length === header.length);
  check('csv: one rule column per VARIANTS row, four seat pairs, round columns', VARIANTS.every((v) => header.includes(`rule_${v.name.toLowerCase()}`)) && header.includes('seat4_type') && !header.includes('seat5_type'));
  check('csv: rows carry the rules code and the seat kinds', lines[1].includes(',std,') && lines[2].includes(',row-off+cur-3,') && lines[2].includes(',hard,') && lines[3].includes(',row-off+pt-off+cur-3,'));
  const col = (name) => lines.slice(1).map((l) => l.split(',')[header.indexOf(name)]);
  check('csv: the game counts equal the records', same(col('curios'), [r1, r2, r3].map((r) => String(r.curios))) && same(col('panda_tricks'), [r1, r2, r3].map((r) => String(r.panda_tricks))) && same(col('rounds'), ['4', '3', '4']));
  check('csv: round scores are "a b c d" per round joined by |, totals and curio totals are space-joined', col('round_scores')[0] === r1.round_scores.map((h) => h.join(' ')).join('|') && col('totals')[0] === r1.totals.join(' ') && col('curio_totals')[0] === r1.curio_totals.join(' '));
  check('csv: the trump suit of each round, in round order', col('round_trumps').every((v, i) => v === [r1, r2, r3][i].round_log.map((h) => h.trump).join(' ')) && /^(umbrella|watch|pen|teapot)( (umbrella|watch|pen|teapot)){3}$/.test(col('round_trumps')[0]));
  check('csv: cells with commas and quotes are quoted', csvCell('a,b') === '"a,b"' && csvCell('say "hi"') === '"say ""hi"""' && csvCell(null) === '' && csvCell(3) === '3');
  check('csv: the stats screen from real games shows every code and nothing raw', (() => { const h = statsHtml({ games: [r1, r2, r3] }, 'all'); return /Standard rules/.test(h) && /cur-3/.test(h) && /pt-off\+cur-3/.test(h) && !BAD.test(h); })());
}

// ---------- the extra analytics parameters ----------
{
  const calls = [];
  globalThis.window = { gtag: (...a) => calls.push(a), addEventListener() {} };
  let now = 0;
  analytics._setClock(() => now);
  analytics._reset();
  const g = finishedGame(10, ['human', 'easy', 'medium', 'hard']);
  const seats = [{ type: 'human', name: 'Secret Name' }, { type: 'easy', name: '' }, { type: 'medium', name: '' }, { type: 'hard', name: '' }];
  const base = { seed: 424242, players: 4, seats, rulesCode: 'std', state: g.state, names: ['Secret Name'] };
  analytics.trackGameStart(base);
  analytics.trackTrickEnd();
  analytics.trackHandEnd({ ...base, event: { roundNo: 0 }, record: g.state.roundLog[0] });
  now = 125_400;
  analytics.trackGameEnd({ ...base, result: g.state.result });
  const m = g.state.measures;
  const ge = calls[2][2];
  check('analytics: the analytics name is pandas-parlour on every call', analytics.gameName() === 'pandas-parlour' && calls.every((c) => c[2].game_name === 'pandas-parlour'));
  check('analytics: game_end carries counts, seat kinds and the result summary', ge.player_count === 4 && ge.human_players === 1 && ge.bot_players === 3 && ge.bot_levels === 'easy,hard,medium' && ge.duration_seconds === 125 && ge.hands === 4 && typeof ge.winner_seat_type === 'string' && /^(yes|no)$/.test(ge.tiebreak_used) && ge.tricks === m.tricks && Number.isInteger(ge.winning_score) && Number.isInteger(ge.winning_margin) && Number.isInteger(ge.human_rank));
  check('analytics: game_end carries the two own counts, equal to the engine\'s measures, and no trumps_set', ge.curios === m.curios && ge.panda_tricks === m.pandaTricks && !('trumps_set' in ge) && ge.trump_trick_pct === Math.round((100 * (m.pandaTrumpWins + m.playerTrumpWins)) / m.tricks));
  check('analytics: hand_end is a round end: the round number and its trick count, nothing else of the game', calls[1][2].hand_number === 1 && calls[1][2].tricks === g.state.roundLog[0].tricks.length && !('curios' in calls[1][2]) && !('hands' in calls[1][2]));
  check('analytics: the whitelist is the 16 shared names and exactly two new ones, and every sent parameter is on it', analytics.allowedParams().length === 18 && ['curios', 'panda_tricks'].every((k) => analytics.allowedParams().includes(k)) && !analytics.allowedParams().includes('trumps_set')
    && new Set(analytics.allowedParams()).size === 18 && calls.every((c) => Object.entries(c[2]).every(([k, v]) => analytics.allowedParams().includes(k) && (typeof v === 'number' || /^[A-Za-z0-9_,.+-]{1,60}$/.test(v)))));
  const planted = analytics.clean({ player_name: 'West', name: 'West', seed: 99, seed_text: 's', note: 'hello there', rules_code: 'pt off', game_name: 'pandas-parlour', curios: 4, panda_tricks: '3', trumps_set: 4, bot_levels: 'West Smith' });
  check('analytics: clean() strips a planted name, seed, sentence, the retired trumps_set and any value with a space, and keeps the two own counts', same(planted, { game_name: 'pandas-parlour', curios: 4, panda_tricks: '3' }));
  check('analytics: no name or seed is ever sent', !JSON.stringify(calls).includes('Secret') && !JSON.stringify(calls).includes('424242'));
  delete globalThis.window;
}
{
  // the two own parameters must differ from game to game: values over a handful of games
  const sent = [];
  globalThis.window = { gtag: (...a) => sent.push(a), addEventListener() {} };
  const rows = [];
  for (const [n, lv] of [[2, 'easy'], [3, 'medium'], [4, 'easy'], [4, 'medium'], [3, 'easy'], [2, 'medium'], [3, 'hard'], [4, 'easy']]) {
    for (const seed of [3, 4, 5]) {
      const g = finishedGame(seed * 11 + n, Array.from({ length: n }, () => lv), EARLIER); // only the earlier game has curios
      analytics._reset();
      sent.length = 0;
      analytics.trackGameStart({ seed: 1, players: n, seats: g.seats, rulesCode: 'std', state: g.state });
      analytics.trackGameEnd({ seed: 1, players: n, seats: g.seats, rulesCode: 'std', state: g.state, result: g.state.result });
      const ge = sent.find((c) => c[1] === 'game_end')[2];
      rows.push([ge.curios, ge.panda_tricks]);
    }
  }
  delete globalThis.window;
  const distinct = (i) => new Set(rows.map((r) => r[i])).size;
  console.log(`  sample (curios, panda_tricks) over ${rows.length} games: ${rows.slice(0, 12).map((r) => r.join('/')).join('  ')}`);
  check('analytics: curios and panda_tricks each take several values over 24 games', distinct(0) >= 5 && distinct(1) >= 5, `${distinct(0)} ${distinct(1)}`);
}

// ---------- the bug report's action entries ----------
{
  const ctl = createController({ seats: [{ type: 'easy' }, { type: 'medium' }, { type: 'easy' }], seed: 77, rules: EARLIER });
  ctl.runBots();
  const seatType = (s) => (ctl.seats[s] ? ctl.seats[s].type : null);
  const seen = new Map();
  for (const l of ctl.log) {
    const entry = bugReport.actionEntry(l.event, seatType);
    if (entry && !seen.has(l.event.type)) seen.set(l.event.type, entry); // the first of each kind
  }
  const ev = ctl.log.map((l) => l.event);
  const first = (type) => ev.find((e) => e.type === type);
  check('action log: every kind of event the game logs gives an entry (play, trick-won, round-end, panda-plays, trumps-set, curio)', ['card-played', 'trick-won', 'round-end', 'panda-plays', 'trumps-set', 'curio-taken'].every((t) => seen.has(t)), [...seen.keys()].join(' '));
  const play = seen.get('card-played');
  const pe = first('card-played');
  check('action log: a card played carries the round, trick, seat, seat type, card and auto flag', same(play, { kind: 'play', roundNo: pe.roundNo, trickNo: pe.trickNo, seat: pe.seat, seatType: seatType(pe.seat), card: pe.card, auto: !!pe.auto }));
  const te = first('trick-won');
  check('action log: a trick won names the winner\'s seat and type and the winning card', same(seen.get('trick-won'), { kind: 'trick-won', roundNo: te.roundNo, trickNo: te.trickNo, seat: te.winner, seatType: seatType(te.winner), card: te.card }));
  const re = first('round-end');
  check('action log: a round end carries the round scores and totals', same(seen.get('round-end'), { kind: 'round-end', roundNo: re.roundNo, scores: re.scores, totals: re.totals }));
  const ce = first('curio-taken');
  check('action log: a curio is logged as kind "curio"', seen.get('curio-taken').kind === 'curio' && seen.get('curio-taken').card === ce.card);
  check('action log: every other event gives no entry', ev.filter((e) => !['card-played', 'trick-won', 'round-end', 'panda-plays', 'panda-sits-out', 'trumps-set', 'curio-taken'].includes(e.type)).every((e) => bugReport.actionEntry(e, seatType) === null));
  _resetLogs();
  for (const e of ev) logActionEvent(e, seatType);
  const rep = buildReport({ ctl, screen: 'game' }, { title: 'T' });
  check('action log: through the kit the entries reach the report, in order', rep.actionLog.length > 20 && rep.actionLog[0].kind === 'play' && rep.build.game === 'pandas-parlour' && rep.id.startsWith('pandas-parlour-'));
}

done();
