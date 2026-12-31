// landing.js - this game's contents for the kit's landing / setup page: the hero art, the sub-line, the at-a-glance strip,
// How to play (on the page and in the dialog) and the gallery. The setup form, the seat forms, the Playtest panel, the
// top nav and the footer are the kit's (src/kit/landing.js); the port's `setup` group points here.
// The How to play is generated from the Playtest switches (spec Q6): it says "3 points" with CURIO 3, leaves out
// the panda's trump when PANDA_TRUMPS is off and gives the hand sizes of the deck (1 to 12). Words are the rule
// book's (rule book v8): round, the counter, the stock, the back room, curio, your suit, the Trump card.

import { DEFAULT_RULES, settleVersion, DISPLAY_SUIT_ORDER, SUIT_NAMES, SUIT_ANIMALS, CONSTANTS, cardName, rulesCode } from '../engine/index.js';
import { GAME_NAME, RULEBOOK_URL, AT_A_GLANCE } from '../game-config.js';
import { assetUrl, img, badgeImg, cardImg, cardBackImg, trumpCardImg, esc } from './assets.js';
import { variantNote } from './text.js';
import { rowHowToPlayHtml } from './row-landing.js';

const ICON_PLAYERS = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="13" cy="12" r="6" fill="#e3a82b"/><path d="M3 34c0-7 4.5-12 10-12s10 5 10 12z" fill="#e3a82b"/><circle cx="28" cy="12" r="6" fill="#8e2f45"/><path d="M18 34c0-7 4.5-12 10-12s10 5 10 12z" fill="#8e2f45"/></svg>';
const ICON_TIME = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="15" fill="none" stroke="#e3a82b" stroke-width="3"/><path d="M20 10v10l7 4" stroke="#8e2f45" stroke-width="3.2" stroke-linecap="round" fill="none"/></svg>';
const ICON_AGE = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="7" y="5" width="20" height="28" rx="3" fill="#e3a82b" transform="rotate(-10 17 19)"/><rect x="14" y="8" width="20" height="28" rx="3" fill="#8e2f45" stroke="#2a1c22" stroke-width="1.5" transform="rotate(8 24 22)"/></svg>';

/** The sub-line under the hook (setup.subLine). */
export const subLine = () => `A trick-taking card game for ${AT_A_GLANCE.players} players with a house player, the panda, whose card you can read before you lead. Play against bots or friends, right here in your browser.`;

/** The at-a-glance strip (setup.strip). */
export const strip = () => [
  { icon: ICON_PLAYERS, value: AT_A_GLANCE.players, label: 'Players' },
  { icon: ICON_TIME, value: AT_A_GLANCE.minutes, label: 'Minutes' },
  { icon: ICON_AGE, value: AT_A_GLANCE.age, label: 'Ages' },
];

// ---------- How to play ----------

/** One trick of the rule book's example as cards: play(who, card, tag, kind). */
function playHtml(who, card, tag, kind) {
  const cls = kind === 'wins' ? ' is-winner' : kind === 'lost' ? ' is-lost' : '';
  return `<li class="tplay${cls}"><span class="tplay__card">${cardImg(card, { alt: cardName(card) })}</span><span class="tplay__who">${esc(who)}</span><span class="tplay__tags">${tag ? `<i class="mark mark--${kind}">${esc(tag)}</i>` : ''}</span></li>`;
}

/** A sit-out place for the panda in the example. */
const sitOutHtml = () => '<li class="tplay tplay--panda is-out"><span class="tplay__slot tplay__slot--out">sits out</span><span class="tplay__who">The panda</span><span class="tplay__tags"><i class="mark">sits out</i></span></li>';

/** The opening counter of the example, with the Trump card it calls for. */
function exampleCounterHtml() {
  const cards = ['teapot-2', 'watch-12', 'umbrella-10', 'teapot-9'];
  return `<div class="how__counter" aria-label="The counter at the deal, and the Trump card">
        <ol class="tplays tplays--counter">${cards.map((c) => `<li class="tplay${c === 'watch-12' ? ' is-winner' : ''}"><span class="tplay__card">${cardImg(c, { alt: cardName(c) })}</span><span class="tplay__tags">${c === 'watch-12' ? '<i class="mark mark--wins">highest</i>' : ''}</span></li>`).join('')}
          <li class="tplay tplay--trumpcard"><span class="tplay__card">${trumpCardImg('watch')}</span><span class="tplay__tags"><i class="mark mark--trump">trumps</i></span></li></ol>
      </div>`;
}

/**
 * A real four-player round (the rule book's example: ten cards each, as the deck is 1 to 12), with the curio's value
 * from the switches: the counter at the deal, tricks 1 and 2, and then trick 6, where the panda trumps. With the
 * panda's trump switched off, trick 6 would not go that way, so trick 3 is shown in its place.
 * tests/ui-game.mjs replays these tricks through the engine.
 */
function exampleHtml(cv, pandaTrumps = true) {
  const third = pandaTrumps
    ? `<ol class="tplays">
        ${playHtml('Charles', 'pen-4', 'leads', 'led')}
        ${playHtml('The panda', 'watch-10', 'trump, wins', 'wins')}
        ${playHtml('Loretta', 'teapot-10', 'no Pen', 'lost')}
        ${playHtml('Jean', 'pen-3', '', 'lost')}
        ${playHtml('Alan', 'umbrella-5', 'no Pen', 'lost')}
      </ol>
      <figcaption><b>Trick 6.</b> Charles leads the Pen 4. The counter holds no Pen, so the panda plays his highest trump, the Watch 10. Loretta and Alan have no Pens either and play other cards; Jean follows with the Pen 3. The Watch 10 is the only trump, so the panda wins and all five cards go to the back room. Charles's Pen 4 was the best player card, so he leads next. The stock is empty by now, so nothing is turned up.</figcaption>`
    : `<ol class="tplays">
        ${playHtml('Loretta', 'watch-5', 'leads', 'led')}
        ${playHtml('The panda', 'watch-1', 'curio', 'curio')}
        ${playHtml('Jean', 'pen-6', 'no Watch', 'lost')}
        ${playHtml('Alan', 'watch-8', 'wins', 'wins')}
        ${playHtml('Charles', 'pen-10', 'no Watch', 'lost')}
      </ol>
      <figcaption><b>Trick 3.</b> Loretta leads the Watch 5 and the panda answers with the Watch 1, the only Watch on the counter. Jean and Charles have no Watches and play Pens. Alan's Watch 8 wins. It is his first win, so it stays face up and Watches, the trump suit, are his suit. He keeps the Watch 5 and the Watch 8 and takes the panda's Watch 1 as a curio, worth ${cv} points. The two Pens go to the back room.</figcaption>`;
  return `<figure class="how__example" aria-label="Example: the deal and three tricks of a round">
      ${exampleCounterHtml()}
      <figcaption><b>The deal.</b> The counter comes up Teapot 2, Watch 12, Umbrella 10, Teapot 9. The Watch 12 is the highest card, so Watches are trumps for the whole round, and the Watches Trump card goes down beside the counter.</figcaption>
      <ol class="tplays">
        ${playHtml('Charles', 'watch-4', 'leads', 'led')}
        ${playHtml('The panda', 'watch-12', 'wins', 'wins')}
        ${playHtml('Loretta', 'watch-11', '', 'lost')}
        ${playHtml('Jean', 'watch-7', '', 'lost')}
        ${playHtml('Alan', 'watch-6', '', 'lost')}
      </ol>
      <figcaption><b>Trick 1.</b> Charles leads the Watch 4. The panda answers with his highest Watch, the Watch 12, and everyone follows with a Watch. The Watch 12 is the highest, so the panda wins: all five cards go to the back room and nobody scores them. Watches stay trumps. Loretta's Watch 11 was the best player card, so she leads next. The Watch 1 is turned up onto the counter.</figcaption>
      <ol class="tplays">
        ${playHtml('Loretta', 'umbrella-11', 'wins', 'wins')}
        ${playHtml('The panda', 'umbrella-10', 'curio', 'curio')}
        ${playHtml('Jean', 'umbrella-3', '', 'lost')}
        ${playHtml('Alan', 'umbrella-4', '', 'lost')}
        ${playHtml('Charles', 'umbrella-7', '', 'lost')}
      </ol>
      <figcaption><b>Trick 2.</b> Loretta leads the Umbrella 11. The panda answers with his highest Umbrella, the Umbrella 10, and the others follow. Loretta wins. It is her first win: the Umbrella 11 stays face up and Umbrellas are her suit. She keeps the four Umbrellas the players played and takes the panda's Umbrella 10 as a curio, worth ${cv} points. The Pen 7 is turned up onto the counter.</figcaption>
      ${third}
    </figure>`;
}

/** The rules in plain steps, as a new player needs them; generated from the switches (Q6). */
export function howToPlayHtml(rules = DEFAULT_RULES) {
  const r = settleVersion({ ...DEFAULT_RULES, ...rules });
  if (r.PANDA_ROW === 'on') return rowHowToPlayHtml(r);
  const top = CONSTANTS.DECK_RANKS;
  const deck = top * DISPLAY_SUIT_ORDER.length;
  const hs = CONSTANTS.HAND_SIZE;
  const cv = Number(r.CURIO);
  const suits = DISPLAY_SUIT_ORDER.map((k) => `<li>${badgeImg(k, 'how__badge')}<span>${esc(SUIT_NAMES[k])} <small>the ${esc(SUIT_ANIMALS[k])}</small></span></li>`).join('');
  const trumpLine = r.PANDA_TRUMPS === 'on'
    ? 'if he has none, his highest trump; if he has neither, nothing: he sits out this trick'
    : 'if he has none, nothing: he sits out this trick (he never plays a trump)';
  const switched = rulesCode(r) !== 'row-off';
  const nonStd = switched ? `<p class="how__note">Playtest rules are on (${esc(variantNote(r).replace(/\.$/, ''))}): the steps below follow them. The rule book describes the game without them.</p>` : '<p class="how__note">This is the earlier version, the one in the rule book.</p>';
  const caption = switched ? ' <small>(without the Playtest rules)</small>' : '';
  return `<div class="how">
    <p class="how__lead">A trick-taking game with one extra player: the panda. He plays into every trick by a fixed rule, from cards that are always face up, so <b>you can see what he will play before you lead</b>. Beat him and you take his card: a curio, worth ${cv} points. His highest card at the start of a round makes its suit trumps.</p>
    ${nonStd}
    <h3 class="how__h">A round, in six steps</h3>
    <ol class="how__steps">
      <li><h3>The cards</h3><p>${deck} cards in four suits, numbered 1 to ${top}, and four Trump cards, one for each suit.</p>
        <ul class="how__suits" aria-label="The suits">${suits}</ul></li>
      <li><h3>The deal</h3><p>Pick a dealer, shuffle the ${deck} cards and deal each player a hand: ${hs[2]} cards at 2 players, ${hs[3]} at 3, ${hs[4]} at 4. Turn the next 4 cards face up in a row: the panda's <b>counter</b>. The rest, face down, is his <b>stock</b>. <b>Find trumps:</b> the suit of the highest card on the counter is trumps for the whole round, so put that suit's Trump card beside the counter. If cards tie for highest, the one turned first decides (on a table, the one furthest left). The player on the dealer's left leads.</p></li>
      <li><h3>A trick</h3><p>The leader plays any card: its suit is the led suit. Then <b>the panda plays</b>, before anyone follows: his highest card of the led suit; ${trumpLine}. Then everyone else plays one card, <b>following the led suit if they can</b>. With none of it you may play anything, a trump included, though you never have to.</p>
        <p>The highest trump wins; otherwise the highest card of the led suit. The panda's card counts like any other. Afterwards the top card of the stock turns face up onto the counter (not if he sat out, not when the stock is empty, not after the last trick).</p></li>
      <li><h3>If the panda wins</h3><p>All the cards in the trick, his own included, go to the <b>back room</b>, one shared face-down pile. Nobody scores them, and his win changes nothing else. The player whose card would have won without him leads next.</p></li>
      <li><h3>If you win</h3><p>Your first win this round: the card you won with stays face up in front of you. Its suit is your suit, <b>what you came in for</b>. Keep every card of your suit from the trick, face down in your pile; every other card goes to the back room. If the panda played, take his card as a <b>curio</b>, worth ${cv} points whatever its suit. You lead next.</p></li>
      <li><h3>Scoring</h3><p>After the last trick, each card in your pile (your face-up card too) is 1 point and each curio is ${cv}. Nothing is ever subtracted. No win means no suit, so you score 0. A game is 4 rounds at 2 players, 3 at 3, 4 at 4. The highest total wins; a tie goes to the most curios over the game, then the win is shared.</p></li>
    </ol>
    ${exampleHtml(cv, r.PANDA_TRUMPS === 'on')}
    <h3 class="how__h">Good to know</h3>
    <ul class="how__more">
      <li><b>Trumps never change during a round.</b> They stay the same after the card that decided them has been played, and whatever is turned up from the stock. The next round's counter decides the next round's trumps.</li>
      <li><b>Your suit never changes</b> in a round, and two players can share one. If your first win is a trump, trumps are your suit. Beat his trump with a higher trump: you win the trick, and his trump is your curio.</li>
      <li><b>Face up:</b> the counter, the Trump card, first winning cards, curios and how many cards are in the stock. <b>Face down:</b> hands, piles and the back room. Cards left on the counter, in the stock or in the back room score for nobody.</li>
      <li><b>On this screen,</b> before you lead, hover or tap a card in your hand to see which card on the counter the panda will answer it with.</li>
    </ul>
    <p class="how__link"><a href="${RULEBOOK_URL}" target="_blank" rel="noopener" data-action="rulebook">Read the full rule book (PDF)</a>${caption}</p>
  </div>`;
}

/** A small gallery of card faces for the landing page: the four suits with their animals, the four Trump cards and the back. */
export function galleryHtml() {
  const suitCards = [['teapot-10', 'teapot'], ['umbrella-6', 'umbrella'], ['watch-3', 'watch'], ['pen-7', 'pen']];
  const group = (cards, caption) => `<figure class="gallery__group"><div class="gallery__cards">${cards}</div><figcaption>${caption}</figcaption></figure>`;
  const names = DISPLAY_SUIT_ORDER.map((k) => `${esc(SUIT_NAMES[k])} (the ${esc(SUIT_ANIMALS[k])})`);
  return `<section class="panel gallery" id="gallery" aria-labelledby="gallery-title">
      <h2 id="gallery-title">The cards</h2>
      <div class="gallery__groups">
        ${group(suitCards.map(([c]) => cardImg(c, { cls: 'gallery__img', alt: cardName(c) })).join(''), `<b>Four suits, four animals.</b> ${names.slice(0, 3).join(', ')} and ${names[3]}.`)}
        ${group(DISPLAY_SUIT_ORDER.map((k) => trumpCardImg(k, 'gallery__img')).join(''), '<b>Four Trump cards,</b> one for each suit. Each round, one of them shows the trump suit.')}
        ${group(cardBackImg('gallery__img'), '<b>The card back:</b> the panda in his shop.')}
      </div>
    </section>`;
}

// ---------- the hero ----------

/** Hero art: the 4:3 picture on phones, the wide one from 700 px; a text hero if the manifest has neither. */
export function heroHtml() {
  const wide = assetUrl('hero-wide');
  const tall = assetUrl('hero');
  if (!wide && !tall) {
    const glyphs = DISPLAY_SUIT_ORDER.map((s) => badgeImg(s, 'hero__suit')).join('');
    return `<div class="hero__art hero__art--plain"><p class="hero__title">${esc(GAME_NAME)}</p><p class="hero__suits" aria-hidden="true">${glyphs}</p></div>`;
  }
  const source = wide ? `<source media="(min-width: 700px)" srcset="${wide}">` : '';
  const fallback = img(tall ? 'hero' : 'hero-wide', { alt: `${GAME_NAME}: a panda in spectacles behind his counter in his lamplit shop`, cls: 'hero__img', label: GAME_NAME, w: 1600, h: 1195 });
  return `<div class="hero__art"><picture>${source}${fallback}</picture></div>`;
}
