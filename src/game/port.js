// port.js - everything the browser game kit (src/kit/) needs from this game. It is the ONLY game
// file the kit imports (through src/kit/adapter.js), and it holds nine plain objects. Field by
// field contract: tests/kit/port-contract.mjs checks it and says what is wrong in words.
//
// Rules for this file:
//   * It loads with NO DOM: in Node, and in the bot Worker.
//   * Anything taken from a src/ui/ module must be a function or sit inside one (art.builtIn is
//     `() => table`, never the table). The kit imports this file while src/ui/ modules may import
//     the kit, so a value read at module load can hit the temporal dead zone.
//   * Constants may come straight from src/engine/, src/bots/ and src/game-config.js: they never
//     import the kit.

import * as cfg from '../game-config.js';
import * as E from '../engine/index.js';
import { getBot, botLevels } from '../bots/index.js';
import { builtInTable } from '../ui/assets.js';
import { boardFromState, buildFrames } from '../ui/board.js';
import { tableHtml, handBoxHtml, sideHtml, dealEndPanel, rankTotalHtml, scorePadHtml, avatar } from '../ui/components.js';
import { previewCard } from '../ui/preview.js';
import { trickSentence, describeUi, previewText, tiebreakText, roundEndText, variantNote } from '../ui/text.js';
import { vmExtra } from '../ui/vm-extra.js';
import { markReply } from '../ui/reply-marker.js';
import { heroHtml, subLine, strip, howToPlayHtml, galleryHtml } from '../ui/landing.js';
import { pandaChoiceHtml, syncPandaChoice } from '../ui/walk-landing.js';
import { stats } from './stats.js';

export const identity = {
  name: cfg.GAME_NAME,
  slug: cfg.GAME_SLUG,
  tagline: cfg.GAME_TAGLINE,
  publishUrl: cfg.PUBLISH_URL,
  rulebookUrl: cfg.RULEBOOK_URL,
  footer: cfg.FOOTER_VERSION,
  playerCounts: cfg.PLAYER_COUNTS,
  maxSeats: cfg.MAX_SEATS,
  defaultNames: ['Charles', 'Loretta', 'Jean', 'Alan'], // the setup page pre-fills these; a typed name is stored only when it differs
};

// Literal strings, never derived from the slug: a stored key must never move when the slug or the
// display name is edited. They are the keys players' saved results already live under.
export const names = {
  storeKey: 'pandas-parlour-stats-v1',
  archiveKey: 'pandas-parlour-bugreports-v1',
  exportPrefix: 'pandas-parlour',
  reportIdPrefix: 'pandas-parlour',
  analyticsName: 'pandas-parlour',
};

export const engine = {
  startGame: E.startGame,
  applyAction: E.applyAction,
  getValidActions: E.getValidActions,
  getPlayBlockReason: E.getPlayBlockReason,
  getActionBlockReason: E.getActionBlockReason,
  viewFor: E.viewFor,
  legalActionsFromView: E.legalActionsFromView,
  describeEvent: E.describeEvent,
  VARIANTS: E.VARIANTS,
  DEFAULT_RULES: E.DEFAULT_RULES,
  rulesCode: E.rulesCode,
  resolveVariants: E.resolveVariants,
  cloneState: E.cloneState,
};

// The word for a deal is "round". The deal end is a playback modal (the engine goes straight on to the next round).
export const deal = {
  word: 'round',
  counter: 'roundNo',
  log: 'roundLog',
  logKind: 'round',
  events: { start: 'round-start', trick: 'trick-won', end: 'round-end', gameEnd: 'game-end' },
};

export const bots = {
  getBot,
  botLevels,
};

// The built-in art table (id -> file under assets/), used until assets/manifest.json loads. It lives in
// src/ui/assets.js beside the typed image helpers; the port holds a function that returns it.
export const art = {
  builtIn: () => builtInTable(),
};

export { stats };

export const analytics = {
  params: ['curios', 'panda_tricks'],
  /** Extra game_end parameters, from the engine's measures. */
  gameEnd({ state: st }) {
    const m = st && st.measures;
    if (!m) return {};
    return {
      trump_trick_pct: m.tricks ? Math.round((100 * (m.pandaTrumpWins + m.playerTrumpWins)) / m.tricks) : undefined,
      curios: m.curios,
      panda_tricks: m.pandaTricks,
    };
  },
};

export const bugReport = {
  /** One engine event -> one action-log entry, or null. `seatType(seat)` gives 'human' or the bot level. */
  actionEntry(ev, seatType) {
    switch (ev.type) {
      case 'card-played': return { kind: 'play', roundNo: ev.roundNo, trickNo: ev.trickNo, seat: ev.seat, seatType: seatType(ev.seat), card: ev.card, auto: !!ev.auto };
      case 'trick-won': return { kind: 'trick-won', roundNo: ev.roundNo, trickNo: ev.trickNo, seat: ev.winner, seatType: seatType(ev.winner), card: ev.card };
      case 'round-end': return { kind: 'round-end', roundNo: ev.roundNo, scores: ev.scores, totals: ev.totals };
      case 'panda-plays': return { kind: 'panda-plays', roundNo: ev.roundNo, trickNo: ev.trickNo, card: ev.card };
      case 'panda-sits-out': return { kind: 'panda-sits-out', roundNo: ev.roundNo, trickNo: ev.trickNo };
      case 'trumps-set': return { kind: 'trumps-set', roundNo: ev.roundNo, suit: ev.suit, card: ev.card };
      case 'panda-walks': return { kind: 'panda-walks', roundNo: ev.roundNo, trickNo: ev.trickNo, from: ev.from, to: ev.to, bells: ev.bells };
      case 'curio-taken': return { kind: 'curio', roundNo: ev.roundNo, trickNo: ev.trickNo, seat: ev.seat, card: ev.card };
      default: return null;
    }
  },
};

// The page shell's contents (the kit's src/kit/app.js draws the page; every field is a function into src/ui/, never a value
// read at load).
export const ui = {
  boardFromState: (state, humanSeats) => boardFromState(state, humanSeats),
  // The frames of one action's events (board.js); this game's frame context is built from the controller.
  buildFrames: (board, events, ctl) => buildFrames(board, events, {
    names: ctl.names, describe: describeUi, trickText: trickSentence, liveHands: (s) => ctl.state.hands[s],
  }),
  tableHtml: (vm) => tableHtml(vm),
  handBoxHtml: (vm) => handBoxHtml(vm),
  sideHtml: (vm) => sideHtml(vm),
  previewCard: (simState, card) => previewCard(simState, card),
  previewText: (hint, names) => previewText(hint, names),
  dealEndPanel: (vm, modal) => dealEndPanel(vm, modal), // the count at the end of a round
  rankTotalHtml: (vm, entry) => rankTotalHtml(vm, entry),
  tiebreakText: (result, names) => tiebreakText(result, names),
  dealEndLog: (event, names) => roundEndText(event, names),
  scorePadHtml: (vm) => scorePadHtml(vm),
  avatarHtml: (seat, cls) => avatar(seat, cls),
  rulesText: (rules) => variantNote(rules),
  vmExtra: (vm, ctx) => vmExtra(vm, ctx), // the public slice of the state, the sorted hand, the panda's replies
  onPreview: (hint, root, ctx) => markReply(hint, root, ctx), // the panda's-reply marker on the counter
};

// The setup page's slots and How to play (on the page and in the dialog).
export const setup = {
  heroHtml: () => heroHtml(),
  subLine: () => subLine(),
  strip: () => strip(),
  howToPlayHtml: (rules) => howToPlayHtml(rules),
  extraFieldsHtml: (s) => pandaChoiceHtml(s), // which panda: the PANDA_WALKS switch, in plain view
  readExtras: () => ({}), // nothing of its own: the choice is stored as the switch
  syncExtras: (form) => syncPandaChoice(form),
  extraSectionsHtml: () => galleryHtml(), // the gallery of card faces
};
