// row-bots.mjs - the bots in the game with the cards in a row: each level beats the one below it. --long plays five times as many hands.

import { createGame, applyAction, viewFor, makeRng } from '../src/engine/index.js';
import { getBot } from '../src/bots/index.js';
import { suite } from './lib.mjs';

const { check, done } = suite('row-bots');
const ROW = { PANDA_ROW: 'on' };

const share = (n, a, b, rounds) => {
  let wins = 0;
  for (let i = 0; i < rounds; i++) {
    const st = createGame({ seed: `b${i}`, players: n, rules: ROW });
    st.params.roundsPerGame = 1;
    const seat = i % n;
    const rngs = Array.from({ length: n }, (_, s) => makeRng(`b${i}:${s}`));
    while (st.toAct !== null) {
      const s = st.toAct;
      applyAction(st, getBot(s === seat ? a : b).chooseAction(viewFor(st, s), rngs[s]));
    }
    const sc = st.roundLog[0].scores;
    const top = Math.max(...sc);
    if (sc[seat] === top) wins += 1 / sc.filter((x) => x === top).length;
  }
  return (wins / rounds) * n;
};
const heavy = process.argv.includes('--long') ? 5 : 1;
for (const n of [2, 3, 4]) {
  const m = share(n, 'medium', 'easy', 300 * heavy);
  const h = share(n, 'hard', 'medium', 60 * heavy);
  console.log(`  ${n} players: Medium among Easy ${m.toFixed(2)} x fair, Hard among Medium ${h.toFixed(2)} x fair`);
  check(`${n} players: Medium beats Easy and Hard beats Medium`, m > 1.1 && h > 1.05, `${m} ${h}`);
}
done();
