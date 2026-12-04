import { cardPoints, type Action, type PlayerView } from '../engine/index.ts';
import type { AiPlayer } from './types.ts';
import { cardById, colorCounts, favoriteColor, isBluff, reaction, seatFrom, turnActions, type PlayAction } from './helpers.ts';

/**
 * Medium: sensible rules of thumb. Saves wilds, sticks to the color it holds most of,
 * dumps high-value cards, hits a player who is about to win, never bluffs, never challenges.
 */
export class MediumAi implements AiPlayer {
  readonly difficulty = 'medium';
  private readonly rand: () => number;

  constructor(rand: () => number) {
    this.rand = rand;
  }

  observe(): void {}

  chooseAction(view: PlayerView): Action {
    const me = view.me;
    switch (view.phase.type) {
      case 'chooseColor':
        return { type: 'chooseColor', player: me, color: favoriteColor(view.hand, this.rand) };
      case 'challenge':
        return { type: 'accept', player: me };
      default:
        break;
    }

    const options = turnActions(view);
    const plays = options.filter((a): a is PlayAction => a.type === 'play').filter((a) => !isBluff(view, cardById(view, a.cardId)));
    if (plays.length === 0) return options.find((a) => a.type === 'pass' || a.type === 'draw') ?? options[0]!;

    const nextHand = view.players[seatFrom(view, me, 1)]!.handSize;
    let best: PlayAction | null = null;
    let bestScore = -Infinity;
    // Wild options come once per color; only consider our favorite color for them.
    const seenWild = new Set<number>();
    for (const action of plays) {
      const card = cardById(view, action.cardId);
      const rest = view.hand.filter((c) => c.id !== card.id);
      let color = action.color;
      if (card.color === null) {
        if (seenWild.has(card.id)) continue;
        seenWild.add(card.id);
        color = favoriteColor(rest, this.rand);
      }
      const resulting = card.color ?? color!;
      let score = colorCounts(rest)[resulting] + cardPoints(card) / 10 + this.rand() * 0.1;
      if (card.color === null) score -= rest.length === 0 ? 0 : 10;
      if (nextHand <= 2 && (card.kind === 'skip' || card.kind === 'draw2' || card.kind === 'wild4')) score += 15;
      // 7-0: a swap is worth the difference in hand sizes.
      if (action.target !== undefined) score += rest.length - view.players[action.target]!.handSize;
      if (score > bestScore) {
        bestScore = score;
        best = { ...action, color: card.color === null ? color : undefined };
      }
    }
    const chosen = best!;
    if (chosen.color === undefined) delete chosen.color;
    if (chosen.uno && this.rand() < 0.05) chosen.uno = false;
    return chosen;
  }

  react(view: PlayerView): Action | null {
    return reaction(view, this.rand, { lateCall: 0.7, catchChance: 0.6, jumpIn: 0.75, forgetUno: 0.05, smartSwap: true });
  }
}
