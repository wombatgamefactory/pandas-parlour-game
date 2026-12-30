// reply-marker.js - the panda's-reply marker: this game's own mark on the table while a lead card is previewed.
//
// For a lead card being hovered, focused or tapped, ring the card on the counter the panda will answer it with (or say
// he sits out) and say who would be ahead. The answer is the engine's: previewCard() applied the lead to a copy of the
// game. Nothing is marked for a follow or when nothing is previewed. The kit calls this through ui.onPreview, on every
// refresh of the hint line.

import { cardName } from '../engine/index.js';

/**
 * @param {object|null} hint   the hint of the previewed legal card (previewCard's result), or null
 * @param {Element} root       the page's app element
 * @param {{ names: string[] }} ctx
 */
export function markReply(hint, root, { names }) {
  root.querySelectorAll('.counter__card.is-reply').forEach((el) => el.classList.remove('is-reply'));
  const shop = root.querySelector('.shop');
  const out = root.querySelector('#reply');
  if (shop) shop.classList.remove('is-answering', 'is-sitting-out');
  root.querySelectorAll('.place.is-next').forEach((el) => el.classList.remove('is-next'));
  if (hint && hint.walk && !hint.walk.last) { // the walking panda: where he would go as the trick stands
    const el = root.querySelector(`.place[data-place="${hint.walk.to}"]`);
    if (el) el.classList.add('is-next');
  }
  if (!out) return;
  if (!hint || hint.walk || hint.kind !== 'lead') { out.textContent = ''; return; }
  const who = names[hint.seat];
  const lead = `Lead ${cardName(hint.card)}`;
  if (hint.pandaReply) {
    const el = root.querySelector(`.counter__card[data-counter="${hint.pandaReply}"]`);
    if (el) el.classList.add('is-reply');
    if (shop) shop.classList.add('is-answering');
    const ahead = hint.winnerSeat === -1 ? 'He is ahead.' : `${who === 'You' ? 'You are' : `${who} is`} ahead.`;
    out.textContent = `${lead}: he answers with ${cardName(hint.pandaReply)}, which ${hint.feeds ? 'beats' : 'does not beat'} it. ${ahead}`;
  } else {
    if (shop) shop.classList.add('is-sitting-out');
    out.textContent = `${lead}: nothing on his counter answers it. He sits out.`;
  }
}
