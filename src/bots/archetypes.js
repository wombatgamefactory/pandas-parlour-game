// archetypes.js - simulator-only reference bots (offered: false, never in the UI menus).
// They give balance runs something to measure the real levels against. Each differs from the
// others in one habit.
//
//   high        always plays the highest legal card.
//   low         always plays the lowest legal card.

import { legalActionsFromView } from '../engine/index.js';
import { cardValue } from '../engine/cards.js';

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
