import { legalActions, type Action, type GameState } from '../engine/index.ts';

export interface RandomOptions {
  /** Chance of drawing (or keeping a drawn card) even when a card could be played. Default 0.1. */
  drawAnyway?: number;
  /** Chance of forgetting to call UNO. Default 0. */
  forgetUno?: number;
}

/**
 * Picks a random legal turn action for `player` (ignores out-of-turn UNO calls/catches).
 * Returns null if the player has nothing to do.
 */
export function chooseRandomAction(
  state: GameState,
  player: number,
  rand: () => number,
  { drawAnyway = 0.1, forgetUno = 0 }: RandomOptions = {},
): Action | null {
  const options = legalActions(state, player).filter((a) => a.type !== 'callUno' && a.type !== 'catchUno');
  if (options.length === 0) return null;
  const plays = options.filter((a) => a.type === 'play');
  const fallback = options.filter((a) => a.type === 'draw' || a.type === 'pass');
  const pool = plays.length > 0 && (fallback.length === 0 || rand() >= drawAnyway) ? plays : fallback.length > 0 ? fallback : options;
  const action = pool[Math.floor(rand() * pool.length)]!;
  if (action.type === 'play' && action.uno && rand() < forgetUno) return { ...action, uno: false };
  return action;
}
