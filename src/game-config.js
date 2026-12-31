// game-config.js - the one place a game's name, slug and public address live in code.
// Tests read these constants instead of hard-coding the name.

/** Display name. */
export const GAME_NAME = 'Panda\'s Parlour';
/** kebab-case: repo name, storage keys, export file names, the analytics game_name. */
export const GAME_SLUG = 'pandas-parlour';
/** One short strap line for the landing page hero. */
export const GAME_TAGLINE = 'Your first win decides what you score.';
/** Where the finished game is published (trailing slash). */
export const PUBLISH_URL = 'https://www.wombatgamefactory.com/pandas-parlour-game/';
/** The rule book the page links to (a file under rules/). None at present: the printed one describes an earlier version of the game. */
export const RULEBOOK_URL = '';
/** Footer line under the setup form. */
export const FOOTER_VERSION = '© 2026 Dean Morris. All rights reserved. · Prototype';

/** The public contact address for bug reports (never a personal address). */
export const CONTACT_EMAIL = 'info@wombatgamefactory.com';

// The seat counts the game supports (R2.1; the engine's CONSTANTS.MIN_PLAYERS / MAX_PLAYERS agree, tested)
// and the "Players" strip on the landing page.
export const PLAYER_COUNTS = [2, 3, 4];
export const MAX_SEATS = 4;

/** Short blurb of the At-a-glance strip (play time and age are defaults, R1.7). */
export const AT_A_GLANCE = { players: '2-4', minutes: '20', age: '8+' };

/** Prefix for localStorage keys and export file names. */
export const STORE_PREFIX = GAME_SLUG;
