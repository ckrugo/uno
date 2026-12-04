import type { AiPlayer } from '../ai/index.ts';
import {
  applyAction,
  createGame,
  createRandom,
  createView,
  redactEvent,
  type Action,
  type ActionResult,
  type GameEvent,
  type GameState,
  type HouseRules,
} from '../engine/index.ts';

export interface MatchOptions {
  /** One AI per seat. */
  ais: AiPlayer[];
  seed: number;
  targetScore?: number;
  rules?: Partial<HouseRules>;
  maxActions?: number;
  /** Called after every action, e.g. to check invariants. */
  onAction?: (before: GameState, action: Action, result: ActionResult) => void;
}

export interface MatchResult {
  winner: number;
  rounds: number;
  actions: number;
  scores: number[];
  /** Rounds won by each seat. */
  roundWins: number[];
  /** Points scored by each seat across all rounds. */
  points: number[];
}

/**
 * Plays a full game between AIs. Before each turn action, every seat (in random
 * order) gets a chance to react: call or catch a forgotten UNO, or jump in.
 */
export function playMatch(opts: MatchOptions): MatchResult {
  const { ais } = opts;
  const n = ais.length;
  const rand = createRandom(opts.seed ^ 0x51ed2701);
  const maxActions = opts.maxActions ?? 100_000;
  const roundWins = new Array<number>(n).fill(0);
  const points = new Array<number>(n).fill(0);

  const created = createGame({
    players: ais.map((ai, i) => ({ name: `${ai.difficulty} ${i + 1}` })),
    seed: opts.seed,
    targetScore: opts.targetScore,
    rules: opts.rules,
  });
  let state = created.state;
  const broadcast = (events: GameEvent[]) => {
    ais.forEach((ai, seat) => ai.observe(events.map((e) => redactEvent(e, seat)), createView(state, seat)));
  };
  broadcast(created.events);

  let actions = 0;
  while (state.phase.type !== 'gameOver') {
    if (++actions > maxActions) throw new Error(`Match (seed ${opts.seed}) did not finish in ${maxActions} actions`);
    let action: Action | null = null;
    if (state.phase.type === 'roundOver') {
      action = { type: 'nextRound' };
    } else {
      if (state.unoVulnerable !== null || state.settings.rules.jumpIn) {
        for (const seat of shuffledSeats(n, rand)) {
          action = ais[seat]!.react(createView(state, seat));
          if (action) break;
        }
      }
      action ??= ais[state.currentPlayer]!.chooseAction(createView(state, state.currentPlayer));
    }
    const result = applyAction(state, action);
    opts.onAction?.(state, action, result);
    state = result.state;
    for (const e of result.events) {
      if (e.type === 'roundOver') {
        roundWins[e.winner]!++;
        points[e.winner]! += e.points;
      }
    }
    broadcast(result.events);
  }

  return {
    winner: state.phase.winner,
    rounds: state.round,
    actions,
    scores: state.players.map((p) => p.score),
    roundWins,
    points,
  };
}

function shuffledSeats(n: number, rand: () => number): number[] {
  const seats = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [seats[i], seats[j]] = [seats[j]!, seats[i]!];
  }
  return seats;
}
