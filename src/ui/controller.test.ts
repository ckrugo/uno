import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameController, type SeatConfig } from './controller.ts';
import { num } from '../engine/testUtils.ts';
import type { GameEvent, HouseRules } from '../engine/index.ts';

const seats = (n = 3): SeatConfig[] => [
  { name: 'You', type: 'human' },
  ...Array.from({ length: n - 1 }, (_, i) => ({ name: `Bot ${i + 1}`, type: 'ai' as const, difficulty: 'medium' as const })),
];

function makeController(opts: { seats?: SeatConfig[]; seed?: number; rules?: Partial<HouseRules>; thinkMs?: number } = {}) {
  const seen: GameEvent[] = [];
  const controller = new GameController(
    { seats: opts.seats ?? seats(), seed: opts.seed ?? 1, thinkMs: opts.thinkMs ?? 100, reactionMs: 500, random: () => 0.5, rules: opts.rules },
    {
      present: async (events) => {
        seen.push(...events);
      },
      update: () => {},
    },
  );
  return { controller, seen };
}

/** Lets the controller's timers and promises run. */
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('GameController', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('needs a human seat', () => {
    expect(() => new GameController({ seats: [{ name: 'A', type: 'ai', difficulty: 'easy' }, { name: 'B', type: 'ai', difficulty: 'easy' }] }, { present: async () => {}, update: () => {} })).toThrow();
  });

  it("plays AI turns until it is the human's turn", async () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { controller } = makeController({ seed });
      void controller.start();
      await advance(10_000);
      const phase = controller.state.phase.type;
      expect(controller.isHumanTurn() || phase === 'roundOver').toBe(true);
      controller.stop();
    }
  });

  it('rejects illegal human actions and accepts legal ones', async () => {
    const { controller } = makeController();
    void controller.start();
    await advance(10_000);
    if (!controller.isHumanTurn()) return;
    const before = controller.state;
    expect(await controller.playCard(99999)).toBe(false);
    expect(controller.state).toBe(before);
    expect(await controller.draw()).toBe(true);
    expect(controller.state).not.toBe(before);
    controller.stop();
  });

  it('plays a whole game when the human always draws/keeps or plays the first legal card', async () => {
    const { controller, seen } = makeController({ seed: 3 });
    void controller.start();
    for (let step = 0; step < 5000 && controller.state.phase.type !== 'gameOver'; step++) {
      await advance(2000);
      const s = controller.state;
      if (s.phase.type === 'roundOver') await controller.nextRound();
      else if (controller.isHumanTurn()) {
        const v = controller.view;
        if (v.phase.type === 'challenge') await controller.respondToWild4(false);
        else if (v.phase.type === 'chooseColor') await controller.chooseColor('red');
        else if (v.phase.type === 'afterDraw') await controller.pass();
        else {
          const card = v.hand.find((c) => c.color === null || c.color === v.currentColor);
          if (card) await controller.playCard(card.id, card.color === null ? 'blue' : undefined);
          else await controller.draw();
        }
      }
    }
    expect(controller.state.phase.type).toBe('gameOver');
    expect(seen.some((e) => e.type === 'roundOver')).toBe(true);
  }, 30_000);

  it('arms UNO for the human and calls it with the play', async () => {
    const { controller, seen } = makeController({ seats: seats(2) });
    const s = controller.state;
    const card = num('red', 2);
    s.players[0]!.hand = [card, num('blue', 1)];
    s.discardPile = [num('red', 5)];
    s.currentColor = 'red';
    s.currentPlayer = 0;
    s.phase = { type: 'play' };
    expect(controller.canArmUno()).toBe(true);
    await controller.pressUno();
    expect(controller.unoArmed).toBe(true);
    await controller.playCard(card.id);
    expect(seen).toContainEqual({ type: 'unoCalled', player: 0 });
    expect(controller.state.unoVulnerable).toBeNull();
    expect(controller.unoArmed).toBe(false);
    controller.stop();
  });

  it('an AI catches a human who forgot UNO', async () => {
    const { controller, seen } = makeController({
      seats: [{ name: 'You', type: 'human' }, { name: 'Bot', type: 'ai', difficulty: 'hard' }],
    });
    const s = controller.state;
    const card = num('red', 2);
    s.players[0]!.hand = [card, num('blue', 1)];
    s.discardPile = [num('red', 5)];
    s.currentColor = 'red';
    s.currentPlayer = 0;
    s.phase = { type: 'play' };
    await controller.playCard(card.id);
    expect(controller.state.unoVulnerable).toBe(0);
    // Hard catches 90% of the time (seeded here), within 1.3 s.
    await advance(1500);
    expect(seen.some((e) => e.type === 'unoCaught')).toBe(true);
    expect(controller.state.players[0]!.hand).toHaveLength(3);
    controller.stop();
  });

  it('the human can call UNO late before being caught', async () => {
    const { controller, seen } = makeController({ seats: seats(2) });
    const s = controller.state;
    const card = num('red', 2);
    s.players[0]!.hand = [card, num('blue', 1)];
    s.discardPile = [num('red', 5)];
    s.currentColor = 'red';
    s.currentPlayer = 0;
    s.phase = { type: 'play' };
    await controller.playCard(card.id);
    expect(await controller.pressUno()).toBe(true);
    expect(seen).toContainEqual({ type: 'unoCalled', player: 0 });
    await advance(3000);
    expect(seen.some((e) => e.type === 'unoCaught')).toBe(false);
    controller.stop();
  });

  it('pass-and-play: covers the screen for each human and only shows their cards on their turn', async () => {
    const { controller } = makeController({
      seed: 5,
      seats: [
        { name: 'Ann', type: 'human' },
        { name: 'Bot', type: 'ai', difficulty: 'easy' },
        { name: 'Ben', type: 'human' },
      ],
    });
    expect(controller.passAndPlay).toBe(true);
    void controller.start();
    const viewers = new Set<number>();
    for (let step = 0; step < 300 && controller.state.round === 1 && controller.state.phase.type !== 'roundOver'; step++) {
      await advance(1000);
      if (!controller.isHumanTurn()) {
        expect(controller.handHidden()).toBe(true);
        continue;
      }
      if (controller.state.currentPlayer !== controller.viewer) {
        expect(controller.handoffTo).toBe(controller.state.currentPlayer);
        expect(controller.isMyTurn()).toBe(false);
        expect(await controller.draw()).toBe(false);
        controller.confirmHandoff();
      }
      expect(controller.isMyTurn()).toBe(true);
      expect(controller.handHidden()).toBe(false);
      viewers.add(controller.viewer);
      const v = controller.view;
      if (v.phase.type === 'challenge') await controller.respondToWild4(false);
      else if (v.phase.type === 'chooseColor') await controller.chooseColor('red');
      else if (v.phase.type === 'afterDraw') await controller.pass();
      else await controller.draw();
    }
    expect([...viewers].sort()).toEqual([0, 2]);
    controller.stop();
  });

  it('an AI jumps in with an identical card', async () => {
    const { controller, seen } = makeController({
      rules: { jumpIn: true },
      thinkMs: 3000,
      seats: [
        { name: 'You', type: 'human' },
        { name: 'Slow', type: 'ai', difficulty: 'easy' },
        { name: 'Quick', type: 'ai', difficulty: 'hard' },
      ],
    });
    const s = controller.state;
    const mine = num('red', 3);
    const twin = num('red', 3);
    s.players[0]!.hand = [mine, num('blue', 1), num('blue', 2)];
    s.players[2]!.hand = [twin, num('green', 1), num('green', 2)];
    s.discardPile = [num('red', 5)];
    s.currentColor = 'red';
    s.currentPlayer = 0;
    s.phase = { type: 'play' };
    void controller.start();
    await advance(2000);
    await controller.playCard(mine.id);
    await advance(1000);
    expect(seen).toContainEqual({ type: 'jumpedIn', player: 2 });
    expect(controller.state.discardPile.at(-1)).toEqual(twin);
    controller.stop();
  });

  it('lets the human jump in out of turn', async () => {
    const { controller, seen } = makeController({ rules: { jumpIn: true }, seats: seats(3) });
    const s = controller.state;
    const twin = num('red', 5);
    s.players[0]!.hand = [twin, num('blue', 1)];
    s.discardPile = [num('red', 5)];
    s.currentColor = 'red';
    s.currentPlayer = 1;
    s.phase = { type: 'play' };
    expect(controller.isMyTurn()).toBe(false);
    expect(controller.canJumpIn(twin.id)).toBe(true);
    expect(controller.canArmUno()).toBe(true);
    await controller.pressUno();
    expect(await controller.playCard(twin.id)).toBe(true);
    expect(seen).toContainEqual({ type: 'jumpedIn', player: 0 });
    expect(seen).toContainEqual({ type: 'unoCalled', player: 0 });
    controller.stop();
  });

  it('records each round in the history', async () => {
    const { controller } = makeController({ seats: seats(2) });
    const s = controller.state;
    const last = num('red', 2);
    s.players[0]!.hand = [last];
    s.players[1]!.hand = [num('blue', 7)];
    s.discardPile = [num('red', 5)];
    s.currentColor = 'red';
    s.currentPlayer = 0;
    s.phase = { type: 'play' };
    await controller.playCard(last.id);
    expect(controller.history).toEqual([{ round: 1, winner: 0, points: 7, scores: [7, 0] }]);
    controller.stop();
  });

  it('plays whole games with every house rule on, jump-ins racing the turn order', async () => {
    for (const seed of [1, 2, 3]) {
      const { controller, seen } = makeController({
        seed,
        // As slow as the AIs' jump-in times, so jump-ins race the next player's move.
        thinkMs: 800,
        rules: { stacking: true, drawToMatch: true, sevenO: true, jumpIn: true },
        seats: [
          { name: 'You', type: 'human' },
          { name: 'A', type: 'ai', difficulty: 'easy' },
          { name: 'B', type: 'ai', difficulty: 'medium' },
          { name: 'C', type: 'ai', difficulty: 'easy' },
        ],
      });
      let failure: unknown = null;
      const run = controller.start().catch((e: unknown) => (failure = e));
      for (let step = 0; step < 5000 && controller.state.phase.type !== 'gameOver' && !failure; step++) {
        await advance(700);
        if (controller.state.phase.type === 'roundOver') await controller.nextRound();
        else if (controller.isMyTurn()) {
          const v = controller.view;
          if (v.phase.type === 'challenge') await controller.respondToWild4(false);
          else if (v.phase.type === 'chooseColor') await controller.chooseColor('red');
          else if (v.phase.type === 'afterDraw') await controller.pass();
          else await controller.draw();
        }
      }
      controller.stop();
      await advance(5000);
      await run;
      expect(failure).toBeNull();
      expect(controller.state.phase.type).toBe('gameOver');
      expect(seen.some((e) => e.type === 'jumpedIn')).toBe(true);
    }
  }, 60_000);
});
