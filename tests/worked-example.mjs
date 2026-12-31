// worked-example.mjs - the rule book's worked example (one 4-player round on the 48-card deck, 10 cards each:
// Charles, Loretta, Jean, Alan; Alan deals, Charles leads; the counter opens Teapot 2, Watch 12, Umbrella 10,
// Teapot 9, so Watches are trumps; scores 8, 6, 2, 9) as a fixture worked out from the rules outside this repo,
// tests/fixtures/worked-example-v3.json,
// checked trick by trick: trumps at the deal (R3.1 step 5), the panda's card (R4.4), the winner (R5.5), the next
// leader (R4.8, R5.8), suits set (R6.1), the cards kept (R6.2), the curio (R6.3), what goes to the back room
// (R4.7, R6.2), the restock or why not (R4.9, R4.10), the counter, the stock and the back room after
// each trick, conservation after every card (R10.6), and the final scores (R7.1). The same round is replayed
// with forced cards auto-played, under CURIO 3 (10, 7, 2, 11) and under PANDA_TRUMPS off, where the same cards
// are still legal but two tricks change hands (10, 6, 2, 8). The stock runs out on trick 5, so tricks 6 and 8
// are not restocked.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure.

import './earlier-game.mjs';
import { readFileSync } from 'node:fs';
import { startGame, applyAction, describeEvent } from '../src/engine/index.js';
import { suite, conservation, same } from './lib.mjs';

const { check, done } = suite('worked-example');
const fx = JSON.parse(readFileSync(new URL('./fixtures/worked-example-v3.json', import.meta.url), 'utf8'));
const sortIds = (a) => [...a].sort();

function replay(rules, manual) {
  const { state, events } = startGame({ seed: 'worked-example', players: 4, rules, firstDealer: fx.firstDealer, deals: [fx.deal], manualSeats: manual ? [0, 1, 2, 3] : [] });
  const byTrick = new Map();
  let consBad = 0; let seatBad = 0;
  const log = events.map((e) => describeEvent(e, fx.players)).filter(Boolean);
  for (const t of fx.tricks) {
    t.plays.forEach((card, k) => {
      const seat = (t.leader + k) % 4;
      if (state.roundNo > 0) return;
      if (!state.hands[seat].includes(card)) return; // auto-played already (forced)
      if (state.toAct !== seat) seatBad++;
      let evs = [];
      try { evs = applyAction(state, { type: 'play', card }); } catch { seatBad++; return; }
      for (const e of evs) {
        if (e.trickNo !== undefined && e.roundNo === 0) {
          if (!byTrick.has(e.trickNo)) byTrick.set(e.trickNo, []);
          byTrick.get(e.trickNo).push(e);
        }
        const line = describeEvent(e, fx.players);
        if (line && e.roundNo === 0) log.push(line);
      }
      if (!conservation(state).ok) consBad++;
    });
  }
  return { state, events, byTrick, consBad, seatBad, log };
}

{
  const { state, events, byTrick, consBad, seatBad, log } = replay({}, true);
  const rec = state.roundLog[0];
  const e = fx.end;
  const ts = events.find((x) => x.type === 'trumps-set');
  check('setup: the deal is accepted; Alan deals and Charles leads (R2.4)', rec && rec.dealer === 3 && rec.firstLeader === 0);
  check('setup: Watch 12 is the highest card on the counter, so Watches are trumps from the first lead (R3.1 step 5)', ts && ts.suit === e.trump && ts.card === e.trumpCard && same(ts.tied, []) && e.trump === 'watch' && e.trumpCard === 'watch-12');
  check('R10.6: every card in exactly one place after every card played', consBad === 0);
  check('R5.3, R5.8: the seat to act is always the one the example says', seatBad === 0);
  for (const t of fx.tricks) {
    const r = rec.tricks[t.n - 1];
    const evs = byTrick.get(t.n) || [];
    const find = (type) => evs.find((x) => x.type === type);
    const label = `trick ${t.n}`;
    check(`${label}: the cards in play order and the panda's card (R4.4: ${t.panda || 'sits out'})`, same(r.plays.map((p) => p.card), t.plays) && r.panda === t.panda
      && (t.panda ? find('panda-plays') && find('panda-plays').card === t.panda : !!find('panda-sits-out')));
    check(`${label}: winner ${t.winner === -1 ? 'the panda' : fx.players[t.winner]}, next leader ${fx.players[t.nextLeader]} (R5.5, R4.8, R5.8)`, r.winner === t.winner && r.nextLeader === t.nextLeader && find('trick-won').winner === t.winner);
    check(`${label}: trumps are still Watches and nothing sets them again (R4.6)`, r.trumpAtStart === e.trump && !find('trumps-set') && !('setsTrumps' in r));
    const ss = find('suit-set');
    check(`${label}: suit set ${t.suitSet || 'none'} (R6.1)`, t.suitSet ? (ss && ss.seat === t.winner && ss.suit === t.suitSet) : !ss);
    check(`${label}: kept ${t.kept.join(' ') || 'nothing'}; curio ${t.curio || 'none'} (R6.2, R6.3)`, same(sortIds(r.kept), sortIds(t.kept)) && r.curio === t.curio
      && (t.winner === -1 ? !find('kept') : same(sortIds(find('kept').cards), sortIds(t.kept))) && (t.curio ? find('curio-taken').card === t.curio : !find('curio-taken')));
    check(`${label}: ${t.toBackRoom.length} to the back room, ${t.backRoomAfter} there after (R4.7, R6.2)`, same(sortIds(r.toBackRoom), sortIds(t.toBackRoom)) && (t.toBackRoom.length ? find('back-room').count === t.backRoomAfter : !find('back-room')));
    check(`${label}: restock ${t.restock || `none (${t.noRestock})`}; the counter and stock after (R4.9, R4.10)`, r.restock === t.restock && r.noRestock === t.noRestock
      && same(r.counterAfter, t.counterAfter) && r.stockAfter === t.stockAfter && (t.restock ? find('restock').card === t.restock : find('no-restock').reason === t.noRestock));
  }
  check('trick 1: the panda wins the first trick with the card that named trumps, and it goes to the back room with the rest (R4.6, R4.7)', rec.tricks[0].winner === -1 && rec.tricks[0].panda === e.trumpCard && rec.tricks[0].toBackRoom.includes(e.trumpCard));
  check('trick 6: the panda has no Pens and trumps with Watch 10 (R4.4)', rec.tricks[5].panda === 'watch-10' && rec.tricks[5].byTrump && rec.tricks[5].byPanda);
  check('end: trumps were Watches all round; Watch 12 named them (R3.1 step 5, R4.6)', rec.trump === e.trump && rec.trumpCard === e.trumpCard);
  check('end: suits Pens, Umbrellas, Pens, Watches; the first winning cards (R6.1, R6.5)', same(rec.seats.map((x) => x.suit), e.suits) && same(rec.seats.map((x) => x.firstWin), e.firstWins) && same(e.suits, ['pen', 'umbrella', 'pen', 'watch']));
  check('end: kept 4, 4, 2, 5; curios Pen 7 and Teapot 2 / Umbrella 10 / none / Watch 1 and Teapot 9 (R6.2, R6.3)', same(rec.seats.map((x) => x.kept), e.kept) && same(rec.seats.map((x) => x.curios), e.curios) && same(e.kept, [4, 4, 2, 5]));
  check('end: scores 8, 6, 2, 9 (R7.1)', same(rec.scores, e.scores) && same(state.totals, e.scores) && same(e.scores, [8, 6, 2, 9]));
  check('end: the leftover counter is shown, the stock is not (Q5)', same(rec.counterLeft, fx.tricks[fx.tricks.length - 1].counterAfter) && same(rec.counterLeft, e.counterLeft) && rec.stockLeftCount === 0 && !('stockLeft' in rec));
  check('end: the measures: two panda tricks, 5 curios, a shared suit, no zero score, the stock out on trick 5, 2 restocks denied (N1)', rec.measures.pandaTricks === 2 && e.pandaTricks === 2 && rec.measures.curios === 5 && rec.measures.sharedSuit && rec.measures.zeroScoreSeats === 0 && rec.measures.stockOutTrick === 5 && rec.measures.restocksDenied === 2 && !('trumpTrick' in rec.measures));
  check('R10.6: the 48 cards at the end: kept 15, curios 5, back room 27, counter 1, stock 0', rec.seats.reduce((a, x) => a + x.kept + x.curioCount, 0) === 20 && rec.backRoomCount === 27 && e.backRoom === 27 && rec.counterLeft.length === 1);
  check('describe: the log reads as the example (names, the panda, trumps from the counter)', log.includes('Watch 12 is the highest card on the counter, so Watches are trumps for this round.') && log.includes('Charles leads Watch 4.') && log.includes('The panda plays Watch 12.')
    && log.includes('The panda has no Pens and trumps with Watch 10.') && log.includes('Loretta takes the panda\'s Umbrella 10 as a curio.') && log.includes('Alan keeps nothing from this trick.'), log.slice(0, 7).join(' | '));
}
{
  const a = replay({}, false);
  check('auto-play: the same round with forced cards played by the engine gives 8, 6, 2, 9', a.state.roundLog[0] && same(a.state.roundLog[0].scores, fx.end.scores) && a.consBad === 0);
  const c3 = replay({ CURIO: '3' }, true);
  check('RV2: CURIO 3 gives 10, 7, 2, 11', same(c3.state.roundLog[0].scores, fx.end.scoresCurio3) && same(fx.end.scoresCurio3, [10, 7, 2, 11]));
  // RV1, worked out by hand: the same cards stay legal. Trick 6: he may not trump, so he sits out and Charles's
  // Pen 4 wins (Charles keeps Pen 4 and Pen 3: +2). Watch 10 stays on the counter, so in trick 9 he follows Alan's
  // Watch 9 with it and wins (Alan loses the Watch 9 he kept: -1). 10, 6, 2, 8.
  const pt = replay({ PANDA_TRUMPS: 'off' }, true);
  const pr = pt.state.roundLog[0];
  check('RV1: PANDA_TRUMPS off: he sits out trick 6 (Charles wins it), keeps Watch 10 and wins trick 9 with it: 10, 6, 2, 8', pr && pt.seatBad === 0 && pt.consBad === 0 && pr.tricks[5].panda === null && pr.tricks[5].winner === 0
    && pr.tricks[8].panda === 'watch-10' && pr.tricks[8].winner === -1 && same(pr.scores, [10, 6, 2, 8]) && pr.trump === 'watch');
}
done();
