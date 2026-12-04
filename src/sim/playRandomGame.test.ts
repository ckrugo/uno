import { describe, expect, it } from 'vitest';
import { DECK_SIZE, IllegalActionError, applyAction, legalActions, type GameState } from '../engine/index.ts';
import { playRandomGame } from './playRandomGame.ts';

const totalCards = (s: GameState) =>
  s.drawPile.length + s.discardPile.length + s.players.reduce((sum, p) => sum + p.hand.length, 0);

const allIds = (s: GameState) => [...s.drawPile, ...s.discardPile, ...s.players.flatMap((p) => p.hand)].map((c) => c.id);

describe('random games', () => {
  it('always finish, and every card stays accounted for', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const players = 2 + (seed % 9); // 2–10 players
      playRandomGame({
        players,
        seed,
        targetScore: 200,
        onAction: (before, action, { state }) => {
          // The input state is never mutated.
          expect(totalCards(before)).toBe(DECK_SIZE);
          expect(totalCards(state)).toBe(DECK_SIZE);
          expect(new Set(allIds(state)).size).toBe(DECK_SIZE);
          expect(state.currentPlayer).toBeGreaterThanOrEqual(0);
          expect(state.currentPlayer).toBeLessThan(players);
          // The action we took was one the engine listed as legal (the bot may drop the UNO call).
          if (action.type !== 'nextRound') {
            const withoutUno = ({ uno: _, ...rest }: Record<string, unknown>) => rest;
            expect(legalActions(before, action.player).map(withoutUno)).toContainEqual(withoutUno(action));
          }
        },
      });
    }
  });

  it('every listed legal action can be applied', () => {
    let checked = 0;
    playRandomGame({
      players: 4,
      seed: 99,
      onAction: (before) => {
        for (let p = 0; p < before.players.length; p++) {
          for (const a of legalActions(before, p)) {
            expect(() => applyAction(before, a)).not.toThrow();
            checked++;
          }
        }
      },
    });
    expect(checked).toBeGreaterThan(100);
  });

  it('only listed actions are accepted', () => {
    // For a sample of states, every turn action not in legalActions must be rejected.
    playRandomGame({
      players: 3,
      seed: 5,
      targetScore: 100,
      onAction: (before) => {
        if (before.phase.type === 'roundOver') return;
        for (let p = 0; p < 3; p++) {
          const legal = legalActions(before, p);
          for (const type of ['draw', 'pass', 'challenge', 'accept'] as const) {
            const action = { type, player: p };
            if (!legal.some((a) => a.type === type)) {
              expect(() => applyAction(before, action)).toThrow(IllegalActionError);
            }
          }
          for (const card of before.players[p]!.hand) {
            const action = { type: 'play' as const, player: p, cardId: card.id, color: 'red' as const };
            if (!legal.some((a) => a.type === 'play' && a.cardId === card.id)) {
              expect(() => applyAction(before, action)).toThrow(IllegalActionError);
            }
          }
        }
      },
    });
  });

  it('is reproducible from a seed', () => {
    expect(playRandomGame({ players: 4, seed: 123 })).toEqual(playRandomGame({ players: 4, seed: 123 }));
  });
});
