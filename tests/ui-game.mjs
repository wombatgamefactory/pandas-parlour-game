// ui-game.mjs - this game's contents for the page, without a browser: its art ids, its sentences, its hints, the table model (walking
// an action's events over the table gives the live table), the screens' markup, and that nothing hidden is ever in it.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure.

import fs from 'node:fs';
import { suite, position, play, cards, same } from './lib.mjs';
import { createController } from '../src/kit/controller.js';
import { makeVm } from '../src/kit/viewmodel.js';
import { landingHtml, defaultSetup } from '../src/kit/landing.js';
import { boardFromState, reduceBoard, buildFrames, sameBoard } from '../src/ui/board.js';
import { trickSentence, tiebreakText, turnPrompt, previewText, winnerBanner, waitingText, roundEndText, stepText, describeUi } from '../src/ui/text.js';
import { previewCard } from '../src/ui/preview.js';
import { displaySort } from '../src/ui/vm-extra.js';
import { tableHtml, handBoxHtml, sideHtml, dealEndPanel } from '../src/ui/components.js';
import { howToPlayHtml, galleryHtml } from '../src/ui/landing.js';
import { useManifest, assetUrl, builtInIds, img, cardImg, cardBackImg, badgeImg } from '../src/ui/assets.js';
import { botLevels } from '../src/bots/index.js';
import { startGame, createGame, applyAction, getValidActions, makeRng, rngPick, fullDeck, cardFace, cardPoints, viewFor, SUITS } from '../src/engine/index.js';

const { check, done } = suite('ui-game');
const BAD = /undefined|NaN|\[object|null/;
const NAMES = ['Charles', 'You', 'Jean', 'Alan'];
/** Words of earlier versions of the game, which has no counter, curios, restock, jobs or bells. */
const OLD = /curio|restock|sits out|the counter|\bbell|walking panda|earlier version/i;

// ---------- art ----------
{
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8'));
  const by = new Map(manifest.assets.map((a) => [a.id, a]));
  check('art: all 60 faces, the card back and the four Trump cards are in the manifest and built in', fullDeck().every((c) => by.has(cardFace(c)) && builtInIds().includes(cardFace(c))) && by.has('card-back') && SUITS.every((x) => by.has(`card-trump-${x}`)));
  check('art: every 14 has the gold trophy, every 8 the silver cup, every 2 the empty box', SUITS.every((s) => /trophy-gold/.test(by.get(`card-${s}-14`).source) && /trophy-silver/.test(by.get(`card-${s}-8`).source) && /empty-box/.test(by.get(`card-${s}-2`).source)));
  useManifest(manifest);
  check('art: real art resolves, an unknown face does not', assetUrl('card-pen-15') === 'assets/cards/card-pen-15.webp' && assetUrl('card-pen-16') === null && /<img/.test(cardImg('pen-7')) && /asset-chip/.test(img('nope', { label: 'Nope' })));
  useManifest({ assets: [] });
  check('art: a card with no art is drawn with its number, suit shape and a label', /cardchip--pen/.test(cardImg('pen-7')) && />7</.test(cardImg('pen-7')) && !BAD.test(cardBackImg() + badgeImg('pen')));
  useManifest(manifest);
}

// ---------- sentences and hints ----------
{
  const g = position({ hands: [cards('P1 W1'), cards('P5 W2'), cards('U8 W3')], row: cards('P10 T14') });
  const ev = play(g, 'P1', 'P5', 'U8');
  const s = trickSentence(g.tricks[0], ev.find((e) => e.type === 'trick-won'), NAMES);
  check('log: a finished trick in one sentence, with the panda second', s === 'Charles led Pen 1; the panda played Pen 10 and wins; You followed with Pen 5; Jean had no Pens and played Umbrella 8.', s);
  check('banner: who won, with what, and whether it was a trump', winnerBanner({ winner: -1, card: 'pen-10', byTrump: false }, NAMES) === 'The panda wins with Pen 10' && winnerBanner({ winner: 1, card: 'pen-9', byTrump: true }, NAMES) === 'You win with Pen 9 (trump)');
  check('steps: what is kept, with its points; a first win names the suit', stepText({ type: 'kept', seat: 0, cards: cards('U14 U8 T2') }, NAMES) === 'Charles keeps Umbrella 14 (+5), Umbrella 8 (+3) and Teapot 2 (−3): +5.' && stepText({ type: 'suit-set', seat: 1, suit: 'pen', card: 'pen-3' }, NAMES) === 'First win: Pens score for you.');
  check('waiting: a bot thinks, a person is to play, the end', waitingText({ phase: 'play', toAct: 0 }, NAMES, ['easy']) === 'Charles is thinking.' && waitingText({ phase: 'play', toAct: 1 }, NAMES, ['easy', 'human']) === 'You are to play.' && waitingText({ phase: 'over' }, NAMES) === 'Game over.');
  check('ties and rounds: a shared win says so; scores below zero have a minus', tiebreakText({ tiedOnTotal: [0, 2], winningScore: -2 }, NAMES) === 'Charles and Jean tied on −2, so the win is shared.' && tiebreakText({ tiedOnTotal: [0] }, NAMES) === '' && roundEndText({ roundNo: 0, scores: [-3, 5] }, NAMES) === 'Round 1 scores: Charles −3, You 5.');
  const h = position({ hands: [cards('U5 T2'), cards('U9 U14'), cards('P3 W3')], row: cards('W2 T9'), suits: [null, 'umbrella', null], kept: [[], ['umbrella-10'], []] });
  const lead = previewCard(h, 'umbrella-5');
  check('hint: a lead says who would win and what it is worth, the panda\'s -3 included', lead.kind === 'lead' && lead.wins && lead.points === -2 && previewText(lead, NAMES) === 'Umbrella 5 would win the trick. It is worth −2 to Charles so far (2 to play).', previewText(lead, NAMES));
  play(h, 'U5');
  check('hint: a follow counts the -3 for you whatever your suit', previewCard(h, 'umbrella-14').points === 3 && previewCard(h, 'umbrella-9').points === -1);
  play(h, 'U9');
  const last = previewCard(h, 'pen-3');
  check('hint: the last card knows the result; a card that may not be played has no hint', last.final && last.wins && last.points === -2 && previewText(last, NAMES).startsWith('Pen 3 wins the trick.') && previewCard(h, 'nope') === null);
  const v = (o) => turnPrompt(viewFor(o, o.toAct));
  const p = position({ hands: [cards('U5 T3 T4'), cards('W9 P2 U1'), cards('T5 W3 W4')], row: cards('U2 W9 T7') });
  const p0 = v(p); play(p, 'T3');
  check('prompts: the panda\'s next card with its points; nothing to follow with; trumps', p0 === 'You lead. The panda plays Umbrella 2 (−3) next.' && v(p) === 'You have no Teapots: play anything. Pens are trumps.', `${p0} | ${v(p)}`);
}

// ---------- the table model, every sentence and every hint, over whole games ----------
{
  let bad = null; let kinds = new Set(); let actions = 0; let modals = 0; let ends = 0;
  for (const n of [2, 3, 4]) {
    for (let s = 0; s < 14; s++) {
      const { state: st } = startGame({ seed: `t${s}`, players: n });
      const rng = makeRng(`t${s}`);
      let b = boardFromState(st, [0]);
      while (st.toAct !== null) {
        const a = rngPick(rng, getValidActions(st));
        const hint = previewCard(st, a.card);
        const text = previewText(hint, NAMES);
        const ev = applyAction(st, a);
        const frames = buildFrames(b, ev, { names: NAMES, describe: describeUi, trickText: trickSentence, liveHands: (q) => st.hands[q] });
        b = frames[frames.length - 1].board;
        actions++;
        frames.forEach((f) => { kinds.add(f.kind); if (f.modal) modals++; if (f.hold === Infinity && !f.modal) bad = bad || 'a frame waits for nothing'; });
        ends += ev.filter((e) => e.type === 'round-end').length;
        if (!sameBoard(b, boardFromState(st, [0]))) bad = bad || `the table drifted: ${n} players, seed ${s}, action ${actions}`;
        const words = [text, ...frames.map((f) => f.log || ''), ...frames.flatMap((f) => f.board.steps.map((x) => stepText(x, NAMES)))].join(' ');
        if (BAD.test(words) || OLD.test(words) || /You (keeps|wins|leads|plays)/.test(words)) bad = bad || words.slice(0, 300);
        const won = ev.find((e) => e.type === 'trick-won');
        if (won && hint.final && (hint.winnerSeat !== won.winner || hint.points !== ev.find((e) => e.type === 'kept').cards.reduce((x, c) => x + cardPoints(c), 0))) bad = bad || 'a hint did not come true';
      }
    }
  }
  check(`the table: ${actions} actions walked event by event give the live table, with whole sentences and hints that come true`, bad === null && actions > 2000 && modals === ends, bad);
  check('the table: the deal, his suit, his card, the winner, a first win, what is kept and the count each have their frame', ['deal', 'trumps-set', 'card', 'panda-plays', 'decided', 'resolve', 'suit-set', 'kept', 'round-end', 'over'].every((k) => kinds.has(k)), [...kinds].join());
  const b0 = boardFromState(createGame({ seed: 1, players: 3 }), [0]);
  check('the table: an unknown event changes nothing', sameBoard(reduceBoard(b0, { type: 'nope' }), b0));
}

// ---------- the setup page and How to play ----------
{
  const html = landingHtml(botLevels(), defaultSetup(), '');
  const how = howToPlayHtml();
  check('setup: no choice of version, no Playtest panel, no rule book link', !/which-panda|Which panda|Playtest|data-action="rulebook"|\.pdf/.test(html + how));
  check('How to play: the cards and what they are worth, the deal, who a -3 counts for, no tricks', /60 cards in four suits, numbered 1 to 15/.test(how) && /14 is \+5<\/b>, the <b>8 is \+3<\/b> and every other card is \+1, <b>if it is your scoring suit/.test(how) && /2 is −3 for everyone/.test(how)
    && /Deal 12 cards to each player/.test(how) && /Keep every −3 as well, whatever its suit/.test(how) && /double the panda's total/.test(how));
  check('setup, How to play and gallery: complete, with nothing of the earlier versions or of another game', !BAD.test(html + how + galleryHtml()) && !OLD.test(html + how + galleryHtml()) && !/ned kelly|sinbad|snowy river|waltzing|ahab/i.test(html + how));
  check('How to play and the hand: both score symbols are shown and explained', /a suit icon means <b>if this is your scoring suit/.test(how) && /sym--everyone"[^>]*><\/i> means <b>everyone/.test(how) && ['teapot', 'umbrella', 'pen', 'everyone'].every((x) => how.includes(`sym--${x}`)));
  check('hand: sorted Teapots, Umbrellas, Watches, Pens, then rank', same(displaySort(cards('P3 W9 U10 T7 T2 P1 U2 W1')), cards('T2 T7 U2 U10 W1 W9 P1 P3')));
}

// ---------- the screens, over a whole pass-and-play game: complete, and nothing hidden in them ----------
{
  const ctl = createController({ seats: [{ type: 'human', name: 'Charles' }, { type: 'easy' }, { type: 'human', name: 'Jean' }], seed: 12 });
  const ui = { selected: null, note: '', panels: {} };
  let bad = null; let screens = 0; let counts = 0;
  const rng = makeRng('s');
  while (!ctl.isFinished() && screens < 400) {
    ctl.runBots();
    if (ctl.isFinished()) break;
    if (ctl.needsHandoff()) ctl.reveal(ctl.toAct());
    const st = ctl.state;
    const vm = makeVm({ ctl, ui, board: boardFromState(st, ctl.humanSeats), log: ctl.log.map((l) => ({ text: l.text, kind: 'info' })) });
    const html = tableHtml(vm) + handBoxHtml(vm) + sideHtml(vm);
    if (BAD.test(html.replace(/data-[a-z-]+="[^"]*"/g, ''))) bad = bad || `raw value: ${html.match(BAD)}`;
    if (OLD.test(html)) bad = bad || `an old word: ${html.match(OLD)}`;
    const seen = JSON.stringify({ ...vm, log: [] }) + html;
    const shown = new Set(st.roundLog.flatMap((r) => r.tricks.flatMap((t) => [...t.plays.map((p) => p.card), t.panda]))); // finished rounds are public
    for (const c of [...st.hands.flatMap((h, s) => (s === vm.shown ? [] : h)), ...st.stock]) if (!shown.has(c) && (seen.includes(`"${c}"`) || html.includes(`${cardFace(c)}.webp`))) bad = bad || `${c} is hidden from seat ${vm.shown}`;
    if (st.roundLog.length > counts) {
      const r = st.roundLog[counts++];
      const panel = dealEndPanel(vm, { roundNo: r.roundNo, event: { scores: r.scores, totals: st.totals, record: r } });
      if (BAD.test(panel.html) || (panel.html.match(/reck__row/g) || []).length !== 4) bad = bad || 'the count';
    }
    screens++;
    ctl.play(rngPick(rng, getValidActions(st)));
  }
  check(`screens: ${screens} turns of a shared-screen game are complete, and hold no card of another hand or set aside`, bad === null && screens > 50 && counts >= 2, bad);
}
done();
