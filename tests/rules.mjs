// rules.mjs - one check (or a few) per numbered rule: cards and settings (R1), game structure (R2), the deal
// (R3), the panda (R4), a trick (R5), after a player wins (R6), scoring (R7), the result (R8), the switches
// (RV1-RV3) and the information rules (R10). Every edge of the spec's panda and trick sections has its own
// hand-built position: the panda sitting out, an empty stock, an empty counter, his first win on the last trick,
// over-trumping the panda, a first win by trumping, a winner keeping nothing, a curio of the winner's own suit,
// two seats sharing a suit. It is the executable form of the rules.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure.

import './earlier-game.mjs';
import {
  startGame, createGame, applyAction, getValidActions, getPlayBlockReason, getActionBlockReason, trickWinner, gameResult,
  viewFor, legalActionsFromView, shownVoids, unknownCards, seenCards, determinise, dealRespectingVoids,
  pandaReply, pandaReplyFor, feedsPanda, cardKey, trumpFromCounter, cardSuit, cardValue,
  makeRng, rngNext, rngInt, shuffle, deriveSeed, forkRng, hashSeed,
  fullDeck, sortCards, cardName, listCardNames, isCard, cardFace, cardInt,
  VARIANTS, DEFAULT_RULES, CONSTANTS, SUITS, resolveVariants, rulesCode, deriveParams, describeEvent,
} from '../src/engine/index.js';
import { PLAYER_COUNTS } from '../src/game-config.js';
import { suite, position, play, conservation, roundTrip, same, throws, cards, card } from './lib.mjs';

const OLD_SWITCH = ['DE', 'CK'].join('');
const { check, done } = suite('rules');
const types = (evs) => evs.map((e) => e.type);
const ev = (evs, type) => evs.find((e) => e.type === type) || { missing: type, cards: [] };
const lastTrick = (g) => (g.tricks.length ? g.tricks[g.tricks.length - 1] : g.roundLog[g.roundLog.length - 1].tricks.slice(-1)[0]);

// ---------- rng ----------
{
  const a = makeRng(7); const b = makeRng(7);
  const xs = Array.from({ length: 5 }, () => rngNext(a));
  const ys = Array.from({ length: 5 }, () => rngNext(b));
  check('rng: same seed, same stream', same(xs, ys));
  check('rng: a number seed and a string seed differ', rngNext(makeRng(7)) !== rngNext(makeRng('7')));
  check('rng: rngInt stays in range', Array.from({ length: 200 }, () => rngInt(a, 6)).every((x) => x >= 0 && x < 6));
  check('rng: a missing seed is refused', throws(() => makeRng(null)) && throws(() => makeRng(NaN)));
  const deck = shuffle(makeRng(1), fullDeck());
  check('rng: shuffle is a permutation', same([...deck].sort(), [...fullDeck()].sort()) && !same(deck, fullDeck()));
  check('rng: deriveSeed is a plain label; forks are their own stream', deriveSeed(4, 'bot', 2) === '4:bot:2' && hashSeed('x') === hashSeed('x') && forkRng(makeRng(3)).s !== makeRng(3).s);
}

// ---------- R1 components and settings ----------
{
  const deck = fullDeck();
  check('R1.1: the deck is 48 cards, four suits 1-12, every card used', deck.length === 48 && new Set(deck).size === 48 && deck.includes('pen-12') && deck.includes('umbrella-1') && CONSTANTS.DECK_RANKS === 12);
  check('R1.3/R1.4: suits in engine order umbrella, watch, pen, teapot', same(SUITS, ['umbrella', 'watch', 'pen', 'teapot']));
  check('R1.4: card ids <suit>-<rank>; ported tie-break integer suit*16 + rank', cardInt('umbrella-1') === 1 && cardInt('pen-7') === 39 && cardInt('teapot-12') === 60);
  check('R1.4: hands sort in engine order then rank', same(sortCards(cards('T2 U10 P1 U2 W5')), cards('U2 U10 W5 P1 T2')));
  check('R1.4: names read well', cardName('pen-7') === 'Pen 7' && listCardNames(cards('P3 T4')) === 'Pen 3 and Teapot 4' && listCardNames(cards('P3 T4 W1')) === 'Pen 3, Teapot 4 and Watch 1');
  check('R1.4: isCard accepts the 48 cards only', deck.every((c) => isCard(c)) && !isCard('pen-13') && !isCard('pink-1') && !isCard(7) && !isCard('pen-0'));
  check('R1.4: one face asset per card', cardFace('pen-7') === 'card-pen-7');
  const p = (n, rules = {}) => deriveParams(resolveVariants(rules), n);
  check('R1.5: hand sizes 14 / 12 / 10 at 2 / 3 / 4 players', [2, 3, 4].map((n) => p(n).handSize).join() === '14,12,10');
  check('R1.5: stock 16 / 8 / 4, counter 4, deck 48', [2, 3, 4].map((n) => p(n).stockSize).join() === '16,8,4' && p(2).counterSize === 4 && p(3).deckSize === 48 && p(4).deckRanks === 12);
  check('R1.5: rounds per game 4 / 3 / 4', [2, 3, 4].map((n) => p(n).roundsPerGame).join() === '4,3,4');
  check('R1.5: the hand sizes are one named constant', same(CONSTANTS.HAND_SIZE, { 2: 14, 3: 12, 4: 10 }));
  const saved = CONSTANTS.HAND_SIZE[2];
  CONSTANTS.HAND_SIZE[2] = 16;
  check('R1.5: changing HAND_SIZE in one place reaches every new game', createGame({ seed: 1, players: 2 }).hands[0].length === 16 && createGame({ seed: 1, players: 2 }).stock.length === 12);
  CONSTANTS.HAND_SIZE[2] = saved;
}

// ---------- R2 game structure ----------
{
  check('R2.1: 2 to 4 players; 1 and 5 are refused', [2, 3, 4].every((n) => createGame({ seed: 1, players: n }).n === n) && throws(() => createGame({ seed: 1, players: 5 })) && throws(() => createGame({ seed: 1, players: 1 })));
  check('R2.1: the setup page offers exactly the engine\'s seat counts', same(PLAYER_COUNTS, [2, 3, 4]) && CONSTANTS.MIN_PLAYERS === 2 && CONSTANTS.MAX_PLAYERS === 4);
  const dealers = new Set();
  for (let i = 0; i < 40; i++) dealers.add(createGame({ seed: `fd${i}`, players: 4 }).firstDealer);
  check('R2.3: the first dealer is drawn from the seed (every seat happens)', dealers.size === 4);
  check('R2.3: a first dealer can be set; a bad one is refused', createGame({ seed: 1, players: 3, firstDealer: 2 }).dealer === 2 && throws(() => createGame({ seed: 1, players: 3, firstDealer: 3 })));
  for (const n of [2, 3, 4]) {
    const { state, events } = startGame({ seed: `str${n}`, players: n, firstDealer: 1 });
    const rng = makeRng(`s${n}`);
    const starts = events.filter((e) => e.type === 'round-start');
    while (state.toAct !== null) {
      const evs = applyAction(state, getValidActions(state)[rngInt(rng, getValidActions(state).length)]);
      starts.push(...evs.filter((e) => e.type === 'round-start'));
    }
    const want = [2, 3, 4].includes(n) ? { 2: 4, 3: 3, 4: 4 }[n] : 0;
    check(`R2.2: ${n}p: the game is ${want} rounds`, starts.length === want && state.roundLog.length === want && state.phase === 'over');
    check(`R2.4: ${n}p: the deal passes left; the player left of the dealer leads each round`, starts.every((e, r) => e.dealer === (1 + r) % n && e.leader === (e.dealer + 1) % n));
    check(`R2.6: ${n}p: each round starts from an empty table`, state.roundLog.every((rec) => rec.tricks.length === state.params.handSize));
  }
}

// ---------- R3 the deal ----------
for (const n of [2, 3, 4]) {
  const g = createGame({ seed: 100 + n, players: n });
  const P = g.params;
  check(`R3.1 ${n}p: ${P.handSize} each, 4 on the counter, the rest (${P.stockSize}) in the stock`, g.hands.every((h) => h.length === P.handSize) && g.counter.length === 4 && g.stock.length === P.stockSize && P.stockSize === 48 - n * P.handSize - 4);
  check(`R1.6/R3.1 ${n}p: every card of the 48 is used, once`, conservation(g).ok && g.backRoom.length === 0);
  check(`R3.1 ${n}p: nobody has a suit, the left of the dealer leads`, g.suits.every((s) => s === null) && g.toAct === (g.dealer + 1) % n);
  check(`R3.1 step 5 ${n}p: trumps are fixed at the deal: the suit of the highest card on the counter`, g.trump !== null && g.counter.includes(g.trumpCard) && cardSuit(g.trumpCard) === g.trump
    && g.counter.every((c) => cardValue(c) <= cardValue(g.trumpCard)) && same(trumpFromCounter(g.counter).card, g.trumpCard));
  check(`R1.4 ${n}p: hands are sorted`, g.hands.every((h) => same(h, sortCards(h))));
}
{
  const g = createGame({ seed: 5, players: 4 });
  check('R3.2: the counter is whatever comes up (any four cards of the deck)', g.counter.length === 4 && g.counter.every((c) => isCard(c)) && new Set(g.counter).size === 4);
  check('R3.3: a fixed deal must hold the deck once with the right sizes', throws(() => createGame({ seed: 1, players: 4, deals: [{ hands: [[], [], [], []], counter: [], stock: [] }] }), /hands of 10/)
    && throws(() => createGame({ seed: 1, players: 2, deals: [{ hands: [fullDeck().slice(0, 14), fullDeck().slice(14, 28)], counter: fullDeck().slice(28, 32), stock: fullDeck().slice(31, 47) }] }), /twice/));
  const d = { hands: [fullDeck().slice(0, 14), fullDeck().slice(14, 28)], counter: fullDeck().slice(28, 32), stock: fullDeck().slice(32) };
  const fx = createGame({ seed: 1, players: 2, deals: [d] });
  check('R3.3: a fixed deal is used as given (stock order kept, top first)', same(fx.stock, d.stock) && same(fx.counter, d.counter));
  // R3.1 step 5: the highest card on the counter names trumps; of equals, the first turned (furthest left on a table).
  check('R3.1 step 5: the highest card on the counter names trumps', same(trumpFromCounter(cards('U2 W12 U3 T9')), { card: 'watch-12', suit: 'watch', tied: [] }));
  check('R3.1 step 5: two or more of the highest number: the first turned decides, and the others are reported', same(trumpFromCounter(cards('P9 W9 U3 T9')), { card: 'pen-9', suit: 'pen', tied: cards('W9 T9') })
    && trumpFromCounter(cards('U3 T11 P11 W4')).suit === 'teapot' && trumpFromCounter([]) === null);
  {
    const deck = fullDeck();
    const pick = (list) => { const set = new Set(list); return deck.filter((c) => !set.has(c)); };
    const counter = cards('U3 T11 P11 W4');
    const rest = pick(counter);
    const dd = { hands: [rest.slice(0, 14), rest.slice(14, 28)], counter, stock: rest.slice(28) };
    const { state: tg, events: tev } = startGame({ seed: 1, players: 2, deals: [dd] });
    const ts = tev.find((e) => e.type === 'trumps-set');
    check('R3.1 step 5: a fixed deal: Teapot 11 and Pen 11 tie, Teapot 11 was turned first, Teapots are trumps', tg.trump === 'teapot' && tg.trumpCard === 'teapot-11' && tg.measures.trumpTieRounds === 1);
    check('R3.1 step 5: the deal emits round-start and then trumps-set (suit, card, the cards it tied with)', same(tev.map((e) => e.type), ['game-start', 'round-start', 'trumps-set']) && ts.suit === 'teapot' && ts.card === 'teapot-11' && same(ts.tied, ['pen-11']) && ts.roundNo === 0);
    check('R3.1 step 5: the trumps-set line names the tie and the card turned first', /Teapot 11 and Pen 11 tie.*Teapot 11 was turned first, so Teapots are trumps/.test(describeEvent(ts)) && /^Watch 12 is the highest card on the counter, so Watches are trumps/.test(describeEvent({ type: 'trumps-set', suit: 'watch', card: 'watch-12', tied: [] })));
  }
  check('R3.4: same seed, same deal; different seed, different deal', same(createGame({ seed: 'a', players: 3 }).hands, createGame({ seed: 'a', players: 3 }).hands) && !same(createGame({ seed: 'a', players: 3 }).hands, createGame({ seed: 'b', players: 3 }).hands));
}

// ---------- R4 the panda ----------
{
  check('R4.4: his highest card of the led suit', pandaReply(cards('U2 P10 U4 T4'), 'umbrella', null) === 'umbrella-4');
  check('R4.4: none of the led suit and no trump card either: he sits out', pandaReply(cards('U2 P10'), 'watch', 'teapot') === null && pandaReply(cards('U2 P10'), 'watch', null) === null);
  check('R4.4: none of the led suit: his highest trump', pandaReply(cards('U2 P3 P10'), 'watch', 'pen', true) === 'pen-10');
  check('RV1: PANDA_TRUMPS off: with none of the led suit he sits out even when he holds trumps', pandaReply(cards('U2 P3 P10'), 'watch', 'pen', false) === null && pandaReply(cards('U2 W3'), 'watch', 'pen', false) === 'watch-3');
  check('R4.4: the led suit is trumps: his highest of it', pandaReply(cards('P3 P9 W1'), 'pen', 'pen') === 'pen-9');
  check('R4.5: an empty counter: he sits out', pandaReply([], 'pen', 'pen') === null);
  check('R4.5: pandaReplyFor reads the counter, trumps and switch of a state or view', (() => {
    const g = position({ hands: [cards('W1')], players: 2, counter: cards('U2 P10'), trump: 'pen', rules: { PANDA_TRUMPS: 'off' } });
    g.hands = [cards('W1'), cards('W2')];
    return pandaReplyFor(g, 'watch') === null && pandaReplyFor(viewFor(g, 0), 'umbrella') === 'umbrella-2';
  })());
  check('feeds: a lead feeds him when his reply beats it', (() => {
    const g = position({ players: 2, hands: [cards('U5 U1 W3'), cards('U6 W4 W5')], counter: cards('U4 P2'), trump: 'pen' });
    return feedsPanda(g, 'umbrella-1') && !feedsPanda(g, 'umbrella-5') && feedsPanda(g, 'watch-3');
  })());
}
{
  // R4.3: he plays second, after the lead and before the first follower; off the counter at once.
  const g = position({ hands: [cards('U5 W1'), cards('U6 W2'), cards('U1 W3'), cards('U3 W4')], counter: cards('U2 P10 U4 T4'), stock: cards('U7 T7') });
  const evs = play(g, 'U5');
  check('R4.3: the lead, then the panda, then the first follower to act', same(types(evs), ['card-played', 'panda-plays']) && ev(evs, 'panda-plays').card === 'umbrella-4' && g.toAct === 1);
  check('R4.3: his card leaves the counter before anyone follows', !g.counter.includes('umbrella-4') && g.trick.panda === 'umbrella-4' && same(ev(evs, 'panda-plays').counter, g.counter) && conservation(g).ok);
  check('R4.1: the panda is never to act and never in the legal actions', getValidActions(g).every((a) => g.hands[1].includes(a.card)) && g.toAct === 1);
  const evs2 = play(g, 'U6', 'U1', 'U3');
  const tw = ev(evs2, 'trick-won');
  check('R5.5: a player beats his card: U6 wins over his U4', tw.winner === 1 && tw.card === 'umbrella-6' && !tw.byPanda);
  check('R6.3: the winner takes his card as a curio', ev(evs2, 'curio-taken').card === 'umbrella-4' && same(g.curios[1], ['umbrella-4']));
  check('R4.9: he played, so the top of the stock goes face up onto the end of the counter', ev(evs2, 'restock').card === 'umbrella-7' && same(g.counter, cards('U2 P10 T4 U7')) && same(g.stock, cards('T7')));
  check('R5.7: the order: trick-won, suit-set, kept, curio-taken, restock (no back-room event: every card was kept)', same(types(evs2).slice(3), ['trick-won', 'suit-set', 'kept', 'curio-taken', 'restock']));
}
{
  // R4.4/R4.9: he sits out: no card, no restock.
  const g = position({ hands: [cards('W5 U1'), cards('W6 U2'), cards('W1 U3'), cards('W3 U4')], counter: cards('U8 P10'), stock: cards('U7') });
  const evs = play(g, 'W5', 'W6', 'W1', 'W3');
  check('R4.4: none of the led suit and no trump card: he sits out (event, reason)', ev(evs, 'panda-sits-out').reason === 'no-card' && !types(evs).includes('panda-plays') && g.tricks[0].panda === null);
  check('R4.9: no restock when he sat out', ev(evs, 'no-restock').reason === 'sat-out' && same(g.counter, cards('U8 P10')) && g.stock.length === 1);
  check('R6.3: no curio when he sat out', !types(evs).includes('curio-taken') && g.curios[1].length === 0);
}
{
  // R4.6/R4.7/R4.8: the panda's first win sets nothing: trumps stay as fixed at the deal, the whole trick (his
  // card too, even the card that named trumps) goes to the back room; the best player card leads next.
  const g = position({ hands: [cards('P1 W1'), cards('P5 W2'), cards('P8 W3'), cards('P3 W4')], counter: cards('U2 P10 U4 T4'), stock: cards('U7 T7'), trump: 'pen', trumpCard: 'pen-10' });
  const evs = play(g, 'P1', 'P5', 'P8', 'P3');
  const tw = ev(evs, 'trick-won');
  check('R4.6: the panda wins his first trick, with the card that named trumps', tw.winner === -1 && tw.byPanda && tw.card === 'pen-10');
  check('R4.6: his win sets nothing: trumps are still the suit fixed at the deal, and no trumps-set event', g.trump === 'pen' && g.trumpCard === 'pen-10' && !types(evs).includes('trumps-set'));
  check('R4.7: the whole trick goes to the back room, his own card included', same(sortCards(ev(evs, 'back-room').cards), cards('P1 P3 P5 P8 P10')) && g.backRoom.includes('pen-10'));
  check('R4.8: the player whose card would have won without him leads next', tw.nextLeader === 2 && g.toAct === 2 && g.tricks[0].bestSeat === 2);
  check('R6.5: a panda win sets no player\'s suit', g.suits.every((s) => s === null));
  check('R5.7: panda win order: trick-won, back-room, restock', same(types(evs).slice(-3), ['trick-won', 'back-room', 'restock']));
  check('R10.6: conservation after his first win', conservation(g).ok);
  check('R4.6: trumps do not change when a higher card of another suit is restocked', (() => {
    const h = position({ players: 2, hands: [cards('U5 W1'), cards('U6 W2')], counter: cards('U4 P9'), stock: cards('T12'), trump: 'pen', trumpCard: 'pen-9' });
    const e = play(h, 'U5', 'U6');
    return ev(e, 'restock').card === 'teapot-12' && h.trump === 'pen' && h.trumpCard === 'pen-9' && !types(e).includes('trumps-set');
  })());
}
{
  // R4.7: later wins: whole trick to the back room, his card too; he sets nothing.
  const g = position({ hands: [cards('W1 U1'), cards('W2 U2'), cards('W3 U3'), cards('W4 U5')], counter: cards('W9 U4'), stock: cards('T9'), trump: 'pen' });
  const backBefore = g.backRoom.length;
  const evs = play(g, 'W1', 'W2', 'W3', 'W4');
  check('R4.7: a later panda win: the whole trick goes to the back room, his card included', ev(evs, 'trick-won').winner === -1 && same(sortCards(ev(evs, 'back-room').cards), cards('W1 W2 W3 W4 W9')) && g.backRoom.length === backBefore + 5);
  check('R4.7: trumps do not change and no trumps-set event', g.trump === 'pen' && !types(evs).includes('trumps-set') && g.trumpCard.startsWith('pen-'));
  check('R4.9: restock happens after a panda win too', ev(evs, 'restock').card === 'teapot-9');
}
{
  // R4.8 with trumps: a rival trumps, the panda beats it with a higher trump; that rival leads next.
  const g = position({ hands: [cards('W3 U1'), cards('W7 U2'), cards('P5 U3'), cards('W2 U4')], counter: cards('P9'), trump: 'pen' });
  const evs = play(g, 'W3', 'W7', 'P5', 'W2');
  const tw = ev(evs, 'trick-won');
  check('R4.4: none of the led suit: he plays his highest trump', ev(evs, 'panda-plays').card === 'pen-9' && ev(evs, 'panda-plays').byTrump);
  check('R4.8: the panda over-trumps a rival; the rival (best player card, a trump) leads next', tw.winner === -1 && tw.byTrump && tw.nextLeader === 2 && g.toAct === 2);
  check('R4.10: the stock is empty: no restock, the counter shrinks', ev(evs, 'no-restock').reason === 'stock-empty' && g.counter.length === 0);
  check('N1: a panda trumping win is measured', g.measures.pandaTrumpWins === 1 && g.measures.pandaTricks === 1 && g.measures.restocksDenied === 1);
  // R4.5: with an empty counter he sits out for the rest of the round.
  const evs2 = play(g, 'U3', 'U4', 'U1', 'U2');
  check('R4.5: empty counter: he sits out', ev(evs2, 'panda-sits-out').reason === 'empty-counter');
}
{
  // R4.11/R6.1: over-trumping the panda; a first win by trumping sets the suit from the winning card.
  const g = position({ hands: [cards('W3 U1'), cards('W7 U2'), cards('P8 U3'), cards('W2 U4')], counter: cards('P5 U9'), stock: cards('T1'), trump: 'pen' });
  const evs = play(g, 'W3', 'W7', 'P8', 'W2');
  const tw = ev(evs, 'trick-won');
  check('R4.11: a higher trump than his wins and takes his trump as a curio', tw.winner === 2 && tw.byTrump && ev(evs, 'curio-taken').card === 'pen-5');
  check('R6.1: a first win by trumping: the suit is the winning card\'s (Pens), not the led suit', g.suits[2] === 'pen' && g.firstWins[2] === 'pen-8' && ev(evs, 'suit-set').suit === 'pen');
  check('R6.2: the winner keeps only cards of their suit; the led suit\'s cards go to the back room', same(ev(evs, 'kept').cards, ['pen-8']) && same(sortCards(ev(evs, 'back-room').cards), cards('W2 W3 W7')));
  check('R6.7: the first winning card is face up, not in the pile; kept counts it', g.piles[2].length === 0 && ev(evs, 'kept').keptCount === 1);
  check('R6.4: the winner leads next', g.toAct === 2 && tw.nextLeader === 2);
  check('R5.7: the full order: trick-won, suit-set, kept, curio-taken, back-room, restock', same(types(evs).slice(-6), ['trick-won', 'suit-set', 'kept', 'curio-taken', 'back-room', 'restock']));
}
{
  // R6.2: a winner keeps nothing (suit set to umbrellas earlier; wins a watch trick with a trump).
  const g = position({ hands: [cards('W3 U1'), cards('W7 U2'), cards('P8 U3'), cards('W2 U4')], counter: [], trump: 'pen', suits: [null, null, 'umbrella', null] });
  const evs = play(g, 'W3', 'W7', 'P8', 'W2');
  check('R6.2: a winner whose suit is not in the trick keeps nothing (its winning trump too goes to the back room)', ev(evs, 'trick-won').winner === 2 && same(ev(evs, 'kept').cards, []) && ev(evs, 'back-room').cards.length === 4 && g.piles[2].length === 0);
  check('R6.5: a later win does not change the suit', g.suits[2] === 'umbrella' && !types(evs).includes('suit-set'));
  check('R6.2: a rival\'s suit cards in the trick are lost to the back room', (() => {
    const h = position({ hands: [cards('W3'), cards('W9'), cards('U3'), cards('W2')], counter: [], suits: ['watch', 'watch', null, null] });
    const e = play(h, 'W3', 'W9', 'U3', 'W2');
    return ev(e, 'trick-won').winner === 1 && same(sortCards(ev(e, 'kept').cards), cards('W2 W3 W9')) && h.piles[0].length === 0;
  })());
}
{
  // R6.3: a curio of the winner's own suit is a curio, not a suit card.
  const g = position({ players: 2, hands: [cards('W10 U1'), cards('W2 U2')], counter: cards('W9'), suits: ['watch', null], firstWins: ['watch-1', null] });
  const evs = play(g, 'W10', 'W2');
  check('R6.3: his card of the winner\'s own suit is a curio and not also kept', ev(evs, 'curio-taken').card === 'watch-9' && !g.piles[0].includes('watch-9') && same(sortCards(ev(evs, 'kept').cards), cards('W2 W10')));
  check('R4.10: a stock that was empty: no restock, the counter is now empty', ev(evs, 'no-restock').reason === 'stock-empty' && g.counter.length === 0);
}
{
  // R4.9, R2.6: no restock after the last trick; the next round is dealt and finds its own trumps.
  const g = position({ players: 2, hands: [cards('U3'), cards('U2')], counter: cards('U9'), stock: cards('T1'), trickNo: 11, trump: 'umbrella', trumpCard: 'umbrella-9' });
  const evs = play(g, 'U3', 'U2');
  const ts = evs.filter((e) => e.type === 'trumps-set');
  check('R2.6/R3.1 step 5: the only trumps-set event comes straight after the next round-start, for the new counter', ts.length === 1 && ts[0].roundNo === 1 && types(evs).indexOf('trumps-set') === types(evs).indexOf('round-start') + 1
    && g.trump === ts[0].suit && g.counter.includes(ts[0].card) && g.roundLog[0].trump === 'umbrella' && g.roundLog[0].trumpCard === 'umbrella-9');
  check('R4.9: no restock after the last trick', ev(evs, 'no-restock').reason === 'last-trick' && g.roundLog[0].stockLeftCount === 1);
  check('R5.6: the last trick ends the round; the next is dealt', types(evs).includes('round-end') && types(evs).includes('round-start') && g.roundNo === 1);
}
{
  // R6.5: two seats may share a suit; a seat that wins nothing scores 0.
  const m = position({ players: 3, hands: [cards('W5 W1'), cards('W6 U2'), cards('W2 W9')], counter: [] });
  play(m, 'W5', 'W6', 'W2'); // seat 1 wins with W6: Watches
  play(m, 'U2', 'W9', 'W1'); // seat 1 leads U2; nobody else has Umbrellas: seat 1 wins again
  const r3 = m.roundLog[0];
  check('R7.3: a seat with no win has no suit and scores 0', r3.seats[0].suit === null && r3.scores[0] === 0 && r3.seats[2].suit === null && r3.scores[2] === 0 && r3.measures.zeroScoreSeats === 2 && r3.measures.noSuitSeats === 2);
  const sh =position({ players: 3, hands: [cards('W5 W1'), cards('W6 W2'), cards('W3 W9')], counter: [] });
  play(sh, 'W5', 'W6', 'W3'); // seat 1 wins with W6: Watches
  play(sh, 'W2', 'W9', 'W1'); // seat 1 leads W2; seat 2 wins with W9: Watches too
  const rs = sh.roundLog[0];
  check('R6.5: two seats share a suit (both Watches), each keeps its own wins', rs.seats[1].suit === 'watch' && rs.seats[2].suit === 'watch' && rs.seats[1].kept === 3 && rs.seats[2].kept === 3 && rs.measures.sharedSuit);
}

// ---------- R5 a trick ----------
{
  const g = position({ players: 3, hands: [cards('W5 U1'), cards('W6 W2 U2'), cards('U9 P3')], counter: [] });
  check('R5.1: the leader may lead any card', getValidActions(g).length === 2);
  play(g, 'W5');
  check('R5.3: a seat holding the led suit must follow', same(getValidActions(g).map((a) => a.card), cards('W2 W6')));
  check('R5.3: a refused card says why', /must follow suit: Watches were led/.test(getPlayBlockReason(g, 1, 'umbrella-2')) && getActionBlockReason(g, { type: 'play', card: 'umbrella-2' }) !== null);
  check('R5.3: refusals change nothing', throws(() => applyAction(g, { type: 'play', card: 'umbrella-2' })) && g.hands[1].length === 3);
  check('actions: a malformed action is refused', getActionBlockReason(g, { type: 'bid' }) !== null && getActionBlockReason(g, null) !== null);
  play(g, 'W6');
  check('R5.3: a void seat may play any card (it need not trump)', getValidActions(g).length === 2);
}
{
  check('R5.5: the highest trump wins over any led card', trickWinner([{ seat: 0, card: 'watch-9' }, { seat: 1, card: 'pen-2' }], null, 'watch', 'pen').winner === 1);
  check('R5.5: otherwise the highest of the led suit; other suits never win', trickWinner([{ seat: 0, card: 'watch-3' }, { seat: 1, card: 'teapot-10' }, { seat: 2, card: 'watch-4' }], null, 'watch', null).winner === 2);
  check('R5.5: the panda\'s card counts; -1 = the panda', trickWinner([{ seat: 0, card: 'watch-3' }], 'watch-8', 'watch', null).winner === -1);
  check('R5.5: before trumps exist no suit is trumps', cardKey('pen-9', 'watch', null) === -1 && cardKey('pen-9', 'watch', 'pen') === 41 && cardKey('watch-9', 'watch', 'pen') === 25);
  check('R5.5: trumps are those set BEFORE the trick (a trick that sets trumps is judged without them)', (() => {
    const g = position({ players: 2, hands: [cards('P1 W1'), cards('U3 W2')], counter: cards('P10') });
    const e = play(g, 'P1', 'U3');
    return ev(e, 'trick-won').winner === -1 && ev(e, 'trick-won').nextLeader === 0;
  })());
}
{
  // R5.9 / auto-play: single options are auto-applied and flagged.
  const g = position({ players: 3, hands: [cards('W5 U1'), cards('W6 U2'), cards('W2 U9')], counter: [], manual: false });
  const evs = play(g, 'W5');
  const autos = evs.filter((e) => e.type === 'card-played' && e.auto);
  check('R5.9: forced cards (follows and a one-card lead) play themselves, flagged auto, to the round end', autos.length === 5 && types(evs).includes('round-end'));
  const m = position({ players: 3, hands: [cards('W5 U1'), cards('W6 U2'), cards('W2 U9')], counter: [], manual: false });
  m.manualSeats = [1];
  const e2 = applyAction(m, { type: 'play', card: 'watch-5' });
  check('auto: a manual seat (learner option) clicks even its only card', e2.filter((e) => e.type === 'card-played').length === 1 && m.toAct === 1 && getValidActions(m).length === 1);
  check('auto: manualSeats must be real seats', throws(() => startGame({ seed: 1, players: 3, manualSeats: [7] })));
}

// ---------- R7 scoring, R8 the result ----------
{
  const mk = (totals, curios) => ({ n: totals.length, totals, curioTotals: curios, roundLog: [{ scores: totals }], measures: { tricks: 9 } });
  const r1 = gameResult(mk([10, 7, 4], [1, 2, 3]));
  check('R8.1: the top total wins, margin to the next', same(r1.winners, [0]) && !r1.shared && !r1.tiebreakUsed && r1.margin === 3 && r1.winningScore === 10);
  const r2 = gameResult(mk([10, 10, 4], [2, 5, 9]));
  check('R8.2: a tied total goes to the most curios over the game (among the tied only)', same(r2.winners, [1]) && r2.tiebreakUsed && same(r2.tiedOnTotal, [0, 1]) && r2.margin === 0);
  const r3 = gameResult(mk([10, 10, 4], [4, 4, 1]));
  check('R8.2: still level is a shared win', same(r3.winners, [0, 1]) && r3.shared && !r3.tiebreakUsed);
  const r4 = gameResult(mk([8, 10, 8], [5, 1, 3]));
  check('R8.3: the ranking is by total then curios; equal rank when level on both', same(r4.ranking.map((r) => r.seat), [1, 0, 2]) && same(r4.ranking.map((r) => r.rank), [1, 2, 3]) && same(gameResult(mk([6, 6], [2, 2])).ranking.map((r) => r.rank), [1, 1]));
  const r5 = gameResult(mk([9, 9, 9], [3, 3, 1]));
  check('R8.2: a three-way tie: the curio count leaves two sharing', same(r5.winners, [0, 1]) && r5.shared && r5.tiebreakUsed);
}
for (const curio of ['2', '3']) {
  // R7.1: 1 a kept card (the first winning card included) + CURIO per curio; nothing subtracted.
  const g = position({ players: 2, hands: [cards('W10 W1'), cards('W2 W3')], counter: cards('W9 W4'), rules: { CURIO: curio } });
  play(g, 'W10', 'W2'); // seat 0: suit Watches, keeps W10 W2, curio W9; restock none (stock empty)
  play(g, 'W1', 'W3'); // panda W4 beats both: his first win, sets trumps
  const rec = g.roundLog[0];
  const cv = Number(curio);
  check(`R7.1/RV2 CURIO ${curio}: kept 2 + 1 curio x ${cv} = ${2 + cv}; the other seat 0`, same(rec.scores, [2 + cv, 0]) && rec.seats[0].kept === 2 && rec.seats[0].curioCount === 1);
  check(`R7.2 CURIO ${curio}: no score below 0; totals and the curio tally carry`, rec.scores.every((x) => x >= 0) && g.totals[0] === 2 + cv && g.curioTotals[0] === 1);
}

// ---------- RV switches ----------
{
  check('RV: the switches with their codes and defaults', same(VARIANTS.map((v) => [v.name, v.code, v.default, v.values]), [['PANDA_ROW', 'row', 'on', ['on', 'off']], ['FIVES', 'fives', 'suit', ['suit', 'all']], ['PANDA_TRUMPS', 'pt', 'on', ['on', 'off']], ['CURIO', 'cur', '2', ['2', '3']]]));
  check('RV: the deck is not a switch (the old deck switch is an unknown rule)', throws(() => resolveVariants({ [OLD_SWITCH]: '48' }), new RegExp(`Unknown rule "${OLD_SWITCH}"`)) && throws(() => createGame({ seed: 1, players: 3, rules: { [OLD_SWITCH]: '40' } }), /Unknown rule/));
  check('RV: every row has the fields the panel needs', VARIANTS.every((v) => v.id && v.label && v.description && v.values.every((x) => v.valueLabels[x] && v.implemented.includes(x))));
  check('RV: resolveVariants fills the defaults and accepts numbers', same(resolveVariants({}), DEFAULT_RULES) && resolveVariants({ CURIO: 3 }).CURIO === '3');
  check('RV: an unknown rule or value is refused', throws(() => resolveVariants({ NOPE: '1' }), /Unknown rule/) && throws(() => resolveVariants({ CURIO: '4' }), /must be one of/));
  const table = [{ id: 'V9', name: 'X', code: 'x', values: ['a', 'b'], implemented: ['a'], default: 'a' }];
  check('RV: a declared but unimplemented value is refused', throws(() => resolveVariants({ X: 'b' }, table), /not implemented/));
  check('rules code: row-off for this game, then its switches, single and combined, in table order', rulesCode(resolveVariants({})) === 'row-off' && rulesCode(resolveVariants({ CURIO: '3' })) === 'row-off+cur-3'
    && rulesCode(resolveVariants({ PANDA_TRUMPS: 'off', CURIO: '3' })) === 'row-off+pt-off+cur-3' && rulesCode(resolveVariants({ PANDA_TRUMPS: 'off' })) === 'row-off+pt-off' && createGame({ seed: 1, players: 3, rules: { CURIO: '3' } }).rulesCode === 'row-off+cur-3');
}

// ---------- describe ----------
{
  const g = position({ players: 3, hands: [cards('P9 U1'), cards('P2 U2'), cards('P3 U3')], counter: cards('P10'), stock: cards('T1'), trump: 'pen', trumpCard: 'pen-10' });
  const evs = play(g, 'P9', 'P2', 'P3');
  const lines = evs.map((e) => describeEvent(e, ['You', 'Loretta', 'Jean'])).filter(Boolean);
  check('describe: lines read as English, second person for You, the panda by name', lines.includes('You lead Pen 9.') && lines.includes('The panda plays Pen 10.') && lines.some((l) => /^The panda wins trick 1 with Pen 10\.$/.test(l)) && lines.includes('4 cards go to the back room.'), lines.join(' | '));
  check('describe: no line has undefined, NaN or [object]', lines.every((l) => !/undefined|NaN|\[object/.test(l)));
}

// ---------- R10 views and determinised worlds ----------
{
  const g = createGame({ seed: 9, players: 4 });
  applyAction(g, getValidActions(g)[0]);
  const seat = g.toAct;
  const v = viewFor(g, seat);
  check('R10.5: own hand only, counts for everyone; never the stock\'s order, piles, back room or rng', same(v.hand, g.hands[seat]) && v.handCounts.length === 4
    && !('hands' in v) && !('stock' in v) && !('piles' in v) && !('backRoom' in v) && !('rng' in v) && !('deals' in v) && v.stockCount === g.stock.length);
  check('R10.1: the counter, the trump, suits, first wins, curios and counts are open', same(v.counter, g.counter) && v.trump === g.trump && same(v.suits, g.suits) && same(v.curios, g.curios) && v.pileCounts.length === 4 && v.backRoomCount === 0);
  check('R10.5: the current trick carries the panda\'s card', v.trick && v.trick.panda === g.trick.panda);
  check('R10.5: plain JSON, a fresh copy', same(roundTrip(v), v) && (() => { v.hand.pop(); v.counter.pop(); return g.hands[seat].length === v.handCounts[seat] && g.counter.length === v.counter.length + 1; })());
  check('R10.5: legalActionsFromView equals getValidActions for the actor, empty for others', same(legalActionsFromView(viewFor(g, seat)), getValidActions(g)) && legalActionsFromView(viewFor(g, (seat + 1) % 4)).length === 0);
  check('R10.5: a bad seat is refused', throws(() => viewFor(g, 9)));
  const text = JSON.stringify(viewFor(g, seat));
  const hidden = g.stock.filter((c) => !g.counter.includes(c));
  check('R10.5: no stock card appears anywhere in the view', hidden.every((c) => !text.includes(`"${c}"`)));
  const others = g.hands.flatMap((h, s) => (s === seat ? [] : h));
  check('R10.5: no card of another hand appears anywhere in the view', others.every((c) => !text.includes(`"${c}"`)));
}
{
  const g = position({ players: 3, hands: [cards('U5 W2 W3'), cards('W4 T1 T2'), cards('P9 P8 U1')], counter: cards('U2 T5'), stock: cards('T7') });
  play(g, 'U5', 'W4'); // the panda plays U2; seat 1 has no Umbrellas: void
  const v = viewFor(g, 2);
  check('R10.4: playing off the led suit shows a void; the leader never shows one', same(shownVoids(v)[1], ['umbrella']) && shownVoids(v)[0].length === 0 && same(v.voids, shownVoids(v)));
  check('R10.5: seen = every card face up this round (counter, played, the panda\'s)', same(seenCards(v), sortCards(cards('T5 U5 U2 W4'))) && same(v.seen, seenCards(v)));
  check('R10.5: unknown = deck minus seen minus own hand', unknownCards(v).length === 48 - 4 - 3 && !unknownCards(v).includes('teapot-5'));
}
for (const rules of [{}, { PANDA_TRUMPS: 'off', CURIO: '3' }]) {
  const g = createGame({ seed: 21, players: 4, rules });
  const rng = makeRng('det');
  let ok = true; let voidOk = true; let steps = 0; let firstBad = '';
  while (g.toAct !== null && steps < 120) {
    const seat = g.toAct;
    const v = viewFor(g, seat);
    const w = determinise(v, rng);
    const c = conservation(w);
    if (!c.ok && !firstBad) firstBad = c.problem;
    if (!c.ok || !same(w.hands[seat], g.hands[seat]) || !w.hands.every((h, s) => h.length === g.hands[s].length) || w.stock.length !== g.stock.length || w.backRoom.length !== g.backRoom.length
      || !w.piles.every((p, s) => p.length === g.piles[s].length) || !same(w.counter, g.counter)) ok = false;
    const sv = shownVoids(v);
    for (let s = 0; s < 4; s++) if (s !== seat && w.hands[s].some((x) => sv[s].includes(x.slice(0, x.indexOf('-'))))) voidOk = false;
    if (!same(roundTrip(w), w) || !same(getValidActions(w), getValidActions(g))) ok = false;
    const copy = roundTrip(w);
    let guard = 0;
    while (copy.toAct !== null && guard++ < 800) applyAction(copy, getValidActions(copy)[0], { silent: true });
    if (copy.phase !== 'over') ok = false;
    applyAction(g, getValidActions(g)[rngInt(rng, getValidActions(g).length)], { silent: true });
    steps++;
  }
  check(`determinise ${rulesCode(resolveVariants(rules))}: every world is consistent (conservation, sizes, piles and back room rebuilt, same legal set) and plays out`, ok, `${steps} worlds ${firstBad}`);
  check(`determinise ${rulesCode(resolveVariants(rules))}: no hand holds a suit its owner has shown it lacks`, voidOk);
}
{
  const pool = cards('U1 U2 W1 W2 T1 T2');
  const dealt = dealRespectingVoids(pool, [0, 2, 2], [new Set(), new Set(['umbrella']), new Set(['watch'])], makeRng(1), [1, 2]);
  check('dealRespectingVoids: honours voids and returns the rest as leftover', dealt.hands[1].every((c) => !c.startsWith('umbrella')) && dealt.hands[2].every((c) => !c.startsWith('watch')) && dealt.leftover.length === 2);
}

done();
