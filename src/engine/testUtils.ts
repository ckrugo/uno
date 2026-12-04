import { createGame } from './game.ts';
import type { Card, Color, GameState, HouseRules } from './types.ts';

let nextId = 1000;

export const num = (color: Color, value: number): Card => ({ id: nextId++, kind: 'number', color, value });
export const skip = (color: Color): Card => ({ id: nextId++, kind: 'skip', color });
export const reverse = (color: Color): Card => ({ id: nextId++, kind: 'reverse', color });
export const draw2 = (color: Color): Card => ({ id: nextId++, kind: 'draw2', color });
export const wild = (): Card => ({ id: nextId++, kind: 'wild', color: null });
export const wild4 = (): Card => ({ id: nextId++, kind: 'wild4', color: null });

/** A filler card for draw piles. */
export const filler = (): Card => num('green', 9);

export interface SetupOptions {
  hands: Card[][];
  top: Card;
  color?: Color;
  /** Last element is drawn first. Default: plenty of filler cards. */
  drawPile?: Card[];
  current?: number;
  direction?: 1 | -1;
  targetScore?: number;
  rules?: Partial<HouseRules>;
}

/** Builds a mid-round state with exactly the given hands and piles. */
export function setup(opts: SetupOptions): GameState {
  const { state } = createGame({
    players: opts.hands.map((_, i) => ({ name: `P${i}` })),
    seed: 1,
    targetScore: opts.targetScore,
    rules: opts.rules,
  });
  state.players.forEach((p, i) => (p.hand = opts.hands[i]!));
  state.discardPile = [opts.top];
  state.currentColor = opts.color ?? opts.top.color ?? 'red';
  state.drawPile = opts.drawPile ?? Array.from({ length: 20 }, filler);
  state.currentPlayer = opts.current ?? 0;
  state.direction = opts.direction ?? 1;
  state.phase = { type: 'play' };
  state.unoVulnerable = null;
  return state;
}

export const handSizes = (s: GameState) => s.players.map((p) => p.hand.length);
