import { chooseRandomAction } from '../ai/random.ts';
import { applyAction, createGame, createRandom, type Action, type ActionResult, type GameState } from '../engine/index.ts';

export interface RandomGameOptions {
  players: number;
  seed: number;
  targetScore?: number;
  maxActions?: number;
  /** Called after every action, e.g. to check invariants. */
  onAction?: (before: GameState, action: Action, result: ActionResult) => void;
}

export interface RandomGameResult {
  winner: number;
  rounds: number;
  actions: number;
  scores: number[];
}

/**
 * Plays a whole game between random-move players. Players forget to call UNO
 * 30% of the time; a forgetful player is then caught or calls it late half the time.
 */
export function playRandomGame(opts: RandomGameOptions): RandomGameResult {
  const rand = createRandom(opts.seed ^ 0x9e3779b9);
  const maxActions = opts.maxActions ?? 100_000;
  let { state } = createGame({
    players: Array.from({ length: opts.players }, (_, i) => ({ name: `Bot ${i + 1}` })),
    seed: opts.seed,
    targetScore: opts.targetScore,
  });
  let actions = 0;

  while (state.phase.type !== 'gameOver') {
    if (++actions > maxActions) throw new Error(`Game (seed ${opts.seed}) did not finish in ${maxActions} actions`);
    let action: Action | null;
    if (state.phase.type === 'roundOver') {
      action = { type: 'nextRound' };
    } else if (state.unoVulnerable !== null && rand() < 0.5) {
      const target = state.unoVulnerable;
      if (rand() < 0.5) {
        action = { type: 'callUno', player: target };
      } else {
        const catcher = (target + 1 + Math.floor(rand() * (opts.players - 1))) % opts.players;
        action = { type: 'catchUno', player: catcher, target };
      }
    } else {
      action = chooseRandomAction(state, state.currentPlayer, rand, { forgetUno: 0.3 });
    }
    if (!action) throw new Error(`No action available in phase ${state.phase.type}`);
    const result = applyAction(state, action);
    opts.onAction?.(state, action, result);
    state = result.state;
  }

  return {
    winner: state.phase.winner,
    rounds: state.round,
    actions,
    scores: state.players.map((p) => p.score),
  };
}
