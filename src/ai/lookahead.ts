import {
  applyAction,
  createDeck,
  isPlayable,
  type Action,
  type Card,
  type Color,
  type GameState,
  type PlayerView,
} from '../engine/index.ts';
import { colorCounts } from './helpers.ts';

/**
 * Monte Carlo look-ahead. For each sample, deals the unseen cards to the
 * opponents at random (respecting colors they are believed to lack), then plays
 * the round out with a fast heuristic policy after each candidate action.
 * Returns each candidate's estimated chance that `view.me` wins the round.
 */
export function rolloutWinRates(
  view: PlayerView,
  candidates: readonly Action[],
  lacks: readonly ReadonlySet<Color>[],
  rand: () => number,
  samples: number,
): number[] {
  const wins = new Array<number>(candidates.length).fill(0);
  for (let i = 0; i < samples; i++) {
    const world = sampleWorld(view, lacks, rand);
    // Every candidate is tried in the same sampled world (common random numbers).
    candidates.forEach((action, c) => {
      if (rollout(applyAction(world, action).state) === view.me) wins[c]!++;
    });
  }
  return wins.map((w) => w / samples);
}

/** A full game state consistent with what `view` knows. */
export function sampleWorld(view: PlayerView, lacks: readonly ReadonlySet<Color>[], rand: () => number): GameState {
  const known = new Set<number>([...view.hand, ...view.discardPile].map((c) => c.id));
  const unseen = createDeck().filter((c) => !known.has(c.id));
  shuffle(unseen, rand);

  const hands: Card[][] = view.players.map(() => []);
  hands[view.me] = [...view.hand];
  const opponents = view.players.map((p) => p.id).filter((id) => id !== view.me);
  shuffle(opponents, rand);
  for (const seat of opponents) {
    const need = view.players[seat]!.handSize;
    const avoid = lacks[seat];
    const hand = hands[seat]!;
    // First pass: cards in colors they might hold; then anything to make up the count.
    for (let i = 0; i < unseen.length && hand.length < need; ) {
      const card = unseen[i]!;
      if (avoid && card.color !== null && avoid.has(card.color)) i++;
      else hand.push(...unseen.splice(i, 1));
    }
    while (hand.length < need && unseen.length > 0) hand.push(unseen.pop()!);
  }

  const phase = view.phase;
  return {
    settings: { ...view.settings },
    players: view.players.map((p) => ({ id: p.id, name: p.name, score: p.score, hand: hands[p.id]! })),
    drawPile: unseen,
    discardPile: [...view.discardPile],
    currentColor: view.currentColor,
    currentPlayer: view.currentPlayer,
    direction: view.direction,
    dealer: view.dealer,
    round: view.round,
    phase:
      phase.type === 'afterDraw'
        ? { type: 'afterDraw', cardId: phase.cardId ?? -1 }
        : phase.type === 'challenge'
          ? { ...phase, wasLegal: true }
          : phase,
    unoVulnerable: null,
    pendingDraw: view.pendingDraw,
    rng: Math.floor(rand() * 2 ** 32) >>> 0,
  };
}

/** Plays to the end of the round with `rolloutPolicy` for everyone; returns the winner (-1 if it stalls). */
export function rollout(start: GameState, maxSteps = 1500): number {
  let s = start;
  for (let step = 0; step < maxSteps; step++) {
    if (s.phase.type === 'roundOver' || s.phase.type === 'gameOver') return s.phase.winner;
    s = applyAction(s, rolloutPolicy(s)).state;
  }
  return -1;
}

/** A fast, simple, deterministic player: Medium-like, working directly on the full state. */
export function rolloutPolicy(s: GameState): Action {
  const player = s.currentPlayer;
  const hand = s.players[player]!.hand;
  const phase = s.phase;
  const counts = colorCounts(hand);
  const favorite = (['red', 'yellow', 'green', 'blue'] as const).reduce((a, b) => (counts[b] > counts[a] ? b : a));
  switch (phase.type) {
    case 'challenge':
      return { type: 'accept', player };
    case 'chooseColor':
      return { type: 'chooseColor', player, color: favorite };
    case 'afterDraw': {
      const card = hand.find((c) => c.id === phase.cardId);
      if (!card) return { type: 'pass', player };
      return playOf(s, player, card, favorite);
    }
    default: {
      let best: Card | null = null;
      let bestScore = -Infinity;
      const holdsColor = hand.some((c) => c.color === s.currentColor);
      for (const card of hand) {
        if (!isPlayable(s, card) || (card.kind === 'wild4' && holdsColor && s.pendingDraw === 0)) continue;
        const score = card.color === null ? -10 : counts[card.color] + (card.kind === 'number' ? 0 : 0.5);
        if (score > bestScore) {
          bestScore = score;
          best = card;
        }
      }
      if (!best) return { type: 'draw', player };
      return playOf(s, player, best, favorite);
    }
  }
}

function playOf(s: GameState, player: number, card: Card, favorite: Color): Action {
  const hand = s.players[player]!.hand;
  const action: Action = { type: 'play', player, cardId: card.id, uno: true };
  if (card.color === null) action.color = favorite;
  if (s.settings.rules.sevenO && card.kind === 'number' && card.value === 7 && hand.length > 1) {
    // Swap with whoever holds the fewest cards.
    action.target = s.players.filter((p) => p.id !== player).reduce((a, b) => (b.hand.length < a.hand.length ? b : a)).id;
  }
  return action;
}

function shuffle<T>(items: T[], rand: () => number): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
}
