import type { Action, GameEvent, PlayerView } from '../engine/index.ts';

export type Difficulty = 'easy' | 'medium' | 'hard';

/** A computer player. It only ever sees its own seat's view and redacted events. */
export interface AiPlayer {
  readonly difficulty: Difficulty;
  /** Receives every event after it happens, redacted for this seat, plus the view afterwards. */
  observe(events: readonly GameEvent[], view: PlayerView): void;
  /** Chooses an action on this seat's turn (play, draw, pass, choose a color, challenge or accept). */
  chooseAction(view: PlayerView): Action;
  /** Out of turn, when someone is open to an UNO catch: call it late, catch them, or do nothing. */
  react(view: PlayerView): Action | null;
}
