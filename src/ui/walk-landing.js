// walk-landing.js - the setup choice and the How to play for the walking panda (the PANDA_WALKS switch).

import { DISPLAY_SUIT_ORDER, SUIT_NAMES, SUIT_ANIMALS, CONSTANTS, JOB_NAMES, cardName } from '../engine/index.js';
import { RULEBOOK_URL } from '../game-config.js';
import { badgeImg, cardImg, esc } from './assets.js';

/** "Which panda?", in plain view on the setup page. It is the same switch as PANDA_WALKS in the Playtest panel. */
export function pandaChoiceHtml(setup) {
  const on = setup.rules.PANDA_WALKS === 'on';
  const opt = (value, title, text) => `<label class="which__opt"><input type="radio" name="which-panda" value="${value}"${(value === 'on') === on ? ' checked' : ''}><span><b>${title}</b><small>${text}</small></span></label>`;
  return `<fieldset class="which" id="which-panda"><legend>Which panda?</legend>
          ${opt('off', 'At his counter', 'The standard game: four cards face up, and he plays second in every trick.')}
          ${opt('on', 'Walking <i class="which__new">new</i>', 'He walks round six jobs. The job says who gets his card, and your low cards move him.')}
        </fieldset>`;
}

/** Keeps the choice and the Playtest switch the same, whichever of the two was changed, and hides the switches it turns off. */
export function syncPandaChoice(form) {
  const select = form.elements['rule-PANDA_WALKS'];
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

/** The example: four tricks in a row from one three-player round. tests/walk.mjs checks them against the engine. */
export const WALK_EXAMPLE = {
  trump: 'pen',
  tricks: [
    { place: 0, job: 'best', panda: 'pen-9', plays: [['Jean', 'teapot-8'], ['Charles', 'teapot-11'], ['Loretta', 'teapot-1']], taker: 'panda', bells: 1,
      text: 'His Pen 9 is a trump and beats the Teapots, so he keeps it. Charles played the best card of the players and leads next. One bell, on the Teapot 1.' },
    { place: 1, job: 'lowest', panda: 'watch-3', plays: [['Charles', 'pen-1'], ['Loretta', 'pen-10'], ['Jean', 'pen-3']], taker: 'Charles', bells: 3,
      text: 'Charles takes the Watch 3 with his lowest card. It is his first, so he came in for Watches: 3 points. Three bells: the Pen 1, the Pen 3 and the panda\'s own Watch 3.' },
    { place: 4, job: 'best', panda: 'teapot-3', plays: [['Charles', 'teapot-12'], ['Loretta', 'teapot-9'], ['Jean', 'teapot-2']], taker: 'Charles', bells: 2,
      text: 'Charles takes the Teapot 3. It is not a Watch, so it is worth 1 point. Two bells take the panda past the sixth place and back to the first.' },
    { place: 0, job: 'best', panda: 'umbrella-9', plays: [['Charles', 'umbrella-3'], ['Loretta', 'umbrella-11'], ['Jean', 'umbrella-6']], taker: 'Loretta', bells: 1,
      text: 'Loretta takes the Umbrella 9. It is her first, so she came in for Umbrellas: 3 points.' },
  ],
};

function exampleHtml() {
  const play = (who, card, tag, kind) => `<li class="tplay${kind === 'wins' ? ' is-winner' : ''}"><span class="tplay__card">${cardImg(card, { alt: cardName(card) })}</span><span class="tplay__who">${esc(who)}</span><span class="tplay__tags">${tag ? `<i class="mark mark--${kind}">${esc(tag)}</i>` : ''}</span></li>`;
  return `<figure class="how__example" aria-label="Example: four tricks of a three-player round">
      <figcaption>Three players. ${esc(SUIT_NAMES[WALK_EXAMPLE.trump])} are trumps.</figcaption>
      ${WALK_EXAMPLE.tricks.map((t, i) => `<ol class="tplays">
        ${play('The panda', t.panda, t.taker === 'panda' ? 'keeps it' : 'his card', t.taker === 'panda' ? 'wins' : 'curio')}
        ${t.plays.map(([who, c], k) => play(who, c, t.taker === who ? 'takes it' : k === 0 ? 'leads' : '', t.taker === who ? 'wins' : 'led')).join('')}
      </ol>
      <figcaption><b>Trick ${i + 1}. ${esc(JOB_NAMES[t.job])}.</b> ${esc(t.text)}</figcaption>`).join('')}
    </figure>`;
}

export function walkHowToPlayHtml() {
  const { HAND_SIZE: hs, OWN, OTHER, BELL_TOP } = CONSTANTS.WALK;
  const suits = DISPLAY_SUIT_ORDER.map((k) => `<li>${badgeImg(k, 'how__badge')}<span>${esc(SUIT_NAMES[k])} <small>the ${esc(SUIT_ANIMALS[k])}</small></span></li>`).join('');
  return `<div class="how">
    <p class="how__lead"><b>Look where the panda is standing.</b> That is the card he plays, and that is who will get it. The bells you play decide where he goes next.</p>
    <p class="how__note">This is a new version, still being tested. The rule book describes the standard game.</p>
    <h3 class="how__h">A round, in six steps</h3>
    <ol class="how__steps">
      <li><h3>The cards</h3><p>48 cards in four suits, numbered 1 to 12. Every 1, 2 and ${BELL_TOP} has a <b>bell</b>.</p>
        <ul class="how__suits" aria-label="The suits">${suits}</ul></li>
      <li><h3>The deal</h3><p>Deal ${hs[2]} cards each at 2 players, ${hs[3]} at 3, ${hs[4]} at 4. Shuffle the panda's six <b>jobs</b> into a ring and put a card face up at each. The rest is the stock. The suit of the highest of the six cards is trumps for the round (the first turned, if they tie). The panda starts at the first job, and the player on the dealer's left leads.</p></li>
      <li><h3>A trick</h3><p>The panda plays the card where he stands, before anyone leads. The leader then plays any card, and everyone else <b>follows the led suit if they can</b>. With none of it you may play anything.</p></li>
      <li><h3>Who gets his card?</h3><p>His job says. His own card counts too, and if it is the one, he keeps it.</p>
        <ul class="how__more">
          <li><b>Best:</b> the highest trump, or with no trumps the highest card of the led suit.</li>
          <li><b>Lowest:</b> the lowest card of the led suit. Trumps do not matter.</li>
          <li><b>Second best:</b> the card that comes second by the normal rules. If only one card is in the running, that one gets it.</li>
        </ul>
        <p>Whoever gets it leads next. If the panda keeps it, the player with the best card by the normal rules leads. All the cards the players played go to the back room.</p></li>
      <li><h3>The bells</h3><p>A new card fills the empty place. Then the panda walks on one place for each bell in the trick, his own card included. With no bells he stays where he is.</p></li>
      <li><h3>Scoring</h3><p>The panda's cards you take are your <b>curios</b>. The first one is <b>what you came in for</b>. Cards of that suit are ${OWN} points each, that first one included, and any others are ${OTHER}. A game is 4 rounds at 2 players, 3 at 3, 4 at 4. The highest total wins; a tie goes to the most curios over the game, then the win is shared.</p></li>
    </ol>
    ${exampleHtml()}
    <p class="how__link"><a href="${RULEBOOK_URL}" target="_blank" rel="noopener" data-action="rulebook">Read the full rule book (PDF)</a> <small>(standard rules)</small></p>
  </div>`;
}
