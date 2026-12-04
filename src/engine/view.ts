import { COLORS, canPlay, isIdentical } from './deck.ts';
import type { Action, Card, Color, GameEvent, GameSettings, GameState } from './types.ts';

/** The phase as one player may see it: hides whether a Wild Draw 4 was a bluff, and others' drawn card. */
export type ViewPhase =
  | { type: 'play' }
  /** `cardId` is null unless you are the one who drew. */
  | { type: 'afterDraw'; cardId: number | null }
  | { type: 'chooseColor' }
  | { type: 'challenge'; wild4Player: number; previousColor: Color }
  | { type: 'roundOver'; winner: number; points: number }
  | { type: 'gameOver'; winner: number };

export interface PublicPlayer {
  id: number;
  name: string;
  handSize: number;
  score: number;
}

/** Everything one seat is allowed to know. Arrays are shared with the game state: do not modify. */
export interface PlayerView {
  me: number;
  hand: readonly Card[];
  players: readonly PublicPlayer[];
  /** Top card is last. */
  discardPile: readonly Card[];
  drawPileSize: number;
  currentColor: Color;
  currentPlayer: number;
  direction: 1 | -1;
  dealer: number;
  round: number;
  settings: Readonly<GameSettings>;
  phase: ViewPhase;
  unoVulnerable: number | null;
  /** Cards the current player must draw unless they stack (stacking rule). */
  pendingDraw: number;
}

export function createView(state: GameState, me: number): PlayerView {
  const self = state.players[me];
  if (!self) throw new RangeError(`No player at seat ${me}`);
  const p = state.phase;
  let phase: ViewPhase;
  if (p.type === 'challenge') phase = { type: 'challenge', wild4Player: p.wild4Player, previousColor: p.previousColor };
  else if (p.type === 'afterDraw') phase = { type: 'afterDraw', cardId: me === state.currentPlayer ? p.cardId : null };
  else phase = p;
  return {
    me,
    hand: self.hand,
    players: state.players.map((pl) => ({ id: pl.id, name: pl.name, handSize: pl.hand.length, score: pl.score })),
    discardPile: state.discardPile,
    drawPileSize: state.drawPile.length,
    currentColor: state.currentColor,
    currentPlayer: state.currentPlayer,
    direction: state.direction,
    dealer: state.dealer,
    round: state.round,
    settings: state.settings,
    phase,
    unoVulnerable: state.unoVulnerable,
    pendingDraw: state.pendingDraw,
  };
}

/** Hides the parts of an event that `viewer` should not see. */
export function redactEvent(event: GameEvent, viewer: number): GameEvent {
  if (event.type === 'cardsDrawn' && event.player !== viewer) return { ...event, cards: [] };
  if (event.type === 'wild4Challenged' && event.challenger !== viewer && event.target !== viewer) {
    return { ...event, revealedHand: [] };
  }
  return event;
}

/** Can `card` be played on the viewer's turn (ignoring the after-draw restriction)? */
export function isPlayableInView(view: PlayerView, card: Card): boolean {
  return canPlay(card, view.currentColor, view.discardPile.at(-1), view.pendingDraw);
}

/** Can the viewer jump in with `card` right now (jump-in rule, out of turn)? */
export function canJumpIn(view: PlayerView, card: Card): boolean {
  const phase = view.phase.type;
  return (
    view.settings.rules.jumpIn &&
    view.me !== view.currentPlayer &&
    (phase === 'play' || phase === 'afterDraw') &&
    isIdentical(card, view.discardPile.at(-1))
  );
}

/** Does playing `card` now need a swap target (7-0 rule)? */
export function needsSwapTarget(view: PlayerView, card: Card): boolean {
  return view.settings.rules.sevenO && card.kind === 'number' && card.value === 7 && view.hand.length > 1;
}

/** The actions available to the viewing player (see `legalActions`). */
export function legalActionsForView(view: PlayerView): Action[] {
  const { phase, me: player } = view;
  if (phase.type === 'gameOver') return [];
  if (phase.type === 'roundOver') return [{ type: 'nextRound' }];

  const actions: Action[] = [];
  if (view.unoVulnerable === player) {
    actions.push({ type: 'callUno', player });
  } else if (view.unoVulnerable !== null) {
    actions.push({ type: 'catchUno', player, target: view.unoVulnerable });
  }
  const uno = view.hand.length === 2;
  const playActions = (card: Card): Action[] => {
    if (card.color === null) return COLORS.map((color) => ({ type: 'play', player, cardId: card.id, color, uno }));
    if (needsSwapTarget(view, card)) {
      return view.players.filter((p) => p.id !== player).map((p) => ({ type: 'play', player, cardId: card.id, uno, target: p.id }));
    }
    return [{ type: 'play', player, cardId: card.id, uno }];
  };

  if (player !== view.currentPlayer) {
    for (const card of view.hand) if (canJumpIn(view, card)) actions.push(...playActions(card));
    return actions;
  }

  switch (phase.type) {
    case 'play':
      for (const card of view.hand) if (isPlayableInView(view, card)) actions.push(...playActions(card));
      actions.push({ type: 'draw', player });
      break;
    case 'afterDraw': {
      const card = view.hand.find((c) => c.id === phase.cardId);
      if (card) actions.push(...playActions(card));
      actions.push({ type: 'pass', player });
      break;
    }
    case 'chooseColor':
      for (const color of COLORS) actions.push({ type: 'chooseColor', player, color });
      break;
    case 'challenge':
      actions.push({ type: 'challenge', player }, { type: 'accept', player });
      break;
  }
  return actions;
}
