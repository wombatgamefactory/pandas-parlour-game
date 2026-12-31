// assets.js - the game's half of the art plumbing: its id table and its typed image helpers.
//
// Every image in the UI is asked for by manifest id (assets/manifest.json): `img('card-back')`,
// `cardImg('pen-7')`. Missing art never leaves a broken image: an unknown id, a failed manifest
// load or a 404 on the file all end in a small text chip carrying the id's label (a card face
// falls back to a plain face with its number and suit shape). The page is built to look finished
// with the chips and to improve by itself when the art is there.
//
// The generic half (esc, loadManifest, useManifest, assetUrl, builtInIds, chip, img,
// installImageFallback) is the kit's, in src/kit/assets.js, and is re-exported here so the rest of
// the UI keeps importing './assets.js'. The kit reads this file's table through the port
// (art.builtIn is `() => builtInTable()`: a function, never the table, because the kit, the port and
// this file import each other and a value read at module load could hit the temporal dead zone).
// The art ids: keep BUILT_IN in step with assets/manifest.json (the kit's ui-node checks it).

import { CONSTANTS, SUITS, SUIT_ICONS, SUIT_NAMES, cardFace, cardSuit, cardValue, cardName, fullDeck } from '../engine/index.js';
import { esc, img } from '../kit/assets.js';

export { esc, loadManifest, useManifest, assetUrl, builtInIds, chip, img, installImageFallback, resetAssets } from '../kit/assets.js';

// Built-in id -> file table, used until (and if) assets/manifest.json loads. It mirrors the
// manifest, so the page works even if the manifest fetch fails (offline, file://, 404).
const BUILT_IN = {
  'card-back': 'cards/card-back.webp',
  hero: 'hero-web.webp', // landing hero, 4:3 (phones)
  'hero-wide': 'hero-wide-web.webp', // landing hero, wide (700 px and up)
  favicon: 'favicon.png',
  'table-texture': 'table-texture.webp',
  'trump-banner': 'trump-banner.webp',
  'curio-marker': 'curio-marker.webp',
  'stock-icon': 'stock-icon.webp',
};
for (const s of SUITS) { BUILT_IN[`badge-${s}`] = `badge-${s}.webp`; BUILT_IN[`icon-${s}`] = `icon-${s}.webp`; BUILT_IN[`card-trump-${s}`] = `cards/card-trump-${s}.webp`; }
for (let s = 1; s <= 5; s++) BUILT_IN[`avatar-${s}`] = `avatar-${s}.webp`;
for (const c of fullDeck(CONSTANTS.ROW.RANKS)) BUILT_IN[cardFace(c)] = `cards/${cardFace(c)}.webp`; // the 48 cards, and the 13s to 15s of the row

/** The id -> file table, as a fresh object. The port's art.builtIn returns it; the kit's assets.js reads it from there. */
export function builtInTable() {
  return { ...BUILT_IN };
}

/** Glyph for each suit icon (a shape, so suits never rely on colour alone). */
const GLYPHS = { circle: '●', triangle: '▲', square: '■', diamond: '◆' };
export const suitGlyph = (suit) => GLYPHS[SUIT_ICONS[suit]] || '?';

/** A card face drawn in HTML: the number and the suit shape, in the suit's colour. */
export function cardChip(card, cls = '') {
  const suit = cardSuit(card);
  return `<span class="asset-chip cardimg cardchip cardchip--${suit} ${esc(cls)}" role="img" aria-label="${esc(cardName(card))}"><b>${cardValue(card)}</b><i aria-hidden="true">${suitGlyph(suit)}</i></span>`;
}

/** A card face as an <img> (the aspect ratio is fixed by CSS), or the drawn face when there is no art. */
export function cardImg(card, { cls = '', alt = '' } = {}) {
  return img(cardFace(card), { cls: `cardimg ${cls}`.trim(), alt, label: cardName(card), w: 300, h: 429, fallback: cardChip(card, cls) });
}

export function cardBackImg(cls = '') {
  return img('card-back', { cls: `cardimg ${cls}`.trim(), alt: '', label: 'Card back', w: 300, h: 429, fallback: `<span class="asset-chip cardimg cardchip cardchip--back ${esc(cls)}" role="img" aria-label="Card back"></span>` });
}

/** The suit icon (a tinted glyph with a light halo: reads on dark and light), with the drawn shape as its fallback. */
export function iconImg(kind, cls = '') {
  return img(`icon-${kind}`, { cls: `suit-icon ${cls}`.trim(), alt: '', label: kind, w: 64, h: 64, fallback: `<span class="suit-icon suit-icon--${esc(kind)} ${esc(cls)}" aria-hidden="true">${suitGlyph(kind)}</span>` });
}

/** A face-down pile of `layers` card backs (the stock, the back room); each layer is offset by CSS (--i). */
export function pileImg(layers, cls = '') {
  return Array.from({ length: layers }, (_, i) => `<span class="pilelayer" style="--i:${layers - 1 - i}">${cardBackImg(cls)}</span>`).join('');
}

/** One of the four Trump cards: the card of `suit`, which lies beside the counter while that suit is trumps. */
export function trumpCardImg(suit, cls = '') {
  const label = `Trump card: ${SUIT_NAMES[suit]}`;
  return img(`card-trump-${suit}`, {
    cls: `cardimg trumpcard ${cls}`.trim(), alt: label, label, w: 300, h: 429,
    fallback: `<span class="asset-chip cardimg cardchip cardchip--${esc(suit)} trumpcard ${esc(cls)}" role="img" aria-label="${esc(label)}"><b>TRUMP</b><i aria-hidden="true">${suitGlyph(suit)}</i></span>`,
  });
}

/** The suit badge (a coloured disc, the colour-blind cue). */
export function badgeImg(kind, cls = '') {
  return img(`badge-${kind}`, { cls: `badge-suit ${cls}`.trim(), alt: '', label: kind, w: 64, h: 64, fallback: `<span class="badge-suit badge-suit--${esc(kind)} ${esc(cls)}" aria-hidden="true">${suitGlyph(kind)}</span>` });
}

/** Seat avatar: seat k uses avatar-(k+1) (fox, tabby, poodle, rabbit). The panda is avatar-5 and is never a seat. */
export function avatarId(seat) {
  return `avatar-${(seat % 4) + 1}`;
}

export const PANDA_AVATAR = 'avatar-5';
