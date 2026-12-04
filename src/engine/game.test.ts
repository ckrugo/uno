import { describe, expect, it } from 'vitest';
import { DECK_SIZE } from './deck.ts';
import { IllegalActionError, applyAction, applyStartCard, createGame, isPlayable, legalActions } from './game.ts';
import { draw2, handSizes, num, reverse, setup, skip, wild, wild4 } from './testUtils.ts';
import type { Action, GameState } from './types.ts';

const totalCards = (s: GameState) =>
  s.drawPile.length + s.discardPile.length + s.players.reduce((sum, p) => sum + p.hand.length, 0);

const apply = (s: GameState, a: Action) => applyAction(s, a);

describe('createGame', () => {
  it('deals 7 cards each and turns up a start card', () => {
    const { state, events } = createGame({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed: 42 });
    expect(handSizes(state).every((n) => n >= 7)).toBe(true);
    expect(state.discardPile).toHaveLength(1);
    expect(state.discardPile[0]!.kind).not.toBe('wild4');
    expect(totalCards(state)).toBe(DECK_SIZE);
    expect(state.round).toBe(1);
    expect(events[0]).toEqual({ type: 'roundStarted', round: 1, dealer: 2 });
  });

  it('is deterministic for a seed', () => {
    const a = createGame({ players: [{ name: 'A' }, { name: 'B' }], seed: 7 }).state;
    const b = createGame({ players: [{ name: 'A' }, { name: 'B' }], seed: 7 }).state;
    const c = createGame({ players: [{ name: 'A' }, { name: 'B' }], seed: 8 }).state;
    expect(a).toEqual(b);
    expect(a.drawPile).not.toEqual(c.drawPile);
  });

  it('rejects bad player counts and hand sizes', () => {
    expect(() => createGame({ players: [{ name: 'A' }] })).toThrow(RangeError);
    expect(() => createGame({ players: Array.from({ length: 11 }, () => ({ name: 'x' })) })).toThrow(RangeError);
    expect(() => createGame({ players: [{ name: 'A' }, { name: 'B' }], handSize: 0 })).toThrow(RangeError);
  });
});

describe('start card', () => {
  const fresh = (players = 3) => {
    const s = setup({ hands: Array.from({ length: players }, () => [num('red', 1)]), top: num('red', 1) });
    s.discardPile = [];
    s.dealer = players - 1;
    s.currentPlayer = 0;
    return s;
  };

  it('Skip skips the first player', () => {
    const s = fresh();
    applyStartCard(s, skip('blue'), []);
    expect(s.currentPlayer).toBe(1);
    expect(s.currentColor).toBe('blue');
  });

  it('Reverse makes the dealer go first, the other way', () => {
    const s = fresh();
    applyStartCard(s, reverse('blue'), []);
    expect(s.currentPlayer).toBe(2);
    expect(s.direction).toBe(-1);
  });

  it('Draw 2 makes the first player draw 2 and skips them', () => {
    const s = fresh();
    applyStartCard(s, draw2('blue'), []);
    expect(handSizes(s)).toEqual([3, 1, 1]);
    expect(s.currentPlayer).toBe(1);
  });

  it('Wild lets the first player choose the color, then play', () => {
    const s = fresh();
    applyStartCard(s, wild(), []);
    expect(s.phase.type).toBe('chooseColor');
    expect(() => apply(s, { type: 'chooseColor', player: 1, color: 'green' })).toThrow(IllegalActionError);
    const { state } = apply(s, { type: 'chooseColor', player: 0, color: 'green' });
    expect(state.currentColor).toBe('green');
    expect(state.phase.type).toBe('play');
    expect(state.currentPlayer).toBe(0);
  });
});

describe('playing cards', () => {
  it('matches by color, number or symbol; wilds always play', () => {
    const s = setup({ hands: [[], []], top: num('red', 5) });
    expect(isPlayable(s, num('red', 2))).toBe(true);
    expect(isPlayable(s, num('blue', 5))).toBe(true);
    expect(isPlayable(s, num('blue', 6))).toBe(false);
    expect(isPlayable(s, skip('blue'))).toBe(false);
    expect(isPlayable(s, wild())).toBe(true);
    expect(isPlayable(s, wild4())).toBe(true);

    const s2 = setup({ hands: [[], []], top: skip('red') });
    expect(isPlayable(s2, skip('blue'))).toBe(true);
    expect(isPlayable(s2, reverse('blue'))).toBe(false);
  });

  it('after a wild, only the chosen color (or wilds) match', () => {
    const s = setup({ hands: [[], []], top: wild(), color: 'yellow' });
    expect(isPlayable(s, num('yellow', 3))).toBe(true);
    expect(isPlayable(s, num('red', 3))).toBe(false);
  });

  it('plays a card and passes the turn', () => {
    const card = num('red', 2);
    const s = setup({ hands: [[card, num('blue', 1)], [num('red', 3)], [num('red', 4)]], top: num('red', 5) });
    const { state, events } = apply(s, { type: 'play', player: 0, cardId: card.id });
    expect(state.discardPile.at(-1)).toEqual(card);
    expect(state.currentPlayer).toBe(1);
    expect(handSizes(state)).toEqual([1, 1, 1]);
    expect(events).toContainEqual({ type: 'cardPlayed', player: 0, card, color: 'red' });
    // The original state is untouched.
    expect(handSizes(s)).toEqual([2, 1, 1]);
  });

  it('rejects illegal plays', () => {
    const red = num('red', 2);
    const blue = num('blue', 7);
    const s = setup({ hands: [[red, blue], [num('red', 3)]], top: num('red', 5) });
    const reject = (a: Action) => expect(() => apply(s, a)).toThrow(IllegalActionError);
    reject({ type: 'play', player: 1, cardId: s.players[1]!.hand[0]!.id }); // not your turn
    reject({ type: 'play', player: 0, cardId: blue.id }); // doesn't match
    reject({ type: 'play', player: 0, cardId: 99999 }); // not in hand
    reject({ type: 'play', player: 5, cardId: red.id }); // no such seat
  });

  it('wilds need a valid color', () => {
    const w = wild();
    const s = setup({ hands: [[w, num('red', 1)], [num('red', 3)]], top: num('red', 5) });
    expect(() => apply(s, { type: 'play', player: 0, cardId: w.id })).toThrow(/color/);
    expect(() => apply(s, { type: 'play', player: 0, cardId: w.id, color: 'pink' as never })).toThrow(/color/);
    const { state } = apply(s, { type: 'play', player: 0, cardId: w.id, color: 'blue' });
    expect(state.currentColor).toBe('blue');
    expect(state.currentPlayer).toBe(1);
  });

  it('Skip skips the next player', () => {
    const card = skip('red');
    const s = setup({ hands: [[card, num('red', 1)], [num('red', 3)], [num('red', 4)]], top: num('red', 5) });
    const { state, events } = apply(s, { type: 'play', player: 0, cardId: card.id });
    expect(state.currentPlayer).toBe(2);
    expect(events).toContainEqual({ type: 'turnSkipped', player: 1 });
  });

  it('Reverse changes direction', () => {
    const card = reverse('red');
    const s = setup({ hands: [[num('red', 1)], [card, num('red', 1)], [num('red', 4)]], top: num('red', 5), current: 1 });
    const { state } = apply(s, { type: 'play', player: 1, cardId: card.id });
    expect(state.direction).toBe(-1);
    expect(state.currentPlayer).toBe(0);
  });

  it('Reverse acts like Skip with two players', () => {
    const card = reverse('red');
    const s = setup({ hands: [[card, num('red', 1)], [num('red', 3)]], top: num('red', 5) });
    const { state } = apply(s, { type: 'play', player: 0, cardId: card.id });
    expect(state.currentPlayer).toBe(0);
  });

  it('Draw 2 makes the next player draw 2 and lose their turn', () => {
    const card = draw2('red');
    const s = setup({ hands: [[card, num('red', 1)], [num('red', 3)], [num('red', 4)]], top: num('red', 5) });
    const { state } = apply(s, { type: 'play', player: 0, cardId: card.id });
    expect(handSizes(state)).toEqual([1, 3, 1]);
    expect(state.currentPlayer).toBe(2);
  });

  it('wraps around the table in both directions', () => {
    const a = num('red', 1);
    const s = setup({ hands: [[num('red', 1)], [num('red', 1)], [a, num('red', 2)]], top: num('red', 5), current: 2 });
    expect(apply(s, { type: 'play', player: 2, cardId: a.id }).state.currentPlayer).toBe(0);
    const b = num('red', 1);
    const s2 = setup({ hands: [[b, num('red', 2)], [num('red', 1)], [num('red', 1)]], top: num('red', 5), direction: -1 });
    expect(apply(s2, { type: 'play', player: 0, cardId: b.id }).state.currentPlayer).toBe(2);
  });
});

describe('drawing', () => {
  it('passes the turn if the drawn card cannot be played', () => {
    const s = setup({ hands: [[num('blue', 1)], [num('red', 3)]], top: num('red', 5), drawPile: [num('green', 2)] });
    const { state, events } = apply(s, { type: 'draw', player: 0 });
    expect(handSizes(state)).toEqual([2, 1]);
    expect(state.currentPlayer).toBe(1);
    expect(events.map((e) => e.type)).toEqual(['cardsDrawn', 'turnPassed']);
  });

  it('lets you play a drawn card that matches, or keep it', () => {
    const drawn = num('red', 8);
    const other = num('red', 1);
    const s = setup({ hands: [[other, num('blue', 1)], [num('red', 3)]], top: num('red', 5), drawPile: [drawn] });
    const after = apply(s, { type: 'draw', player: 0 }).state;
    expect(after.phase).toEqual({ type: 'afterDraw', cardId: drawn.id });
    expect(after.currentPlayer).toBe(0);
    // Only the drawn card can be played now.
    expect(() => apply(after, { type: 'play', player: 0, cardId: other.id })).toThrow(/drawn card/);
    expect(() => apply(after, { type: 'draw', player: 0 })).toThrow(IllegalActionError);
    const played = apply(after, { type: 'play', player: 0, cardId: drawn.id }).state;
    expect(played.discardPile.at(-1)).toEqual(drawn);
    expect(played.currentPlayer).toBe(1);
    const kept = apply(after, { type: 'pass', player: 0 }).state;
    expect(kept.players[0]!.hand).toContainEqual(drawn);
    expect(kept.currentPlayer).toBe(1);
  });

  it('allows drawing even when holding a playable card', () => {
    const s = setup({ hands: [[num('red', 1), num('red', 2)], [num('red', 3)]], top: num('red', 5) });
    expect(() => apply(s, { type: 'draw', player: 0 })).not.toThrow();
  });

  it('only allows pass after drawing', () => {
    const s = setup({ hands: [[num('red', 1)], [num('red', 3)]], top: num('red', 5) });
    expect(() => apply(s, { type: 'pass', player: 0 })).toThrow(IllegalActionError);
  });

  it('reshuffles the discard pile (except the top card) when the draw pile runs out', () => {
    const top = num('red', 5);
    const s = setup({ hands: [[num('blue', 1)], [num('red', 3)]], top, drawPile: [] });
    s.discardPile = [num('green', 1), num('green', 2), top];
    const { state, events } = apply(s, { type: 'draw', player: 0 });
    expect(events[0]).toEqual({ type: 'deckReshuffled', count: 2 });
    expect(state.discardPile).toEqual([top]);
    expect(state.drawPile).toHaveLength(1);
    expect(handSizes(state)).toEqual([2, 1]);
  });

  it('draws nothing if every card is in hand', () => {
    const s = setup({ hands: [[num('blue', 1)], [num('red', 3)]], top: num('red', 5), drawPile: [] });
    const { state, events } = apply(s, { type: 'draw', player: 0 });
    expect(events).toContainEqual({ type: 'cardsDrawn', player: 0, count: 0, cards: [], reason: 'draw' });
    expect(state.currentPlayer).toBe(1);
  });
});

describe('Wild Draw 4', () => {
  /** Player 0 plays a Wild Draw 4 at a 3-player table. `legal` decides whether they hold a red card. */
  const playWild4 = (legal: boolean) => {
    const w = wild4();
    const s = setup({
      hands: [[w, legal ? num('blue', 1) : num('red', 1)], [num('red', 3), num('red', 4)], [num('red', 6)]],
      top: num('red', 5),
    });
    return apply(s, { type: 'play', player: 0, cardId: w.id, color: 'green', uno: true }).state;
  };

  it('asks the next player to challenge or accept', () => {
    const s = playWild4(true);
    expect(s.phase).toEqual({ type: 'challenge', wild4Player: 0, previousColor: 'red', wasLegal: true });
    expect(s.currentPlayer).toBe(1);
    expect(s.currentColor).toBe('green');
    expect(legalActions(s, 1).map((a) => a.type)).toEqual(['challenge', 'accept']);
    expect(() => apply(s, { type: 'draw', player: 1 })).toThrow(IllegalActionError);
  });

  it('records a bluff when the player held the color in play', () => {
    expect(playWild4(false).phase).toMatchObject({ wasLegal: false });
  });

  it('accepting: draw 4 and lose the turn', () => {
    const { state } = apply(playWild4(true), { type: 'accept', player: 1 });
    expect(handSizes(state)).toEqual([1, 6, 1]);
    expect(state.currentPlayer).toBe(2);
    expect(state.phase.type).toBe('play');
  });

  it('failed challenge: draw 6 and lose the turn', () => {
    const { state, events } = apply(playWild4(true), { type: 'challenge', player: 1 });
    expect(handSizes(state)).toEqual([1, 8, 1]);
    expect(state.currentPlayer).toBe(2);
    expect(events[0]).toMatchObject({ type: 'wild4Challenged', challenger: 1, target: 0, guilty: false });
  });

  it('successful challenge: the bluffer draws 4 and the challenger plays', () => {
    const { state, events } = apply(playWild4(false), { type: 'challenge', player: 1 });
    expect(handSizes(state)).toEqual([5, 2, 1]);
    expect(state.currentPlayer).toBe(1);
    expect(state.phase.type).toBe('play');
    expect(state.currentColor).toBe('green');
    expect(events[0]).toMatchObject({ guilty: true, revealedHand: [expect.objectContaining({ color: 'red' })] });
  });

  it('holding other wilds or a matching number of another color is not a bluff', () => {
    const w = wild4();
    const s = setup({
      hands: [[w, wild(), num('blue', 5)], [num('red', 3)]],
      top: num('red', 5),
    });
    const { state } = apply(s, { type: 'play', player: 0, cardId: w.id, color: 'blue' });
    expect(state.phase).toMatchObject({ wasLegal: true });
  });
});

describe('calling UNO', () => {
  const twoCards = () => {
    const card = num('red', 2);
    const s = setup({ hands: [[card, num('blue', 1)], [num('red', 3), num('red', 4)], [num('red', 6)]], top: num('red', 5) });
    return { s, card };
  };

  it('calling UNO while playing protects you', () => {
    const { s, card } = twoCards();
    const { state, events } = apply(s, { type: 'play', player: 0, cardId: card.id, uno: true });
    expect(state.unoVulnerable).toBeNull();
    expect(events).toContainEqual({ type: 'unoCalled', player: 0 });
    expect(legalActions(state, 2).some((a) => a.type === 'catchUno')).toBe(false);
  });

  it('forgetting leaves you open to being caught for 2 cards', () => {
    const { s, card } = twoCards();
    const after = apply(s, { type: 'play', player: 0, cardId: card.id }).state;
    expect(after.unoVulnerable).toBe(0);
    expect(legalActions(after, 2)).toContainEqual({ type: 'catchUno', player: 2, target: 0 });
    expect(legalActions(after, 0)).toContainEqual({ type: 'callUno', player: 0 });

    const { state, events } = apply(after, { type: 'catchUno', player: 2, target: 0 });
    expect(handSizes(state)).toEqual([3, 2, 1]);
    expect(state.unoVulnerable).toBeNull();
    expect(state.currentPlayer).toBe(1); // turn order unchanged
    expect(events[0]).toEqual({ type: 'unoCaught', catcher: 2, target: 0 });
  });

  it('you can still call it late, before anyone catches you', () => {
    const { s, card } = twoCards();
    const after = apply(s, { type: 'play', player: 0, cardId: card.id }).state;
    const called = apply(after, { type: 'callUno', player: 0 }).state;
    expect(called.unoVulnerable).toBeNull();
    expect(() => apply(called, { type: 'catchUno', player: 2, target: 0 })).toThrow(IllegalActionError);
  });

  it('the window closes when the next player starts their turn', () => {
    const { s, card } = twoCards();
    const after = apply(s, { type: 'play', player: 0, cardId: card.id }).state;
    const nextTurn = apply(after, { type: 'draw', player: 1 }).state;
    expect(nextTurn.unoVulnerable).toBeNull();
    expect(() => apply(nextTurn, { type: 'catchUno', player: 2, target: 0 })).toThrow(IllegalActionError);
  });

  it('rejects bogus calls and catches', () => {
    const { s } = twoCards();
    expect(() => apply(s, { type: 'callUno', player: 0 })).toThrow(IllegalActionError);
    expect(() => apply(s, { type: 'catchUno', player: 1, target: 0 })).toThrow(IllegalActionError);
  });

  it('legal plays that leave one card carry uno: true', () => {
    const { s, card } = twoCards();
    expect(legalActions(s, 0)).toContainEqual({ type: 'play', player: 0, cardId: card.id, uno: true });
  });
});

describe('winning', () => {
  it('playing your last card ends the round and scores the other hands', () => {
    const last = num('red', 2);
    const s = setup({
      hands: [[last], [num('blue', 7), skip('green')], [wild()]],
      top: num('red', 5),
    });
    const { state, events } = apply(s, { type: 'play', player: 0, cardId: last.id });
    expect(state.phase).toEqual({ type: 'roundOver', winner: 0, points: 77 });
    expect(state.players[0]!.score).toBe(77);
    expect(events.at(-1)).toEqual({ type: 'roundOver', winner: 0, points: 77, scores: [77, 0, 0] });
    expect(() => apply(state, { type: 'draw', player: 1 })).toThrow(/over/);
    expect(legalActions(state, 1)).toEqual([{ type: 'nextRound' }]);
  });

  it('a final Draw 2 still makes the next player draw, and those cards count', () => {
    const last = draw2('red');
    const s = setup({ hands: [[last], [num('blue', 7)]], top: num('red', 5), drawPile: [num('blue', 3), num('blue', 4)] });
    const { state } = apply(s, { type: 'play', player: 0, cardId: last.id });
    expect(state.phase).toMatchObject({ type: 'roundOver', points: 14 });
  });

  it('reaching the target score wins the game', () => {
    const last = num('red', 2);
    const s = setup({ hands: [[last], [wild(), wild()]], top: num('red', 5), targetScore: 100 });
    const { state, events } = apply(s, { type: 'play', player: 0, cardId: last.id });
    expect(state.phase).toEqual({ type: 'gameOver', winner: 0 });
    expect(events.at(-1)).toEqual({ type: 'gameOver', winner: 0 });
    expect(legalActions(state, 0)).toEqual([]);
    expect(() => apply(state, { type: 'nextRound' })).toThrow(IllegalActionError);
  });

  it('the next round deals fresh hands, keeps scores, and moves the dealer', () => {
    const last = num('red', 2);
    const s = setup({ hands: [[last], [num('blue', 7)], [num('blue', 1)]], top: num('red', 5) });
    s.dealer = 2;
    const over = apply(s, { type: 'play', player: 0, cardId: last.id }).state;
    const { state, events } = apply(over, { type: 'nextRound' });
    expect(state.round).toBe(s.round + 1);
    expect(state.dealer).toBe(0);
    expect(state.players[0]!.score).toBe(8);
    expect(totalCards(state)).toBe(DECK_SIZE);
    expect(handSizes(state).every((n) => n >= 7)).toBe(true);
    expect(events[0]).toMatchObject({ type: 'roundStarted', dealer: 0 });
  });
});

describe('legalActions', () => {
  it('lists playable cards (wilds once per color) plus draw', () => {
    const red = num('red', 2);
    const w = wild();
    const s = setup({ hands: [[red, num('blue', 1), w], [num('red', 3)]], top: num('red', 5) });
    const actions = legalActions(s, 0);
    expect(actions.filter((a) => a.type === 'play' && a.cardId === red.id)).toHaveLength(1);
    expect(actions.filter((a) => a.type === 'play' && a.cardId === w.id)).toHaveLength(4);
    expect(actions.at(-1)).toEqual({ type: 'draw', player: 0 });
    expect(legalActions(s, 1)).toEqual([]);
  });
});
