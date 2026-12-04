import type { Action, PlayerView } from '../engine/index.ts';
import type { AiPlayer } from './types.ts';
import { pick, reaction, turnActions } from './helpers.ts';

/**
 * Easy: plays a random legal card (usually rather than drawing), picks random
 * wild colors, challenges at random, and often forgets to call UNO.
 */
export class EasyAi implements AiPlayer {
  readonly difficulty = 'easy';
  private readonly rand: () => number;

  constructor(rand: () => number) {
    this.rand = rand;
  }

  observe(): void {}

  chooseAction(view: PlayerView): Action {
    const options = turnActions(view);
    const plays = options.filter((a) => a.type === 'play');
    const fallback = options.filter((a) => a.type === 'draw' || a.type === 'pass');
    const pool = plays.length > 0 && (fallback.length === 0 || this.rand() >= 0.1) ? plays : fallback.length > 0 ? fallback : options;
    const action = pick(pool, this.rand);
    if (action.type === 'play' && action.uno && this.rand() < 0.25) return { ...action, uno: false };
    return action;
  }

  react(view: PlayerView): Action | null {
    return reaction(view, this.rand, { lateCall: 0.3, catchChance: 0.25, jumpIn: 0.35, forgetUno: 0.25, smartSwap: false });
  }
}
