import type { Card, Color } from './types.ts';

export const COLORS: readonly Color[] = ['red', 'yellow', 'green', 'blue'];

export const DECK_SIZE = 108;

/**
 * The standard 108-card deck, unshuffled. Per color: one 0, two each of 1–9,
 * Skip, Reverse and Draw 2. Plus four Wild and four Wild Draw 4.
 */
export function createDeck(): Card[] {
  const cards: Card[] = [];
  let id = 0;
  for (const color of COLORS) {
    cards.push({ id: id++, kind: 'number', color, value: 0 });
    for (let copy = 0; copy < 2; copy++) {
      for (let value = 1; value <= 9; value++) {
        cards.push({ id: id++, kind: 'number', color, value });
      }
      cards.push({ id: id++, kind: 'skip', color });
      cards.push({ id: id++, kind: 'reverse', color });
      cards.push({ id: id++, kind: 'draw2', color });
    }
  }
  for (let i = 0; i < 4; i++) cards.push({ id: id++, kind: 'wild', color: null });
  for (let i = 0; i < 4; i++) cards.push({ id: id++, kind: 'wild4', color: null });
  return cards;
}

/** Points a card is worth to the round winner when left in an opponent's hand. */
export function cardPoints(card: Card): number {
  switch (card.kind) {
    case 'number':
      return card.value;
    case 'skip':
    case 'reverse':
    case 'draw2':
      return 20;
    case 'wild':
    case 'wild4':
      return 50;
  }
}

const KIND_LABELS = { skip: 'Skip', reverse: 'Reverse', draw2: 'Draw 2', wild: 'Wild', wild4: 'Wild Draw 4' };

/** Human-readable name, e.g. "red 7", "blue Skip", "Wild Draw 4". */
export function describeCard(card: Card): string {
  if (card.kind === 'number') return `${card.color} ${card.value}`;
  if (card.color === null) return KIND_LABELS[card.kind];
  return `${card.color} ${KIND_LABELS[card.kind]}`;
}

/** Does `card` match the color in play or the top card's number/symbol? Wilds always match. */
export function cardMatches(card: Card, currentColor: Color, top: Card | undefined): boolean {
  if (card.color === null || card.color === currentColor) return true;
  if (!top || top.kind !== card.kind) return false;
  return card.kind !== 'number' || (top.kind === 'number' && top.value === card.value);
}

/** Same color and same number or symbol: what a jump-in needs. Wild cards are never identical. */
export function isIdentical(card: Card, top: Card | undefined): boolean {
  if (!top || card.color === null || card.color !== top.color || card.kind !== top.kind) return false;
  return card.kind !== 'number' || (top.kind === 'number' && top.value === card.value);
}

/** Can `card` pass on a stacked penalty whose last card is `top`? (+2 on +2; +4 on +2 or +4.) */
export function canStack(card: Card, top: Card | undefined): boolean {
  return card.kind === 'wild4' || (card.kind === 'draw2' && top?.kind === 'draw2');
}

/** Can `card` be played on its owner's turn? While a stacked penalty is pending, only stacking cards can. */
export function canPlay(card: Card, currentColor: Color, top: Card | undefined, pendingDraw: number): boolean {
  return pendingDraw > 0 ? canStack(card, top) : cardMatches(card, currentColor, top);
}
