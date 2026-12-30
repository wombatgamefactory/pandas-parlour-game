// hard.js - Hard bot: determinised Monte Carlo. Level id 'hard'.
//
// The reference simulator's search bot is the model (one step of policy improvement over the Medium policy),
// written fresh here around the engine. At each real decision:
//   1. Candidates: every legal card, then the equivalent ones dropped (of two cards of one suit with no
//      unseen card, card on the counter or card in the trick between their ranks, only the lower is kept). One candidate left
//      means no search.
//   2. Worlds: HARD_WORLDS (fewer when there are many candidates, see samplesFor) complete games consistent
//      with what this seat can see, from the engine's determinise(): the unseen cards are dealt to the other
//      hands (their current sizes, never a card of a suit a seat has shown it lacks) and the rest become the
//      stock in a random order. The stock's real order and the other hands are never read: the view has neither.
//   3. For EACH candidate in EACH world: play it, then finish the round with Medium for every seat (this one
//      included) through the real engine (applyAction), so every rule and every Playtest switch is honoured.
//      The panda is engine-driven, so his reply, his trumps, the restock and the curios are all played out.
//   4. Value of a rollout = my round score minus the MEAN of the other seats' round scores (the reference's
//      own measure; at two players that is the one rival). An action's value is its mean over the worlds. The
//      same worlds are used for every candidate (common random numbers), so candidates are compared paired.
//      The game total and the curio tiebreak are not looked at (as in the reference).
//   5. A small prior (HARD_MEDIUM_PRIOR margin points) goes to the card Medium would play, so sampling noise
//      does not talk Hard out of a good habit; ties between equal values go to the lower card (no randomness).
//
// It reads only its view. It draws from the rng it is given (so a game is reproducible from a seed) and
// never reads a clock: the cost of a decision is bounded by a fixed budget of rollouts, not by time.

import { applyAction, determinise, legalActionsFromView, cloneState, unknownCards, feedsPanda, bellsOn, cardSuit, cardValue, cardInt, SUITS } from '../engine/index.js';
import { mediumActionFromState, chooseMediumFromView } from './medium.js';

// ---- tuning constants ------------------------------------------------------------------------------------
/** Worlds sampled per decision when there are few candidates (the nominal sample count). */
export const HARD_WORLDS = 48;
/** Fewest worlds per decision, however many candidates there are. */
export const HARD_MIN_WORLDS = 12;
/**
 * Cap on rollouts per decision (worlds x candidates): the decision's cost, in place of a time budget. Each
 * rollout plays the rest of one round. Kept so a decision stays well under a second in Node at the longest
 * table (2 players, 14-card hands: the longest round; 4 players with 10 is the widest); see the timings in the QA report.
 */
export const HARD_MAX_ROLLOUTS = 480;
/** Margin points added to the value of the card Medium would play (a prior that damps sampling noise). */
export const HARD_MEDIUM_PRIOR = 0.15;
/** Kept as the older name some tests and the simulator use for the nominal world count. */
export const HARD_SAMPLES = HARD_WORLDS;
export const HARD_MIN_SAMPLES = HARD_MIN_WORLDS;

/**
 * What a rollout is worth to me: 'mean' = my round score minus the mean of the others' (the reference's own
 * measure); 'best' = minus the best other's round score; 'total' = my game total minus the best other total
 * after the round (earlier rounds count).
 */
export const HARD_OBJECTIVE = 'mean';

/** How many worlds to sample for this many candidate actions. */
export function samplesFor(candidates, worlds = HARD_WORLDS, maxRollouts = HARD_MAX_ROLLOUTS) {
  return Math.max(HARD_MIN_WORLDS, Math.min(worlds, Math.floor(maxRollouts / candidates)));
}

/**
 * A copy of a determinised world that applyAction can mutate without touching the original.
 * The copy's game is cut to end with the current round (params.roundsPerGame = roundNo + 1), so the
 * engine scores the round and stops instead of dealing the next one.
 */
function cloneWorld(s) {
  const c = cloneState(s);
  c.params.roundsPerGame = c.roundNo + 1;
  return c;
}

/** The value of a finished rollout to seat `me`, by objective (HARD_OBJECTIVE). */
function roundMargin(st, me, objective) {
  const scores = objective === 'total' ? st.totals : st.roundLog[st.roundLog.length - 1].scores;
  let sum = 0; let best = -Infinity;
  for (let s = 0; s < st.n; s++) if (s !== me) { sum += scores[s]; if (scores[s] > best) best = scores[s]; }
  return scores[me] - (objective === 'mean' ? sum / (st.n - 1) : best);
}

/** Plays the rest of the round with the rollout policy for every seat; returns the value for seat `me`. */
function rollout(st, me, policy, objective) {
  while (st.toAct !== null) applyAction(st, policy(st), { silent: true });
  return roundMargin(st, me, objective);
}

/** The view without the earlier rounds' trick detail (the sampler copies it every world; a rollout needs only scores). */
function lightView(view) {
  return { ...view, roundLog: view.roundLog.map((h) => ({ ...h, tricks: [] })) };
}

const sameAction = (a, b) => a.type === b.type && a.card === b.card;

/**
 * Drops cards that play identically: of two cards of one suit, the higher is dropped when no unseen card,
 * card on the counter or card in the trick has a rank between them (so no card could ever fall between). Keeps the
 * lowest of each chain. Input and output are lists of actions.
 */
export function pruneEquivalent(view, legal) {
  const block = SUITS.map(() => new Set());
  const add = (c) => block[SUITS.indexOf(cardSuit(c))].add(cardValue(c));
  for (const c of unknownCards(view)) add(c);
  for (const c of view.counter) if (c !== null) add(c);
  if (view.trick) {
    if (view.trick.panda) add(view.trick.panda);
    for (const p of view.trick.plays) add(p.card);
  }
  const out = [];
  let prev = null;
  for (const a of [...legal].sort((x, y) => cardInt(x.card) - cardInt(y.card))) {
    if (prev !== null && cardSuit(prev.card) === cardSuit(a.card)) {
      const lo = cardValue(prev.card); const hi = cardValue(a.card);
      let between = false;
      for (const r of block[SUITS.indexOf(cardSuit(a.card))]) if (r > lo && r < hi) { between = true; break; }
      if (!between && !(view.walk && bellsOn(prev.card) !== bellsOn(a.card))) continue; // a bell moves the walking panda
    }
    out.push(a);
    prev = a;
  }
  return out;
}

/**
 * The best action by mean margin; exposes the scores for tests and tuning.
 * @param {object} view
 * @param {{s:number}} rng
 * @param {{ samples?:number|null, prior?:number, policy?:(state:object)=>object, priorAction?:(view:object)=>object,
 *           neverFeed?:boolean }} [opts]
 *   samples: worlds (null = the budget, samplesFor, from worlds and maxRollouts); objective: see HARD_OBJECTIVE; policy: the rollout policy (state -> action), default Medium;
 *   priorAction: the choice that gets the prior; neverFeed: at a lead, drop every card the panda's reply would
 *   beat, unless every card is like that (the simulator-only never-feed archetype).
 * @returns {{ action:object, scores:number[], candidates:object[] }}  scores[i] belongs to candidates[i]
 */
export function searchAction(view, rng, {
  samples = null, prior = HARD_MEDIUM_PRIOR, policy = mediumActionFromState, priorAction = chooseMediumFromView, neverFeed = false,
  objective = HARD_OBJECTIVE, worlds = HARD_WORLDS, maxRollouts = HARD_MAX_ROLLOUTS,
} = {}) {
  const legal = legalActionsFromView(view);
  if (legal.length === 1) return { action: legal[0], scores: [0], candidates: legal };
  let cands = pruneEquivalent(view, legal);
  if (neverFeed && (!view.trick || view.trick.plays.length === 0)) {
    const safe = cands.filter((a) => !feedsPanda(view, a.card));
    if (safe.length) cands = safe;
  }
  if (cands.length === 1) return { action: cands[0], scores: [0], candidates: cands };
  const me = view.seat;
  const nWorlds = samples === null ? samplesFor(cands.length, worlds, maxRollouts) : samples;
  const sums = cands.map(() => 0);
  const light = lightView(view);
  for (let w = 0; w < nWorlds; w++) {
    const world = determinise(light, rng);
    for (let i = 0; i < cands.length; i++) {
      const st = cloneWorld(world);
      applyAction(st, cands[i], { silent: true });
      sums[i] += rollout(st, me, policy, objective);
    }
  }
  const priorChoice = prior ? priorAction(view) : null;
  let bestIndex = 0;
  let bestScore = -Infinity;
  const scores = sums.map((sum, i) => sum / nWorlds + (priorChoice && sameAction(cands[i], priorChoice) ? prior : 0));
  for (let i = 0; i < cands.length; i++) {
    if (scores[i] > bestScore) { bestScore = scores[i]; bestIndex = i; }
  }
  return { action: cands[bestIndex], scores, candidates: cands };
}

export const hardBot = {
  id: 'hard',
  label: 'Hard',
  fallback: 'medium',
  chooseAction(view, rng) {
    return searchAction(view, rng).action;
  },
};
