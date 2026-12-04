import { describeCard, type Card } from '../engine/index.ts';

const SYMBOLS = { skip: '⊘', reverse: '⇄', draw2: '+2', wild: '', wild4: '+4' } as const;

function label(card: Card): string {
  return card.kind === 'number' ? String(card.value) : SYMBOLS[card.kind];
}

function cornerLabel(card: Card): string {
  return card.kind === 'wild' ? 'W' : label(card);
}

/** HTML for a face-up card. Wrap it in a button yourself if it should be clickable. */
export function cardFace(card: Card, extraClass = ''): string {
  const color = card.color ?? 'wild';
  const text = label(card);
  // Underline 6 and 9 so they can't be confused upside down.
  const mark = card.kind === 'number' && (card.value === 6 || card.value === 9) ? ' card--underline' : '';
  const corner = cornerLabel(card);
  return `<div class="card card--${color} card--${card.kind}${mark} ${extraClass}" aria-label="${describeCard(card)}">
    <span class="card__corner card__corner--tl">${corner}</span>
    <span class="card__emblem"><span class="card__symbol">${text}</span></span>
    <span class="card__corner card__corner--br">${corner}</span>
  </div>`;
}

/** HTML for a face-down card. */
export function cardBack(extraClass = ''): string {
  return `<div class="card card--back ${extraClass}" aria-hidden="true"><span class="card__swirl"></span></div>`;
}
