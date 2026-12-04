import { describe, expect, it } from 'vitest';
import { createGame, createView, legalActions, type Action, type Color, type GameState } from '../engine/index.ts';
import { draw2, num, setup, skip, wild, wild4 } from '../engine/testUtils.ts';
import { playMatch } from '../sim/playMatch.ts';
import { DIFFICULTIES, createAi, type Difficulty } from './index.ts';
import { HardAi } from './hard.ts';
import { createRandom } from '../engine/index.ts';
import { rollout, sampleWorld } from './lookahead.ts';

const decide = (difficulty: Difficulty, state: GameState, seat = state.currentPlayer, seed = 1) =>
  createAi(difficulty, seed).chooseAction(createView(state, seat));

/** Strip the optional UNO flag so actions can be compared with the legal list. */
const core = ({ uno: _, ...rest }: Record<string, unknown>) => rest;

describe('every AI', () => {
  for (const difficulty of DIFFICULTIES) {
    it(`${difficulty}: only ever takes legal actions`, () => {
      for (let seed = 1; seed <= 6; seed++) {
        const ais = [createAi(difficulty, seed), createAi('easy', seed + 100), createAi('hard', seed + 200)];
        playMatch({
          ais,
          seed,
          targetScore: 150,
          onAction: (before, action) => {
            if (action.type === 'nextRound') return;
            expect(legalActions(before, action.player).map(core)).toContainEqual(core(action));
          },
        });
      }
    }, 60_000); // full games with look-ahead Hard players: slow on CI machines

    it(`${difficulty}: only ever takes legal actions with every house rule on`, () => {
      const rules = { stacking: true, drawToMatch: true, sevenO: true, jumpIn: true };
      for (let seed = 1; seed <= 4; seed++) {
        const ais = [createAi(difficulty, seed), createAi('easy', seed + 100), createAi('hard', seed + 200, { samples: 40 }), createAi('medium', seed + 300)];
        playMatch({
          ais,
          seed,
          targetScore: 150,
          rules,
          onAction: (before, action) => {
            if (action.type === 'nextRound') return;
            expect(legalActions(before, action.player).map(core)).toContainEqual(core(action));
          },
        });
      }
    }, 60_000);

    it(`${difficulty}: draws when nothing can be played`, () => {
      const s = setup({ hands: [[num('blue', 1), num('green', 2)], [num('red', 3)]], top: num('red', 5) });
      expect(decide(difficulty, s)).toEqual({ type: 'draw', player: 0 });
    });

    it(`${difficulty}: answers a Wild Draw 4 and picks a color when asked`, () => {
      const s = setup({ hands: [[num('blue', 1)], [num('red', 3), num('red', 4)]], top: wild4(), color: 'green', current: 1 });
      s.phase = { type: 'challenge', wild4Player: 0, previousColor: 'red', wasLegal: true };
      expect(['challenge', 'accept']).toContain(decide(difficulty, s).type);
      s.phase = { type: 'chooseColor' };
      expect(decide(difficulty, s).type).toBe('chooseColor');
    });
  }
});

describe('medium', () => {
  it('saves its wild when a colored card can be played', () => {
    const red = num('red', 2);
    const s = setup({ hands: [[red, wild(), num('blue', 1)], [num('red', 3), num('red', 4), num('red', 5)]], top: num('red', 5) });
    expect(decide('medium', s)).toMatchObject({ type: 'play', cardId: red.id });
  });

  it('names the color it holds most of', () => {
    const w = wild();
    const s = setup({ hands: [[w, num('blue', 1), num('blue', 2), num('green', 3)], [num('red', 3)]], top: num('red', 5) });
    expect(decide('medium', s)).toMatchObject({ type: 'play', cardId: w.id, color: 'blue' });
  });

  it('hits a player about to win', () => {
    const d2 = draw2('red');
    const s = setup({ hands: [[num('red', 9), d2, num('red', 1)], [num('red', 3)], [num('blue', 1), num('blue', 2)]], top: num('red', 5) });
    expect(decide('medium', s)).toMatchObject({ type: 'play', cardId: d2.id });
  });

  it('never bluffs a Wild Draw 4', () => {
    const s = setup({ hands: [[wild4(), num('red', 1)], [num('red', 3)]], top: num('red', 5) });
    expect(decide('medium', s)).toMatchObject({ type: 'play', cardId: s.players[0]!.hand[1]!.id });
  });
});

describe('hard', () => {
  // Rule-based scoring only: look-ahead needs real deck cards, and its margins are too small to assert on.
  const rulesOnly = (seed = 1) => new HardAi(createRandom(seed), { samples: 0 });

  it('stops a player on UNO with Skip', () => {
    const sk = skip('red');
    for (let seed = 1; seed <= 5; seed++) {
      const s = setup({
        hands: [[num('red', 9), sk, num('blue', 1), num('blue', 2)], [num('red', 3)], [num('yellow', 1), num('yellow', 2), num('yellow', 3)]],
        top: num('red', 5),
      });
      expect(rulesOnly(seed).chooseAction(createView(s, 0))).toMatchObject({ type: 'play', cardId: sk.id });
    }
  });

  it('keeps its wild for last', () => {
    const red = num('red', 2);
    const s = setup({ hands: [[wild(), red, num('blue', 3)], [num('blue', 1), num('blue', 2), num('blue', 4), num('blue', 5)]], top: num('red', 5) });
    expect(rulesOnly().chooseAction(createView(s, 0))).toMatchObject({ type: 'play', cardId: red.id });
  });

  it('plays its last card', () => {
    const last = num('red', 2);
    const s = setup({ hands: [[last], [num('red', 3)]], top: num('red', 5) });
    expect(decide('hard', s)).toMatchObject({ type: 'play', cardId: last.id });
  });

  it('always calls UNO', () => {
    const s = setup({ hands: [[num('red', 2), num('red', 7)], [num('red', 3), num('blue', 1)]], top: num('red', 5) });
    expect(decide('hard', s)).toMatchObject({ type: 'play', uno: true });
  });

  it('accepts a Wild Draw 4 from a player known to lack the old color', () => {
    const ai = new HardAi(createRandom(1));
    const s = setup({ hands: Array.from({ length: 3 }, () => [num('blue', 1), num('blue', 2), num('blue', 3), num('blue', 4), num('blue', 5)]), top: num('red', 5) });
    // Player 0 drew on red, so Hard believes they hold no red.
    ai.observe([{ type: 'cardsDrawn', player: 0, count: 1, cards: [], reason: 'draw' }], createView(s, 1));
    s.currentPlayer = 1;
    s.phase = { type: 'challenge', wild4Player: 0, previousColor: 'red', wasLegal: true };
    expect(ai.chooseAction(createView(s, 1))).toEqual<Action>({ type: 'accept', player: 1 });
  });

  it('catches a forgotten UNO most of the time', () => {
    const s = setup({ hands: [[num('red', 2)], [num('red', 3), num('blue', 1)]], top: num('red', 5) });
    s.unoVulnerable = 0;
    s.currentPlayer = 1;
    let caught = 0;
    for (let seed = 0; seed < 100; seed++) if (createAi('hard', seed).react(createView(s, 1))?.type === 'catchUno') caught++;
    expect(caught).toBeGreaterThan(75);
  });
});

describe('look-ahead', () => {
  it('samples a world that matches what the player can see', () => {
    const { state: s } = createGame({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 4 });
    const view = createView(s, 0);
    const lacks = [new Set<Color>(), new Set<Color>(['red']), new Set<Color>()];
    const world = sampleWorld(view, lacks, createRandom(4));
    expect(world.players.map((p) => p.hand.length)).toEqual(s.players.map((p) => p.hand.length));
    expect(world.drawPile).toHaveLength(s.drawPile.length);
    expect(world.players[0]!.hand).toEqual(view.hand);
    expect(world.players[1]!.hand.some((c) => c.color === 'red')).toBe(false);
    const total = world.drawPile.length + world.discardPile.length + world.players.reduce((n, p) => n + p.hand.length, 0);
    expect(total).toBe(108);
    expect(new Set([...world.drawPile, ...world.players.flatMap((p) => p.hand), ...world.discardPile].map((c) => c.id)).size).toBe(108);
  });

  it('rollouts finish the round', () => {
    const { state } = createGame({ players: [{ name: 'A' }, { name: 'B' }], seed: 9 });
    for (let seed = 0; seed < 20; seed++) {
      expect([0, 1]).toContain(rollout(sampleWorld(createView(state, 0), [], createRandom(seed))));
    }
  });
});

// Hard runs rules-only here to keep the suite fast; `npm run simulate` measures the full look-ahead.
describe('strength (seeded, so not flaky)', () => {
  const roundShare = (lineup: Difficulty[], games: number) => {
    const n = lineup.length;
    const won = new Array<number>(n).fill(0);
    let rounds = 0;
    for (let g = 0; g < games; g++) {
      const ais = new Array(n);
      lineup.forEach((d, i) => (ais[(i + g) % n] = createAi(d, g * 10 + i, { samples: 0 })));
      const r = playMatch({ ais, seed: 1000 + g, targetScore: 200 });
      rounds += r.rounds;
      lineup.forEach((_, i) => (won[i]! += r.roundWins[(i + g) % n]!));
    }
    return won.map((w) => w / rounds);
  };

  it('medium beats easy', () => {
    const [easy, medium] = roundShare(['easy', 'medium'], 60);
    expect(medium!).toBeGreaterThan(0.65);
    expect(easy!).toBeLessThan(0.35);
  }, 30_000);

  it('hard beats easy', () => {
    const [, hard] = roundShare(['easy', 'hard'], 40);
    expect(hard!).toBeGreaterThan(0.65);
  }, 30_000);
});
