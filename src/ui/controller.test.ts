import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameController, type SeatConfig } from './controller.ts';
import { num } from '../engine/testUtils.ts';
import type { GameEvent } from '../engine/index.ts';

const seats = (n = 3): SeatConfig[] => [
  { name: 'You', type: 'human' },
  ...Array.from({ length: n - 1 }, (_, i) => ({ name: `Bot ${i + 1}`, type: 'ai' as const, difficulty: 'medium' as const })),
];

function makeController(opts: { seats?: SeatConfig[]; seed?: number } = {}) {
  const seen: GameEvent[] = [];
  const controller = new GameController(
    { seats: opts.seats ?? seats(), seed: opts.seed ?? 1, thinkMs: 100, reactionMs: 500, random: () => 0.5 },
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
});
