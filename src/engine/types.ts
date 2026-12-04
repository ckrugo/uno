export type Color = 'red' | 'yellow' | 'green' | 'blue';

export type ActionKind = 'skip' | 'reverse' | 'draw2';
export type WildKind = 'wild' | 'wild4';
export type CardKind = 'number' | ActionKind | WildKind;

/** A physical card. `id` is unique within the 108-card deck. */
export type Card =
  | { id: number; kind: 'number'; color: Color; value: number }
  | { id: number; kind: ActionKind; color: Color }
  | { id: number; kind: WildKind; color: null };

export interface PlayerConfig {
  name: string;
}

/** Optional house rules. All off by default (the standard rules). */
export interface HouseRules {
  /**
   * Draw 2 and Wild Draw 4 cards stack: instead of drawing, the victim may pass the
   * penalty on with a Draw 2 (on a Draw 2) or a Wild Draw 4 (on either). The first
   * player who can't (or won't) stack draws the total and misses their turn.
   * Wild Draw 4 can then be played at any time and is never challenged.
   */
  stacking: boolean;
  /** Drawing means drawing until you get a card you can play. */
  drawToMatch: boolean;
  /** Playing a 7 swaps hands with a player of your choice; playing a 0 passes every hand on in the direction of play. */
  sevenO: boolean;
  /** Anyone holding a card identical to the top card (same color and number/symbol) may play it out of turn; play continues from them. */
  jumpIn: boolean;
}

export const STANDARD_RULES: Readonly<HouseRules> = { stacking: false, drawToMatch: false, sevenO: false, jumpIn: false };

export interface GameConfig {
  players: PlayerConfig[];
  /** Seed for the shuffler. Same seed + same actions = same game. Random if omitted. */
  seed?: number;
  /** Cards dealt to each player. Default 7. */
  handSize?: number;
  /** First player to reach this many points wins the game. Default 500. */
  targetScore?: number;
  /** House rules to turn on. */
  rules?: Partial<HouseRules>;
}

export interface GameSettings {
  handSize: number;
  targetScore: number;
  rules: HouseRules;
}

export interface PlayerState {
  id: number;
  name: string;
  hand: Card[];
  score: number;
}

export type Phase =
  /** The current player must play a card or draw. */
  | { type: 'play' }
  /** The current player drew a playable card: play it or pass. */
  | { type: 'afterDraw'; cardId: number }
  /** A Wild was turned up to start the round: the current player names the color. */
  | { type: 'chooseColor' }
  /** A Wild Draw 4 was played; the current player (its victim) challenges or accepts. */
  | { type: 'challenge'; wild4Player: number; previousColor: Color; wasLegal: boolean }
  | { type: 'roundOver'; winner: number; points: number }
  | { type: 'gameOver'; winner: number };

export interface GameState {
  settings: GameSettings;
  players: PlayerState[];
  /** Top of the pile is the last element. */
  drawPile: Card[];
  /** Top of the pile is the last element. */
  discardPile: Card[];
  /** The color in play (differs from the top card's color after a wild). */
  currentColor: Color;
  currentPlayer: number;
  /** 1 = increasing seat index, -1 = decreasing. */
  direction: 1 | -1;
  dealer: number;
  round: number;
  phase: Phase;
  /**
   * A player who went down to one card without calling UNO. Any other player
   * may catch them until the next turn action; they may also still call it.
   */
  unoVulnerable: number | null;
  /** Cards the current player must draw unless they stack (stacking rule only). */
  pendingDraw: number;
  /** Shuffler state. */
  rng: number;
}

export type Action =
  /**
   * `color` is required for wild cards. `uno` calls UNO as the card is played.
   * `target` is the seat to swap hands with, required for a 7 under the 7-0 rule.
   * A player may play out of turn only to jump in (jump-in rule).
   */
  | { type: 'play'; player: number; cardId: number; color?: Color; uno?: boolean; target?: number }
  | { type: 'draw'; player: number }
  | { type: 'pass'; player: number }
  | { type: 'challenge'; player: number }
  | { type: 'accept'; player: number }
  | { type: 'chooseColor'; player: number; color: Color }
  | { type: 'callUno'; player: number }
  | { type: 'catchUno'; player: number; target: number }
  | { type: 'nextRound' };

/** `stack` is a stacked Draw 2 / Wild Draw 4 penalty. */
export type DrawReason = 'draw' | 'draw2' | 'wild4' | 'stack' | 'challenge' | 'unoPenalty';

export type GameEvent =
  | { type: 'roundStarted'; round: number; dealer: number }
  | { type: 'startCard'; card: Card }
  | { type: 'cardPlayed'; player: number; card: Card; color: Color }
  /** Comes just before the `cardPlayed` of a jump-in. */
  | { type: 'jumpedIn'; player: number }
  /** A stacked penalty grew (stacking rule). */
  | { type: 'drawStacked'; total: number; victim: number }
  /** 7-0 rule: a 7 swapped two hands. */
  | { type: 'handsSwapped'; player: number; target: number }
  /** 7-0 rule: a 0 passed every hand on to the next player in `direction`. */
  | { type: 'handsRotated'; direction: 1 | -1 }
  /** `cards` is empty in views of other players' draws; `count` is always set. */
  | { type: 'cardsDrawn'; player: number; count: number; cards: Card[]; reason: DrawReason }
  | { type: 'deckReshuffled'; count: number }
  | { type: 'turnSkipped'; player: number }
  | { type: 'directionReversed'; direction: 1 | -1 }
  | { type: 'turnPassed'; player: number }
  | { type: 'colorChosen'; player: number; color: Color }
  | { type: 'wild4Accepted'; player: number }
  /** `revealedHand` is shown only to the challenger (and its owner) in player views. */
  | { type: 'wild4Challenged'; challenger: number; target: number; guilty: boolean; revealedHand: Card[] }
  | { type: 'unoCalled'; player: number }
  | { type: 'unoCaught'; catcher: number; target: number }
  | { type: 'roundOver'; winner: number; points: number; scores: number[] }
  | { type: 'gameOver'; winner: number };

export interface ActionResult {
  state: GameState;
  events: GameEvent[];
}
