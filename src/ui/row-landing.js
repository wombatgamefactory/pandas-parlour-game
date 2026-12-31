// row-landing.js - the setup choice and the How to play for the panda's cards in a row (the PANDA_ROW switch).

import { DISPLAY_SUIT_ORDER, SUIT_NAMES, SUIT_ANIMALS, CONSTANTS, cardName } from '../engine/index.js';
import { RULEBOOK_URL } from '../game-config.js';
import { badgeImg, cardImg, esc } from './assets.js';
import { ptsHtml, ptsSr } from './row-view.js';

/** "Which panda?", in plain view on the setup page. It is the same switch as PANDA_ROW in the Playtest panel. */
export function pandaChoiceHtml(setup) {
  const on = setup.rules.PANDA_ROW === 'on';
  const opt = (value, title, text) => `<label class="which__opt"><input type="radio" name="which-panda" value="${value}"${(value === 'on') === on ? ' checked' : ''}><span><b>${title}</b><small>${text}</small></span></label>`;
  return `<fieldset class="which" id="which-panda"><legend>Which panda?</legend>
          ${opt('off', 'At his counter', 'The standard game: four cards face up, and he answers every lead from them.')}
          ${opt('on', 'Cards in a row <i class="which__new">new</i>', 'His whole hand is face up and he plays it left to right. Some cards are worth 5, some cost you 5.')}
        </fieldset>`;
}

/** Keeps the choice and the Playtest switch the same, whichever of the two was changed, and hides the switches it turns off. */
export function syncPandaChoice(form) {
  const select = form.elements['rule-PANDA_ROW'];
  const radios = [...form.querySelectorAll('input[name="which-panda"]')];
  const picked = radios.find((r) => r.checked);
  if (!select || !picked) return;
  const before = form.dataset.panda || 'off';
  if (select.value !== before) radios.forEach((r) => { r.checked = r.value === select.value; });
  else if (picked.value !== before) select.value = picked.value;
  form.dataset.panda = select.value;
  for (const name of ['PANDA_TRUMPS', 'CURIO']) {
    const row = form.querySelector(`.rule[data-rule="${name}"]`);
    if (row) row.hidden = select.value === 'on';
  }
}

/** The example: the first three tricks of a three-player round, and the scores if it stopped there. tests/row.mjs checks it against the engine. */
export const ROW_EXAMPLE = {
  trump: 'teapot',
  tricks: [
    { panda: 'teapot-15', plays: [['Jean', 'teapot-11'], ['Charles', 'teapot-4'], ['Loretta', 'teapot-14']], winner: 'panda',
      text: 'Everyone can see the panda\'s Teapot 15 coming. Loretta has a weak hand and hopes to win no tricks, so she gives him her +5. He wins and keeps all four Teapots: 8 points. Loretta had the best card of the players, so she leads next.' },
    { panda: 'umbrella-2', plays: [['Loretta', 'umbrella-3'], ['Jean', 'umbrella-1'], ['Charles', 'umbrella-6']], winner: 'Charles',
      text: 'The panda\'s next card is worth −5, so Loretta leads low and Jean goes lower. Charles\'s only Umbrella is the 6, and he has to play it. It is his first win, so Umbrellas are his suit. He keeps all four, the panda\'s −5 too: −2 points.' },
    { panda: 'teapot-10', plays: [['Charles', 'teapot-2'], ['Loretta', 'watch-5'], ['Jean', 'pen-5']], winner: 'panda',
      text: 'Now Charles wants the panda\'s score down. He can see the Teapot 10 coming, so he leads the Teapot 2. The panda wins it and keeps both Teapots: −4, which leaves him on 4 points.' },
  ],
  scores: { panda: 4, Charles: -2, Loretta: 4, Jean: 4 },
  end: 'If the round ended here: Charles has −2. Loretta and Jean have won no tricks, so they share double the panda\'s 4: that is 4 points each.',
};

function exampleHtml() {
  const play = (who, card, tag, kind) => `<li class="tplay${kind === 'wins' ? ' is-winner' : ''}"><span class="tplay__card">${cardImg(card, { alt: cardName(card) + ptsSr(card) })}${ptsHtml(card)}</span><span class="tplay__who">${esc(who)}</span><span class="tplay__tags">${tag ? `<i class="mark mark--${kind}">${esc(tag)}</i>` : ''}</span></li>`;
  return `<figure class="how__example" aria-label="Example: the first three tricks of a three-player round">
      <figcaption>Three players. The highest card in the panda's row is the Teapot 15, so ${esc(SUIT_NAMES[ROW_EXAMPLE.trump])} are his suit, and trumps.</figcaption>
      ${ROW_EXAMPLE.tricks.map((t, i) => {
    const cells = t.plays.map(([who, c], k) => play(who, c, t.winner === who ? 'wins' : k === 0 ? 'leads' : '', t.winner === who ? 'wins' : 'led'));
    cells.splice(1, 0, play('The panda', t.panda, t.winner === 'panda' ? 'wins' : '', 'wins'));
    if (t.winner !== 'panda') cells[1] = play('The panda', t.panda, '', 'led');
    return `<ol class="tplays">${cells.join('')}</ol>
      <figcaption><b>Trick ${i + 1}.</b> ${esc(t.text)}</figcaption>`;
  }).join('')}
      <figcaption>${esc(ROW_EXAMPLE.end)}</figcaption>
    </figure>`;
}

export function rowHowToPlayHtml() {
  const { HAND_SIZE: hs, RANKS, PLUS, MINUS, BIG } = CONSTANTS.ROW;
  const suits = DISPLAY_SUIT_ORDER.map((k) => `<li>${badgeImg(k, 'how__badge')}<span>${esc(SUIT_NAMES[k])} <small>the ${esc(SUIT_ANIMALS[k])}</small></span></li>`).join('');
  return `<div class="how">
    <p class="how__lead"><b>The panda's whole hand is face up.</b> He plays it from left to right, one card a trick, so you can see what is coming. Some of it you want. Some of it you want somebody else to have.</p>
    <p class="how__note">This is a new version, still being tested. The rule book describes the standard game.</p>
    <h3 class="how__h">A round, in six steps</h3>
    <ol class="how__steps">
      <li><h3>The cards</h3><p>${RANKS * 4} cards in four suits, numbered 1 to ${RANKS}. Every card has its points on it: each <b>${PLUS} is worth +${BIG}</b>, each <b>${MINUS} is worth −${BIG}</b> and every other card is worth 1.</p>
        <ul class="how__suits" aria-label="The suits">${suits}</ul></li>
      <li><h3>The deal</h3><p>Deal ${hs[3]} cards to each player, and ${hs[3]} face up in a row for the panda. Any left over are set aside, unseen. The highest card in his row names <b>his suit</b> (the one furthest left, if they tie), and his suit is trumps for the round. The player on the dealer's left leads.</p></li>
      <li><h3>A trick</h3><p>The leader plays any card. The panda plays second: always the card at the left end of his row, whatever was led. Everyone else <b>follows the led suit if they can</b>. With none of it you may play anything. The highest trump wins, or with no trumps the highest card of the led suit. The panda's card counts like any other.</p></li>
      <li><h3>Winning a trick</h3><p>The suit of the first card you win with is <b>your suit</b> for the round. From every trick you win, keep the cards of your suit face up in front of you, the panda's card too. The rest go to the back room and score for nobody. You lead next.</p></li>
      <li><h3>If the panda wins</h3><p>He does the same: he keeps the cards of his suit, the trumps, and the rest go to the back room. The player with the best card leads next.</p></li>
      <li><h3>Scoring</h3><p>Add up the points on your cards. <b>If you won no tricks at all, you score double the panda's total.</b> If several players won none, they share it evenly (ignore fractions). His total can be below zero, and so can yours. A game is 4 rounds at 2 players, 3 at 3, 4 at 4. The highest total wins; a tie is a shared win.</p></li>
    </ol>
    ${exampleHtml()}
    <p class="how__link"><a href="${RULEBOOK_URL}" target="_blank" rel="noopener" data-action="rulebook">Read the full rule book (PDF)</a> <small>(standard rules)</small></p>
  </div>`;
}
