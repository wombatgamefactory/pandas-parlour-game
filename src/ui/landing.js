// landing.js - this game's contents for the kit's landing / setup page: the hero art, the sub-line, the at-a-glance strip, How to
// play (on the page and in the dialog) and the gallery. The setup form, the seat forms, the top nav and the footer are the kit's
// (src/kit/landing.js); the port's `setup` group points here.

import { DISPLAY_SUIT_ORDER, SUIT_NAMES, SUIT_ANIMALS, CONSTANTS, cardName } from '../engine/index.js';
import { GAME_NAME, AT_A_GLANCE } from '../game-config.js';
import { assetUrl, img, badgeImg, cardImg, cardBackImg, trumpCardImg, esc } from './assets.js';
import { ptsHtml, ptsSr } from './components.js';

const ICON_PLAYERS = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="13" cy="12" r="6" fill="#e3a82b"/><path d="M3 34c0-7 4.5-12 10-12s10 5 10 12z" fill="#e3a82b"/><circle cx="28" cy="12" r="6" fill="#8e2f45"/><path d="M18 34c0-7 4.5-12 10-12s10 5 10 12z" fill="#8e2f45"/></svg>';
const ICON_TIME = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="15" fill="none" stroke="#e3a82b" stroke-width="3"/><path d="M20 10v10l7 4" stroke="#8e2f45" stroke-width="3.2" stroke-linecap="round" fill="none"/></svg>';
const ICON_AGE = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="7" y="5" width="20" height="28" rx="3" fill="#e3a82b" transform="rotate(-10 17 19)"/><rect x="14" y="8" width="20" height="28" rx="3" fill="#8e2f45" stroke="#2a1c22" stroke-width="1.5" transform="rotate(8 24 22)"/></svg>';

/** The sub-line under the hook (setup.subLine). */
export const subLine = () => `A trick-taking card game for ${AT_A_GLANCE.players} players with a house player, the panda, whose whole hand is face up. Play against bots or friends, right here in your browser.`;

/** The at-a-glance strip (setup.strip). */
export const strip = () => [
  { icon: ICON_PLAYERS, value: AT_A_GLANCE.players, label: 'Players' },
  { icon: ICON_TIME, value: AT_A_GLANCE.minutes, label: 'Minutes' },
  { icon: ICON_AGE, value: AT_A_GLANCE.age, label: 'Ages' },
];

// ---------- How to play ----------

/** The example: the first three tricks of a three-player round, and the scores if it stopped there. tests/row.mjs checks it against the engine. */
export const EXAMPLE = {
  trump: 'teapot',
  tricks: [
    { panda: 'teapot-15', plays: [['Jean', 'teapot-11'], ['Charles', 'teapot-4'], ['Loretta', 'teapot-14']], winner: 'panda',
      text: 'Everyone can see the panda\'s Teapot 15 coming. Loretta has a weak hand and hopes to win no tricks, so she gives him her +5. He wins, and all four Teapots are his suit: 8 points. Loretta had the best card of the players, so she leads next.' },
    { panda: 'umbrella-2', plays: [['Loretta', 'watch-3'], ['Jean', 'watch-1'], ['Charles', 'watch-6']], winner: 'Charles',
      text: 'The panda\'s next card is worth −5 to whoever wins it, so Loretta leads low and Jean goes lower. Charles\'s only Watch is the 6, and he has to play it. It is his first win, so Watches are his suit. He keeps three Watches and the −5: −2 points.' },
    { panda: 'teapot-8', plays: [['Charles', 'teapot-2'], ['Loretta', 'watch-5'], ['Jean', 'pen-5']], winner: 'panda',
      text: 'Now Charles wants the panda\'s score down. He can see the Teapot 8 coming, worth +3, so he leads the Teapot 2, worth −5. The panda wins both, which leaves him on 6 points.' },
  ],
  scores: { panda: 6, Charles: -2, Loretta: 6, Jean: 6 },
  end: 'If the round ended here: Charles has −2. Loretta and Jean have won no tricks, so they share double the panda\'s 6: that is 6 points each.',
};

function exampleHtml() {
  const play = (who, card, tag, kind) => `<li class="tplay${kind === 'wins' ? ' is-winner' : ''}"><span class="tplay__card">${cardImg(card, { alt: cardName(card) + ptsSr(card) })}${ptsHtml(card)}</span><span class="tplay__who">${esc(who)}</span><span class="tplay__tags">${tag ? `<i class="mark mark--${kind}">${esc(tag)}</i>` : ''}</span></li>`;
  return `<figure class="how__example" aria-label="Example: the first three tricks of a three-player round">
      <figcaption>Three players. The panda has more ${esc(SUIT_NAMES[EXAMPLE.trump])} in his row than any other suit, so they are his suit, and trumps.</figcaption>
      ${EXAMPLE.tricks.map((t, i) => {
    const cells = t.plays.map(([who, c], k) => (t.winner === who ? play(who, c, 'wins', 'wins') : play(who, c, k === 0 ? 'leads' : '', 'led')));
    cells.splice(1, 0, t.winner === 'panda' ? play('The panda', t.panda, 'wins', 'wins') : play('The panda', t.panda, '', 'led'));
    return `<ol class="tplays">${cells.join('')}</ol>
      <figcaption><b>Trick ${i + 1}.</b> ${esc(t.text)}</figcaption>`;
  }).join('')}
      <figcaption>${esc(EXAMPLE.end)}</figcaption>
    </figure>`;
}

/** The special cards in a row, each with what it is worth and to whom. */
const specialsHtml = () => `<ul class="how__specials" aria-label="The special cards">
          <li>${cardImg('teapot-14', { alt: 'Teapot 14' })}<span><b>The 14: +5</b> in your own suit</span></li>
          <li>${cardImg('umbrella-8', { alt: 'Umbrella 8' })}<span><b>The 8: +3</b> in your own suit</span></li>
          <li>${cardImg('watch-2', { alt: 'Watch 2' })}<span><b>The 2: −5</b> to whoever wins it</span></li>
        </ul>`;

/** The rules in plain steps, as a new player needs them. */
export function howToPlayHtml() {
  const { HAND_SIZE: hs, RANKS } = CONSTANTS;
  const suits = DISPLAY_SUIT_ORDER.map((k) => `<li>${badgeImg(k, 'how__badge')}<span>${esc(SUIT_NAMES[k])} <small>the ${esc(SUIT_ANIMALS[k])}</small></span></li>`).join('');
  return `<div class="how">
    <p class="how__lead"><b>The panda's whole hand is face up.</b> He plays it from left to right, one card a trick, so you can see what is coming. Some of it you want. Some of it you want somebody else to have.</p>
    <h3 class="how__h">A round, in six steps</h3>
    <ol class="how__steps">
      <li><h3>The cards</h3><p>${RANKS * 4} cards in four suits, numbered 1 to ${RANKS}. Every card is worth 1 point, except three in each suit:</p>
        ${specialsHtml()}
        <ul class="how__suits" aria-label="The suits">${suits}</ul></li>
      <li><h3>The deal</h3><p>Deal ${hs[3]} cards to each player, and ${hs[3]} face up in a row for the panda. Any left over are set aside, unseen. The suit he has most of is <b>his suit</b>, and his suit is trumps for the round. If two suits are level, it is the one with the highest card (then the one furthest left). The player on the dealer's left leads.</p></li>
      <li><h3>A trick</h3><p>The leader plays any card. The panda plays second: always the card at the left end of his row, whatever was led. Everyone else <b>follows the led suit if they can</b>. With none of it you may play anything. The highest trump wins, or with no trumps the highest card of the led suit. The panda's card counts like any other.</p></li>
      <li><h3>Winning a trick</h3><p>The suit of the first card you win with is <b>your suit</b> for the round. From every trick you win, keep the cards of your suit face up in front of you, the panda's card too. <b>Keep every −5 as well, whatever its suit.</b> The rest go to the back room and score for nobody. You lead next.</p></li>
      <li><h3>If the panda wins</h3><p>He does the same: he keeps the cards of his suit, the trumps, and every −5. The player with the best card leads next.</p></li>
      <li><h3>Scoring</h3><p>Add up the points on your cards. <b>If you won no tricks at all, you score double the panda's total.</b> If several players won none, they share it evenly (ignore fractions). His total can be below zero, and so can yours. A game is 4 rounds at 2 players, 3 at 3, 4 at 4. The highest total wins; a tie is a shared win.</p></li>
    </ol>
    ${exampleHtml()}
  </div>`;
}

/** A small gallery of card faces for the landing page: the four suits, the special cards, the four Trump cards and the back. */
export function galleryHtml() {
  const group = (cards, caption) => `<figure class="gallery__group"><div class="gallery__cards">${cards}</div><figcaption>${caption}</figcaption></figure>`;
  const face = (c) => cardImg(c, { cls: 'gallery__img', alt: cardName(c) });
  const names = DISPLAY_SUIT_ORDER.map((k) => `${esc(SUIT_NAMES[k])} (the ${esc(SUIT_ANIMALS[k])})`);
  return `<section class="panel gallery" id="gallery" aria-labelledby="gallery-title">
      <h2 id="gallery-title">The cards</h2>
      <div class="gallery__groups">
        ${group(['teapot-10', 'umbrella-6', 'watch-3', 'pen-7'].map(face).join(''), `<b>Four suits, four animals.</b> ${names.slice(0, 3).join(', ')} and ${names[3]}.`)}
        ${group(['teapot-14', 'umbrella-8', 'watch-2', 'pen-2'].map(face).join(''), '<b>Trophies and empty boxes.</b> A gold trophy is worth 5, a silver cup 3, and an empty box costs you 5.')}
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
