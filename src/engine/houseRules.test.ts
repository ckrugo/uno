import { describe, expect, it } from 'vitest';
import { IllegalActionError, applyAction, legalActions } from './game.ts';
import { draw2, filler, handSizes, num, setup, skip, wild, wild4 } from './testUtils.ts';
import type { Action, GameState } from './types.ts';

const apply = (s: GameState, a: Action) => applyAction(s, a);

describe('stacking', () => {
  const rules = { stacking: true };

  it('passes a Draw 2 penalty on, and the first player who cannot stack draws the total', () => {
    const s = setup({
      rules,
      hands: [[draw2('red'), num('red', 1)], [draw2('blue'), num('blue', 1)], [num('green', 3), num('green', 4)]],
      top: num('red', 5),
    });
    let r = apply(s, { type: 'play', player: 0, cardId: s.players[0]!.hand[0]!.id });
    expect(r.state.pendingDraw).toBe(2);
    expect(r.state.currentPlayer).toBe(1);
    expect(r.events).toContainEqual({ type: 'drawStacked', total: 2, victim: 1 });

    // Player 1 stacks a Draw 2 of another color.
    r = apply(r.state, { type: 'play', player: 1, cardId: r.state.players[1]!.hand[0]!.id });
    expect(r.state.pendingDraw).toBe(4);
    expect(r.state.currentPlayer).toBe(2);

    // Player 2 can't play a green 3 now (only stacking cards), so they take 4 and lose the turn.
    expect(() => apply(r.state, { type: 'play', player: 2, cardId: r.state.players[2]!.hand[0]!.id })).toThrow(IllegalActionError);
    expect(legalActions(r.state, 2).filter((a) => a.type !== 'catchUno').map((a) => a.type)).toEqual(['draw']);
    r = apply(r.state, { type: 'draw', player: 2 });
    expect(handSizes(r.state)).toEqual([1, 1, 6]);
    expect(r.state.pendingDraw).toBe(0);
    expect(r.state.currentPlayer).toBe(0);
  });

  it('allows +4 on +2 but not +2 on +4, and never challenges a +4', () => {
    const s = setup({ rules, hands: [[draw2('red'), num('red', 1)], [wild4(), draw2('red'), num('blue', 2)], [num('red', 3)]], top: num('red', 5) });
    let r = apply(s, { type: 'play', player: 0, cardId: s.players[0]!.hand[0]!.id });
    const plus4 = r.state.players[1]!.hand[0]!;
    r = apply(r.state, { type: 'play', player: 1, cardId: plus4.id, color: 'blue' });
    expect(r.state.phase.type).toBe('play');
    expect(r.state.pendingDraw).toBe(6);
    expect(r.state.currentPlayer).toBe(2);
    // Back to player 0's +2 problem: a Draw 2 can't go on a Wild Draw 4.
    const t = { ...r.state, currentPlayer: 1 };
    expect(() => apply(t, { type: 'play', player: 1, cardId: t.players[1]!.hand[0]!.id })).toThrow(IllegalActionError);
  });

  it('a stacked draw card as the last card still makes the next player draw the total', () => {
    const s = setup({ rules, hands: [[num('red', 1)], [draw2('red')], [num('green', 3)]], top: draw2('blue'), color: 'blue' });
    s.pendingDraw = 2;
    s.currentPlayer = 1;
    const r = apply(s, { type: 'play', player: 1, cardId: s.players[1]!.hand[0]!.id });
    expect(r.state.phase.type).toBe('roundOver');
    expect(handSizes(r.state)[2]).toBe(5);
  });
});

describe('draw until playable', () => {
  it('keeps drawing until a playable card comes up, then offers it', () => {
    const playable = num('red', 9);
    const s = setup({
      rules: { drawToMatch: true },
      hands: [[num('blue', 1)], [num('blue', 2)]],
      top: num('red', 5),
      drawPile: [filler(), playable, filler(), filler()],
    });
    const r = apply(s, { type: 'draw', player: 0 });
    expect(r.state.players[0]!.hand).toHaveLength(4);
    expect(r.state.phase).toEqual({ type: 'afterDraw', cardId: playable.id });
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'cardsDrawn', count: 3 }));
  });

  it('stops when the deck runs out', () => {
    const s = setup({ rules: { drawToMatch: true }, hands: [[num('blue', 1)], [num('blue', 2)]], top: num('red', 5), drawPile: [filler(), filler()] });
    const r = apply(s, { type: 'draw', player: 0 });
    expect(r.state.players[0]!.hand).toHaveLength(3);
    expect(r.state.currentPlayer).toBe(1);
  });
});

describe('7-0', () => {
  const rules = { sevenO: true };

  it('a 7 swaps hands with the chosen player', () => {
    const seven = num('red', 7);
    const s = setup({ rules, hands: [[seven, num('blue', 1), num('blue', 2)], [num('green', 1)], [num('green', 2), num('green', 3)]], top: num('red', 5) });
    expect(() => apply(s, { type: 'play', player: 0, cardId: seven.id })).toThrow(IllegalActionError);
    const options = legalActions(s, 0).filter((a) => a.type === 'play' && a.cardId === seven.id);
    expect(options.map((a) => (a.type === 'play' ? a.target : null))).toEqual([1, 2]);
    const r = apply(s, { type: 'play', player: 0, cardId: seven.id, target: 1 });
    expect(handSizes(r.state)).toEqual([1, 2, 2]);
    expect(r.events).toContainEqual({ type: 'handsSwapped', player: 0, target: 1 });
    expect(r.state.currentPlayer).toBe(1);
  });

  it('a 0 passes every hand on in the direction of play', () => {
    const zero = num('red', 0);
    const s = setup({ rules, hands: [[zero, num('blue', 1)], [num('green', 1)], [num('green', 2), num('green', 3), num('green', 4)]], top: num('red', 5) });
    const [a, b, c] = s.players.map((p) => p.hand);
    const r = apply(s, { type: 'play', player: 0, cardId: zero.id, uno: true });
    expect(r.state.players[1]!.hand).toEqual(a!.filter((x) => x.id !== zero.id));
    expect(r.state.players[2]!.hand).toEqual(b);
    expect(r.state.players[0]!.hand).toEqual(c);
  });

  it('a 7 played as the last card just wins', () => {
    const seven = num('red', 7);
    const s = setup({ rules, hands: [[seven], [num('green', 1)]], top: num('red', 5) });
    const r = apply(s, { type: 'play', player: 0, cardId: seven.id });
    expect(r.state.phase.type).toBe('roundOver');
  });

  it('target is refused for other cards', () => {
    const s = setup({ rules, hands: [[num('red', 3), num('red', 4)], [num('green', 1)]], top: num('red', 5) });
    expect(() => apply(s, { type: 'play', player: 0, cardId: s.players[0]!.hand[0]!.id, target: 1 })).toThrow(IllegalActionError);
  });
});

describe('jump-in', () => {
  const rules = { jumpIn: true };

  it('lets a player with an identical card play out of turn; play continues from them', () => {
    const top = skip('red');
    const twin = skip('red');
    const s = setup({ rules, hands: [[num('red', 1)], [num('blue', 1)], [twin, num('green', 2)], [num('yellow', 1)]], top });
    expect(legalActions(s, 2)).toContainEqual({ type: 'play', player: 2, cardId: twin.id, uno: true });
    const r = apply(s, { type: 'play', player: 2, cardId: twin.id, uno: true });
    expect(r.events[0]).toEqual({ type: 'jumpedIn', player: 2 });
    // Player 2's Skip skips player 3; player 0 is next.
    expect(r.state.currentPlayer).toBe(0);
  });

  it('only with an identical card, only in the play phases, and never with wilds', () => {
    const s = setup({ rules, hands: [[num('red', 1)], [num('red', 6), num('blue', 5), wild()]], top: num('red', 5) });
    for (const card of s.players[1]!.hand) {
      expect(() => apply(s, { type: 'play', player: 1, cardId: card.id, color: 'red' })).toThrow(IllegalActionError);
    }
    const same = num('red', 5);
    const t = setup({ rules, hands: [[num('red', 1)], [same, num('blue', 1)]], top: num('red', 5) });
    t.phase = { type: 'chooseColor' };
    expect(() => apply(t, { type: 'play', player: 1, cardId: same.id })).toThrow(IllegalActionError);
  });

  it('is off without the rule', () => {
    const twin = num('red', 5);
    const s = setup({ hands: [[num('red', 1)], [twin, num('blue', 1)]], top: num('red', 5) });
    expect(() => apply(s, { type: 'play', player: 1, cardId: twin.id })).toThrow(IllegalActionError);
    expect(legalActions(s, 1)).toEqual([]);
  });
});
