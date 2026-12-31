// rules.mjs - the rules, the executable form: the cards, the deal, the panda, a trick, keeping and scoring, the result, what a
// seat may know, a replay of hands played by an independent Python version of the same rules, and whole random games counted
// again from their tricks. Semantics: PERMANENTLY GREEN. Exit 1 on any failure.

import fs from 'node:fs';
import {
  startGame, createGame, applyAction, getValidActions, getPlayBlockReason, getActionBlockReason, trickWinner, gameResult, viewFor, legalActionsFromView, shownVoids,
  unknownCards, determinise, dealRespectingVoids, cardSuit, cardValue, makeRng, rngNext, rngInt, shuffle, deriveSeed, forkRng, hashSeed, fullDeck, sortCards, cardName,
  listCardNames, isCard, cardFace, cardInt, CONSTANTS, SUITS, VARIANTS, resolveVariants, cardPoints, countsFor, noTrickPoints, rowScores, rowSuit,
} from '../src/engine/index.js';
import { getBot } from '../src/bots/index.js';
import { PLAYER_COUNTS } from '../src/game-config.js';
import { EXAMPLE } from '../src/ui/landing.js';
import { suite, position, play, conservation, roundTrip, same, throws, cards, card } from './lib.mjs';

const { check, done } = suite('rules');
const ev = (evs, type) => evs.find((e) => e.type === type) || { missing: type, cards: [] };

// ---------- the random stream ----------
{
  const a = makeRng(7); const b = makeRng(7);
  check('rng: same seed, same stream; a number seed and a string seed differ', same([rngNext(a), rngNext(a)], [rngNext(b), rngNext(b)]) && rngNext(makeRng(7)) !== rngNext(makeRng('7')));
  check('rng: rngInt stays in range; a missing seed is refused', Array.from({ length: 200 }, () => rngInt(a, 6)).every((x) => x >= 0 && x < 6) && throws(() => makeRng(null)) && throws(() => makeRng(NaN)));
  const deck = shuffle(makeRng(1), fullDeck());
  check('rng: shuffle is a permutation; seeds and forks are their own streams', same([...deck].sort(), [...fullDeck()].sort()) && !same(deck, fullDeck()) && deriveSeed(4, 'bot', 2) === '4:bot:2' && hashSeed('x') === hashSeed('x') && forkRng(makeRng(3)).s !== makeRng(3).s);
}

// ---------- the cards ----------
{
  const deck = fullDeck();
  check('cards: 60, four suits of 1 to 15', deck.length === 60 && new Set(deck).size === 60 && SUITS.every((s) => deck.filter((c) => cardSuit(c) === s).length === 15) && Math.max(...deck.map(cardValue)) === 15);
  check('cards: isCard accepts those 60 only', deck.every((c) => isCard(c)) && !isCard('pen-16') && !isCard('pink-1') && !isCard(7) && !isCard('pen-0'));
  check('cards: names, faces, sorting and the bots\' tie-break order', cardName('pen-7') === 'Pen 7' && listCardNames(cards('P3 T4 W1')) === 'Pen 3, Teapot 4 and Watch 1' && cardFace('pen-7') === 'card-pen-7' && same(sortCards(cards('T2 U10 P1 U2 W5')), cards('U2 U10 W5 P1 T2')) && cardInt('teapot-15') === 63);
  check('points: each 14 is +5, each 8 is +3, each 2 is -3, every other card 1', deck.every((c) => cardPoints(c) === ({ 14: 5, 8: 3, 2: -3 }[cardValue(c)] || 1)));
  check('points: a -3 counts for whoever wins it; the +5, the +3 and the rest only in the winner\'s own suit', deck.every((c) => SUITS.every((s) => countsFor(s, c) === (cardSuit(c) === s || cardValue(c) === 2))));
  check('there are no switches, and an unknown rule is refused', VARIANTS.length === 0 && same(resolveVariants({}), {}) && throws(() => createGame({ seed: 1, players: 3, rules: { PANDA_ROW: 'off' } }), /Unknown rule/));
}

// ---------- the game and the deal ----------
{
  check('2 to 4 players, as the setup page offers', same(PLAYER_COUNTS, [2, 3, 4]) && throws(() => createGame({ seed: 1, players: 5 })) && throws(() => createGame({ seed: 1, players: 1 })));
  const dealers = new Set(Array.from({ length: 40 }, (_, i) => createGame({ seed: `fd${i}`, players: 4 }).firstDealer));
  check('the first dealer is drawn from the seed; one can be set, a bad one is refused', dealers.size === 4 && createGame({ seed: 1, players: 3, firstDealer: 2 }).dealer === 2 && throws(() => createGame({ seed: 1, players: 3, firstDealer: 3 })));
  for (const n of [2, 3, 4]) {
    const st = createGame({ seed: 5, players: n });
    const all = [...st.hands.flat(), ...st.counter, ...st.stock];
    check(`${n} players: 12 cards each, 12 face up for the panda, ${24 - (n - 2) * 12} set aside, the player left of the dealer leads`, new Set(all).size === 60 && all.length === 60 && st.hands.every((h) => h.length === 12 && same(h, sortCards(h))) && st.counter.length === 12
      && st.stock.length === 24 - (n - 2) * 12 && st.toAct === (st.dealer + 1) % n && conservation(st).ok);
    const { state, events } = startGame({ seed: `str${n}`, players: n, firstDealer: 1 });
    const starts = events.filter((e) => e.type === 'round-start');
    while (state.toAct !== null) starts.push(...applyAction(state, getValidActions(state)[0]).filter((e) => e.type === 'round-start'));
    const want = { 2: 4, 3: 3, 4: 4 }[n];
    check(`${n} players: ${want} rounds, the deal passes left`, starts.length === want && state.phase === 'over' && starts.every((e, r) => e.dealer === (1 + r) % n && e.leader === (e.dealer + 1) % n) && state.roundLog.every((r) => r.tricks.length === 12));
  }
  const d = fullDeck();
  const deal = { hands: [d.slice(0, 12), d.slice(12, 24)], counter: d.slice(24, 36), stock: d.slice(36) };
  check('a fixed deal is used as given; one with a card twice or a wrong size is refused', same(createGame({ seed: 1, players: 2, deals: [deal] }).counter, deal.counter)
    && throws(() => createGame({ seed: 1, players: 2, deals: [{ ...deal, stock: d.slice(35, 59) }] }), /twice/) && throws(() => createGame({ seed: 1, players: 4, deals: [deal] }), /hands of 12/));
}

// ---------- the panda ----------
check('his suit is the one he has most of, then the one with the highest card, then the one furthest left, and it is trumps', (() => {
  const suitOf = (x) => rowSuit(cards(x)).suit;
  if (suitOf('T1 T2 T3 W15 W14 P9') !== 'teapot' || suitOf('T1 T9 W3 W8 P15') !== 'teapot' || suitOf('T1 T9 W3 W10 P15') !== 'watch') return false;
  if (rowSuit(cards('W1 T9 P2 W9 T3 P4')).suit !== 'teapot' || !same(rowSuit(cards('W1 T9 P2 W9 T3 P4')).level.map((x) => x.suit), ['watch', 'pen'])) return false; // two 9s: the Teapot is further left
  for (let s = 0; s < 80; s++) {
    const st = createGame({ seed: s, players: 3 });
    const count = (x) => st.counter.filter((c) => cardSuit(c) === x).length;
    const most = Math.max(...SUITS.map(count));
    const level = SUITS.filter((x) => count(x) === most);
    const top = Math.max(...st.counter.filter((c) => level.includes(cardSuit(c))).map(cardValue));
    if (st.row.suit !== st.trump || st.trump !== cardSuit(st.counter.find((c) => level.includes(cardSuit(c)) && cardValue(c) === top))) return false;
  }
  return true;
})());
{
  const g = position({ hands: [cards('U5 W1'), cards('U6 W2'), cards('U1 W3')], row: cards('T4 P10') });
  const evs = play(g, 'U5');
  check('he plays second, the card at the left end of his row, whatever was led, before anyone follows', same(evs.map((e) => e.type), ['card-played', 'panda-plays']) && g.trick.panda === 'teapot-4' && same(g.counter, ['pen-10']) && g.toAct === 1);
  const e2 = play(g, 'U6', 'U1');
  check('a first win: the trick, then the suit, then what is kept; the rest go to the back room; the winner leads', same(e2.slice(-4).map((e) => e.type), ['trick-won', 'suit-set', 'kept', 'back-room']) && g.suits[1] === 'umbrella' && same(ev(e2, 'kept').cards, cards('U5 U6 U1')) && same(ev(e2, 'back-room').cards, ['teapot-4']) && g.toAct === 1);
}
{
  const g = position({ hands: [cards('U5 W1'), cards('U14 W2'), cards('T2 W3')], row: cards('P3 W9'), pandaKept: cards('P8') });
  const e = play(g, 'U5', 'U14', 'T2');
  check('he wins with a trump: he keeps his suit and the -3, not a +5 of another suit; the player with the best card leads', ev(e, 'trick-won').winner === -1 && same(ev(e, 'kept').cards, cards('T2 P3')) && ev(e, 'kept').seat === -1 && same(g.row.kept, cards('P8 T2 P3')) && g.toAct === 1 && g.suits.every((s) => s === null));
}

// ---------- following, and who wins ----------
{
  const g = position({ hands: [cards('U5 W1'), cards('U6 U2 W2'), cards('P1 W3 T9')], row: cards('T4 P10 W9') });
  play(g, 'U5');
  check('you must follow the led suit if you can, and the reason is said', same(getValidActions(g).map((a) => a.card), cards('U2 U6')) && /must follow suit: Umbrellas were led, and you hold Umbrella 2 and Umbrella 6/.test(getPlayBlockReason(g, 1, 'watch-2')) && throws(() => applyAction(g, { type: 'play', card: 'watch-2' })));
  play(g, 'U2');
  check('with none of it you may play anything', getValidActions(g).length === 3);
  check('refusals: not your turn, not your card, not an action', /not your turn/.test(getPlayBlockReason(g, 0, 'watch-1')) && /do not hold/.test(getPlayBlockReason(g, 2, 'pen-9')) && /Unknown action/.test(getActionBlockReason(g, { type: 'pass' })));
  const who = (s, panda, trump = 'pen') => trickWinner(cards(s).map((c, seat) => ({ seat, card: c })), card(panda), cardSuit(cards(s)[0]), trump).winner;
  check('the highest trump wins, else the highest card of the led suit; the panda\'s card counts like any other', who('T4 T9 T2', 'W15') === 1 && who('T4 T9 P1', 'W15') === 2 && who('T4 T9 T2', 'T10') === -1 && who('T4 T9 P1', 'P3') === -1 && who('T4 W15 U15', 'W9') === 0);
}

// ---------- scoring ----------
check('no tricks: double his total, shared evenly, fractions ignored, below zero too',
  noTrickPoints(7, 1) === 14 && noTrickPoints(7, 2) === 7 && noTrickPoints(7, 3) === 4 && noTrickPoints(-4, 1) === -8 && noTrickPoints(-4, 3) === -2 && Object.is(noTrickPoints(-1, 3), 0) && noTrickPoints(5, 0) === 0);
check('a tie on the top total is a shared win; equal totals share a rank', (() => {
  const r = gameResult({ totals: [4, 9, 9], roundLog: [], measures: { tricks: 36, tricksWon: [1, 2, 3] } });
  return same(r.winners, [1, 2]) && r.shared && !r.tiebreakUsed && r.margin === 0 && same(r.ranking.map((x) => x.rank), [1, 1, 3]);
})());

// ---------- the Python replay ----------
{
  const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/python-hands.json', import.meta.url), 'utf8'));
  let tricks = 0;
  const wrong = [];
  for (const [i, f] of fixtures.entries()) {
    const { state: st } = startGame({ seed: i, players: f.n, firstDealer: (f.leader + f.n - 1) % f.n, manualSeats: [0, 1, 2, 3].slice(0, f.n), deals: [{ hands: f.hands, counter: f.row, stock: f.aside }] });
    if (st.trump !== f.trump) wrong.push(`hand ${i}: trumps`);
    f.tricks.forEach((t, k) => {
      let events = [];
      for (const c of t.plays) events = events.concat(applyAction(st, { type: 'play', card: c }));
      const rec = (k === f.tricks.length - 1 ? st.roundLog[0].tricks : st.tricks)[k];
      if (rec.panda !== t.panda || rec.panda !== f.row[k] || ev(events, 'trick-won').winner !== t.winner || rec.nextLeader !== t.next) wrong.push(`hand ${i} trick ${k + 1}`);
      tricks++;
    });
    const r = st.roundLog[0];
    if (!same(r.scores, f.scores) || r.panda.score !== f.panda_score || !same(r.seats.map((x) => x.suit), f.suits)) wrong.push(`hand ${i}: ${r.scores} for ${f.scores}, panda ${r.panda.score} for ${f.panda_score}`);
  }
  const none = fixtures.filter((f) => f.suits.includes(null));
  check(`${fixtures.length} hands (${tricks} tricks; ${none.length} with a player on no tricks) play out as in the Python version: his card, the winner, who leads, every suit and score`,
    wrong.length === 0 && tricks > 1400 && none.length > 40 && none.some((f) => f.suits.filter((s) => s === null).length > 1) && none.some((f) => f.panda_score < 0), wrong.slice(0, 5).join('; '));
}

// ---------- whole games: nothing lost, nothing leaked, scores counted again from the tricks ----------
{
  let bad = null; let games = 0; let minus = 0; let noTricks = 0; let off = 0;
  for (const n of [2, 3, 4]) {
    for (let s = 0; s < 40; s++) {
      const st = createGame({ seed: `w${s}`, players: n });
      const rng = makeRng(`r${s}`);
      while (st.toAct !== null) {
        const v = viewFor(st, st.toAct);
        const hidden = [...st.hands.flatMap((h, q) => (q === st.toAct ? [] : h)), ...st.stock];
        const text = JSON.stringify({ ...v, roundLog: [] });
        if (hidden.some((c) => text.includes(`"${c}"`))) bad = bad || `seed ${s}: a hidden card in the view`;
        if (!same(legalActionsFromView(v), getValidActions(st))) bad = bad || 'the view and the state disagree on what may be played';
        const world = determinise(v, rng);
        const c1 = conservation(world); if (!c1.ok) bad = bad || `determinise: ${c1.problem}`;
        if (!same(world.row, st.row) || !same(world.piles.map((p) => [...p].sort()), st.piles.map((p) => [...p].sort()))) bad = bad || 'determinise: kept cards';
        applyAction(st, getBot('easy').chooseAction(v, rng));
        const c2 = conservation(st); if (!c2.ok) bad = bad || c2.problem;
        if (!same(roundTrip(st), st)) bad = bad || 'not plain JSON';
      }
      for (const r of st.roundLog) {
        const suit = { [-1]: r.trump }; const pts = {};
        for (const t of r.tricks) {
          if (suit[t.winner] === undefined) suit[t.winner] = cardSuit(t.winningCard);
          for (const c of [...t.plays.map((p) => p.card), t.panda]) {
            const own = cardSuit(c) === suit[t.winner];
            const k = cardValue(c);
            pts[t.winner] = (pts[t.winner] || 0) + (k === 2 ? -3 : !own ? 0 : k === 14 ? 5 : k === 8 ? 3 : 1);
            if (k === 2 && !own) off++;
          }
        }
        const out = r.scores.map((_, q) => q).filter((q) => suit[q] === undefined);
        const p = pts[-1] || 0;
        if (r.panda.score !== p) bad = bad || `the panda scored ${r.panda.score}, not ${p}`;
        r.scores.forEach((x, q) => {
          const want = suit[q] === undefined ? Math.trunc((2 * p) / out.length) + 0 : pts[q];
          if (x !== want) bad = bad || `seat ${q} scored ${x}, not ${want}`;
          if (x < 0) minus++;
        });
        noTricks += out.length;
      }
      games++;
    }
  }
  check(`${games} random games: every card in one place, views hide hands and the cards set aside, the scores add up again from the tricks (${minus} below zero, ${noTricks} with no tricks, ${off} -3s of another suit)`, bad === null && minus > 20 && noTricks > 5 && off > 100, bad);
}

// ---------- what a seat may know ----------
{
  const g = position({ hands: [cards('U5 W1'), cards('W4 W2'), cards('U1 W3')], row: cards('T4 P10') });
  play(g, 'U5', 'W2');
  check('a player who did not follow has shown they have none of that suit, and imagined deals respect it', same(shownVoids(g), [[], ['umbrella'], []])
    && Array.from({ length: 20 }, (_, i) => dealRespectingVoids(cards('U7 U8 W7 W8 T7'), [0, 2, 2], [new Set(), new Set(['umbrella']), new Set()], makeRng(i), [1, 2])).every((d) => !d.hands[1].some((c) => cardSuit(c) === 'umbrella')));
  const v = viewFor(createGame({ seed: 3, players: 3 }), 0);
  check('unknown cards: the other hands and the cards set aside, never the panda\'s row', unknownCards(v).length === 36 && !unknownCards(v).some((c) => v.counter.includes(c) || v.hand.includes(c)));
}

// ---------- the example in How to play ----------
check('How to play: its tricks and its scores follow the rules, and each leader is the one who should lead', (() => {
  const seats = ['Charles', 'Loretta', 'Jean'];
  const kept = [[], [], []]; const suits = [null, null, null]; const panda = [];
  let lead = null;
  for (const [i, t] of EXAMPLE.tricks.entries()) {
    if (lead !== null && t.plays[0][0] !== lead) return false;
    const led = cardSuit(t.plays[0][1]);
    // nobody plays off suit while a later trick shows them holding the suit that was led
    for (const [who, c] of t.plays) if (cardSuit(c) !== led && EXAMPLE.tricks.slice(i + 1).some((u) => u.plays.some(([w, d]) => w === who && cardSuit(d) === led))) return false;
    const r = trickWinner(t.plays.map(([who, c]) => ({ seat: seats.indexOf(who), card: c })), t.panda, led, EXAMPLE.trump);
    if ((r.winner === -1 ? 'panda' : seats[r.winner]) !== t.winner) return false;
    const all = [...t.plays.map(([, c]) => c), t.panda];
    if (r.winner === -1) panda.push(...all.filter((c) => countsFor(EXAMPLE.trump, c)));
    else { suits[r.winner] = suits[r.winner] || cardSuit(r.card); kept[r.winner].push(...all.filter((c) => countsFor(suits[r.winner], c))); }
    lead = seats[r.winner === -1 ? r.bestSeat : r.winner];
  }
  const sc = rowScores(suits, kept, panda);
  return same({ panda: sc.panda, Charles: sc.seats[0], Loretta: sc.seats[1], Jean: sc.seats[2] }, EXAMPLE.scores);
})());
check('the numbers of the game are one table', same(CONSTANTS.HAND_SIZE, { 2: 12, 3: 12, 4: 12 }) && same(CONSTANTS.POINTS, { 2: -3, 8: 3, 14: 5 }));
done();
