import { describe, expect, it } from 'vitest';
import { addToCombination, chopCard, discard, drawCard, placeCombination, recoverJoker, reportFault } from '../core/engine';
import type { GameState } from '../core/types';
import { advanceStep, ME, tutorialScenarios, type TutorialFrame, type TutorialScenario } from '../tutorial/scenarios';

/** One move = new state and/or new locks. */
type Move = (frame: TutorialFrame) => TutorialFrame;
const act = (fn: (s: GameState) => GameState): Move => f => ({ ...f, state: fn(f.state) });
const lock = (...ids: string[]): Move => f => ({ ...f, lockedSets: [...f.lockedSets, ids] });

const SOLUTIONS: Record<string, Move[]> = {
  'premier-tour': [act(drawCard), act(s => discard(s, 't-3s'))],
  'rami-direct': [
    lock('t-10h', 't-Jh', 't-Qh'),
    lock('t-Ks', 't-Kh', 't-Kd'),
    act(s => placeCombination(placeCombination(s, ['t-10h', 't-Jh', 't-Qh'], 'tierce'), ['t-Ks', 't-Kh', 't-Kd'], 'carre')),
    act(s => discard(s, 't-5c')),
  ],
  'combinaison-adversaire': [act(s => addToCombination(s, 't-8c', 'tuto-amine')), act(s => discard(s, 't-2h'))],
  'joker-rj': [act(s => recoverJoker(s, 'tuto-joker', 't-10d')), act(s => discard(s, 't-joker', false))],
  'signaler-faute': [act(s => reportFault(s, ME, 'player-1', 'playable_discard').state)],
  'faute-ouverture': [act(s => reportFault(s, ME, 'player-1', 'below_suite').state)],
};
const openSolution: Move[] = [
  lock('t-10h', 't-Jh', 't-Qh'),
  lock('t-Ks', 't-Kh', 't-Kd'),
  act(s => placeCombination(placeCombination(s, ['t-10h', 't-Jh', 't-Qh'], 'tierce'), ['t-Ks', 't-Kh', 't-Kd'], 'carre')),
  act(s => discard(s, 't-3c')),
];
const chopSolution: Move[] = [
  act(chopCard),
  act(s => placeCombination(placeCombination(s, ['t-10h', 't-Jh', 't-Qh'], 'tierce'), ['t-Ks', 't-Kh', 't-Kdchop'], 'carre')),
  act(s => discard(s, 't-3c')),
];
for (const mode of ['serre', 'serre-chop']) {
  SOLUTIONS[`ouvrir-${mode}`] = openSolution;
  SOLUTIONS[`chop-${mode}`] = chopSolution;
}

function play(scenario: TutorialScenario, moves: Move[]) {
  let frame: TutorialFrame = { state: scenario.state, lockedSets: [] };
  let step = advanceStep(scenario, 0, frame);
  const reached: number[] = [step];
  for (const move of moves) {
    const next = move(frame);
    expect(next.state === frame.state && next.lockedSets === frame.lockedSets, 'every move does something').toBe(false);
    frame = next;
    step = advanceStep(scenario, step, frame);
    reached.push(step);
  }
  return reached;
}

describe('tutorial scenarios (1.7.0)', () => {
  const scenarios = tutorialScenarios();

  it('cover every mode, with the scenes the owner asked for', () => {
    expect(new Set(scenarios.map(s => s.mode))).toEqual(new Set(['blanc', 'serre', 'serre-chop']));
    expect(scenarios.map(s => s.id)).toEqual(expect.arrayContaining(['premier-tour', 'rami-direct', 'combinaison-adversaire', 'joker-rj', 'signaler-faute', 'faute-ouverture', 'chop-serre', 'chop-serre-chop']));
  });

  for (const scenario of tutorialScenarios()) {
    it(`${scenario.id}: solved step by step by the expected actions`, () => {
      const moves = SOLUTIONS[scenario.id];
      expect(moves, 'a solution is written for every scene').toBeDefined();
      expect(moves).toHaveLength(scenario.steps.length);
      // Nothing is done before playing, then each move passes exactly one step.
      expect(play(scenario, moves)).toEqual(scenario.steps.map((_, i) => i).concat(scenario.steps.length));
    });
  }

  it('a wrong action does not advance', () => {
    const open = scenarios.find(s => s.id === 'ouvrir-serre')!;
    // Locking the wrong cards does not pass the first step.
    expect(play(open, [lock('t-3c', 't-7s', 't-2d')])).toEqual([0, 0]);
    const opponent = scenarios.find(s => s.id === 'combinaison-adversaire')!;
    // Discarding first does not count as playing on Amine's combination.
    expect(play(opponent, [act(s => discard(s, 't-2h'))])).toEqual([0, 0]);
    const fault = scenarios.find(s => s.id === 'signaler-faute')!;
    // A wrong report (no such fault) leaves the step where it is.
    expect(play(fault, [act(s => reportFault(s, ME, 'player-1', 'below_suite').state === s ? { ...s } : reportFault(s, ME, 'player-1', 'below_suite').state)])).toEqual([0, 0]);
  });
});
