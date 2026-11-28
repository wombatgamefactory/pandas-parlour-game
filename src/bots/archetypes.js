// archetypes.js - simulator-only reference bots (offered: false, never in the UI menus).
// They give balance runs something to measure the real levels against. Each differs from the
// others in one habit.
//
//   high        always plays the highest legal card.
//   low         always plays the lowest legal card.
//   never-feed  Hard's search with one restriction at the lead: it never leads a card the panda's reply would
//               beat, unless every card is like that (the reference's own "never feed the panda" bot). It is the
//               measuring stick for "does steering the panda pay": Hard less never-feed. Medium already follows
//               this rule by construction (it is the same rule without the search), so only a search bot ever
//               chooses to feed him on purpose.

import { legalActionsFromView } from '../engine/index.js';
import { cardValue } from '../engine/cards.js';
import { searchAction } from './hard.js';

function byValue(id, label, pick) {
  return {
    id,
    label,
    offered: false,
    chooseAction(view) {
      const legal = legalActionsFromView(view);
      return [...legal].sort((a, b) => cardValue(a.card) - cardValue(b.card))[pick === 'high' ? legal.length - 1 : 0];
    },
  };
}

export const highBot = byValue('high', 'Always high', 'high');
export const lowBot = byValue('low', 'Always low', 'low');

export const neverFeedBot = {
  id: 'never-feed',
  label: 'Never feed the panda',
  offered: false,
  chooseAction(view, rng) {
    return searchAction(view, rng, { neverFeed: true }).action;
  },
};
