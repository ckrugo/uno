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

export interface GameConfig {
  players: PlayerConfig[];
  /** Seed for the shuffler. Same seed + same actions = same game. Random if omitted. */
  seed?: number;
  /** Cards dealt to each player. Default 7. */
  handSize?: number;
  /** First player to reach this many points wins the game. Default 500. */
  targetScore?: number;
}

export interface GameSettings {
  handSize: number;
  targetScore: number;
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
  /** Shuffler state. */
  rng: number;
}

export type Action =
  /** `color` is required for wild cards. `uno` calls UNO as the card is played. */
  | { type: 'play'; player: number; cardId: number; color?: Color; uno?: boolean }
  | { type: 'draw'; player: number }
  | { type: 'pass'; player: number }
  | { type: 'challenge'; player: number }
  | { type: 'accept'; player: number }
  | { type: 'chooseColor'; player: number; color: Color }
  | { type: 'callUno'; player: number }
  | { type: 'catchUno'; player: number; target: number }
  | { type: 'nextRound' };

export type DrawReason = 'draw' | 'draw2' | 'wild4' | 'challenge' | 'unoPenalty';

export type GameEvent =
  | { type: 'roundStarted'; round: number; dealer: number }
  | { type: 'startCard'; card: Card }
  | { type: 'cardPlayed'; player: number; card: Card; color: Color }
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
