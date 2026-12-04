import { createRandom } from '../engine/index.ts';
import { EasyAi } from './easy.ts';
import { HardAi } from './hard.ts';
import { MediumAi } from './medium.ts';
import type { AiPlayer, Difficulty } from './types.ts';

export type { AiPlayer, Difficulty } from './types.ts';
export { EasyAi, HardAi, MediumAi };

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

export interface AiOptions {
  /** Hard only: look-ahead samples per decision (default 300; 0 = rules only, much faster). */
  samples?: number;
}

/** Creates a computer player. A seed makes its random choices repeatable. */
export function createAi(difficulty: Difficulty, seed = Math.floor(Math.random() * 2 ** 32), options: AiOptions = {}): AiPlayer {
  const rand = createRandom(seed);
  switch (difficulty) {
    case 'easy':
      return new EasyAi(rand);
    case 'medium':
      return new MediumAi(rand);
    case 'hard':
      return new HardAi(rand, options.samples === undefined ? {} : { samples: options.samples });
  }
}
