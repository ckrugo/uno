import { describe, expect, it } from 'vitest';
import { applyAction, createGame, legalActions } from './game.ts';
import { num, setup, wild4 } from './testUtils.ts';
import type { GameEvent } from './types.ts';
import { createView, legalActionsForView, redactEvent } from './view.ts';

describe('createView', () => {
  it('shows your hand and only the size of other hands', () => {
    const { state } = createGame({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 3 });
    const view = createView(state, 1);
    expect(view.hand).toEqual(state.players[1]!.hand);
    expect(view.players.map((p) => p.handSize)).toEqual(state.players.map((p) => p.hand.length));
    // No card of another hand, or of the draw pile, appears anywhere in the view.
    const json = JSON.stringify(view);
    const hidden = [...state.players[0]!.hand, ...state.players[2]!.hand, ...state.drawPile];
    const visibleIds = new Set([...view.hand, ...view.discardPile].map((c) => c.id));
    for (const card of hidden) {
      if (!visibleIds.has(card.id)) expect(json).not.toContain(`"id":${card.id},"kind"`);
    }
  });

  it('hides whether a Wild Draw 4 was a bluff', () => {
    const w = wild4();
    const s = setup({ hands: [[w, num('red', 1)], [num('red', 3)]], top: num('red', 5) });
    const after = applyAction(s, { type: 'play', player: 0, cardId: w.id, color: 'blue', uno: true }).state;
    expect(after.phase).toMatchObject({ wasLegal: false });
    expect(createView(after, 1).phase).toEqual({ type: 'challenge', wild4Player: 0, previousColor: 'red' });
  });

  it("hides which card someone else drew", () => {
    const drawn = num('red', 8);
    const s = setup({ hands: [[num('blue', 1)], [num('red', 3)]], top: num('red', 5), drawPile: [drawn] });
    const after = applyAction(s, { type: 'draw', player: 0 }).state;
    expect(createView(after, 0).phase).toEqual({ type: 'afterDraw', cardId: drawn.id });
    expect(createView(after, 1).phase).toEqual({ type: 'afterDraw', cardId: null });
  });

  it('gives the same legal actions as the full state', () => {
    const { state } = createGame({ players: [{ name: 'A' }, { name: 'B' }], seed: 11 });
    for (const p of [0, 1]) expect(legalActionsForView(createView(state, p))).toEqual(legalActions(state, p));
  });
});

describe('redactEvent', () => {
  it("hides the cards in other players' draws but keeps the count", () => {
    const cards = [num('red', 1), num('blue', 2)];
    const event: GameEvent = { type: 'cardsDrawn', player: 0, count: 2, cards, reason: 'draw2' };
    expect(redactEvent(event, 0)).toBe(event);
    expect(redactEvent(event, 1)).toEqual({ ...event, cards: [] });
  });

  it('shows a challenged hand only to the challenger and its owner', () => {
    const event: GameEvent = { type: 'wild4Challenged', challenger: 1, target: 0, guilty: true, revealedHand: [num('red', 1)] };
    expect(redactEvent(event, 0)).toBe(event);
    expect(redactEvent(event, 1)).toBe(event);
    expect(redactEvent(event, 2)).toEqual({ ...event, revealedHand: [] });
  });
});
