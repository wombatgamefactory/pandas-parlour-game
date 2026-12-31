// ui-game.mjs - what is THIS game's own in the interface, at Node level: the table model and its frames
// (the event reducer must land exactly on the live state after every action, in every variant), the
// sentences, the clone-and-apply hints, the landing/setup builders (Playtest rules generated from
// VARIANTS), the screens, the pass-and-play hand-hiding rules and its art faces. The page shell checks
// (index.html, package.json, the art plumbing against the manifest, the rng copy) are the kit's:
// tests/kit/ui-node.mjs.
// Semantics: PERMANENTLY GREEN. Exit 1 on any failure. Run: node tests/ui-game.mjs

import './earlier-game.mjs';
import fs from 'node:fs';
import { suite, position, play, cards } from './lib.mjs';
// Retired words, written in pieces so this file does not contain them: the tests assert they never reach the page.
const OLD_WORDS = new RegExp(['40 ca', 'rds|1 to 10|in the b', 'ox|take out'].join(''), 'i');
const OLD_SUIT = new RegExp(['qui', 'll'].join(''), 'i');
const OLD_SWITCH = ['DE', 'CK'].join('');
import { createController } from '../src/kit/controller.js';
import { boardFromState, reduceBoard, buildFrames, sameBoard } from '../src/ui/board.js';
import { trickSentence, tiebreakText, turnPrompt, previewText, winnerBanner, tiedGroups, waitingText, roundEndText, pandaAnswerText, stepText, whyText, describeUi, variantNote } from '../src/ui/text.js';
import { previewCard } from '../src/ui/preview.js';
import { makeVm } from '../src/kit/viewmodel.js';
import { coverHtml, dealEndFrameHtml, gameEndFrameHtml, endBarHtml } from '../src/kit/overlays.js';
import { landingHtml, defaultSetup, rulesPanelHtml } from '../src/kit/landing.js';
import { displaySort, publicState } from '../src/ui/vm-extra.js';
import { tableHtml, handBoxHtml, sideHtml, statusHtml, shopHtml, trickHtml, handHtml } from '../src/ui/components.js';
import { howToPlayHtml, galleryHtml } from '../src/ui/landing.js';
import { RULEBOOK_URL } from '../src/game-config.js';
import { useManifest, assetUrl, builtInIds, img, cardImg, cardBackImg, badgeImg } from '../src/ui/assets.js';
import { GAME_TAGLINE } from '../src/game-config.js';
import { botLevels } from '../src/bots/index.js';
import {
  startGame, applyAction, getValidActions, describeEvent, makeRng, rngPick, VARIANTS, fullDeck, cardFace, viewFor, cloneState, pandaReplyFor, SUITS, SUIT_NAMES, DISPLAY_SUIT_ORDER, cardSuit, cardValue, cardName,
} from '../src/engine/index.js';

const { check, done } = suite('ui-game');
const DEFAULT_NAMES = ['Charles', 'Loretta', 'Jean', 'Alan'];
const BAD = /undefined|NaN|\[object/;

// ---------- art faces (the plumbing against the manifest is the kit's: tests/kit/ui-node.mjs) ----------
{
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8'));
  const ids = new Set(manifest.assets.map((a) => a.id));
  check('assets: all 48 faces, the card back and the four Trump cards resolve in the manifest (the single Trump card of the first rules is gone)', fullDeck().length === 48 && fullDeck().every((c) => ids.has(cardFace(c))) && ids.has('card-back') && SUITS.every((x) => ids.has(`card-trump-${x}`)) && !ids.has('card-trump'));
  check('assets: the UI\'s art ids are all built in', ['card-back', 'card-trump-teapot', 'card-trump-umbrella', 'card-trump-watch', 'card-trump-pen', 'favicon', 'avatar-1', 'avatar-5', 'badge-pen', 'badge-teapot', 'icon-umbrella', 'icon-watch', 'hero', 'hero-wide', 'trump-banner', 'curio-marker', 'stock-icon'].every((id) => builtInIds().includes(id)));
  check('assets: the two hero pictures are in the manifest with their real sizes', ids.has('hero') && ids.has('hero-wide') && manifest.assets.find((a) => a.id === 'hero-wide').width === 2000 && manifest.assets.find((a) => a.id === 'hero').width === 1600);
  useManifest(manifest);
  check('assets: assetUrl resolves real art and refuses an unknown face', assetUrl('badge-teapot') === 'assets/badge-teapot.webp' && assetUrl('card-pen-7') === 'assets/cards/card-pen-7.webp' && assetUrl('card-pen-15') === 'assets/cards/card-pen-15.webp' && assetUrl('card-pen-16') === null);
  check('assets: an unknown id gives a text chip, not a broken image', /asset-chip/.test(img('nope', { label: 'Nope' })) && !/<img/.test(img('nope')));
  check('assets: a card with art is an <img> by manifest id', /<img/.test(cardImg('pen-7')) && /cards\/card-pen-7\.webp/.test(cardImg('pen-7')));
  check('assets: a card with no art is drawn as a face with its number, suit shape and a label', (() => {
    useManifest({ assets: [] });
    const ok = /cardchip--pen/.test(cardImg('pen-7')) && />7</.test(cardImg('pen-7')) && /aria-label="Pen 7"/.test(cardImg('pen-7')) && !BAD.test(cardBackImg()) && !BAD.test(badgeImg('pen'));
    useManifest(manifest);
    return ok;
  })());
}

// ---------- sentences ----------
{
  const names = ['Charles', 'Loretta', 'Jean', 'Alan'];
  const g = position({ hands: [cards('P1 W1'), cards('P5 W2'), cards('P8 W3'), cards('P3 W4')], counter: cards('U2 P10 U4 T4'), stock: cards('U7') });
  const ev = play(g, 'P1', 'P5', 'P8', 'P3');
  const won = ev.find((e) => e.type === 'trick-won');
  const s1 = trickSentence(g.tricks[0], won, names);
  check('sentence: the lead, the panda\'s card and his win, the follows', s1 === 'Charles led Pen 1; the panda played Pen 10 and wins; Loretta followed with Pen 5; Jean followed with Pen 8; Alan followed with Pen 3.', s1);
  const h = position({ hands: [cards('W5 U1'), cards('W6 U2'), cards('U9 U3'), cards('W3 U4')], counter: cards('U8') });
  const ev2 = play(h, 'W5', 'W6', 'U9', 'W3');
  const s2 = trickSentence(h.tricks[0], ev2.find((e) => e.type === 'trick-won'), names);
  check('sentence: the panda sits out; a void play is named', s2 === 'Charles led Watch 5; the panda sat out; Loretta followed with Watch 6 and wins; Jean had no Watches and played Umbrella 9; Alan followed with Watch 3.', s2);
  check('banner: says who won with what, the panda included', winnerBanner({ winner: -1, card: 'pen-10', byTrump: false }, names) === 'The panda wins with Pen 10' && winnerBanner({ winner: 0, card: 'pen-9', byTrump: true }, ['You', 'Guest']) === 'You win with Pen 9 (trump)');
  const v = viewFor(position({ hands: [cards('U5 W1'), cards('U6 W2'), cards('U1 W3'), cards('U3 W4')], counter: cards('U2 U4') }), 0);
  check('panda answer text: from the engine\'s reply rule', pandaAnswerText(v, 'umbrella') === 'the panda answers with Umbrella 4' && pandaAnswerText(v, 'watch') === 'the panda sits out' && pandaReplyFor(v, 'umbrella') === 'umbrella-4');
  check('turn prompt: a lead names the panda; no raw values', /panda/.test(turnPrompt(v)) && !BAD.test(turnPrompt(v)));
}
{
  const names = ['North', 'East', 'South'];
  const mk = (tied, winners, shared, used, curioTotals) => ({ tiedOnTotal: tied, winners, shared, tiebreakUsed: used, winningScore: 14, curioTotals, ranking: [] });
  const t1 = tiebreakText(mk([0, 1], [1], false, true, [3, 6, 0]), names);
  check('tiebreak text: most curios decides, tied players only (R8.2)', /^North and East tied on 14\. Tiebreak: most curios\. Curios over the game: North 3, East 6\. East wins\.$/.test(t1), t1);
  const t2 = tiebreakText(mk([0, 1], [0, 1], true, false, [4, 4, 0]), names);
  check('tiebreak text: a shared win says shared', /Still level, so the win is shared\.$/.test(t2), t2);
  const t3 = tiebreakText(mk([0, 1, 2], [0, 1], true, true, [5, 5, 2]), names);
  check('tiebreak text: a three-way tie with two level on curios shares between those two', /^North, East and South tied on 14\. Tiebreak: most curios\. Curios over the game: North 5, East 5, South 2\. North and East share the win\.$/.test(t3), t3);
  check('tiebreak text: no tie at the top says nothing', tiebreakText(mk([0], [0], false, false, [3, 2, 1]), names) === '');
  check('tied groups: only groups of two or more', JSON.stringify(tiedGroups({ ranking: [{ seat: 0, total: 9 }, { seat: 1, total: 9 }, { seat: 2, total: 4 }] })) === '[[0,1]]');
  check('round end text: names every score', roundEndText({ roundNo: 0, scores: [3, 5, 0] }, names) === 'Round 1 scores: North 3, East 5, South 0.');
  check('waiting text: bot, human, You and the end', waitingText({ phase: 'play', toAct: 1 }, names, ['human', 'easy', 'human']) === 'East is thinking.'
    && waitingText({ phase: 'play', toAct: 0 }, ['You', 'x'], ['human', 'easy']) === 'You are to play.' && waitingText({ phase: 'over', toAct: null }, names, []) === 'Game over.');
}

// ---------- clone-and-apply hints ----------
{
  const g = position({ hands: [cards('U8 U1 W1'), cards('U2 U9 W2'), cards('U3 U5 W3'), cards('U4 U10 W4')], counter: cards('U6 P2'), stock: cards('T1') });
  const before = JSON.stringify(g);
  const lead = previewCard(g, 'umbrella-8');
  const feed = previewCard(g, 'umbrella-1');
  check('preview: a lead says what the panda answers and whether it beats it; the real state is untouched', lead.kind === 'lead' && lead.pandaReply === 'umbrella-6' && !lead.feeds && feed.feeds && previewCard(g, 'watch-1').pandaReply === null && JSON.stringify(g) === before);
  play(g, 'U8');
  const lose = previewCard(g, 'umbrella-2');
  const win = previewCard(g, 'umbrella-9');
  check('preview: a card that cannot beat the trick says who is ahead', lose.kind === 'follow' && !lose.wins && lose.winnerSeat === 0 && lose.winnerCard === 'umbrella-8' && lose.remaining === 2);
  check('preview: a card that beats the lead says it would win as it stands', win.wins && !win.final && win.remaining === 2);
  check('preview: a card that may not be played has no hint', previewCard(g, 'watch-2') === null && previewCard(g, 'nope') === null);
  play(g, 'U2', 'U3');
  const last = previewCard(g, 'umbrella-4');
  const lastWin = previewCard(g, 'umbrella-10');
  check('preview: the last card of a trick knows the final result', last.final && !last.wins && last.winnerSeat === 0 && lastWin.final && lastWin.wins);
  const p = position({ hands: [cards('U1 W1'), cards('U2 W2'), cards('U3 W3'), cards('U4 W4')], counter: cards('U9') });
  play(p, 'U1');
  const pv = previewCard(p, 'umbrella-2');
  check('preview: the panda can be the one ahead (-1)', pv.winnerSeat === -1 && pv.winnerCard === 'umbrella-9' && /The panda/.test(previewText(pv, ['A', 'B', 'C', 'D'])));
  check('preview text: reads as English with no raw values', [lead, feed, lose, win, last, lastWin, pv].every((x) => !BAD.test(previewText(x, ['A', 'B', 'C', 'D'])) && previewText(x, ['A', 'B', 'C', 'D']).length > 10));
  check('cloneState: a deep, independent copy', (() => { const c = cloneState(g); c.hands[0].pop(); c.totals[0] = 99; return g.totals[0] !== 99 && JSON.stringify(cloneState(g)) === JSON.stringify(g); })());
}

// ---------- the table model: events land exactly on the live state ----------
{
  const CONFIGS = [{ rules: {} }, ...VARIANTS.map((v) => ({ rules: { [v.name]: v.values.find((x) => x !== v.default) } })), { rules: { PANDA_TRUMPS: 'off', CURIO: '3' } }];
  let actions = 0; let drift = 0; let firstDrift = ''; let framesBad = 0; let modals = 0; let handEnds = 0; let decided = 0; let tricks = 0; let games = 0;
  for (const cfg of CONFIGS) {
    for (let seed = 1; seed <= 6; seed++) {
      for (const players of [2, 3, 4]) {
        for (const humans of [[0], [0, 2], []]) {
          if (humans.some((h) => h >= players)) continue;
          if (!(seed <= 3 || humans.length === 1)) continue;
          const started = startGame({ seed: seed * 7 + players, players, rules: cfg.rules });
          games++;
          const state = started.state;
          const names = Array.from({ length: players }, (_, i) => `P${i + 1}`);
          let board = boardFromState(state, humans);
          const rng = makeRng(`b${seed}${players}`);
          while (state.phase !== 'over') {
            const action = rngPick(rng, getValidActions(state));
            const events = applyAction(state, action);
            const ctx = { names, describe: describeEvent, trickText: trickSentence, liveHands: (s) => state.hands[s] };
            const frames = buildFrames(board, events, ctx);
            actions++;
            if (frames.length) board = frames[frames.length - 1].board;
            const live = boardFromState(state, humans);
            if (!sameBoard(board, live)) { drift++; if (!firstDrift) firstDrift = `${JSON.stringify(cfg.rules)} seed ${seed} p${players}: ${diffKeys(board, live)}`; board = live; }
            for (const f of frames) {
              if (f.hold === Infinity && !f.modal) framesBad++;
              if (f.modal) modals++;
              if (f.kind === 'decided') { decided++; if (!f.board.trick || !f.board.banner || f.board.trick.winner === undefined) framesBad++; }
              if (f.kind === 'resolve') { tricks++; if (!f.log || !/\.$/.test(f.log)) framesBad++; }
            }
            const he = events.filter((e) => e.type === 'round-end').length;
            handEnds += he;
            if (frames.filter((f) => f.modal).length !== he) framesBad++;
            if (events.some((e) => e.type === 'trick-won' && !frames.some((f) => f.kind === 'decided'))) framesBad++;
          }
        }
      }
    }
  }
  check('board: walking the events lands exactly on the live state, every action, every variant', drift === 0, `${actions} actions in ${games} games, ${drift} drifts, first: ${firstDrift}`);
  check('board: frames are well formed (a decided beat per trick, one modal per round end)', framesBad === 0 && modals === handEnds && handEnds > 100 && decided === tricks && tricks > 1000, `bad ${framesBad}, modals ${modals}, hand ends ${handEnds}, decided ${decided}, tricks ${tricks}`);
}
function diffKeys(a, b) {
  const keys = Object.keys(a).filter((k) => !['fx', 'last', 'banner'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  return keys.map((k) => `${k}: ${JSON.stringify(a[k])} vs ${JSON.stringify(b[k])}`).join(' | ');
}
{
  // The last trick of a hand plays itself: the frames must show the trick, the reckoning, and then the new deal.
  let seen = 0; let ok = true;
  for (let seed = 1; seed <= 8; seed++) {
    const { state } = startGame({ seed, players: 4 });
    let board = boardFromState(state, [0]);
    const rng = makeRng(`z${seed}`);
    while (state.phase !== 'over') {
      const action = rngPick(rng, getValidActions(state));
      const events = applyAction(state, action);
      const frames = buildFrames(board, events, { names: ['A', 'B', 'C', 'D'], describe: describeEvent, trickText: trickSentence, liveHands: (s) => state.hands[s] });
      if (frames.length) board = frames[frames.length - 1].board;
      if (events.some((e) => e.type === 'round-end')) {
        seen++;
        const kinds = frames.map((f) => f.kind);
        const iEnd = kinds.indexOf('round-end');
        const iNext = kinds.indexOf('deal');
        if (!(state.phase === 'over' ? iNext === -1 : iNext > iEnd)) ok = false;
      }
    }
  }
  check('board: a round end shows the count before the next deal', seen >= 20 && ok, `${seen} round ends`);
  const b0 = boardFromState(startGame({ seed: 1, players: 3 }).state, [0]);
  check('board: reduceBoard returns a fresh copy and ignores unknown events', reduceBoard(b0, { type: 'nope' }) !== b0 && sameBoard(reduceBoard(b0, { type: 'nope' }), b0));
  // The panda gets a beat of his own (R5.7, N2), and every consequence is its own frame.
  const { state } = startGame({ seed: 4, players: 4 });
  let board = boardFromState(state, [0]);
  const rng = makeRng('beats');
  const kinds = new Set();
  while (state.phase !== 'over') {
    const events = applyAction(state, rngPick(rng, getValidActions(state)));
    const frames = buildFrames(board, events, { names: ['A', 'B', 'C', 'D'], describe: describeEvent, trickText: trickSentence, liveHands: (s) => state.hands[s] });
    for (const f of frames) kinds.add(f.kind);
    if (frames.length) board = frames[frames.length - 1].board;
  }
  check('board: the panda\'s play, his sit-out, trumps, suits, curios and restocks each get a frame', ['panda-plays', 'panda-sits-out', 'trumps-set', 'suit-set', 'curio-taken', 'restock', 'kept'].every((k) => kinds.has(k)), [...kinds].join(','));
}

// ---------- landing and setup ----------
{
  const levels = botLevels();
  const html = landingHtml(levels, defaultSetup(), '');
  check('landing: How to play and the rule book link are on the page', /How to play/.test(html) && html.includes(RULEBOOK_URL) && howToPlayHtml().includes(RULEBOOK_URL));
  {
    const std = howToPlayHtml();
    const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    check('How to play: 48 cards numbered 1 to 12, hands 14 / 12 / 10, a curio is 2 points, the panda trumps, nothing said of the retired deck or the box', /48 cards in four suits, numbered 1 to 12/.test(std) && /14 cards at 2 players, 12 at 3, 10 at 4/.test(std) && /worth 2 points/.test(std) && /his highest trump/.test(std) && !/Playtest rules are on/.test(std) && !/\(standard rules\)/.test(std) && !OLD_WORDS.test(text(std)) && !/11s/.test(text(std))); 

    check('How to play: only three Playtest switches exist (no deck switch)', VARIANTS.length === 3 && VARIANTS.every((v) => v.name !== OLD_SWITCH) && !/Deck/.test(rulesPanelHtml(defaultSetup())));
    const off = howToPlayHtml({ PANDA_TRUMPS: 'off' });
    check('How to play follows PANDA_TRUMPS: off leaves out his trump and says he never plays one', !/his highest trump/.test(off) && /he never plays a trump/.test(off) && /Playtest rules are on/.test(off));
    const c3 = howToPlayHtml({ CURIO: '3' });
    check('How to play follows CURIO: 3 points everywhere a curio is named, never 2', (text(c3).match(/worth 3 points/g) || []).length >= 3 && !/worth 2 points/.test(text(c3)) && /each curio is 3/.test(text(c3)));
    const all = howToPlayHtml({ PANDA_TRUMPS: 'off', CURIO: '3' });
    check('How to play: both switches together', /3 points/.test(all) && !/his highest trump/.test(all) && /Playtest rules are on/.test(all));
    check('How to play: six steps and an example of the deal and three tricks, all in the 1 to 12 deck', (std.match(/<li><h3>/g) || []).length === 6 && (std.match(/class="tplays"/g) || []).length === 3 && (std.match(/class="tplays tplays--counter"/g) || []).length === 1);
    check('How to play: trumps are found at the deal from the highest card on the counter, never from the panda\'s first win', /the suit of the highest card on the counter is trumps for the whole round/.test(std) && /the one turned first decides/.test(std) && /four Trump cards, one for each suit/.test(std)
      && /Trumps never change during a round/.test(std) && !/first win this round: his winning card/i.test(std) && !/no trumps until/i.test(std) && !/stays empty/.test(std) && !/trumps have been set/.test(std));
    check('How to play: the words are those of the rule book (round, counter, stock, back room, curio, Trump card) and never the old suit name or hand for a deal', /counter/.test(std) && /stock/.test(std) && /back room/.test(std) && /curio/.test(std) && /Trump card/.test(std) && /what you came in for/.test(std) && !OLD_SUIT.test(std) && !/new hand|each hand|a hand is/i.test(text(std)));
    check('How to play: the example players are Charles, Loretta, Jean and Alan', ['Charles', 'Loretta', 'Jean', 'Alan'].every((n) => std.includes(n)));
  }
  check('landing: the bug-free text (no undefined / NaN / [object])', !BAD.test(html) && !BAD.test(howToPlayHtml()));
  check('landing: the contact for bug reports is not on the page as a raw address', !/@/.test(html));
  check('landing: the tagline, the three pills and the hero (wide from 700 px, 4:3 below) with the title in the picture', html.includes(GAME_TAGLINE.replace(/'/g, '&#39;')) && /<b>2-4<\/b><span>Players/.test(html) && /<b>20<\/b><span>Minutes/.test(html) && /<b>8\+<\/b><span>Ages/.test(html)
    && /<source media="\(min-width: 700px\)" srcset="assets\/hero-wide-web\.webp">/.test(html) && /src="assets\/hero-web\.webp"/.test(html) && /<h1 class="sr-only">Panda&#39;s Parlour<\/h1>/.test(html));
  check('landing: the seats start as Charles, Loretta, Jean and Alan (editable boxes), the first one Human', DEFAULT_NAMES.join() === 'Charles,Loretta,Jean,Alan' && DEFAULT_NAMES.every((n, i) => html.includes(`name="name${i}" type="text" maxlength="16" autocomplete="off" value="${n}"`)) && /<option value="human" selected>/.test(html));
  check('landing: the four suits with their animals, the four Trump cards and a card back in the gallery', /Teapots \(the rabbit\)/.test(galleryHtml()) && /Pens \(the poodle\)/.test(galleryHtml()) && /Watches \(the tabby\)/.test(galleryHtml()) && /Umbrellas \(the fox\)/.test(galleryHtml()) && /Four Trump cards/.test(galleryHtml()) && SUITS.every((x) => galleryHtml().includes(`card-trump-${x}.webp`)) && /id="gallery"/.test(html));
  check('landing: the rule book link is in the nav and in How to play; no "standard rules" caption while nothing is switched', (html.match(/data-action="rulebook"/g) || []).length === 2 && !/\(standard rules\)/.test(html));
  check('landing: the page never uses the old suit name, or any other game\'s words', !OLD_SUIT.test(html + howToPlayHtml() + galleryHtml()) && !/ned kelly|trooper|ricochet|hostage|sinbad|brumby|census|censure/i.test(html + howToPlayHtml() + galleryHtml()));
}

// ---------- pass-and-play: hands stay hidden ----------
{
  const ui = { selected: null, note: '', panels: {}, frame: null, modal: null };
  const mk = (seats, reveal) => {
    const ctl = createController({ seats, seed: 21 });
    if (reveal !== undefined) ctl.reveal(reveal);
    return ctl;
  };
  const lone = mk([{ type: 'human' }, { type: 'easy' }, { type: 'easy' }]);
  const vmLone = makeVm({ ctl: lone, ui, board: boardFromState(lone.state, lone.humanSeats), log: [] });
  check('viewmodel: a lone human always has their hand on show, with a reason or a hint on every card when it is their turn', vmLone.hand !== null && vmLone.hand.length === lone.state.params.handSize && (!vmLone.myTurn || vmLone.hand.every((c) => vmLone.reasons.has(c))));
  const duo = mk([{ type: 'human', name: 'A' }, { type: 'human', name: 'B' }, { type: 'easy' }]);
  const vmCover = makeVm({ ctl: duo, ui, board: boardFromState(duo.state, duo.humanSeats), log: [] });
  check('viewmodel: with two humans no hand is shown until the next human confirms', duo.needsHandoff() ? vmCover.hand === null : true);
  if (duo.isHumanTurn()) duo.reveal(duo.toAct());
  const vmShown = makeVm({ ctl: duo, ui, board: boardFromState(duo.state, duo.humanSeats), log: [] });
  check('viewmodel: after the cover is confirmed the hand of that human is shown', !duo.isHumanTurn() || (vmShown.hand !== null && vmShown.shown === duo.toAct()));
  const cover = coverHtml({ names: duo.names }, 1);
  check('cover: names the player and shows no card, trick or score', /Pass to B/.test(cover) && !/class="hand"|cardimg|cardchip|tplay|Total/.test(cover));
  const replay = makeVm({ ctl: duo, ui: { ...ui, frame: { board: boardFromState(duo.state, duo.humanSeats) } }, board: boardFromState(duo.state, duo.humanSeats), log: [] });
  check('viewmodel: while a replay frame is on screen with two humans, no hand is shown', replay.hand === null || replay.shown === null);
}

// ---------- screens ----------
{
  const ui = { selected: null, note: '', panels: {}, frame: null, modal: null };
  const ctl = createController({ seats: [{ type: 'human' }, { type: 'easy' }, { type: 'easy' }, { type: 'easy' }], seed: 31 });
  let guard = 0; let screens = 0; let bad = '';
  const rng = makeRng('scr');
  let sawSummary = false; let sawEnd = false;
  while (guard++ < 400) {
    ctl.runBots();
    const board = boardFromState(ctl.state, ctl.humanSeats);
    const vm = makeVm({ ctl, ui, board, log: ctl.log.map((l) => ({ text: l.text, kind: 'info' })) });
    const html = [tableHtml(vm), handBoxHtml(vm), sideHtml(vm), statusHtml(vm)].join('');
    if (!/The panda's counter/.test(html) || !/data-stock="\d+"/.test(html) || !/data-backroom="\d+"/.test(html) || !/Trump card/.test(html) || !/class="counter"/.test(html)) bad = bad || 'the counter, stock, Trump card or back room is missing';
    screens++;
    if (BAD.test(html) && !bad) bad = (html.match(/.{40}(undefined|NaN|\[object).{20}/) || ['?'])[0];
    if (ctl.isFinished()) {
      const end = gameEndFrameHtml(vm) + endBarHtml(vm);
      if (BAD.test(end) && !bad) bad = 'end';
      sawEnd = true;
      check('end screen: ranks everyone, names a winner, offers Play again and Stats', (end.match(/class="rank/g) || []).length >= 4 && /Play again/.test(end) && /data-action="open-stats"/.test(end));
      break;
    }
    if (ctl.state.roundLog.length && !sawSummary) {
      const rec = ctl.state.roundLog[0];
      const { tricks, ...summary } = rec;
      const html2 = dealEndFrameHtml(vm, { kind: 'round', roundNo: 0, event: { roundNo: 0, scores: rec.scores, totals: rec.scores, record: summary } });
      sawSummary = true;
      check('round summary: a row per player with suit, kept cards, curios and score, what is left over, and a Deal the next round button', (html2.match(/class="reck__row"/g) || []).length === 4 && /Deal the next round/.test(html2) && /curios?/.test(html2) && /id="leftover"/.test(html2) && /score for nobody/.test(html2) && !BAD.test(html2));
    }
    if (ctl.isHumanTurn()) {
      const legal = ctl.legalActions();
      const myHtml = handBoxHtml(vm);
      if (screens < 3) check('hand: every playable card is a button, every other dimmed with its reason', (myHtml.match(/is-legal/g) || []).length === legal.length && (myHtml.match(/is-blocked/g) || []).length === vm.hand.length - legal.length);
      ctl.play(rngPick(rng, legal));
    }
  }
  check('screens: the table, hand, side and status render for the whole game with no raw values', screens > 20 && !bad, bad);
  check('screens: the summary and the end screen were both reached', sawSummary && sawEnd);
}

// ---------- the panda's-reply marker: always the engine's answer ----------
{
  // A random human v bots game at every count and switch; at each of the human's leads, every card's hint, the
  // view-model's reply per suit and the counter's captions must equal pandaReplyFor, and a hint never uses another seat's hand.
  const configs = [{}, { PANDA_TRUMPS: 'off' }, { CURIO: '3' }];
  let leads = 0; let cardsChecked = 0; let bad = ''; let nulls = 0; let withReply = 0; let trumpsSeen = 0;
  const ui = { selected: null, note: '', panels: {}, frame: null, modal: null };
  for (const rules of configs) {
    for (const players of [2, 3, 4]) {
      for (let seed = 1; seed <= 4; seed++) {
        const ctl = createController({ seats: [{ type: 'human', name: 'Charles' }, ...Array.from({ length: players - 1 }, () => ({ type: 'easy' }))], seed: seed * 13 + players, rules, autoPlayForced: false });
        const rng = makeRng(`reply${seed}${players}`);
        let guard = 0;
        while (!ctl.isFinished() && guard++ < 400) {
          ctl.runBots();
          if (ctl.isFinished()) break;
          const st = ctl.state;
          if (st.trick === null) {
            leads++;
            const view = viewFor(st, 0);
            const vm = makeVm({ ctl, ui, board: boardFromState(st, ctl.humanSeats), log: [] });
            const html = shopHtml(vm);
            if (st.trump) trumpsSeen++;
            for (const card of vm.hand) {
              const hint = vm.hints.get(card);
              const reply = pandaReplyFor(view, cardSuit(card));
              cardsChecked++;
              if (!hint || hint.kind !== 'lead' || hint.pandaReply !== reply) bad = bad || `hint for ${card}: ${hint && hint.pandaReply} vs ${reply}`;
              if (vm.replies.get(cardSuit(card)) !== reply) bad = bad || `vm.replies for ${card}`;
              if (reply) {
                withReply++;
                const li = html.split('<li class="counter__card"').find((x) => x.startsWith(` data-counter="${reply}"`)) || '';
                if (!li.includes(`He answers a lead of ${SUIT_NAMES[cardSuit(card)]}`) && !li.includes(SUIT_NAMES[cardSuit(card)])) bad = bad || `counter caption for ${card} -> ${reply}`;
              } else {
                nulls++;
                if (!html.includes('id="sitnote"') || !html.includes(SUIT_NAMES[cardSuit(card)])) bad = bad || `no "sits out" note for ${card}`;
              }
            }
          }
          ctl.play({ type: 'play', card: rngPick(rng, ctl.legalActions()).card });
        }
      }
    }
  }
  check('reply marker: every lead card\'s hint, the reply per suit and the counter captions equal pandaReplyFor, under every switch', leads > 100 && cardsChecked > 500 && !bad && withReply > 100 && nulls > 20, `${leads} leads, ${cardsChecked} cards, ${withReply} replies, ${nulls} sit-outs, trumps seen ${trumpsSeen}: ${bad}`);
}
{
  // The preview must not reveal that another seat holds exactly one legal card: with real (auto-playing) seats, the
  // lead hint still leaves the trick open and names only the leader and the panda.
  const g = position({ hands: [cards('U8 U1 W1'), cards('U2 W2 W5'), cards('U3 W3 W6'), cards('U4 W4 W7')], counter: cards('U6 P2'), stock: cards('T1'), manual: false });
  const before = JSON.stringify(g);
  const lead = previewCard(g, 'umbrella-8');
  check('preview: other seats\' forced cards are not played in a lead hint (the trick stays open, only the leader and the panda can be ahead)', !lead.final && lead.remaining === 3 && (lead.winnerSeat === 0 || lead.winnerSeat === -1) && JSON.stringify(g) === before, JSON.stringify(lead));
  const real = cloneState(g); applyAction(real, { type: 'play', card: 'umbrella-8' });
  check('preview: a real play of the same card does auto-play the forced cards (so the hint is deliberately not the real thing)', real.trickNo >= 1 || (real.trick && real.trick.plays.length > 1));
  check('preview text: a lead says what the panda answers, whether it beats the card and who is ahead', /you lead Umbrellas, and the panda answers with Umbrella 6, which does not beat it\. .* ahead as it stands\./.test(previewText(lead, ['Charles', 'B', 'C', 'D'])), previewText(lead, ['Charles', 'B', 'C', 'D']));
}

// ---------- the view-model never holds a hidden card ----------
{
  // Two humans and two bots, then 3 humans: at every decision, for the seat the screen would show, the serialised
  // view-model and the rendered markup contain none of the other seats' hands and none of the stock.
  let checks = 0; let bad = '';
  const cardIdsIn = (text, list) => list.filter((c) => text.includes(`"${c}"`) || text.includes(`data-card="${c}"`) || text.includes(`cards/card-${c}.webp`) || text.includes(`card-${c}.webp`) || new RegExp(`${cardName(c)}\\b`).test(text));
  for (const seats of [[{ type: 'human', name: 'North' }, { type: 'human', name: 'East' }, { type: 'easy' }, { type: 'easy' }], [{ type: 'human', name: 'North' }, { type: 'human', name: 'East' }, { type: 'human', name: 'South' }]]) {
    for (const seed of [3, 4]) {
      const ctl = createController({ seats, seed, autoPlayForced: false });
      const rng = makeRng(`hid${seed}`);
      let guard = 0;
      while (!ctl.isFinished() && guard++ < 300) {
        ctl.runBots();
        if (ctl.isFinished()) break;
        const st = ctl.state;
        const seat = st.toAct;
        ctl.reveal(seat);
        const ui = { selected: null, note: '', panels: {}, frame: null, modal: null };
        const vm = makeVm({ ctl, ui, board: boardFromState(st, ctl.humanSeats), log: ctl.log.map((l) => ({ text: l.text, kind: 'info' })) });
        const secret = [...st.stock, ...st.hands.flatMap((h, s) => (s === seat ? [] : h))];
        // Later rounds reuse the same cards, which the earlier rounds' public log and score pad legitimately name:
        // from round 2 on only the table, hand and status are checked, and the view-model without its log and history.
        const first = st.roundNo === 0;
        const json = JSON.stringify(first ? vm : { ...vm, log: [], state: { ...vm.state, roundLog: [] }, view: vm.view && { ...vm.view, roundLog: [] } });
        const html = (first ? [tableHtml(vm), handBoxHtml(vm), sideHtml(vm), statusHtml(vm)] : [tableHtml(vm), handBoxHtml(vm), statusHtml(vm)]).join('');
        const leaked = [...cardIdsIn(json, secret), ...cardIdsIn(html, secret)];
        checks++;
        if (leaked.length) bad = bad || `seat ${seat}: ${[...new Set(leaked)].join(',')}`;
        if (!vm.hand || vm.hand.length !== st.hands[seat].length || vm.hand.some((c) => !st.hands[seat].includes(c))) bad = bad || 'the shown hand is not the seat\'s own';
        // a replay frame with two humans shows no hand at all, and nothing of anyone's hand travels with it
        const frameVm = makeVm({ ctl, ui: { ...ui, frame: { kind: 'card', board: boardFromState(st, ctl.humanSeats) } }, board: boardFromState(st, ctl.humanSeats), log: [] });
        const frameJson = JSON.stringify({ ...frameVm, log: [], state: { ...frameVm.state, roundLog: [] } });
        if (frameVm.hand !== null || frameJson.includes('"hands":[["') || cardIdsIn(frameJson, secret.concat(st.hands[seat])).length) bad = bad || `a replay frame leaked at seat ${seat}`;
        ctl.play({ type: 'play', card: rngPick(rng, ctl.legalActions()).card });
      }
    }
  }
  check('view-model: no other hand and no stock card is in the serialised view-model or the markup, for the seat shown (pass-and-play)', checks > 100 && !bad, `${checks} decisions: ${bad}`);
  const st = startGame({ seed: 9, players: 4 }).state;
  const pub = publicState(st);
  check('view-model: the public slice of the state has no hands, stock, piles, back room or rng', !('hands' in pub) && !('stock' in pub) && !('piles' in pub) && !('backRoom' in pub) && !('rng' in pub) && !('deals' in pub));
  check('hand: sorted Teapots, Umbrellas, Watches, Pens, then rank', JSON.stringify(displaySort(cards('P3 W9 U10 T7 T2 P1 U2 W1'))) === JSON.stringify(cards('T2 T7 U2 U10 W1 W9 P1 P3')));
}

// ---------- the staged trick: one beat per consequence, in order ----------
{
  const ORDER = ['suit-set', 'kept', 'curio-taken', 'back-room', 'restock', 'no-restock'];
  let deals = 0; let dealTrumps = 0;
  let tricksSeen = 0; let badOrder = 0; let leadBeats = 0; let leads = 0; let pandaAfterLead = 0; let curioSteps = 0; let trumpSteps = 0; let backSteps = 0; let restockSteps = 0; let noRestockSteps = 0; let suitSteps = 0; let keptSteps = 0; let textBad = 0; let pandaBeats = 0;
  for (const rules of [{}, { PANDA_TRUMPS: 'off' }]) {
    for (const players of [2, 3, 4]) {
      const { state } = startGame({ seed: 7 + players, players, rules });
      let board = boardFromState(state, [0]);
      const names = ['Charles', 'Loretta', 'Jean', 'Alan'].slice(0, players);
      const rng = makeRng(`stage${players}`);
      while (state.phase !== 'over') {
        const events = applyAction(state, rngPick(rng, getValidActions(state)));
        const frames = buildFrames(board, events, { names, describe: describeUi, trickText: trickSentence, liveHands: (s) => state.hands[s] });
        if (frames.length) board = frames[frames.length - 1].board;
        for (const f of frames) {
          if (f.kind === 'card' && f.board.trick && f.board.trick.plays.length === 1 && !f.board.trick.panda && !f.board.trick.pandaSatOut) { leads++; if (f.hold > 0) leadBeats++; }
          if (f.kind === 'deal') { deals++; const nx = frames[frames.indexOf(f) + 1]; if (f.board.trump === null && nx && nx.kind === 'trumps-set' && nx.log && nx.hold > 0 && nx.board.trump === state.trump && nx.board.trumpCard === state.trumpCard && nx.board.steps.length === 0) dealTrumps++; }
          if (f.kind === 'panda-plays' || f.kind === 'panda-sits-out') { pandaBeats++; if (f.board.trick && f.board.trick.plays.length === 1) pandaAfterLead++; if (!f.log) textBad++; }
        }
        const won = frames.filter((f) => f.kind === 'resolve');
        for (const f of won) {
          tricksSeen++;
          const idx = frames.indexOf(f);
          const rest = frames.slice(idx + 1);
          const stop = rest.findIndex((g) => ['card', 'round-end', 'deal', 'over'].includes(g.kind));
          const after = (stop < 0 ? rest : rest.slice(0, stop)).filter((g) => ORDER.includes(g.kind));
          const kinds = after.map((g) => g.kind);
          const rank = kinds.map((k) => ORDER.indexOf(k));
          if (rank.some((r, i) => i > 0 && r < rank[i - 1])) badOrder++;
          const last = after[after.length - 1];
          const steps = last ? last.board.steps : [];
          if (steps.length !== kinds.length) badOrder++;
          for (const st of steps) {
            const t = stepText(st, { names, winner: f.board.last.trick.winner, suits: last.board.suits, curioValue: state.params.curioValue });
            if (st.type === 'no-restock' && st.reason === 'sat-out') { if (t !== null) textBad++; } else if (!t || BAD.test(t) || !/\.$/.test(t)) textBad++;
            if (st.type === 'curio-taken') curioSteps++;
            if (st.type === 'back-room') backSteps++;
            if (st.type === 'restock') restockSteps++;
            if (st.type === 'no-restock') noRestockSteps++;
            if (st.type === 'suit-set') suitSteps++;
            if (st.type === 'kept') keptSteps++;
          }
        }
      }
    }
  }
  check('staged trick: the lead is a beat of its own, then the panda answers (his card or his sit-out), then the consequences in the engine\'s order', leads > 30 && leadBeats === leads && pandaBeats > 30 && pandaAfterLead === pandaBeats && badOrder === 0, `${leads} leads, ${leadBeats} with a beat, ${pandaBeats} panda beats, ${pandaAfterLead} straight after the lead, ${badOrder} out of order of ${tricksSeen} tricks`);
  check('staged deal: every new deal is followed at once by the frame that names trumps, and trumps are never a step after a trick', deals > 10 && dealTrumps === deals && trumpSteps === 0, `${dealTrumps} of ${deals}`);
  check('staged trick: a first win, what is kept, the curio, the back room and the restock (or why not) all appear as steps, in readable sentences', suitSteps > 10 && keptSteps > 20 && curioSteps > 3 && backSteps > 20 && restockSteps > 20 && noRestockSteps > 3 && textBad === 0, `${trumpSteps} ${suitSteps} ${keptSteps} ${curioSteps} ${backSteps} ${restockSteps} ${noRestockSteps} bad ${textBad}`);
}
{
  const names = ['Charles', 'Loretta', 'Jean', 'Alan'];
  const g = position({ hands: [cards('P1 W1'), cards('P5 W2'), cards('P8 W3'), cards('P3 W4')], counter: cards('U2 P10 U4 T4'), stock: cards('U7'), trump: 'pen', trumpCard: 'pen-10' });
  const ev = play(g, 'P1', 'P5', 'P8', 'P3');
  const steps = ev.filter((e) => ['trumps-set', 'suit-set', 'kept', 'curio-taken', 'back-room', 'restock', 'no-restock'].includes(e.type));
  const ctx = { names, winner: -1, suits: g.suits, curioValue: 2 };
  const lines = steps.map((s) => stepText(s, ctx));
  check('step text: the panda\'s first win sets nothing: his own card goes to the back room with the rest, and nobody keeps cards when he wins', !lines.some((l) => /Trump card|are trumps/.test(l)) && /Pen 10/.test(lines[0]) && lines.some((l) => /go to the back room: nobody keeps cards when the panda wins/.test(l)), lines.join(' | '));
  check('step text: the restock says which card comes off the stock', lines.some((l) => /Umbrella 7 comes off the stock/.test(l)), lines.join(' | '));
  const h = position({ hands: [cards('U10 P2 W1'), cards('U8 U5 W2'), cards('U9 U3 W3'), cards('W6 W4 W7')], counter: cards('U7'), trump: 'pen', leader: 1 });
  const ev2 = play(h, 'U8', 'U9', 'W6', 'U10');
  const curio = ev2.find((e) => e.type === 'curio-taken');
  const t2 = ev2.filter((e) => ['suit-set', 'kept', 'curio-taken', 'back-room'].includes(e.type)).map((e) => stepText(e, { names, winner: ev2.find((x) => x.type === 'trick-won').winner, suits: h.suits, curioValue: 3 }));
  check('step text: a curio names its value (3 under the switch), a first win names the suit, a rival\'s card goes to the back room as "not their suit"', !!curio && t2.some((l) => /takes the panda's .* as a curio: 3 points, whatever its suit/.test(l)) && t2.some((l) => /not .*'s suit/.test(l)) , t2.join(' | '));
  check('why text: the highest card of the led suit, or the highest trump, and the panda\'s card counts like any other', whyText('pen-10', 'pen', false, true) === 'Pen 10 is the highest Pen in the trick, and the panda\'s card counts like any other.' && whyText('pen-2', 'umbrella', true, false) === 'Pen 2 is the highest trump in the trick.' && /highest Watch /.test(whyText('watch-9', 'watch', false, false)));
  check('log lines: a first win names the suit as the player\'s own, the back room names its cards', /Pens are Charles's suit\./.test(describeUi({ type: 'suit-set', seat: 0, suit: 'pen', card: 'pen-2' }, names)) && /Pens are your suit: what you came in for\./.test(describeUi({ type: 'suit-set', seat: 0, suit: 'pen', card: 'pen-2' }, ['You', 'B'])) && /^Teapot 2 and Watch 5 go to the back room\.$/.test(describeUi({ type: 'back-room', cards: ['teapot-2', 'watch-5'], count: 2 }, names)));
  check('playtest note: words for each switch, nothing when standard', variantNote({ PANDA_ROW: 'on' }) === '' && variantNote({}) === 'the earlier version, with the panda at his counter.' && variantNote({ CURIO: '3', PANDA_TRUMPS: 'off' }) === 'the earlier version, with the panda at his counter; the panda never trumps; curios are worth 3.');
}

// ---------- the landing page's example is a real hand, replayed through the engine ----------
{
  // The rule book's example (tests/fixtures/worked-example-v3.json): four players, 48 cards, ten each. The landing page
  // shows the counter at the deal, tricks 1 and 2, and trick 6 (trick 3 instead when the panda's trump is switched off).
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/worked-example-v3.json', import.meta.url), 'utf8'));
  const { state, events } = startGame({ seed: 7, players: 4, firstDealer: fx.firstDealer, deals: [fx.deal], manualSeats: [0, 1, 2, 3] });
  const html = howToPlayHtml();
  const off = howToPlayHtml({ PANDA_TRUMPS: 'off' });
  const ts = events.find((e) => e.type === 'trumps-set');
  check('example deal: the counter comes up Teapot 2, Watch 12, Umbrella 10, Teapot 9; the Watch 12 is highest, so Watches are trumps',
    JSON.stringify(state.counter) === JSON.stringify(['teapot-2', 'watch-12', 'umbrella-10', 'teapot-9']) && ts.suit === 'watch' && ts.card === 'watch-12' && ts.tied.length === 0);
  const trick = (i) => play(state, ...fx.tricks[i].plays);
  const ev1 = trick(0);
  check('example trick 1: the panda answers the Watch 4 with the Watch 12 and wins, all five cards go to the back room, Loretta (seat 1) leads next, the Watch 1 is turned up',
    ev1.find((e) => e.type === 'panda-plays').card === 'watch-12' && ev1.find((e) => e.type === 'trick-won').winner === -1 && ev1.find((e) => e.type === 'back-room').cards.length === 5
    && ev1.find((e) => e.type === 'trick-won').nextLeader === 1 && ev1.some((e) => e.type === 'restock' && e.card === 'watch-1') && !ev1.some((e) => e.type === 'trumps-set') && state.trump === 'watch');
  const ev2 = trick(1);
  check('example trick 2: the panda answers the Umbrella 11 with the Umbrella 10, Loretta wins her first trick, keeps the four Umbrellas and takes the Umbrella 10 as a curio, the Pen 7 is turned up',
    ev2.find((e) => e.type === 'panda-plays').card === 'umbrella-10' && ev2.find((e) => e.type === 'trick-won').winner === 1 && ev2.some((e) => e.type === 'suit-set' && e.seat === 1 && e.suit === 'umbrella' && e.card === 'umbrella-11')
    && JSON.stringify(ev2.find((e) => e.type === 'kept').cards.sort()) === JSON.stringify(['umbrella-11', 'umbrella-3', 'umbrella-4', 'umbrella-7']) && ev2.some((e) => e.type === 'curio-taken' && e.seat === 1 && e.card === 'umbrella-10')
    && ev2.some((e) => e.type === 'restock' && e.card === 'pen-7'));
  const ev3 = trick(2);
  check('example trick 3: the panda answers the Watch 5 with the Watch 1, Alan (seat 3) wins his first trick with the Watch 8, keeps two Watches, takes the Watch 1 as a curio, and the two Pens go to the back room',
    ev3.find((e) => e.type === 'panda-plays').card === 'watch-1' && ev3.find((e) => e.type === 'trick-won').winner === 3 && ev3.some((e) => e.type === 'suit-set' && e.seat === 3 && e.suit === 'watch' && e.card === 'watch-8')
    && JSON.stringify(ev3.find((e) => e.type === 'kept').cards.sort()) === JSON.stringify(['watch-5', 'watch-8']) && ev3.some((e) => e.type === 'curio-taken' && e.seat === 3 && e.card === 'watch-1')
    && JSON.stringify(ev3.find((e) => e.type === 'back-room').cards.sort()) === JSON.stringify(['pen-10', 'pen-6']));
  trick(3); trick(4);
  const ev6 = trick(5);
  check('example trick 6: the counter holds no Pen, so the panda trumps the Pen 4 with the Watch 10 and wins, all five cards go to the back room, Charles (seat 0) leads next, the stock is empty',
    ev6.find((e) => e.type === 'panda-plays').card === 'watch-10' && ev6.find((e) => e.type === 'panda-plays').byTrump && ev6.find((e) => e.type === 'trick-won').winner === -1 && ev6.find((e) => e.type === 'back-room').cards.length === 5
    && ev6.find((e) => e.type === 'trick-won').nextLeader === 0 && ev6.some((e) => e.type === 'no-restock' && e.reason === 'stock-empty'));
  const faces = (h) => [...h.matchAll(/card-([a-z]+-\d+)\.webp/g)].map((m) => m[1]);
  const t = (i) => { const x = fx.tricks[i]; return [x.plays[0], x.panda, ...x.plays.slice(1)]; };
  const shown = [...fx.deal.counter, ...t(0), ...t(1), ...t(5)];
  const shownOff = [...fx.deal.counter, ...t(0), ...t(1), ...t(2)];
  check('example: the cards on the landing page are exactly the counter at the deal and tricks 1, 2 and 6, in play order, with the Watches Trump card',
    JSON.stringify(faces(html.slice(html.indexOf('how__example'), html.indexOf('Good to know')))) === JSON.stringify(shown) && /card-trump-watch\.webp/.test(html) && /tplays--counter/.test(html));
  check('example: with the panda\'s trump switched off the third trick shown is trick 3, which goes the same way under that switch',
    JSON.stringify(faces(off.slice(off.indexOf('how__example'), off.indexOf('Good to know')))) === JSON.stringify(shownOff) && !/plays his highest trump/.test(off) && /<b>Trick 3\.<\/b>/.test(off) && /<b>Trick 6\.<\/b>/.test(html));
}

// ---------- the table, markup checks ----------
{
  const ui = { selected: null, note: '', panels: {}, frame: null, modal: null };
  const ctl = createController({ seats: [{ type: 'human', name: 'Charles' }, { type: 'easy', name: 'Loretta' }, { type: 'easy', name: 'Jean' }, { type: 'easy', name: 'Alan' }], seed: 21 });
  const vm = makeVm({ ctl, ui, board: boardFromState(ctl.state, ctl.humanSeats), log: [] });
  const html = tableHtml(vm);
  const tr = ctl.state.trump;
  check('table: the panda\'s side has the counter (four slots), the stock, the round\'s Trump card with its suit and the card that decided it, and the back room with their counts',
    /class="shop area-shop"/.test(html) && (html.match(/class="counter__card"|class="counter__slot"|class="counter__ghost"/g) || []).length === 4 && /data-stock="\d+"/.test(html) && html.includes(`data-trump="${tr}"`)
    && html.includes(`card-trump-${tr}.webp`) && /data-backroom="0"/.test(html) && new RegExp(`Trumps: .*${SUIT_NAMES[tr]}`).test(html) && html.includes(`data-trump-from="${ctl.state.trumpCard}"`) && html.includes(`from ${cardName(ctl.state.trumpCard)}`)
    && ctl.state.counter.includes(ctl.state.trumpCard) && !/no trumps yet/i.test(html));
  check('table: the status line names trumps from the first lead', new RegExp(`id="trumpline">Trumps: .*${SUIT_NAMES[tr]}`).test(statusHtml(vm)) && !/No trumps/.test(statusHtml(vm)));
  check('table: the log of a new game says which card decided trumps', ctl.log.some((l) => l.event.type === 'trumps-set' && /are trumps for this round\.$/.test(l.text)), ctl.log.map((l) => l.text).join(' | '));
  check('table: every seat shows cards in hand, "No suit yet", kept and the total; the dealer and the leader are marked', (html.match(/class="seat area-/g) || []).length === 4 && (html.match(/No suit yet/g) || []).length === 4 && (html.match(/data-kept=/g) || []).length === 4 && (html.match(/tag--dealer/g) || []).length === 1 && /tag--(lead|turn)/.test(html));
  check('table: the panda has his own place in the trick (after the leader)', /tplay--panda/.test(trickHtml(vm)) || ctl.state.trick === null);
  // the deal: one frame with the cards dealt and no Trump card yet, then the frame that names trumps and puts the Trump card down
  const names = ['A', 'B', 'C', 'D'];
  const started = startGame({ seed: 5, players: 4 });
  const dealFrames = buildFrames(boardFromState(started.state, [0]), started.events, { names, describe: describeUi, trickText: trickSentence, liveHands: (s) => started.state.hands[s] });
  const ctl2 = createController({ seats: [{ type: 'human', name: 'A' }, { type: 'easy' }, { type: 'easy' }, { type: 'easy' }], seed: 5 });
  const df = dealFrames.find((f) => f.kind === 'deal');
  const tf = dealFrames.find((f) => f.kind === 'trumps-set');
  check('deal frames: the deal, then trumps, in that order, each with a log line and a pause', dealFrames.map((f) => f.kind).join() === 'deal,trumps-set' && df.hold > 0 && tf.hold >= 1000 && /^Round 1 of 4/.test(df.log) && /are trumps for this round\.$/.test(tf.log)
    && sameBoard(tf.board, boardFromState(started.state, [0])));
  const vmDeal = makeVm({ ctl: ctl2, ui: { ...ui, frame: df }, board: df.board, log: [] });
  check('deal frame: the Trump card\'s place is empty for a moment and nothing claims trumps', /data-trump="none"/.test(shopHtml(vmDeal)) && /the highest card decides/.test(shopHtml(vmDeal)) && !/card-trump-/.test(shopHtml(vmDeal)) && /Finding trumps/.test(statusHtml(vmDeal)));
  const vm2 = makeVm({ ctl: ctl2, ui: { ...ui, frame: tf }, board: tf.board, log: [] });
  const html2 = shopHtml(vm2);
  const st = started.state;
  check('trumps frame: the Trump card of the trump suit goes down with a pop, names the suit and the card that decided it', html2.includes(`data-trump="${st.trump}"`) && html2.includes(`card-trump-${st.trump}.webp`) && new RegExp(`Trumps: .*${SUIT_NAMES[st.trump]}`).test(html2)
    && /fx-pop/.test(html2) && html2.includes(`from ${cardName(st.trumpCard)}`));
  check('trumps frame: the line under the trick says why that suit is trumps', trickHtml(vm2).includes(describeEvent(started.events.find((e) => e.type === 'trumps-set'), names)) && /highest card on the counter|tie for the highest card on the counter/.test(trickHtml(vm2)));
  // a trick the panda wins: the cards stay in view with the winner, why, and what happens to them
  const g = position({ hands: [cards('P1 W1'), cards('P5 W2'), cards('P8 W3'), cards('P3 W4')], counter: cards('U2 P10 U4 T4'), stock: cards('U7'), trump: 'pen', trumpCard: 'pen-10' });
  const board0 = boardFromState(g, [0]);
  const events = play(g, 'P1', 'P5', 'P8', 'P3');
  const frames = buildFrames(board0, events, { names, describe: describeUi, trickText: trickSentence, liveHands: (s) => g.hands[s] });
  const bf = frames.find((f) => f.kind === 'back-room');
  const tv = trickHtml(makeVm({ ctl: ctl2, ui: { ...ui, frame: bf }, board: bf.board, log: [] }));
  check('table: after the trick the cards stay in view with the winner, why, and the steps so far', !frames.some((f) => f.kind === 'trumps-set') && /is-winner/.test(tv) && /id="trick-why"/.test(tv) && /id="steps"/.test(tv) && /nobody keeps cards when the panda wins/.test(tv));
  check('table: the Trump card does not move when the card that decided trumps is played and lost to the back room', shopHtml(makeVm({ ctl: ctl2, ui: { ...ui, frame: bf }, board: bf.board, log: [] })).includes('data-trump="pen"') && bf.board.trumpCard === 'pen-10' && !bf.board.counter.includes('pen-10'));
  const cf = frames.find((f) => f.kind === 'panda-plays');
  const ch = shopHtml({ ...vm2, board: cf.board });
  check('table: while the panda plays his card is gone from the counter and a "played" place is left', /counter__ghost/.test(ch) && !ch.includes('data-counter="pen-10"'));
}

done();
