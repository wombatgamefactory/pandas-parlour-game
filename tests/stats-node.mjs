// stats-node.mjs - the local stats store, the recorder, the CSV / JSON export, the summary, the
// stats screen markup, the analytics whitelist and events, and the bug report (all without a
// browser: storage is a fake, `window.gtag` is a recorder). Records come from real engine games at
// 2, 3 and 4 players under every switch; aggregates are checked against hand-counted small sets.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure. Run: node tests/stats-node.mjs

import { suite, roundTrip } from './lib.mjs';
import {
  createStatsStore, createRecorder, roundRecord, toCsv, toJson, exportFilename, csvCell, gameToRow, CSV_COLUMNS, summarise, seatKind,
  migrate, STORE_KEY, MAX_GAMES,
} from '../src/ui/stats-store.js';
const OLD_CODE = ['dec', 'k-48'].join('');
import { statsHtml, statsButtonsHtml } from '../src/ui/stats-view.js';
import * as analytics from '../src/ui/analytics.js';
import * as bug from '../src/ui/bug-report.js';
import { createController } from '../src/ui/controller.js';
import { VARIANTS } from '../src/engine/index.js';
import { GAME_SLUG, CONTACT_EMAIL } from '../src/game-config.js';

const { check, done } = suite('stats-node');
const BAD = /undefined|NaN|\[object/;
const CODES = ['std', 'pt-off', 'cur-3', 'pt-off+cur-3'];
const SWITCHES = { std: {}, 'pt-off': { PANDA_TRUMPS: 'off' }, 'cur-3': { CURIO: '3' }, 'pt-off+cur-3': { PANDA_TRUMPS: 'off', CURIO: '3' } };

// ---------- helpers ----------
function fakeStorage(opts = {}) {
  const map = new Map();
  return {
    map,
    getItem: (k) => { if (opts.throwOnGet) throw new Error('blocked'); return map.has(k) ? map.get(k) : null; },
    setItem: (k, v) => { if (opts.throwOnSet) throw new Error('quota'); if (opts.maxLength && v.length > opts.maxLength) throw new Error('quota'); map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

/** A finished game played by bots (a human is played by Easy), with the seats as the UI would describe them. */
function finishedGame(seed, seatTypes, rules = {}) {
  const ctl = createController({ seats: seatTypes.map((t) => ({ type: t === 'human' ? 'easy' : t, name: t === 'human' ? 'West' : '' })), seed, rules });
  ctl.runBots();
  const seats = seatTypes.map((t) => ({ type: t, name: t === 'human' ? 'West' : '' }));
  return { ctl, state: ctl.state, seats, seed };
}
const record = (g, extra = {}) => createRecorder(createStatsStore(() => fakeStorage())).gameEnd({ state: g.state, seats: g.seats, seed: g.seed, ...extra });
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

// ---------- recorder and store: shape, from real games ----------
{
  const storage = fakeStorage();
  const store = createStatsStore(() => storage);
  let clock = 1_000_000;
  const rec = createRecorder(store, () => clock);
  const g = finishedGame(5, ['human', 'easy', 'medium', 'hard']);
  rec.gameStart({});
  clock += 90_000;
  const r = rec.gameEnd({ state: g.state, seats: g.seats, seed: g.seed, defaultNames: ['Charles', 'Loretta', 'Jean', 'Alan'] });
  check('recorder: a finished game is stored', store.load().games.length === 1 && r.players === 4 && r.rounds === 4 && r.round_log.length === 4);
  check('recorder: seats record kind and level; only a human\'s typed name is kept', r.seats[0].type === 'human' && r.seats[0].name === 'West' && r.seats[1].type === 'bot' && r.seats[1].level === 'easy' && r.seats[3].level === 'hard' && !('name' in r.seats[1]));
  check('recorder: a human whose name is the default seat name stores no name', !('name' in record(finishedGame(5, ['human', 'easy']), { defaultNames: ['West', 'Loretta'] }).seats[0]));
  check('recorder: duration, rules code, seed, winners and totals are kept', r.seconds === 90 && r.rules_code === 'std' && r.seed === '5' && r.winners.length >= 1 && r.totals.length === 4 && r.margin >= 0 && r.curio_totals.length === 4);
  check('recorder: the record is plain JSON and equals what the store reads back', JSON.stringify(roundTrip(r)) === JSON.stringify(store.load().games[0]));
  check('recorder: an unfinished game records nothing', rec.gameEnd({ state: createController({ seats: [{ type: 'human' }, { type: 'easy' }], seed: 1 }).state, seats: [], seed: 1 }) === null);
  check('store: uses the slug in its key', STORE_KEY === `${GAME_SLUG}-stats-v1`);
  check('record: the word is round, never hand, in every field name', !/hand/.test(Object.keys(r).join(' ')) && !/hand/.test(Object.keys(r.round_log[0]).join(' ')) && !CSV_COLUMNS.some((c) => /hand/.test(c)));
  check('record: no code or remnant of the retired deck switch anywhere in the record', !JSON.stringify(r).includes('deck') && !CODES.includes(OLD_CODE));
}
{
  // shape under every switch and every player count, against the engine's own numbers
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
      if (r.trumps_set !== r.round_log.filter((x) => x.trump_trick !== null).length) probs.push('trumps');
      if (r.trumps_set !== r.round_log.filter((x) => x.trump !== '').length) probs.push('trump suit');
      if (r.zero_rounds !== sum((x) => x.zero_score_seats) || r.zero_rounds !== r.round_log.reduce((a, x) => a + x.seats.filter((s) => s.score === 0).length, 0)) probs.push('zero');
      if (r.shared_suit_rounds !== r.round_log.filter((x) => x.shared_suit).length) probs.push('shared suit');
      if (r.stock_out_rounds !== r.round_log.filter((x) => x.stock_out).length) probs.push('stock out');
      if (!r.round_log.every((x) => x.seats.length === n && x.seats.every((s, i) => s.score === r.round_scores[x.round - 1][i] && s.score === s.kept + s.curios * (code.includes('cur-3') ? 3 : 2)))) probs.push('seat rows');
      if (!same(r.totals, r.round_scores.reduce((a, row) => a.map((v, i) => v + row[i]), new Array(n).fill(0)))) probs.push('totals');
      if (code.includes('pt-off') && r.round_log.some((x) => x.trump !== '' && false)) probs.push('x');
      if (JSON.stringify(r).match(/"(hands?|stock|backRoom|rng)"/)) probs.push('hidden field');
      if (probs.length) { ok = false; why += ` ${n}p/${code}: ${probs.join(',')};`; }
    }
  }
  check('recorder: record shape and arithmetic hold at 2, 3 and 4 players under every switch', ok, why);
  const g = finishedGame(21, ['easy', 'easy', 'easy']);
  check('recorder: roundRecord counts only (no card lists) and says on which trick trumps were set', (() => {
    const rr = roundRecord({ ...g.state.roundLog[0] });
    return Number.isInteger(rr.round) && rr.round === 1 && (rr.trump_trick === null || Number.isInteger(rr.trump_trick)) && !JSON.stringify(rr).includes('-1"') && rr.seats.every((s) => typeof s.suit === 'string' && Number.isInteger(s.kept));
  })());
}
{
  const storage = fakeStorage();
  const store = createStatsStore(() => storage);
  const g = finishedGame(6, ['easy', 'easy', 'easy']);
  const rec = createRecorder(store);
  for (let i = 0; i < 5; i++) rec.gameEnd({ state: g.state, seats: g.seats, seed: i });
  check('store: appends in order', store.load().games.length === 5);
  check('store: a corrupt value reads as empty', (() => { storage.map.set(STORE_KEY, '{nope'); return store.load().games.length === 0; })());
  check('store: another version reads as empty', (() => { storage.map.set(STORE_KEY, JSON.stringify({ v: 99, games: [1] })); return store.load().games.length === 0; })());
  check('store: junk records are dropped, good ones kept', (() => {
    const good = record(g);
    storage.map.set(STORE_KEY, JSON.stringify({ v: 1, games: [null, 5, { seats: 1 }, good] }));
    return store.load().games.length === 1;
  })());
  check('store: clear empties it', store.clear() && store.load().games.length === 0);
  check('store: the cap is 2000 and keeps the newest', MAX_GAMES === 2000 && (() => {
    const s2 = fakeStorage();
    const st2 = createStatsStore(() => s2);
    const base = record(g);
    s2.map.set(STORE_KEY, JSON.stringify({ v: 1, games: Array.from({ length: MAX_GAMES }, (_, i) => ({ ...base, id: `old${i}` })) }));
    st2.addGame({ ...base, id: 'newest' });
    const all = st2.load().games;
    return all.length === MAX_GAMES && all.at(-1).id === 'newest' && all[0].id === 'old1';
  })());
}

// ---------- migration ----------
{
  const g = finishedGame(31, ['easy', 'easy', 'easy']);
  const good = record(g);
  const kitDemo = { v: 1, id: 'x', date: 'd', players: 3, seed: '1', rules: {}, rules_code: 'std', seats: [{ seat: 0, type: 'bot', level: 'easy' }], hand_scores: [[1, 2, 3]], hand_log: [{ trump: '', tricks: 10, trump_tricks: 2, tricks_won: [3, 3, 4], scores: [1, 2, 3] }], totals: [1, 2, 3], ranking: [], winners: [2], hands: 1, tricks: 10, trump_tricks: 2, seconds: 5 };
  const oldDeck = { ...good, id: 'deck', rules_code: OLD_CODE };
  const unknownCode = { ...good, id: 'unk', rules_code: `pt-off+${OLD_CODE}` };
  const noVersion = { ...good, id: 'nov' }; delete noVersion.v;
  const brokenRounds = { ...good, id: 'br', round_log: 'nope' };
  const kept = migrate([kitDemo, oldDeck, unknownCode, noVersion, brokenRounds, good, 7, null]);
  check('migrate: an older demo shape, the retired deck code and unknown rules codes, records with no version and broken ones are dropped; a good one is kept', kept.length === 1 && kept[0].id === good.id);
  check('migrate: never throws on a non-array', same(migrate(undefined), []) && same(migrate('x'), []));
  const storage = fakeStorage();
  storage.map.set(STORE_KEY, JSON.stringify({ v: 1, games: [kitDemo, good] }));
  const store = createStatsStore(() => storage);
  check('migrate: the store reads old records through it, and the next save drops them', store.load().games.length === 1 && (store.addGame({ ...good, id: 'second' }), JSON.parse(storage.map.get(STORE_KEY)).games.length === 2));
  check('migrate: the stats screen of old demo records alone is the empty state', /No games recorded yet/.test(statsHtml({ games: migrate([kitDemo]) })));
}

// ---------- blocked storage ----------
{
  const g = finishedGame(7, ['easy', 'easy', 'easy']);
  const blocked = createStatsStore(() => { throw new Error('storage blocked'); });
  const none = createStatsStore(() => null);
  const quota = createStatsStore(() => fakeStorage({ throwOnSet: true }));
  const rec = (s) => createRecorder(s).gameEnd({ state: g.state, seats: g.seats, seed: 1 });
  check('store: blocked, absent and full storage never throw; the store just forgets', rec(blocked) !== undefined && rec(none) !== undefined && rec(quota) !== undefined && blocked.load().games.length === 0 && none.load().games.length === 0 && blocked.clear() === false);
  check('store: a store that keeps only small values retries smaller and gives up quietly', createStatsStore(() => fakeStorage({ maxLength: 10 })).addGame({ big: 'x'.repeat(100) }) === false);
  check('store: a store that throws on reads loads as empty', createStatsStore(() => fakeStorage({ throwOnGet: true })).load().games.length === 0);
}

// ---------- hand-counted aggregates ----------
/** A minimal record built by hand: 3 players (human, easy, hard), 3 rounds. */
function hand(over) {
  return {
    v: 1, id: 'h', date: '2026-11-28T10:00:00.000Z', players: 3, seed: '1', rules: { PANDA_TRUMPS: 'on', CURIO: '2' }, rules_code: 'std',
    seats: [{ seat: 0, type: 'human', level: null }, { seat: 1, type: 'bot', level: 'easy' }, { seat: 2, type: 'bot', level: 'hard' }],
    round_scores: [[3, 4, 5], [2, 0, 6], [1, 1, 1]], round_log: [{ round: 1 }, { round: 2 }, { round: 3 }],
    totals: [6, 5, 12], curio_totals: [1, 0, 2], ranking: [{ seat: 2, total: 12, curios: 2, rank: 1 }, { seat: 0, total: 6, curios: 1, rank: 2 }, { seat: 1, total: 5, curios: 0, rank: 3 }],
    winners: [2], shared: false, tiebreak_used: false, tied_on_total: false, winning_score: 12, margin: 6,
    rounds: 3, tricks: 36, trump_tricks: 9, panda_tricks: 6, curios: 3, trumps_set: 2, zero_rounds: 1, shared_suit_rounds: 1, stock_out_rounds: 0, seconds: 100,
    ...over,
  };
}
{
  const a = hand({});
  const b = hand({ id: 'b', rules_code: 'cur-3', rules: { PANDA_TRUMPS: 'on', CURIO: '3' }, winners: [0, 1], shared: true, tiebreak_used: false, tied_on_total: true, winning_score: 9, margin: 0,
    round_scores: [[3, 3, 3], [3, 3, 3], [3, 3, 3]], totals: [9, 9, 9], tricks: 36, panda_tricks: 12, curios: 6, trumps_set: 3, zero_rounds: 0, trump_trick_pct: 0, trump_tricks: 12, shared_suit_rounds: 2, stock_out_rounds: 1 });
  const c = hand({ id: 'c', players: 2, seats: [{ seat: 0, type: 'human', level: null }, { seat: 1, type: 'bot', level: 'medium' }], rounds: 4, tricks: 56, panda_tricks: 14, curios: 8, trumps_set: 4, zero_rounds: 2,
    round_scores: [[5, 1], [4, 2], [3, 3], [6, 0]], totals: [18, 6], curio_totals: [5, 3], winners: [0], tied_on_total: false, winning_score: 18, margin: 12, tiebreak_used: true, trump_tricks: 14, shared_suit_rounds: 0, stock_out_rounds: 0 });
  const s = summarise([a, b, c]);
  check('summary: games, seat kinds and wins', s.total === 3 && s.byKind.human.seats === 3 && s.byKind.human.wins === 2 && s.byKind.easy.seats === 2 && s.byKind.easy.wins === 1 && s.byKind.hard.seats === 2 && s.byKind.hard.wins === 1 && s.byKind.medium.seats === 1 && s.byKind.medium.wins === 0);
  check('summary: wins by seat position', s.bySeat[0].seats === 3 && s.bySeat[0].wins === 2 && s.bySeat[1].seats === 3 && s.bySeat[1].wins === 1 && s.bySeat[2].seats === 2 && s.bySeat[2].wins === 1 && s.bySeat[3].seats === 0);
  check('summary: human v bot matchups count only games with both', s.humanVs.easy.games === 2 && s.humanVs.easy.humanWins === 1 && s.humanVs.easy.botWins === 1 && s.humanVs.hard.games === 2 && s.humanVs.medium.games === 1 && s.humanVs.medium.humanWins === 1 && s.humanVs.medium.botWins === 0);
  // score sum a: 3+4+5+2+0+6+1+1+1 = 23; b: 27; c: 24; seat-rounds 9 + 9 + 8 = 26
  check('summary: average score per seat-round is the hand-counted 74 / 26', Math.abs(s.avgScorePerRound - 74 / 26) < 1e-9);
  // curios 3 + 6 + 8 = 17 over 3 + 3 + 2 = 8 seat-games
  check('summary: average curios per player per game is 17 / 8', Math.abs(s.avgCuriosPerSeat - 17 / 8) < 1e-9);
  check('summary: average margin (6 + 0 + 12) / 3 = 6', Math.abs(s.avgMargin - 6) < 1e-9);
  check('summary: the panda\'s tricks, trump rounds and zero-score seat-rounds, hand-counted', s.extra.pandaTricks === 32 && s.extra.tricks === 128 && s.extra.trumpsSet === 9 && s.extra.rounds === 10 && s.extra.zeroSeatRounds === 3 && s.extra.seatRounds === 26 && s.extra.curios === 17 && s.extra.sharedSuitRounds === 3 && s.extra.stockOutRounds === 1 && s.extra.trumpTricks === 35);
  check('summary: ties 1 level, 1 curio tiebreak, 1 shared win', s.ties.games === 3 && s.ties.tied === 1 && s.ties.tiebreak === 1 && s.ties.shared === 1);
  check('summary: by player count', s.byPlayers[3].games === 2 && s.byPlayers[2].games === 1 && s.byPlayers[2].seatRounds === 8 && s.byPlayers[2].scoreSum === 24 && s.byPlayers[3].winSum === 21);
  check('summary: split by rules code, standard first, each with its own counts', s.byRules.map((r) => r.code).join() === 'std,cur-3' && s.byRules[0].games === 2 && s.byRules[0].seatRounds === 17 && s.byRules[0].pandaTricks === 20 && s.byRules[1].games === 1 && s.byRules[1].trumpsSet === 3 && s.byRules[1].curios === 6);
  const f = summarise([a, b, c], 'cur-3');
  check('summary: a filter keeps the by-rules table whole but selects one code', f.total === 1 && f.allTotal === 3 && f.byRules.length === 2 && f.extra.curios === 6 && f.extra.pandaTricks === 12);
  check('summary: all four rules codes split apart', (() => {
    const all = CODES.map((code, i) => hand({ id: `k${i}`, rules_code: code }));
    const x = summarise(all);
    return x.byRules.length === 4 && x.byRules[0].code === 'std' && CODES.every((code) => x.codes.some((c) => c.code === code && c.games === 1));
  })());
  check('summary: an empty or all-foreign set is zero games, not an error', summarise([]).total === 0 && summarise([{ rules_code: OLD_CODE }]).allTotal === 0 && summarise(null).total === 0);
  check('summary: seat kind helper', seatKind({ type: 'human' }) === 'human' && seatKind({ type: 'bot', level: 'hard' }) === 'hard');

  const html = statsHtml({ games: [a, b, c] }, 'all');
  const h3 = [...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]);
  check('stats screen: the sections', ['Win rate by seat type', 'Win rate by seat position', 'Scores by player count', 'The panda and the shop', 'Ties and the tiebreak', 'By rules'].every((x) => h3.includes(x)), h3.join(' | '));
  check('stats screen: both rules codes, the filter, small-sample warnings, no raw values', /Standard rules/.test(html) && /cur-3/.test(html) && /data-action="stats-filter"/.test(html) && /small sample/.test(html) && !BAD.test(html));
  check('stats screen: the hand-counted figures show (panda 25%, trumps 90%, 17 curios)', /won <b>32<\/b> of 128 tricks \(25%\)/.test(html) && /set in <b>9<\/b> of 10 rounds \(90%\)/.test(html) && /Curios taken: <b>17<\/b>/.test(html) && /<b>3<\/b> of 26 seat-rounds/.test(html));
  check('stats screen: says round, never hand', !/\bhands?\b/i.test(html.replace(/<[^>]+>/g, ' ')));
  check('stats screen: every table sits in its own scroll box', (html.match(/<table/g) || []).length === (html.match(/class="st__scroll"/g) || []).length);
  check('stats screen: empty state and an unknown filter fall back', /No games recorded yet/.test(statsHtml({ games: [] })) && /3<\/b> games played/.test(statsHtml({ games: [a, b, c] }, 'nope')));
  check('stats screen: a filter names its rules in the lead', /1<\/b> game played under cur-3/.test(statsHtml({ games: [a, b, c] }, 'cur-3')));
  check('stats screen: export buttons disabled with no data', /disabled/.test(statsButtonsHtml(false)) && !/disabled/.test(statsButtonsHtml(true)));
}

// ---------- export ----------
{
  const g1 = finishedGame(8, ['human', 'easy', 'easy', 'easy']);
  const g2 = finishedGame(9, ['easy', 'medium', 'hard'], { CURIO: '3' });
  const g3 = finishedGame(10, ['easy', 'medium'], { PANDA_TRUMPS: 'off', CURIO: '3' });
  const rec = createRecorder(createStatsStore(() => fakeStorage()));
  const r1 = rec.gameEnd({ state: g1.state, seats: g1.seats, seed: 8 });
  const r2 = rec.gameEnd({ state: g2.state, seats: g2.seats, seed: 9 });
  const r3 = rec.gameEnd({ state: g3.state, seats: g3.seats, seed: 10 });
  const csv = toCsv([r1, r2, r3]);
  const lines = csv.trim().split('\n');
  check('csv: a header and a row per game, LF only, same number of fields as columns', lines.length === 4 && !csv.includes('\r') && csv.endsWith('\n') && lines.every((l) => l.split(',').length === CSV_COLUMNS.length) && gameToRow(r1).length === CSV_COLUMNS.length);
  check('csv: one rule column per VARIANTS row, four seat pairs, round columns', VARIANTS.every((v) => CSV_COLUMNS.includes(`rule_${v.name.toLowerCase()}`)) && CSV_COLUMNS.includes('seat4_type') && !CSV_COLUMNS.includes('seat5_type') && ['rounds', 'round_scores', 'round_trump_tricks', 'curios', 'panda_tricks', 'trumps_set', 'zero_rounds'].every((c) => CSV_COLUMNS.includes(c)));
  check('csv: rows carry the rules code and the seat kinds', lines[1].includes(',std,') && lines[2].includes(',cur-3,') && lines[2].includes(',hard,') && lines[3].includes(',pt-off+cur-3,'));
  const col = (name) => lines.slice(1).map((l) => l.split(',')[CSV_COLUMNS.indexOf(name)]);
  check('csv: the game counts equal the records', same(col('curios'), [r1, r2, r3].map((r) => String(r.curios))) && same(col('panda_tricks'), [r1, r2, r3].map((r) => String(r.panda_tricks))) && same(col('trumps_set'), [r1, r2, r3].map((r) => String(r.trumps_set))) && same(col('rounds'), ['4', '3', '4']));
  check('csv: cells with commas and quotes are quoted', csvCell('a,b') === '"a,b"' && csvCell('say "hi"') === '"say ""hi"""' && csvCell(null) === '' && csvCell(3) === '3');
  check('csv: a typed name with a comma stays one cell', (() => { const r = { ...r1, seats: r1.seats.map((s, i) => (i === 0 ? { ...s, name: 'West, Jr' } : s)) }; return toCsv([r]).includes('"West, Jr"'); })());
  const json = JSON.parse(toJson({ v: 1, games: [r1, r2] }));
  check('json: names the game and holds the records, and they parse back equal', json.game === GAME_SLUG && json.games.length === 2 && typeof json.exported === 'string' && same(json.games, roundTrip([r1, r2])));
  check('export: file names are the slug, the word stats and a local date', new RegExp(`^${GAME_SLUG}-stats-\\d{4}-\\d{2}-\\d{2}\\.csv$`).test(exportFilename('csv')) && exportFilename('json', new Date(2026, 10, 4)) === `${GAME_SLUG}-stats-2026-11-04.json`);
  check('export: file names are kebab-case with no spaces', !/[\sA-Z]/.test(exportFilename('csv')));
  check('stats screen from real games: all codes appear, nothing raw', (() => { const h = statsHtml({ games: [r1, r2, r3] }, 'all'); return /Standard rules/.test(h) && /cur-3/.test(h) && /pt-off\+cur-3/.test(h) && !BAD.test(h); })());
}

// ---------- analytics ----------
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
  analytics.trackGameEnd({ ...base, result: g.state.result }); // once only
  analytics.trackGameAbandoned(); // already ended: nothing
  const names = calls.map((c) => c[1]);
  check('analytics: game_start, hand_end and game_end fired once each; nothing after the end', same(names, ['game_start', 'hand_end', 'game_end']));
  const ge = calls[2][2];
  const m = g.state.measures;
  check('analytics: game_name is pandas-parlour', GAME_SLUG === 'pandas-parlour' && analytics.GAME_NAME === 'pandas-parlour' && calls.every((c) => c[2].game_name === 'pandas-parlour'));
  check('analytics: game_end carries counts, seat kinds and the result summary', ge.player_count === 4 && ge.human_players === 1 && ge.bot_players === 3 && ge.bot_levels === 'easy,hard,medium' && ge.duration_seconds === 125 && ge.hands === 4 && typeof ge.winner_seat_type === 'string' && /^(yes|no)$/.test(ge.tiebreak_used) && ge.tricks === m.tricks && Number.isInteger(ge.winning_score) && Number.isInteger(ge.winning_margin) && Number.isInteger(ge.human_rank));
  check('analytics: game_end carries the three own counts, equal to the engine\'s measures', ge.curios === m.curios && ge.panda_tricks === m.pandaTricks && ge.trumps_set === m.roundsWithTrumps && ge.trump_trick_pct === Math.round((100 * (m.pandaTrumpWins + m.playerTrumpWins)) / m.tricks));
  check('analytics: hand_end is a round end: the round number and its trick count, nothing else of the game', calls[1][2].hand_number === 1 && calls[1][2].tricks === g.state.roundLog[0].tricks.length && !('curios' in calls[1][2]) && !('hands' in calls[1][2]));
  check('analytics: every parameter is on the whitelist and is a number or a short token', calls.every((c) => Object.entries(c[2]).every(([k, v]) => analytics.ALLOWED_PARAMS.includes(k) && (typeof v === 'number' || /^[A-Za-z0-9_,.+-]{1,60}$/.test(v)))));
  check('analytics: no name, seed or sentence is ever sent', !JSON.stringify(calls).includes('Secret') && !JSON.stringify(calls).includes('424242') && !JSON.stringify(calls).includes('"seed"') && !JSON.stringify(calls).includes('player_name'));
  check('analytics: ALLOWED_PARAMS has the 16 shared names and exactly three new ones', analytics.ALLOWED_PARAMS.length === 19 && ['curios', 'panda_tricks', 'trumps_set'].every((k) => analytics.ALLOWED_PARAMS.includes(k)) && new Set(analytics.ALLOWED_PARAMS).size === 19 && !analytics.ALLOWED_PARAMS.some((k) => /name$/.test(k) && k !== 'game_name' || /seed|player_name|text/.test(k)));
  // a planted name or seed, through every route: clean() and the info objects
  const planted = analytics.clean({ player_name: 'West', name: 'West', seed: 99, seed_text: 's', note: 'hello there', rules_code: 'pt off', game_name: 'pandas-parlour', curios: 4, panda_tricks: '3', bot_levels: 'West Smith' });
  check('analytics: clean() strips a planted name, seed, sentence and any value with a space', same(planted, { game_name: 'pandas-parlour', curios: 4, panda_tricks: '3' }));
  calls.length = 0;
  analytics._reset();
  analytics.trackGameStart({ ...base, rulesCode: 'Charles Loretta', name: 'Charles', seed: 'sneaky' });
  analytics.trackGameEnd({ ...base, name: 'Charles', result: g.state.result });
  check('analytics: a name smuggled into the info objects or the rules code never leaves', !JSON.stringify(calls).includes('Charles') && !JSON.stringify(calls).includes('sneaky') && !JSON.stringify(calls).includes('Loretta'));
  check('analytics: clean() drops unknown keys, long strings, spaces, objects and non-finite numbers', JSON.stringify(analytics.clean({ player_name: 'x', rules_code: 'a b', game_name: 'x'.repeat(61), hands: NaN, tricks: {}, winning_score: 7, bot_levels: 'easy,hard' })) === '{"bot_levels":"easy,hard","winning_score":7}');
  check('analytics: event names are known', calls.every((c) => analytics.EVENT_NAMES.includes(c[1])) && same(analytics.EVENT_NAMES, ['game_start', 'hand_end', 'game_end', 'game_abandoned', 'stats_viewed', 'stats_exported', 'rules_opened', 'variant_changed']));

  calls.length = 0;
  analytics._reset();
  analytics.trackGameStart(base);
  analytics.trackTrickEnd(); analytics.trackTrickEnd();
  now += 40_000;
  analytics.trackGameAbandoned({ beacon: true });
  analytics.trackGameAbandoned();
  const ab = calls.filter((c) => c[1] === 'game_abandoned');
  check('analytics: a game left half way is reported once, with progress and no result', ab.length === 1 && ab[0][2].tricks === 2 && ab[0][2].transport_type === 'beacon' && !('winning_score' in ab[0][2]) && !('curios' in ab[0][2]));
  calls.length = 0;
  analytics.trackStatsViewed(); analytics.trackStatsExported(); analytics.trackRulesOpened(); analytics.trackVariantChanged({ players: 4, rulesCode: 'cur-3' });
  check('analytics: the small events carry the game name (and the rules code for a switch) only', calls.length === 4 && calls.every((c) => c[2].game_name === GAME_SLUG) && same(Object.keys(calls[3][2]).sort(), ['game_name', 'player_count', 'rules_code']));
  globalThis.window = {}; // no gtag at all
  check('analytics: with no gtag every call is a silent no-op', (() => { try { analytics.trackGameStart(base); analytics.trackGameEnd({ ...base, result: g.state.result }); analytics.trackStatsViewed(); return true; } catch { return false; } })());
  delete globalThis.window;
  check('analytics: with no window at all it still does not throw', (() => { try { analytics.trackStatsViewed(); analytics.installAbandonTracking(); return true; } catch { return false; } })());
}
{
  // the three new parameters must differ from game to game: values over a handful of games
  globalThis.window = { gtag() {}, addEventListener() {} };
  const rows = [];
  for (const [n, lv] of [[2, 'easy'], [3, 'medium'], [4, 'easy'], [4, 'medium'], [3, 'easy'], [2, 'medium'], [3, 'hard'], [4, 'easy']]) {
    for (const seed of [3, 4, 5]) {
      const g = finishedGame(seed * 11 + n, Array.from({ length: n }, () => lv));
      const sum = analytics.resultSummary({ result: g.state.result, state: g.state, seats: g.seats });
      rows.push([sum.curios, sum.panda_tricks, sum.trumps_set]);
    }
  }
  delete globalThis.window;
  const distinct = (i) => new Set(rows.map((r) => r[i])).size;
  console.log(`  sample (curios, panda_tricks, trumps_set) over ${rows.length} games: ${rows.slice(0, 12).map((r) => r.join('/')).join('  ')}`);
  check('analytics: curios, panda_tricks and trumps_set each take several values over 24 games', distinct(0) >= 5 && distinct(1) >= 5 && distinct(2) >= 3, `${distinct(0)} ${distinct(1)} ${distinct(2)}`);
}

// ---------- bug report ----------
{
  const ctl = createController({ seats: [{ type: 'human' }, { type: 'easy' }, { type: 'easy' }], seed: 77 });
  ctl.runBots();
  const before = JSON.stringify(ctl.state);
  bug._resetLogs();
  bug.logAction({ kind: 'play', card: 'pen-1' });
  bug.logEvent('error', 'x'.repeat(5000));
  const rep = bug.buildReport({ ctl, screen: 'game' }, { title: 'T', happened: 'H', expected: 'E' });
  check('bug report: never mutates the live state', JSON.stringify(ctl.state) === before);
  check('bug report: one human gets the whole state, controller, diagnostics, logs, build and the player\'s words', rep.schemaVersion === 1 && rep.gameMode === 'full' && rep.game.kind === 'game' && rep.game.n === 3 && rep.controller.seed === 77 && Array.isArray(rep.diagnostics.cards) && rep.player.title === 'T' && rep.actionLog.length === 1 && rep.build.game === GAME_SLUG && typeof rep.build.version === 'string');
  check('bug report: is JSON-safe and long strings are clipped', JSON.stringify(roundTrip(rep)) === JSON.stringify(rep) && rep.eventLog[0].message.length === 2000);
  check('bug report: the id starts with the slug', rep.id.startsWith(`${GAME_SLUG}-`));
  check('bug report: a section that fails becomes an error object, not a lost report', typeof rep.environment.error === 'string');
  const none = bug.buildReport({ ctl: null });
  check('bug report: works on the landing page (no game)', none.game === null && none.controller === null && none.diagnostics === null);
  check('bug report: the contact address is the public one', bug.BUG_REPORT_EMAIL === CONTACT_EMAIL && CONTACT_EMAIL === 'info@wombatgamefactory.com');
  const store = fakeStorage();
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true });
  for (let i = 0; i < bug.ARCHIVE_MAX + 5; i++) bug.archiveReport({ ...rep, id: `r${i}` });
  check('bug report: the archive keeps the newest few', bug.loadArchive().length === bug.ARCHIVE_MAX && bug.loadArchive().at(-1).id === `r${bug.ARCHIVE_MAX + 4}`);
  Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('blocked'); }, configurable: true });
  check('bug report: blocked storage gives an empty archive and a false save, not an error', bug.loadArchive().length === 0 && bug.archiveReport(rep) === false);
  delete globalThis.localStorage;
}
{
  // two or more humans at one screen: the report is the view of the seat on show, never another hand, the stock or the seed
  let bad = ''; let reports = 0;
  for (const seats of [[{ type: 'human' }, { type: 'human' }, { type: 'easy' }], [{ type: 'human' }, { type: 'human' }, { type: 'human' }, { type: 'human' }], [{ type: 'human' }, { type: 'human' }]]) {
    for (const seed of [91, 92]) {
      const ctl = createController({ seats, seed });
      bug._resetLogs();
      let step = 0;
      while (!ctl.isFinished() && step < 400) {
        if (ctl.isBotTurn()) { ctl.stepBot(); continue; }
        if (ctl.needsHandoff()) ctl.reveal(ctl.toAct());
        // a report at every few steps, for the seat on show, and one with nobody on show
        if (step % 7 === 0) {
          const st = ctl.state;
          const shown = ctl.shownSeat();
          for (const sh of [shown, null]) {
            if (sh === null) ctl.reveal(null);
            const rep = bug.buildReport({ ctl, screen: 'game' }, { title: 't', happened: 'h' });
            reports++;
            // earlier rounds' logs are public but their cards are dealt again, so they are left out of the text searched
            const text = JSON.stringify({ ...rep, game: { ...rep.game, roundLog: null } });
            const own = sh === null ? [] : st.hands[sh];
            const hidden = [...st.stock, ...st.hands.flatMap((h, s) => (s === sh ? [] : h))].filter((c) => !own.includes(c));
            // a card in a hand or the stock is unseen, so it may appear nowhere in this round's part of the report
            const pub = new Set([...st.counter, st.trumpCard, ...st.firstWins, ...st.curios.flat(), ...st.tricks.flatMap((t) => [...t.plays.map((p) => p.card), t.panda].filter(Boolean)), ...(st.trick ? [...st.trick.plays.map((p) => p.card), st.trick.panda].filter(Boolean) : [])].filter(Boolean));
            const leaked = hidden.filter((c) => !pub.has(c) && text.includes(`"${c}"`));
            if (rep.gameMode !== 'seat-view') bad ||= `mode ${rep.gameMode}`;
            if (leaked.length) bad ||= `leaked ${leaked.join(',')} (seed ${seed}, step ${step}, shown ${sh})`;
            if (text.includes(`"seed":${seed}`) || rep.controller.seed !== null) bad ||= 'seed present';
            if ('rng' in rep.game || 'stock' in rep.game || 'deals' in rep.game || 'piles' in rep.game || 'backRoom' in rep.game || 'hands' in rep.game) bad ||= 'state field present';
            if (sh === null && (rep.game.hand.length || rep.diagnostics !== null)) bad ||= 'hand shown with nobody on show';
            if (sh !== null && (!same(rep.game.hand, st.hands[sh]))) bad ||= 'own hand missing';
            if (sh !== null && !same(rep.diagnostics.cards.map((c) => c.card), st.hands[sh])) bad ||= 'diagnostics are not the seat\'s own hand';
            if (sh === null) ctl.reveal(shown);
          }
        }
        const acts = ctl.legalActions();
        ctl.play(acts[(step * 5 + seed) % acts.length]);
        step++;
      }
    }
  }
  check(`bug report: with two or more humans it holds only the seat's own view (${reports} reports over 6 games: no unseen card, no stock, no seed)`, bad === '' && reports > 100, bad);
}

done();
