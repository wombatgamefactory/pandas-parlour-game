// sim-report.mjs - summarises one or more sim.mjs JSON files.
//
//   node tests/sim-report.mjs a.json [b.json ...]            one summary per file, then a side-by-side table
//   node tests/sim-report.mjs --vs=std.json variant.json     paired differences, variant minus standard (same seeds)
//
// Every table says whether its figures are PER GAME or PER ROUND:
//   per game  = one count per finished game (4 / 3 / 4 rounds at 2 / 3 / 4 players);
//   per round = one count per round, pooled over every round of every game.
// Intervals are 95%. Rates over games use the Wilson interval; everything over rounds is the mean (or a ratio of
// sums) with a normal interval from the spread between rounds; a ratio of two counts uses the delta method.
// Win % shares a tie 1/winners. "tiebreak" is the game's rule (most curios over the game among players tied on
// the top total, then shared); "no tiebreak" shares every tie on the top total.
// Everything is recomputed from the records, so a file made by an older run of the simulator still reads.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// ---------- numbers ----------
export function wilson(k, n, z = 1.96) {
  if (n <= 0) return [0, 0];
  const p = k / n; const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
export const pct = (x, d = 1) => (x * 100).toFixed(d);
export const ci = (k, n) => { const [lo, hi] = wilson(k, n); return `${pct(k / n)} [${pct(lo)}, ${pct(hi)}]`; };
const sum = (xs) => xs.reduce((s, x) => s + x, 0);
export const mean = (xs) => (xs.length ? sum(xs) / xs.length : NaN);
export const sd = (xs) => { const m = mean(xs); return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / Math.max(1, xs.length - 1)); };
export const half = (xs) => (1.96 * sd(xs)) / Math.sqrt(xs.length);
export const pm = (xs, d = 2) => `${mean(xs).toFixed(d)} ±${half(xs).toFixed(d)}`;
/** Mean of 0/1 (or per-round share) values as a percentage with a normal interval from the spread. */
export const pmPct = (xs, d = 1) => `${pct(mean(xs), d)}% ±${pct(half(xs), d)}`;
/** Ratio of sums, as a percentage, delta-method interval: num[i], den[i] per cluster. */
export function ratio(num, den, d = 1, asPct = true) {
  const D = sum(den); if (D === 0) return '-';
  const r = sum(num) / D;
  const se = Math.sqrt(sum(num.map((x, i) => (x - r * den[i]) ** 2))) / D;
  const f = (v) => (asPct ? pct(v, d) : v.toFixed(d));
  return `${f(r)}${asPct ? '%' : ''} ±${f(1.96 * se)}`;
}
export function diffZ(xs, ys) {
  const se = Math.sqrt(sd(xs) ** 2 / xs.length + sd(ys) ** 2 / ys.length);
  return se === 0 ? 0 : (mean(xs) - mean(ys)) / se;
}

// ---------- game level ----------
/** Winners of one game under the standard tiebreak (most curios over the game) and with none. */
export function winnersOf(g) {
  const top = Math.max(...g.tot);
  const tied = g.tot.map((t, s) => (t === top ? s : -1)).filter((s) => s >= 0);
  const most = Math.max(...tied.map((s) => g.cur[s]));
  return { tied, noTb: tied, withTb: tied.filter((s) => g.cur[s] === most) };
}

/** Per-round values the report is built from (one object per round, in game order). */
export function roundRows(games) {
  const rows = [];
  games.forEach((g, gi) => {
    const n = g.n;
    g.h.forEach((h, ri) => {
      const cv = g.cv ?? 2;
      const total = sum(h.s);
      const share = [];
      for (let s = 0; s < n; s++) {
        const su = h.su ? h.su[s] : '-';
        const sharedWith = su !== '-' && [...h.su].some((x, o) => o !== s && x === su);
        share.push(sharedWith);
      }
      rows.push({
        g: gi, r: ri, n, h, cv, tp: h.tp, lv: g.lv,
        meanScore: mean(h.s), total, zeros: h.s.filter((x) => x === 0).length,
        curioPts: sum(h.c) * cv, edge: h.s[h.L] - mean(h.s), share,
        pandaWins: h.pt, ruffs: h.pw, sk: h.sk, ts: h.ts,
        stockOut: h.sk !== null && h.sk !== undefined, counterEmpty: h.ce !== null && h.ce !== undefined,
        settledBeforeLast: h.st < h.tp, settledTwoBefore: h.st <= h.tp - 2,
      });
    });
  });
  return rows;
}

export function summarise(data) {
  const gs = data.games; const N = gs.length;
  const n = data.meta.players;
  const W = gs.map(winnersOf);
  const credit = (list, s) => (list.includes(s) ? 1 / list.length : 0);
  const levels = [...new Set(gs.flatMap((g) => g.lv))].sort();
  const rows = roundRows(gs);

  const bySeat = Array.from({ length: n }, (_, s) => ({ seat: s, k: sum(gs.map((g, i) => credit(W[i].withTb, s))), n: N }));
  const byOffset = Array.from({ length: n }, (_, o) => ({ off: o, k: sum(gs.map((g, i) => credit(W[i].withTb, (g.fd + o) % n))), n: N }));
  const byLevel = levels.map((lv) => {
    const cred = []; const cred0 = []; const scores = []; const seatRounds = []; const gmargin = [];
    gs.forEach((g, i) => {
      for (let s = 0; s < n; s++) {
        if (g.lv[s] !== lv) continue;
        gmargin.push(g.tot[s] - mean(g.tot.filter((_, o) => o !== s)));
        cred.push(credit(W[i].withTb, s)); cred0.push(credit(W[i].noTb, s)); scores.push(g.tot[s]);
      }
    });
    rows.forEach((x) => {
      for (let s = 0; s < n; s++) {
        if (x.lv[s] !== lv) continue;
        const others = x.h.s.filter((_, o) => o !== s);
        const topS = Math.max(...x.h.s); const nTop = x.h.s.filter((v) => v === topS).length;
        seatRounds.push({ rw: x.h.s[s] === topS ? 1 / nTop : 0, margin: x.h.s[s] - mean(others), score: x.h.s[s], zero: x.h.s[s] === 0 ? 1 : 0, leads: x.h.ld ? x.h.ld[s] : 0, fed: x.h.fe ? x.h.fe[s] : 0, curios: x.h.c[s], share: x.share[s] });
      }
    });
    return { lv, cred, cred0, k: sum(cred), k0: sum(cred0), n: cred.length, base: 1 / n, scores, seatRounds, gmargin };
  });
  const exp = N / n;
  const chi = sum(bySeat.map((b) => ((b.k - exp) ** 2) / exp));
  const totals = gs.flatMap((g) => g.tot);
  const finals = gs.map((g) => Math.max(...g.tot));
  const margins = gs.map((g) => { const t = [...g.tot].sort((a, b) => b - a); return t[0] - t[1]; });
  // does the leader going into the last round hold on? (per game)
  const heldLast = gs.map((g) => {
    const before = g.tot.map((t, s) => t - g.h[g.h.length - 1].s[s]);
    const top = Math.max(...before);
    const lead = before.map((t, s) => (t === top ? s : -1)).filter((s) => s >= 0);
    return lead.length === 1 && g.win.length === 1 && g.win[0] === lead[0] ? 1 : 0;
  });
  return {
    N, n, R: rows.length, rows, W, bySeat, byOffset, byLevel, chi, levels, totals, finals, margins, heldLast,
    tiedArr: W.map((w) => (w.tied.length > 1 ? 1 : 0)),
    tbArr: W.map((w) => (w.withTb.length < w.tied.length ? 1 : 0)),
    sharedArr: W.map((w) => (w.withTb.length > 1 ? 1 : 0)),
  };
}

// ---------- output ----------
export function table(headers, rows) {
  const widths = headers.map((h, i) => Math.max(String(h).length, ...rows.map((r) => String(r[i]).length)));
  const fmt = (r) => '| ' + r.map((c, i) => String(c).padEnd(widths[i])).join(' | ') + ' |';
  return [fmt(headers), '| ' + widths.map((w) => '-'.repeat(w)).join(' | ') + ' |', ...rows.map(fmt)].join('\n');
}

export function labelOf(data) {
  const m = data.meta;
  const v = Object.entries(m.variants || {}).map(([k, x]) => `${k}=${x}`).join(' ');
  const c = Object.entries(m.consts || {}).map(([k, x]) => `${k}=${x}`).join(' ');
  return `${m.players}p ${m.seats.join(',')}${m.rotate ? '' : ' (fixed seats)'}${m.jitter ? ` j${m.jitter}` : ''}${v ? ` ${v}` : ''}${c ? ` ${c}` : ''}`;
}

/** The per-round measures as [name, formatter(rows)] pairs; the one place the definitions live. */
export const ROUND_MEASURES = [
  ['round score per player, mean', (R) => pm(R.map((x) => x.meanScore))],
  ['round score per player, sd between players\' rounds', (R) => sd(R.flatMap((x) => x.h.s)).toFixed(2)],
  ['curio points as a share of all points', (R) => ratio(R.map((x) => x.curioPts), R.map((x) => x.total))],
  ['panda share of tricks', (R) => ratio(R.map((x) => x.pandaWins), R.map((x) => x.tp))],
  ['panda wins 0 tricks', (R) => pmPct(R.map((x) => (x.pandaWins === 0 ? 1 : 0)))],
  ['panda wins 3 or more tricks', (R) => pmPct(R.map((x) => (x.pandaWins >= 3 ? 1 : 0)))],
  ['panda wins that are by a trump over the led suit', (R) => ratio(R.map((x) => x.ruffs), R.map((x) => x.pandaWins))],
  ['trumps get set (the panda wins a trick)', (R) => pmPct(R.map((x) => (x.ts === null ? 0 : 1)))],
  ['trick on which trumps are set (when they are), mean', (R) => { const t = R.filter((x) => x.ts !== null).map((x) => x.ts); return t.length ? pm(t) : '-'; }],
  ['leads his reply beats (share of leads)', (R) => ratio(R.map((x) => x.h.fl), R.map((x) => x.tp))],
  ['... and he keeps the trick (share of those leads)', (R) => ratio(R.map((x) => x.h.fw), R.map((x) => x.h.fl))],
  ['player-rounds that score nothing', (R) => pmPct(R.map((x) => x.zeros / x.n))],
  ['rounds where two or more players share a suit', (R) => pmPct(R.map((x) => x.h.sh))],
  ['stock runs out (the restock that empties it)', (R) => pmPct(R.map((x) => (x.stockOut ? 1 : 0)))],
  ['... how far through the round it runs out, mean', (R) => { const t = R.filter((x) => x.stockOut).map((x) => x.sk / x.tp); return t.length ? pmPct(t, 1) : '-'; }],
  ['restocks refused per round (stock empty), mean', (R) => pm(R.map((x) => x.h.rd))],
  ['panda sits out for want of a card, per round', (R) => pm(R.map((x) => x.h.so))],
  ['first leader\'s score minus the table mean', (R) => pm(R.map((x) => x.edge))],
  ['top scorer(s) already final one trick before the end', (R) => pmPct(R.map((x) => (x.settledBeforeLast ? 1 : 0)))],
  ['top scorer(s) already final two tricks before the end', (R) => pmPct(R.map((x) => (x.settledTwoBefore ? 1 : 0)))],
];

const asProp = (arr) => ci(sum(arr), arr.length);

function gameTable(S) {
  return table(['per game', 'figure [95% interval]'], [
    ['games', String(S.N)],
    ['final total per player, mean (sd)', `${mean(S.totals).toFixed(1)} (${sd(S.totals).toFixed(1)})`],
    ['winner\'s total, mean', mean(S.finals).toFixed(1)],
    ['margin 1st over 2nd, mean', pm(S.margins)],
    ['tie for 1st on the total, before any tiebreak %', asProp(S.tiedArr)],
    ['tiebreak (curios) decides %', asProp(S.tbArr)],
    ['still shared after the tiebreak %', asProp(S.sharedArr)],
    ['leader before the last round wins the game %', asProp(S.heldLast)],
    ['seat chi-square (df n-1)', S.chi.toFixed(1)],
  ]);
}

export function report(files, { detail = false } = {}) {
  const loaded = files.map((f) => ({ f, data: JSON.parse(readFileSync(f, 'utf8')) }));
  const S = loaded.map((x) => ({ x, s: summarise(x.data) }));
  const out = [];
  if (S.length > 1) {
    const cols = ['per round unless said (rounds pooled)', ...S.map(({ x }, i) => `[${i + 1}] ${labelOf(x.data)}`)];
    out.push('== Side by side ==');
    out.push(table(cols, [
      ['games / rounds', ...S.map(({ s }) => `${s.N} / ${s.R}`)],
      ...ROUND_MEASURES.map(([name, f]) => [name, ...S.map(({ s }) => f(s.rows))]),
      ['PER GAME: tie for 1st on the total %', ...S.map(({ s }) => asProp(s.tiedArr))],
      ['PER GAME: tiebreak decides %', ...S.map(({ s }) => asProp(s.tbArr))],
      ['PER GAME: still shared %', ...S.map(({ s }) => asProp(s.sharedArr))],
    ]));
  }
  S.forEach(({ x, s }, i) => {
    out.push('', `== [${i + 1}] ${labelOf(x.data)} (seed ${x.data.meta.seed}) ==`);
    out.push('', 'PER GAME', gameTable(s));
    out.push('', 'Win % by bot, PER GAME (base rate 1/n; a tie is shared 1/winners):');
    out.push(table(['bot', 'seat-games', 'win % tiebreak [95% CI]', 'win % no tiebreak [95% CI]', 'base %', 'final total, mean'],
      s.byLevel.map((b) => [b.lv, b.n, ci(b.k, b.n), ci(b.k0, b.n), pct(b.base), mean(b.scores).toFixed(2)])));
    if (detail || s.byLevel.length === 1 || !x.data.meta.rotate) {
      out.push('', 'Win % by seat number, PER GAME:');
      out.push(table(['seat', 'win % [95% CI]'], s.bySeat.map((b) => [b.seat, ci(b.k, b.n)])));
    }
    out.push('', 'Win % by position after the first dealer, PER GAME (0 = the dealer of round 1, 1 = the first leader):');
    out.push(table(['offset', 'win % [95% CI]'], s.byOffset.map((b) => [b.off, ci(b.k, b.n)])));
    out.push('', `PER ROUND (${s.R} rounds pooled):`);
    out.push(table(['measure', 'figure ±95%'], ROUND_MEASURES.map(([name, f]) => [name, f(s.rows)])));
    if (s.levels.length > 1 || detail) {
      out.push('', 'By bot, PER ROUND (seat-rounds):');
      out.push(table(['bot', 'seat-rounds', 'round score, mean', 'round margin over the other seats', 'game margin over the other seats (PER GAME)', 'round win % (a tie shared; base 1/n)', 'scores nothing', 'leads that feed the panda (share of its leads)', 'curios per round'],
        s.byLevel.map((b) => [b.lv, b.seatRounds.length, pm(b.seatRounds.map((r) => r.score)), pm(b.seatRounds.map((r) => r.margin)), pm(b.gmargin), pmPct(b.seatRounds.map((r) => r.rw)), pmPct(b.seatRounds.map((r) => r.zero)),
          ratio(b.seatRounds.map((r) => r.fed), b.seatRounds.map((r) => r.leads)), mean(b.seatRounds.map((r) => r.curios)).toFixed(2)])));
    }
    const sr = s.rows.flatMap((r) => r.share.map((v, k) => ({ v, score: r.h.s[k], su: r.h.su ? r.h.su[k] : '-' })));
    const grp = (f) => sr.filter(f).map((q) => q.score);
    const g1 = grp((q) => q.su !== '-' && q.v); const g2 = grp((q) => q.su !== '-' && !q.v); const g3 = grp((q) => q.su === '-');
    const zero = (xs) => (xs.length ? pmPct(xs.map((x) => (x === 0 ? 1 : 0))) : '-');
    out.push('', 'Sharing a suit, PER ROUND (seat-rounds):');
    out.push(table(['group', 'seat-rounds', 'round score, mean', 'scores nothing'], [
      ['sets a suit that another player also holds', g1.length, g1.length ? pm(g1) : '-', zero(g1)],
      ['sets a suit nobody else holds', g2.length, g2.length ? pm(g2) : '-', zero(g2)],
      ['won no trick, so has no suit', g3.length, g3.length ? pm(g3) : '-', zero(g3)],
    ]));
  });
  return out.join('\n');
}

// ---------- paired comparison: variant against standard, same seeds ----------
/**
 * Differences (variant minus standard), paired by game number and round number. Both files must hold the same
 * seed, players and games, so that round r of game i was dealt identically.
 */
export function pairedReport(stdFile, varFile) {
  const A = JSON.parse(readFileSync(stdFile, 'utf8')); const B = JSON.parse(readFileSync(varFile, 'utf8'));
  if (A.meta.seed !== B.meta.seed || A.meta.players !== B.meta.players || A.games.length !== B.games.length) throw new Error('paired files need the same seed, players and games');
  const a = summarise(A); const b = summarise(B);
  const pairs = a.rows.map((x, i) => [x, b.rows[i]]);
  const d = (f) => { const xs = pairs.map(([x, y]) => f(y) - f(x)); const m = mean(xs); return `${m >= 0 ? '+' : ''}${m.toFixed(3)} ±${half(xs).toFixed(3)}`; };
  const dp = (f) => { const xs = pairs.map(([x, y]) => f(y) - f(x)); const m = mean(xs) * 100; return `${m >= 0 ? '+' : ''}${m.toFixed(1)} ±${(half(xs) * 100).toFixed(1)}`; };
  const sa = (R, f) => pct(mean(R.map(f)), 1);
  const defs = [
    ['panda share of tricks', (x) => x.pandaWins / x.tp, 'p'],
    ['trumps get set', (x) => (x.ts === null ? 0 : 1), 'p'],
    ['trick on which trumps set, when set', null, 'x'],
    ['leads his reply beats (share of leads)', (x) => x.h.fl / x.tp, 'p'],
    ['player-rounds scoring nothing', (x) => x.zeros / x.n, 'p'],
    ['rounds with a shared suit', (x) => x.h.sh, 'p'],
    ['stock runs out', (x) => (x.stockOut ? 1 : 0), 'p'],
    ['round score per player (points)', (x) => x.meanScore, 'n'],
    ['curio points as a share of points (mean of each share)', (x) => x.curioPts / x.total, 'p'],
    ['first leader minus table mean (points)', (x) => x.edge, 'n'],
    ['top scorer(s) final one trick early', (x) => (x.settledBeforeLast ? 1 : 0), 'p'],
  ];
  const rows = defs.filter((q) => q[2] !== 'x').map(([name, f, kind]) => [name, kind === 'p' ? `${sa(a.rows, f)}%` : mean(a.rows.map(f)).toFixed(2), kind === 'p' ? `${sa(b.rows, f)}%` : mean(b.rows.map(f)).toFixed(2), kind === 'p' ? `${dp(f)} pts` : d(f)]);
  const out = [`PER ROUND, ${a.R} paired rounds (${a.N} games): [std] ${labelOf(A)}   [variant] ${labelOf(B)}`, table(['measure (per round)', 'standard', 'variant', 'variant minus standard ±95%'], rows)];
  // per game
  const gp = a.W.map((w, i) => [w, b.W[i]]);
  const gdiff = (f) => { const xs = gp.map(([x, y]) => f(y) - f(x)); const m = mean(xs) * 100; return `${m >= 0 ? '+' : ''}${m.toFixed(1)} ±${(half(xs) * 100).toFixed(1)} pts`; };
  const gr = [
    ['tie for 1st on the total', (w) => (w.tied.length > 1 ? 1 : 0)],
    ['tiebreak (curios) decides', (w) => (w.withTb.length < w.tied.length ? 1 : 0)],
    ['still shared after the tiebreak', (w) => (w.withTb.length > 1 ? 1 : 0)],
  ].map(([name, f]) => [name, `${pct(mean(a.W.map(f)))}%`, `${pct(mean(b.W.map(f)))}%`, gdiff(f)]);
  out.push('', `PER GAME, ${a.N} paired games:`, table(['measure (per game)', 'standard', 'variant', 'variant minus standard ±95%'], gr));
  if (a.levels.length > 1) {
    const share = (G, W, lv) => G.map((g, i) => sum(W[i].withTb.filter((s) => g.lv[s] === lv).map(() => 1 / W[i].withTb.length)));
    const rowsL = a.levels.map((lv) => {
      const xa = share(A.games, a.W, lv); const xb = share(B.games, b.W, lv);
      const xs = xb.map((v, i) => v - xa[i]);
      const m = mean(xs) * 100;
      return [lv, `${pct(mean(xa))}%`, `${pct(mean(xb))}%`, `${m >= 0 ? '+' : ''}${m.toFixed(1)} ±${(half(xs) * 100).toFixed(1)} pts`];
    });
    out.push('', 'Win share per game of each bot (summed over the seats it holds in a game; the shares of all bots add to 100% a game), PER GAME:', table(['bot', 'standard', 'variant', 'change ±95%'], rowsL));
  }
  return out.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const vs = process.argv.find((a) => a.startsWith('--vs='));
  if (!files.length) { console.error('usage: node tests/sim-report.mjs file.json [file2.json ...] [--detail]\n       node tests/sim-report.mjs --vs=standard.json variant.json'); process.exit(2); }
  console.log(vs ? pairedReport(vs.slice(5), files[0]) : report(files, { detail: process.argv.includes('--detail') }));
}
