// earlier-game.mjs - import this first in a suite about the earlier game (the panda at his counter, 48 cards). The standard rules
// are the panda's cards in a row, so a game made without rules would be that one; this makes the earlier game the default for
// the suite. Its rules code is still 'row-off', with its own switches after it.
import { DEFAULT_RULES } from '../src/engine/index.js';

DEFAULT_RULES.PANDA_ROW = 'off';
