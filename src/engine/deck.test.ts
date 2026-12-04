import { describe, expect, it } from 'vitest';
import { COLORS, DECK_SIZE, cardPoints, createDeck, describeCard } from './deck.ts';

describe('createDeck', () => {
  const deck = createDeck();

  it('has 108 cards with unique ids', () => {
    expect(deck).toHaveLength(DECK_SIZE);
    expect(new Set(deck.map((c) => c.id)).size).toBe(DECK_SIZE);
  });

  it('has the standard composition per color', () => {
    for (const color of COLORS) {
      const cards = deck.filter((c) => c.color === color);
      expect(cards).toHaveLength(25);
      const count = (pred: (c: (typeof cards)[number]) => boolean) => cards.filter(pred).length;
      expect(count((c) => c.kind === 'number' && c.value === 0)).toBe(1);
      for (let v = 1; v <= 9; v++) expect(count((c) => c.kind === 'number' && c.value === v)).toBe(2);
      expect(count((c) => c.kind === 'skip')).toBe(2);
      expect(count((c) => c.kind === 'reverse')).toBe(2);
      expect(count((c) => c.kind === 'draw2')).toBe(2);
    }
    expect(deck.filter((c) => c.kind === 'wild')).toHaveLength(4);
    expect(deck.filter((c) => c.kind === 'wild4')).toHaveLength(4);
  });

  it('totals 1240 points', () => {
    // Numbers: 4 colors × 2 × (1+…+9) = 360; actions: 24 × 20 = 480; wilds: 8 × 50 = 400.
    expect(deck.reduce((sum, c) => sum + cardPoints(c), 0)).toBe(1240);
  });
});

describe('describeCard', () => {
  it('names cards', () => {
    const deck = createDeck();
    expect(describeCard(deck[0]!)).toBe('red 0');
    expect(describeCard(deck.find((c) => c.kind === 'draw2' && c.color === 'blue')!)).toBe('blue Draw 2');
    expect(describeCard(deck.find((c) => c.kind === 'wild4')!)).toBe('Wild Draw 4');
  });
});
