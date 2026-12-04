import { COLORS, canJumpIn, legalActionsForView, type Action, type Card, type Color, type PlayerView } from '../engine/index.ts';

export type PlayAction = Extract<Action, { type: 'play' }>;

/** The turn actions available (no out-of-turn UNO calls/catches). */
export function turnActions(view: PlayerView): Action[] {
  return legalActionsForView(view).filter((a) => a.type !== 'callUno' && a.type !== 'catchUno');
}

export function pick<T>(items: readonly T[], rand: () => number): T {
  if (items.length === 0) throw new Error('pick from empty list');
  return items[Math.floor(rand() * items.length)]!;
}

export function cardById(view: PlayerView, id: number): Card {
  const card = view.hand.find((c) => c.id === id);
  if (!card) throw new Error(`Card ${id} not in hand`);
  return card;
}

/** How many non-wild cards of each color are in `cards`. */
export function colorCounts(cards: readonly Card[]): Record<Color, number> {
  const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const c of cards) if (c.color !== null) counts[c.color]++;
  return counts;
}

/** Would playing this Wild Draw 4 be a bluff (we hold a card of the color in play)? Never when stacking. */
export function isBluff(view: PlayerView, card: Card): boolean {
  return card.kind === 'wild4' && !view.settings.rules.stacking && view.hand.some((c) => c.color === view.currentColor);
}

/** The other seat with the fewest cards (who a 7 should swap with). */
export function smallestHand(view: PlayerView): number {
  return view.players.filter((p) => p.id !== view.me).reduce((a, b) => (b.handSize < a.handSize ? b : a)).id;
}

/** The color we hold most of (ties broken randomly). */
export function favoriteColor(cards: readonly Card[], rand: () => number): Color {
  const counts = colorCounts(cards);
  const best = Math.max(...COLORS.map((c) => counts[c]));
  return pick(
    COLORS.filter((c) => counts[c] === best),
    rand,
  );
}

/** Seat `steps` places from `from`, in direction `dir`. */
export function seatFrom(view: PlayerView, from: number, steps: number, dir: 1 | -1 = view.direction): number {
  const n = view.players.length;
  return (((from + dir * steps) % n) + n) % n;
}

export interface Habits {
  /** Chance of calling UNO late after forgetting, when given the chance. */
  lateCall: number;
  /** Chance of catching another player who forgot. */
  catchChance: number;
  /** Chance of jumping in when holding an identical card (jump-in rule). */
  jumpIn: number;
  /** Chance of forgetting to call UNO when jumping in with the second-to-last card. */
  forgetUno: number;
  /** Swap with the smallest hand (else a random player) when jumping in with a 7. */
  smartSwap: boolean;
}

/** Out-of-turn moves: call a forgotten UNO, catch someone, or jump in. */
export function reaction(view: PlayerView, rand: () => number, habits: Habits): Action | null {
  if (view.phase.type === 'roundOver' || view.phase.type === 'gameOver') return null;
  const target = view.unoVulnerable;
  if (target === view.me) return rand() < habits.lateCall ? { type: 'callUno', player: view.me } : null;
  if (target !== null && rand() < habits.catchChance) return { type: 'catchUno', player: view.me, target };

  const card = view.hand.find((c) => canJumpIn(view, c));
  if (!card || rand() >= habits.jumpIn) return null;
  const action: Action = { type: 'play', player: view.me, cardId: card.id, uno: view.hand.length === 2 && rand() >= habits.forgetUno };
  if (card.kind === 'number' && card.value === 7 && view.settings.rules.sevenO && view.hand.length > 1) {
    action.target = habits.smartSwap ? smallestHand(view) : pick(view.players.filter((p) => p.id !== view.me), rand).id;
  }
  return action;
}
