// worked-example.mjs - the rule book's worked example (one 4-player round on the 48-card deck, 10 cards each:
// Charles, Loretta, Jean, Alan; Alan deals, Charles leads; scores 8, 7, 4, 5) as a hand-made fixture,
// tests/fixtures/worked-example-v2.json,
// checked trick by trick: the panda's card (R4.4), the winner (R5.5), the next leader (R4.8, R5.8), trumps
// set (R4.6), suits set (R6.1), the cards kept (R6.2), the curio (R6.3), what goes to the back room
// (R4.6, R4.7, R6.2), the restock or why not (R4.9, R4.10), the counter, the stock and the back room after
// each trick, conservation after every card (R10.6), and the final scores (R7.1). The same round is replayed
// with forced cards auto-played, under PANDA_TRUMPS off (identical: he never plays a trump in it) and under
// CURIO 3 (9, 9, 5, 6). The stock runs out on trick 5, so tricks 6 and 7 are not restocked.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure.

import { readFileSync } from 'node:fs';
import { startGame, applyAction, describeEvent } from '../src/engine/index.js';
import { suite, conservation, same } from './lib.mjs';

const { check, done } = suite('worked-example');
const fx = JSON.parse(readFileSync(new URL('./fixtures/worked-example-v2.json', import.meta.url), 'utf8'));
const sortIds = (a) => [...a].sort();

function replay(rules, manual) {
  const { state } = startGame({ seed: 'worked-example', players: 4, rules, firstDealer: fx.firstDealer, deals: [fx.deal], manualSeats: manual ? [0, 1, 2, 3] : [] });
  const byTrick = new Map();
  let consBad = 0; let seatBad = 0;
  const log = [];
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
  return { state, byTrick, consBad, seatBad, log };
}

{
  const { state, byTrick, consBad, seatBad, log } = replay({}, true);
  const rec = state.roundLog[0];
  check('setup: the deal is accepted; Alan deals and Charles leads (R2.4)', rec && rec.dealer === 3 && rec.firstLeader === 0);
  check('R10.6: every card in exactly one place after every card played', consBad === 0);
  check('R5.3, R5.8: the seat to act is always the one the example says', seatBad === 0);
  for (const t of fx.tricks) {
    const r = rec.tricks[t.n - 1];
    const evs = byTrick.get(t.n) || [];
    const find = (type) => evs.find((e) => e.type === type);
    const label = `trick ${t.n}`;
    check(`${label}: the cards in play order and the panda's card (R4.4: ${t.panda || 'sits out'})`, same(r.plays.map((p) => p.card), t.plays) && r.panda === t.panda
      && (t.panda ? find('panda-plays') && find('panda-plays').card === t.panda : !!find('panda-sits-out')));
    check(`${label}: winner ${t.winner === -1 ? 'the panda' : fx.players[t.winner]}, next leader ${fx.players[t.nextLeader]} (R5.5, R4.8, R5.8)`, r.winner === t.winner && r.nextLeader === t.nextLeader && find('trick-won').winner === t.winner);
    check(`${label}: trumps set ${t.trumpsSet || 'no'} (R4.6)`, t.trumpsSet ? (find('trumps-set') && find('trumps-set').suit === t.trumpsSet && r.setsTrumps) : (!find('trumps-set') && !r.setsTrumps));
    const ss = find('suit-set');
    check(`${label}: suit set ${t.suitSet || 'none'} (R6.1)`, t.suitSet ? (ss && ss.seat === t.winner && ss.suit === t.suitSet) : !ss);
    check(`${label}: kept ${t.kept.join(' ') || 'nothing'}; curio ${t.curio || 'none'} (R6.2, R6.3)`, same(sortIds(r.kept), sortIds(t.kept)) && r.curio === t.curio
      && (t.winner === -1 ? !find('kept') : same(sortIds(find('kept').cards), sortIds(t.kept))) && (t.curio ? find('curio-taken').card === t.curio : !find('curio-taken')));
    check(`${label}: ${t.toBackRoom.length} to the back room, ${t.backRoomAfter} there after (R4.6, R4.7, R6.2)`, same(sortIds(r.toBackRoom), sortIds(t.toBackRoom)) && (t.toBackRoom.length ? find('back-room').count === t.backRoomAfter : !find('back-room')));
    check(`${label}: restock ${t.restock || `none (${t.noRestock})`}; the counter and stock after (R4.9, R4.10)`, r.restock === t.restock && r.noRestock === t.noRestock
      && same(r.counterAfter, t.counterAfter) && r.stockAfter === t.stockAfter && (t.restock ? find('restock').card === t.restock : find('no-restock').reason === t.noRestock));
  }
  const e = fx.end;
  check('end: trumps are Pens, Pen 11 on the Trump card (R4.6)', rec.trump === e.trump && rec.trumpCard === e.trumpCard);
  check('end: suits Watches, Umbrellas, Watches, Teapots; the first winning cards (R6.1, R6.5)', same(rec.seats.map((x) => x.suit), e.suits) && same(rec.seats.map((x) => x.firstWin), e.firstWins));
  check('end: kept 6, 3, 2, 3; curios Watch 5 / Pen 8, Pen 7 / Watch 3 / Teapot 9 (R6.2, R6.3)', same(rec.seats.map((x) => x.kept), e.kept) && same(rec.seats.map((x) => x.curios), e.curios));
  check('end: scores 8, 7, 4, 5 (R7.1)', same(rec.scores, e.scores) && same(state.totals, e.scores));
  check('end: the leftover counter is shown, the stock is not (Q5)', same(rec.counterLeft, fx.tricks[fx.tricks.length - 1].counterAfter) && rec.stockLeftCount === 0 && !('stockLeft' in rec));
  check('end: the measures: two panda tricks, trumps set on trick 2, 5 curios, a shared suit, no zero score, the stock out on trick 5, 2 restocks denied (N1)', rec.measures.pandaTricks === 2 && rec.measures.trumpTrick === 2 && rec.measures.curios === 5 && rec.measures.sharedSuit && rec.measures.zeroScoreSeats === 0 && rec.measures.stockOutTrick === 5 && rec.measures.restocksDenied === 2);
  check('R10.6: the 48 cards at the end: kept 14, curios 5, the Trump card 1, back room 27, counter 1, stock 0', rec.seats.reduce((a, x) => a + x.kept + x.curioCount, 0) === 19 && rec.backRoomCount === 27 && rec.counterLeft.length === 1);
  check('describe: the log reads as the example (names, the panda, the Trump card)', log.includes('Charles leads Umbrella 7.') && log.includes('The panda plays Pen 11.') && log.some((l) => /Pens are trumps/.test(l)) && log.includes('Charles takes the panda\'s Watch 5 as a curio.') && log.includes('Loretta keeps nothing from this trick.'), log.slice(0, 6).join(' | '));
}
{
  const a = replay({}, false);
  check('auto-play: the same round with forced cards played by the engine gives 8, 7, 4, 5', a.state.roundLog[0] && same(a.state.roundLog[0].scores, fx.end.scores) && a.consBad === 0);
  const pt = replay({ PANDA_TRUMPS: 'off' }, true);
  check('RV1: PANDA_TRUMPS off gives the same round (he never plays a trump in it)', same(pt.state.roundLog[0].scores, fx.end.scores) && same(pt.state.roundLog[0].tricks.map((t) => [t.winner, t.nextLeader, t.panda]), fx.tricks.map((t) => [t.winner, t.nextLeader, t.panda])));
  const c3 = replay({ CURIO: '3' }, true);
  check('RV2: CURIO 3 gives 9, 9, 5, 6', same(c3.state.roundLog[0].scores, fx.end.scoresCurio3));
}
done();
