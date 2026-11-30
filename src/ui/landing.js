// landing.js - this game's contents for the kit's landing / setup page: the hero art, the sub-line, the at-a-glance strip,
// How to play (on the page and in the dialog) and the gallery. The setup form, the seat forms, the Playtest panel, the
// top nav and the footer are the kit's (src/kit/landing.js); the port's `setup` group points here.
// The How to play is generated from the Playtest switches (spec Q6): it says "3 points" with CURIO 3, leaves out
// the panda's trump when PANDA_TRUMPS is off and gives the hand sizes of the deck (1 to 12). Words are the rule
// book's (rule book v5): round, the counter, the stock, the back room, curio, your suit, the Trump card.

import { DEFAULT_RULES, DISPLAY_SUIT_ORDER, SUIT_NAMES, SUIT_ANIMALS, CONSTANTS, cardName, rulesCode } from '../engine/index.js';
import { GAME_NAME, RULEBOOK_URL, AT_A_GLANCE } from '../game-config.js';
import { assetUrl, img, badgeImg, cardImg, cardBackImg, trumpCardImg, esc } from './assets.js';
import { variantNote } from './text.js';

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

/**
 * A real four-player round (the first three tricks of a round dealt with seed 7; ten cards each, as the deck is 1 to 12),
 * with the curio's value from the switches. tests/ui-node.mjs replays these tricks through the engine.
 */
function exampleHtml(cv) {
  return `<figure class="how__example" aria-label="Example: the first three tricks of a round">
      <ol class="tplays">
        ${playHtml('Charles', 'umbrella-7', 'leads', 'led')}
        ${sitOutHtml()}
        ${playHtml('Loretta', 'umbrella-8', 'wins', 'wins')}
        ${playHtml('Jean', 'umbrella-4', '', 'lost')}
        ${playHtml('Alan', 'watch-6', 'no Umbrella', 'lost')}
      </ol>
      <figcaption><b>Trick 1.</b> Charles leads the Umbrella 7. The counter holds no Umbrella and there are no trumps yet, so the panda sits out. Alan has no Umbrellas and plays a Watch. Loretta's Umbrella 8 is the highest, and it is her first win: it stays face up and Umbrellas are her suit. She keeps the three Umbrellas; the Watch 6 goes to the back room. The panda played nothing, so nothing is restocked. Loretta leads next.</figcaption>
      <ol class="tplays">
        ${playHtml('Loretta', 'pen-6', 'leads', 'led')}
        ${playHtml('The panda', 'pen-11', 'wins', 'wins')}
        ${playHtml('Jean', 'pen-1', '', 'lost')}
        ${playHtml('Alan', 'pen-3', '', 'lost')}
        ${playHtml('Charles', 'pen-4', '', 'lost')}
      </ol>
      <figcaption><b>Trick 2.</b> Loretta leads the Pen 6. The panda answers with his highest Pen, the Pen 11, and it beats everything, so he wins. It is his first win: the Pen 11 goes on the Trump card, and Pens are trumps. The other cards go to the back room. Loretta's Pen 6 was the best player card, so she leads next. The Watch 5 is turned up onto the counter.</figcaption>
      <ol class="tplays">
        ${playHtml('Loretta', 'watch-8', 'leads', 'led')}
        ${playHtml('The panda', 'watch-5', 'curio', 'curio')}
        ${playHtml('Jean', 'watch-10', '', 'lost')}
        ${playHtml('Alan', 'watch-1', '', 'lost')}
        ${playHtml('Charles', 'watch-11', 'wins', 'wins')}
      </ol>
      <figcaption><b>Trick 3.</b> Loretta leads the Watch 8 and the panda answers with the Watch 5, his highest Watch. Charles's Watch 11 wins. It is his first win, so it stays face up and Watches are his suit. He keeps the four Watches in the trick and takes the panda's Watch 5 as a curio, worth ${cv} points.</figcaption>
    </figure>`;
}

/** The rules in plain steps, as a new player needs them; generated from the switches (Q6). */
export function howToPlayHtml(rules = DEFAULT_RULES) {
  const r = { ...DEFAULT_RULES, ...rules };
  const top = CONSTANTS.DECK_RANKS;
  const deck = top * DISPLAY_SUIT_ORDER.length;
  const hs = CONSTANTS.HAND_SIZE;
  const cv = Number(r.CURIO);
  const suits = DISPLAY_SUIT_ORDER.map((k) => `<li>${badgeImg(k, 'how__badge')}<span>${esc(SUIT_NAMES[k])} <small>the ${esc(SUIT_ANIMALS[k])}</small></span></li>`).join('');
  const trumpLine = r.PANDA_TRUMPS === 'on'
    ? 'if he has none, and trumps have been set, his highest trump; otherwise nothing: he sits out this trick'
    : 'if he has none, nothing: he sits out this trick, even after trumps are set (he never plays a trump)';
  const nonStd = rulesCode(r) !== 'std' ? `<p class="how__note">Playtest rules are on (${esc(variantNote(r).replace(/\.$/, ''))}): the steps below follow them. The rule book describes the standard game.</p>` : '';
  const caption = rulesCode(r) !== 'std' ? ' <small>(standard rules)</small>' : '';
  return `<div class="how">
    <p class="how__lead">A trick-taking game with one extra player: the panda. He plays into every trick by a fixed rule, from cards that are always face up, so <b>you can see what he will play before you lead</b>. Beat him and you take his card: a curio, worth ${cv} points.</p>
    ${nonStd}
    <h3 class="how__h">A round, in six steps</h3>
    <ol class="how__steps">
      <li><h3>The cards</h3><p>${deck} cards in four suits, numbered 1 to ${top}.</p>
        <ul class="how__suits" aria-label="The suits">${suits}</ul></li>
      <li><h3>The deal</h3><p>Pick a dealer, shuffle the ${deck} cards and deal each player a hand: ${hs[2]} cards at 2 players, ${hs[3]} at 3, ${hs[4]} at 4. Turn the next 4 cards face up in a row: the panda's <b>counter</b>. The rest, face down, is his <b>stock</b>. Put the Trump card beside the counter; it stays empty until the panda wins. The player on the dealer's left leads.</p></li>
      <li><h3>A trick</h3><p>The leader plays any card: its suit is the led suit. Then <b>the panda plays</b>, before anyone follows: his highest card of the led suit; ${trumpLine}. Then everyone else plays one card, <b>following the led suit if they can</b>. With none of it you may play anything, a trump included, though you never have to.</p>
        <p>The highest trump wins; otherwise the highest card of the led suit. There are no trumps until the panda wins a trick. Afterwards the top card of the stock turns face up onto the counter (not if he sat out, not when the stock is empty, not after the last trick).</p></li>
      <li><h3>If the panda wins</h3><p>His first win this round: his winning card goes on the <b>Trump card</b>, and its suit is trumps for the rest of the round. The other cards go to the <b>back room</b>, one shared pile. After that, a trick he wins goes to the back room whole. The player whose card would have won without him leads next.</p></li>
      <li><h3>If you win</h3><p>Your first win this round: the card you won with stays face up in front of you. Its suit is your suit, <b>what you came in for</b>. Keep every card of your suit from the trick, face down in your pile; every other card goes to the back room. If the panda played, take his card as a <b>curio</b>, worth ${cv} points whatever its suit. You lead next.</p></li>
      <li><h3>Scoring</h3><p>After the last trick, each card in your pile (your face-up card too) is 1 point and each curio is ${cv}. Nothing is ever subtracted. No win means no suit, so you score 0. A game is 4 rounds at 2 players, 3 at 3, 4 at 4. The highest total wins; a tie goes to the most curios over the game, then the win is shared.</p></li>
    </ol>
    ${exampleHtml(cv)}
    <h3 class="how__h">Good to know</h3>
    <ul class="how__more">
      <li><b>Trumps are set once,</b> by the panda's first win, and never change. They are always the suit that was led in that trick. If he never wins, there are none.</li>
      <li><b>Your suit never changes</b> in a round, and two players can share one. Beat his trump with a higher trump: you win the trick, and his trump is your curio.</li>
      <li><b>Face up:</b> the counter, the Trump card, first winning cards, curios and how many cards are in the stock. <b>Face down:</b> hands, piles and the back room. Cards left on the counter, in the stock or in the back room score for nobody.</li>
      <li><b>On this screen,</b> before you lead, hover or tap a card in your hand to see which card on the counter the panda will answer it with.</li>
    </ul>
    <p class="how__link"><a href="${RULEBOOK_URL}" target="_blank" rel="noopener" data-action="rulebook">Read the full rule book (PDF)</a>${caption}</p>
  </div>`;
}

/** A small gallery of card faces for the landing page: the four suits with their animals, the Trump card and the back. */
export function galleryHtml() {
  const suitCards = [['teapot-10', 'teapot'], ['umbrella-6', 'umbrella'], ['watch-3', 'watch'], ['pen-7', 'pen']];
  const group = (cards, caption) => `<figure class="gallery__group"><div class="gallery__cards">${cards}</div><figcaption>${caption}</figcaption></figure>`;
  const names = DISPLAY_SUIT_ORDER.map((k) => `${esc(SUIT_NAMES[k])} (the ${esc(SUIT_ANIMALS[k])})`);
  return `<section class="panel gallery" id="gallery" aria-labelledby="gallery-title">
      <h2 id="gallery-title">The cards</h2>
      <div class="gallery__groups">
        ${group(suitCards.map(([c]) => cardImg(c, { cls: 'gallery__img', alt: cardName(c) })).join(''), `<b>Four suits, four animals.</b> ${names.slice(0, 3).join(', ')} and ${names[3]}.`)}
        ${group(`${trumpCardImg(null, 'gallery__img')}${cardBackImg('gallery__img')}`, '<b>The Trump card</b> stays empty until the panda wins his first trick, then holds his winning card.')}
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
