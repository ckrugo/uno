import { COLORS, DECK_SIZE, canPlay, cardPoints, createDeck, isIdentical } from './deck.ts';
import { shuffleInPlace } from './rng.ts';
import { createView, legalActionsForView } from './view.ts';
import type {
  Action,
  ActionResult,
  Card,
  Color,
  DrawReason,
  GameConfig,
  GameEvent,
  GameState,
  PlayerState,
} from './types.ts';
import { STANDARD_RULES } from './types.ts';

export class IllegalActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalActionError';
  }
}

const illegal = (message: string) => new IllegalActionError(message);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Creates a game and deals the first round. */
export function createGame(config: GameConfig): ActionResult {
  const n = config.players.length;
  if (n < 2 || n > 10) throw new RangeError('UNO needs 2 to 10 players');
  const handSize = config.handSize ?? 7;
  if (!Number.isInteger(handSize) || handSize < 1 || handSize * n >= DECK_SIZE - 8) {
    throw new RangeError(`Invalid hand size ${handSize} for ${n} players`);
  }
  const targetScore = config.targetScore ?? 500;
  if (!(targetScore > 0)) throw new RangeError('targetScore must be positive');

  const state: GameState = {
    settings: { handSize, targetScore, rules: { ...STANDARD_RULES, ...config.rules } },
    players: config.players.map((p, i) => ({ id: i, name: p.name, hand: [], score: 0 })),
    drawPile: [],
    discardPile: [],
    currentColor: 'red',
    currentPlayer: 0,
    direction: 1,
    // The dealer is the last seat, so seat 0 plays first in round 1.
    dealer: n - 1,
    round: 0,
    phase: { type: 'play' },
    unoVulnerable: null,
    pendingDraw: 0,
    rng: (config.seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0,
  };
  const events: GameEvent[] = [];
  startRound(state, events);
  return { state, events };
}

/**
 * Applies an action and returns the new state plus what happened.
 * Never mutates `state`. Throws IllegalActionError if the action is not allowed.
 */
export function applyAction(state: GameState, action: Action): ActionResult {
  const s = cloneState(state);
  const events: GameEvent[] = [];

  if (action.type !== 'nextRound') playerAt(s, action.player);
  if (action.type !== 'nextRound' && isOver(s)) throw illegal('The round is over');

  switch (action.type) {
    case 'play':
      play(s, action, events);
      break;
    case 'draw':
      draw(s, action.player, events);
      break;
    case 'pass':
      requireTurn(s, action.player);
      if (s.phase.type !== 'afterDraw') throw illegal('You can only pass after drawing a playable card');
      s.unoVulnerable = null;
      events.push({ type: 'turnPassed', player: action.player });
      advance(s, 0);
      break;
    case 'accept':
    case 'challenge':
      resolveWild4(s, action.player, action.type === 'challenge', events);
      break;
    case 'chooseColor':
      requireTurn(s, action.player);
      if (s.phase.type !== 'chooseColor') throw illegal('No color to choose right now');
      requireColor(action.color);
      s.unoVulnerable = null;
      s.currentColor = action.color;
      s.phase = { type: 'play' };
      events.push({ type: 'colorChosen', player: action.player, color: action.color });
      break;
    case 'callUno':
      if (s.unoVulnerable !== action.player) throw illegal('Nothing to call UNO for');
      s.unoVulnerable = null;
      events.push({ type: 'unoCalled', player: action.player });
      break;
    case 'catchUno':
      playerAt(s, action.target);
      if (action.target === action.player) throw illegal('You cannot catch yourself');
      if (s.unoVulnerable !== action.target) throw illegal('That player cannot be caught');
      s.unoVulnerable = null;
      events.push({ type: 'unoCaught', catcher: action.player, target: action.target });
      drawCards(s, action.target, 2, 'unoPenalty', events);
      break;
    case 'nextRound':
      if (s.phase.type !== 'roundOver') throw illegal('The round is not over');
      s.dealer = (s.dealer + 1) % s.players.length;
      startRound(s, events);
      break;
    default:
      assertNever(action);
  }
  return { state: s, events };
}

/**
 * Copies a state for modification. Cards are never mutated, so they are shared;
 * only the containers are copied.
 */
export function cloneState(state: GameState): GameState {
  return {
    ...state,
    settings: { ...state.settings },
    players: state.players.map((p) => ({ ...p, hand: [...p.hand] })),
    drawPile: [...state.drawPile],
    discardPile: [...state.discardPile],
    phase: { ...state.phase },
  };
}

/**
 * Can `card` be played on the current discard pile on its owner's turn?
 * (Wild Draw 4 is always allowed; see `phase.wasLegal`.)
 */
export function isPlayable(state: GameState, card: Card): boolean {
  return canPlay(card, state.currentColor, state.discardPile.at(-1), state.pendingDraw);
}

/**
 * Every action `player` may take now, including out-of-turn UNO calls and catches.
 * Wild cards appear once per color. Plays that leave one card have `uno: true`.
 */
export function legalActions(state: GameState, player: number): Action[] {
  return legalActionsForView(createView(state, player));
}

/** Seat index `steps` places from `from` in the current direction. */
export function nextPlayer(state: GameState, from: number = state.currentPlayer, steps = 1): number {
  const n = state.players.length;
  return (((from + state.direction * steps) % n) + n) % n;
}

// ---------------------------------------------------------------------------
// Round setup
// ---------------------------------------------------------------------------

function startRound(s: GameState, events: GameEvent[]): void {
  const n = s.players.length;
  s.round += 1;
  s.direction = 1;
  s.unoVulnerable = null;
  s.pendingDraw = 0;
  s.phase = { type: 'play' };

  const deck = createDeck();
  shuffleInPlace(s, deck);
  for (const p of s.players) p.hand = [];
  for (let r = 0; r < s.settings.handSize; r++) {
    for (let i = 1; i <= n; i++) playerAt(s, (s.dealer + i) % n).hand.push(deck.pop()!);
  }
  s.drawPile = deck;
  s.discardPile = [];
  s.currentPlayer = (s.dealer + 1) % n;
  events.push({ type: 'roundStarted', round: s.round, dealer: s.dealer });

  // A Wild Draw 4 can't start play: put it back and reshuffle.
  let card = s.drawPile.pop()!;
  while (card.kind === 'wild4') {
    s.drawPile.push(card);
    shuffleInPlace(s, s.drawPile);
    card = s.drawPile.pop()!;
  }
  applyStartCard(s, card, events);
}

/** Turns `card` up to start the round and applies its effect. Exported for tests. */
export function applyStartCard(s: GameState, card: Card, events: GameEvent[]): void {
  s.discardPile.push(card);
  events.push({ type: 'startCard', card });
  if (card.color !== null) s.currentColor = card.color;

  switch (card.kind) {
    case 'number':
      break;
    case 'skip':
      events.push({ type: 'turnSkipped', player: s.currentPlayer });
      advance(s, 0);
      break;
    case 'reverse':
      // The dealer plays first, and play goes the other way.
      s.direction = -1;
      events.push({ type: 'directionReversed', direction: -1 });
      s.currentPlayer = s.dealer;
      break;
    case 'draw2':
      drawCards(s, s.currentPlayer, 2, 'draw2', events);
      events.push({ type: 'turnSkipped', player: s.currentPlayer });
      advance(s, 0);
      break;
    case 'wild':
      s.phase = { type: 'chooseColor' };
      break;
    case 'wild4':
      throw new Error('A Wild Draw 4 cannot be the start card');
  }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function play(s: GameState, a: Extract<Action, { type: 'play' }>, events: GameEvent[]): void {
  const rules = s.settings.rules;
  const phase = s.phase;
  const player = playerAt(s, a.player);
  const index = player.hand.findIndex((c) => c.id === a.cardId);
  const card = player.hand[index];
  const jumping = a.player !== s.currentPlayer;

  if (jumping) {
    if (!rules.jumpIn) throw illegal(`It is not player ${a.player}'s turn`);
    if (phase.type !== 'play' && phase.type !== 'afterDraw') throw illegal(`You cannot jump in now (${phase.type})`);
    if (!card) throw illegal(`Card ${a.cardId} is not in your hand`);
    if (!isIdentical(card, s.discardPile.at(-1))) throw illegal('You can only jump in with a card identical to the top card');
  } else {
    if (phase.type !== 'play' && phase.type !== 'afterDraw') throw illegal(`You cannot play a card now (${phase.type})`);
    if (phase.type === 'afterDraw' && phase.cardId !== a.cardId) {
      throw illegal('After drawing, only the drawn card may be played');
    }
    if (!card) throw illegal(`Card ${a.cardId} is not in your hand`);
    if (!isPlayable(s, card)) {
      throw illegal(s.pendingDraw > 0 ? 'Stack a draw card or take the cards' : 'That card does not match the color or symbol in play');
    }
  }

  let color: Color;
  if (card.color === null) {
    if (a.color === undefined) throw illegal('Choose a color for the wild card');
    requireColor(a.color);
    color = a.color;
  } else {
    color = card.color;
  }

  // 7-0: a 7 (other than your last card) swaps hands with someone.
  const swapping = rules.sevenO && card.kind === 'number' && card.value === 7 && player.hand.length > 1;
  if (swapping) {
    if (a.target === undefined || a.target === a.player) throw illegal('Choose a player to swap hands with');
    playerAt(s, a.target);
  } else if (a.target !== undefined) {
    throw illegal('Only a 7 swaps hands (7-0 rule)');
  }

  s.unoVulnerable = null;
  if (jumping) {
    events.push({ type: 'jumpedIn', player: a.player });
    s.currentPlayer = a.player;
  }
  const previousColor = s.currentColor;
  // A Wild Draw 4 is only legal if you hold no card of the color in play.
  const wasLegal = card.kind !== 'wild4' || !player.hand.some((c) => c.id !== card.id && c.color === previousColor);

  player.hand.splice(index, 1);
  s.discardPile.push(card);
  s.currentColor = color;
  events.push({ type: 'cardPlayed', player: a.player, card, color });

  if (player.hand.length === 1) {
    if (a.uno) events.push({ type: 'unoCalled', player: a.player });
    else s.unoVulnerable = a.player;
  }

  const next = nextPlayer(s, a.player);
  const penalty = card.kind === 'draw2' ? 2 : card.kind === 'wild4' ? 4 : 0;
  if (rules.stacking) s.pendingDraw += penalty;
  if (player.hand.length === 0) {
    // A final Draw 2 / Wild Draw 4 still makes the next player draw; those cards count for scoring.
    if (rules.stacking && s.pendingDraw > 0) drawCards(s, next, s.pendingDraw, 'stack', events);
    else if (card.kind === 'draw2' || card.kind === 'wild4') drawCards(s, next, penalty, card.kind, events);
    s.pendingDraw = 0;
    endRound(s, a.player, events);
    return;
  }

  if (swapping) {
    const target = playerAt(s, a.target!);
    [player.hand, target.hand] = [target.hand, player.hand];
    s.unoVulnerable = null;
    events.push({ type: 'handsSwapped', player: a.player, target: target.id });
  } else if (rules.sevenO && card.kind === 'number' && card.value === 0) {
    const hands = s.players.map((p) => p.hand);
    s.players.forEach((_, i) => (playerAt(s, nextPlayer(s, i)).hand = hands[i]!));
    s.unoVulnerable = null;
    events.push({ type: 'handsRotated', direction: s.direction });
  }

  switch (card.kind) {
    case 'number':
    case 'wild':
      advance(s, 0);
      break;
    case 'skip':
      events.push({ type: 'turnSkipped', player: next });
      advance(s, 1);
      break;
    case 'reverse':
      s.direction = s.direction === 1 ? -1 : 1;
      events.push({ type: 'directionReversed', direction: s.direction });
      // With two players, Reverse acts like Skip.
      advance(s, s.players.length === 2 ? 1 : 0);
      break;
    case 'draw2':
      if (rules.stacking) {
        events.push({ type: 'drawStacked', total: s.pendingDraw, victim: next });
        advance(s, 0);
        break;
      }
      drawCards(s, next, 2, 'draw2', events);
      events.push({ type: 'turnSkipped', player: next });
      advance(s, 1);
      break;
    case 'wild4':
      if (rules.stacking) {
        events.push({ type: 'drawStacked', total: s.pendingDraw, victim: next });
        advance(s, 0);
        break;
      }
      s.currentPlayer = next;
      s.phase = { type: 'challenge', wild4Player: a.player, previousColor, wasLegal };
      break;
  }
}

function draw(s: GameState, playerIndex: number, events: GameEvent[]): void {
  requireTurn(s, playerIndex);
  if (s.phase.type !== 'play') throw illegal(`You cannot draw now (${s.phase.type})`);
  s.unoVulnerable = null;
  if (s.pendingDraw > 0) {
    // Not stacking: take the whole penalty and lose the turn.
    const total = s.pendingDraw;
    s.pendingDraw = 0;
    drawCards(s, playerIndex, total, 'stack', events);
    events.push({ type: 'turnSkipped', player: playerIndex });
    advance(s, 0);
    return;
  }
  const drawn = s.settings.rules.drawToMatch
    ? drawCards(s, playerIndex, Infinity, 'draw', events, (c) => isPlayable(s, c))
    : drawCards(s, playerIndex, 1, 'draw', events);
  const card = drawn.at(-1);
  if (card && isPlayable(s, card)) {
    s.phase = { type: 'afterDraw', cardId: card.id };
  } else {
    events.push({ type: 'turnPassed', player: playerIndex });
    advance(s, 0);
  }
}

function resolveWild4(s: GameState, victim: number, challenge: boolean, events: GameEvent[]): void {
  requireTurn(s, victim);
  const phase = s.phase;
  if (phase.type !== 'challenge') throw illegal('There is no Wild Draw 4 to respond to');
  s.unoVulnerable = null;

  if (!challenge) {
    events.push({ type: 'wild4Accepted', player: victim });
    drawCards(s, victim, 4, 'wild4', events);
    events.push({ type: 'turnSkipped', player: victim });
    advance(s, 0);
    return;
  }

  const guilty = !phase.wasLegal;
  events.push({
    type: 'wild4Challenged',
    challenger: victim,
    target: phase.wild4Player,
    guilty,
    revealedHand: [...playerAt(s, phase.wild4Player).hand],
  });
  if (guilty) {
    // The bluffer draws 4 instead, and the challenger takes their turn.
    drawCards(s, phase.wild4Player, 4, 'challenge', events);
    s.phase = { type: 'play' };
  } else {
    // A failed challenge costs 6 cards and the turn.
    drawCards(s, victim, 6, 'challenge', events);
    events.push({ type: 'turnSkipped', player: victim });
    advance(s, 0);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Moves the turn on from the current player, skipping `skips` players. */
function advance(s: GameState, skips: number): void {
  s.currentPlayer = nextPlayer(s, s.currentPlayer, 1 + skips);
  s.phase = { type: 'play' };
}

/**
 * Draws up to `count` cards (stopping early after a card that satisfies `until`),
 * reshuffling the discard pile if needed. Returns the cards drawn.
 */
function drawCards(
  s: GameState,
  playerIndex: number,
  count: number,
  reason: DrawReason,
  events: GameEvent[],
  until?: (card: Card) => boolean,
): Card[] {
  const drawn: Card[] = [];
  while (drawn.length < count) {
    if (s.drawPile.length === 0 && !reshuffleDiscards(s, events)) break;
    const card = s.drawPile.pop()!;
    drawn.push(card);
    if (until?.(card)) break;
  }
  playerAt(s, playerIndex).hand.push(...drawn);
  events.push({ type: 'cardsDrawn', player: playerIndex, count: drawn.length, cards: drawn, reason });
  return drawn;
}

/** Shuffles all but the top discard back into the draw pile. Returns false if there was nothing to shuffle. */
function reshuffleDiscards(s: GameState, events: GameEvent[]): boolean {
  if (s.discardPile.length <= 1) return false;
  const top = s.discardPile.pop()!;
  s.drawPile = s.discardPile;
  s.discardPile = [top];
  shuffleInPlace(s, s.drawPile);
  events.push({ type: 'deckReshuffled', count: s.drawPile.length });
  return true;
}

function endRound(s: GameState, winner: number, events: GameEvent[]): void {
  let points = 0;
  for (const p of s.players) {
    if (p.id !== winner) for (const c of p.hand) points += cardPoints(c);
  }
  const w = playerAt(s, winner);
  w.score += points;
  s.unoVulnerable = null;
  events.push({ type: 'roundOver', winner, points, scores: s.players.map((p) => p.score) });
  if (w.score >= s.settings.targetScore) {
    s.phase = { type: 'gameOver', winner };
    events.push({ type: 'gameOver', winner });
  } else {
    s.phase = { type: 'roundOver', winner, points };
  }
}

function isOver(s: GameState): boolean {
  return s.phase.type === 'roundOver' || s.phase.type === 'gameOver';
}

function playerAt(s: GameState, index: number): PlayerState {
  const p = s.players[index];
  if (!p) throw illegal(`No player at seat ${index}`);
  return p;
}

function requireTurn(s: GameState, player: number): void {
  if (s.currentPlayer !== player) throw illegal(`It is not player ${player}'s turn`);
}

function requireColor(color: Color): void {
  if (!COLORS.includes(color)) throw illegal(`Unknown color "${color}"`);
}

function assertNever(x: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(x)}`);
}
