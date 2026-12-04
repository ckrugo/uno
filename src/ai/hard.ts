import { COLORS, cardPoints, createDeck, type Action, type Card, type Color, type GameEvent, type PlayerView } from '../engine/index.ts';
import type { AiPlayer } from './types.ts';
import { rolloutWinRates } from './lookahead.ts';
import { cardById, colorCounts, isBluff, reaction, seatFrom, turnActions, type PlayAction } from './helpers.ts';

const FULL_DECK_COLORS = colorCounts(createDeck());
const FULL_DECK_SIZE = createDeck().length;

/** Tuning knobs for the Hard AI's move scoring. */
export interface HardWeights {
  /** Penalty for spending a wild while other cards remain. */
  keepWild: number;
  /** How much to avoid giving a threatening next player a color they likely hold. */
  following: number;
  /** Value per remaining card of the color we leave in play. */
  color: number;
  /** Penalty for spending an action card when nobody is close to winning. */
  saveActions: number;
  /** Value of shedding points normally / when someone is close to going out. */
  shedPoints: number;
  shedPointsDanger: number;
  /** Chance of bluffing a Wild Draw 4 against a player on 1–2 cards. */
  bluff: number;
  /** Challenge a Wild Draw 4 at all. */
  challenge: boolean;
  /** Look-ahead samples per decision (0 = scoring rules only). */
  samples: number;
}

export const DEFAULT_HARD_WEIGHTS: HardWeights = {
  keepWild: 16,
  following: 1,
  color: 1.5,
  saveActions: 0.8,
  shedPoints: 0.25,
  shedPointsDanger: 1.5,
  bluff: 0.6,
  challenge: true,
  samples: 300,
};

/**
 * Hard: everything Medium does, plus it
 * - remembers which colors each opponent drew on (so likely lacks) and steers play into them,
 * - counts unseen cards to estimate what opponents hold,
 * - weighs who gets the next turn (Skip/Draw/Reverse aimed at whoever is closest to winning),
 * - keeps a wild as a guaranteed last card,
 * - bluffs Wild Draw 4 when an opponent is about to win, and challenges when a bluff is likely.
 */
export class HardAi implements AiPlayer {
  readonly difficulty = 'hard';
  private readonly rand: () => number;
  private readonly w: HardWeights;
  /** Colors each seat is believed not to hold. */
  private lacks: Set<Color>[] = [];
  /** Observed Wild Draw 4 challenge outcomes per seat. */
  private challenges: { guilty: number; total: number }[] = [];

  constructor(rand: () => number, weights: Partial<HardWeights> = {}) {
    this.rand = rand;
    this.w = { ...DEFAULT_HARD_WEIGHTS, ...weights };
  }

  observe(events: readonly GameEvent[], view: PlayerView): void {
    const n = view.players.length;
    while (this.lacks.length < n) this.lacks.push(new Set());
    while (this.challenges.length < n) this.challenges.push({ guilty: 0, total: 0 });

    for (const e of events) {
      switch (e.type) {
        case 'roundStarted':
          this.lacks = Array.from({ length: n }, () => new Set());
          break;
        case 'cardsDrawn':
          // Drawing by choice means they (probably) had nothing in the color in play.
          // Any forced draw may have given them anything.
          if (e.reason === 'draw') this.lacks[e.player]!.add(view.currentColor);
          else this.lacks[e.player]!.clear();
          break;
        case 'handsSwapped':
          [this.lacks[e.player], this.lacks[e.target]] = [this.lacks[e.target]!, this.lacks[e.player]!];
          break;
        case 'handsRotated': {
          // Each hand moved one seat on in the direction of play.
          const old = this.lacks;
          this.lacks = old.map((_, i) => old[(((i - e.direction) % n) + n) % n]!);
          break;
        }
        case 'wild4Challenged': {
          const stats = this.challenges[e.target]!;
          stats.total++;
          if (e.guilty) stats.guilty++;
          break;
        }
        default:
          break;
      }
    }
  }

  chooseAction(view: PlayerView): Action {
    const me = view.me;
    const phase = view.phase;
    if (phase.type === 'chooseColor') {
      const following = seatFrom(view, me, 1);
      return { type: 'chooseColor', player: me, color: this.bestColor(view, view.hand, following) };
    }
    if (phase.type === 'challenge') {
      return { type: this.w.challenge && this.shouldChallenge(view, phase.wild4Player, phase.previousColor) ? 'challenge' : 'accept', player: me };
    }

    const options = turnActions(view);
    const fallback = options.find((a) => a.type === 'pass' || a.type === 'draw') ?? options[0]!;
    // Score each playable card by the rules of thumb, keeping each wild's best color only.
    const scored = new Map<number, { action: PlayAction; score: number }>();
    let bluffOk: boolean | undefined;
    for (const action of options) {
      if (action.type !== 'play') continue;
      const card = cardById(view, action.cardId);
      if (isBluff(view, card) && !(bluffOk ??= this.wantsToBluff(view))) continue;
      const score = this.scorePlay(view, card, action.color ?? card.color!, action.target) + this.rand() * 0.01;
      const prev = scored.get(card.id);
      if (!prev || score > prev.score) scored.set(card.id, { action, score });
    }
    const ranked = [...scored.values()].sort((a, b) => b.score - a.score);
    const best = ranked[0];
    if (!best) return fallback;

    // A real choice: play each option out against sampled hands and take the best.
    const candidates: Action[] = ranked.map((r) => r.action);
    // Keeping a drawn card, or taking a stacked penalty, is also an option.
    if (phase.type === 'afterDraw' || view.pendingDraw > 0) candidates.push(fallback);
    if (this.w.samples > 0 && candidates.length > 1) {
      const rates = rolloutWinRates(view, candidates, this.lacks, this.rand, this.w.samples);
      // Ties go to the rules-of-thumb order (candidates are already ranked).
      let bestIndex = 0;
      rates.forEach((r, i) => {
        if (r > rates[bestIndex]!) bestIndex = i;
      });
      return candidates[bestIndex]!;
    }
    // After drawing, keep a drawn wild for later unless it is worth playing now.
    if (phase.type === 'afterDraw' && best.score < -3) return fallback;
    return best.action;
  }

  react(view: PlayerView): Action | null {
    return reaction(view, this.rand, { lateCall: 1, catchChance: 0.9, jumpIn: 0.95, forgetUno: 0, smartSwap: true });
  }

  // -------------------------------------------------------------------------

  /** How urgently a seat must be stopped, by hand size. */
  private threat(view: PlayerView, seat: number): number {
    if (seat === view.me) return 0;
    const size = view.players[seat]!.handSize;
    return size <= 1 ? 12 : size <= 2 ? 7 : size <= 4 ? 2 : 0.5;
  }

  private scorePlay(view: PlayerView, card: Card, color: Color, swapWith?: number): number {
    const me = view.me;
    const n = view.players.length;
    const rest = view.hand.filter((c) => c.id !== card.id);
    if (rest.length === 0) return 1000;

    const next = seatFrom(view, me, 1);
    // Who is hit by the card, and who gets the next real turn.
    let victim: number | null = null;
    let following = next;
    let hitWeight = 0;
    switch (card.kind) {
      case 'skip':
        victim = next;
        following = seatFrom(view, me, 2);
        hitWeight = 1;
        break;
      case 'draw2':
        victim = next;
        following = seatFrom(view, me, 2);
        hitWeight = 1.6;
        break;
      case 'wild4':
        victim = next;
        following = seatFrom(view, me, 2);
        hitWeight = 2.2;
        break;
      case 'reverse':
        if (n === 2) {
          victim = next;
          following = me;
          hitWeight = 1;
        } else {
          following = seatFrom(view, me, 1, view.direction === 1 ? -1 : 1);
        }
        break;
      default:
        break;
    }

    let score = 0;
    const maxThreat = Math.max(...view.players.map((p) => this.threat(view, p.id)));

    // Keep wilds: they always play, ideally as the last card.
    if (card.color === null) score -= rest.length <= 1 ? 2 : this.w.keepWild - Math.min(maxThreat, 6);
    if (card.kind === 'wild4') score -= 1;

    // Hit whoever is closest to winning; avoid handing the turn to them.
    if (victim !== null) score += this.threat(view, victim) * hitWeight + hitWeight;
    if (card.kind === 'reverse' && n > 2) score += this.threat(view, next) - this.threat(view, following);
    score -= this.w.following * this.threat(view, following) * this.holdProbability(view, following, color);

    // Stay in a color we have plenty of.
    score += this.w.color * colorCounts(rest)[color];
    // Save action cards for when they matter, unless someone is close.
    if (card.kind !== 'number' && card.color !== null && maxThreat < 6) score -= this.w.saveActions;
    // Shed points when someone might go out soon.
    score += (cardPoints(card) / 20) * (maxThreat >= 7 ? this.w.shedPointsDanger : this.w.shedPoints);
    // 7-0: trading for a smaller hand is worth a lot (and takes a near-winner's hand away).
    if (swapWith !== undefined) score += 3 * (rest.length - view.players[swapWith]!.handSize) + this.threat(view, swapWith);
    return score;
  }

  /** Best color for a wild: one we hold, that the next player likely lacks. */
  private bestColor(view: PlayerView, hand: readonly Card[], following: number): Color {
    const counts = colorCounts(hand);
    let best: Color = 'red';
    let bestScore = -Infinity;
    for (const color of COLORS) {
      const score = 2 * counts[color] - 3 * this.holdProbability(view, following, color) + this.rand() * 0.01;
      if (score > bestScore) {
        bestScore = score;
        best = color;
      }
    }
    return best;
  }

  /** Estimated chance that `seat` holds at least one card of `color`. */
  private holdProbability(view: PlayerView, seat: number, color: Color): number {
    if (seat === view.me) return 1;
    if (this.lacks[seat]?.has(color)) return 0;
    const seen = colorCounts([...view.hand, ...view.discardPile]);
    const unseenTotal = FULL_DECK_SIZE - view.hand.length - view.discardPile.length;
    if (unseenTotal <= 0) return 0;
    const q = Math.max(0, FULL_DECK_COLORS[color] - seen[color]) / unseenTotal;
    return 1 - (1 - q) ** view.players[seat]!.handSize;
  }

  private shouldChallenge(view: PlayerView, wild4Player: number, previousColor: Color): boolean {
    const stats = this.challenges[wild4Player] ?? { guilty: 0, total: 0 };
    // How willing this player seems to bluff (prior: one bluff in three).
    const bluffiness = (stats.guilty + 1) / (stats.total + 3);
    const pBluff = bluffiness * this.holdProbability(view, wild4Player, previousColor);
    // Win: avoid 4, they take 4. Lose: 2 extra cards.
    return pBluff * 8 > (1 - pBluff) * 2;
  }

  private wantsToBluff(view: PlayerView): boolean {
    const next = seatFrom(view, view.me, 1);
    return view.players[next]!.handSize <= 2 && this.rand() < this.w.bluff;
  }
}
