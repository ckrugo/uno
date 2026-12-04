import { createAi, type AiPlayer, type Difficulty } from '../ai/index.ts';
import {
  IllegalActionError,
  applyAction,
  canJumpIn,
  createGame,
  createView,
  isPlayableInView,
  redactEvent,
  type Action,
  type Color,
  type GameEvent,
  type GameState,
  type HouseRules,
  type PlayerView,
} from '../engine/index.ts';

export type SeatConfig = { name: string; type: 'human' } | { name: string; type: 'ai'; difficulty: Difficulty };

export interface ControllerOptions {
  seats: SeatConfig[];
  seed?: number;
  targetScore?: number;
  rules?: Partial<HouseRules>;
  /** Multiplies every pause and AI reaction time: below 1 is faster, above 1 slower. Default 1. */
  speed?: number;
  /** Pause before an AI acts, in ms. */
  thinkMs?: number;
  /** When someone forgot UNO, how long to wait for a catch before the next AI acts, in ms. */
  reactionMs?: number;
  /** Source of randomness for AI reaction times. */
  random?: () => number;
}

export interface ControllerHooks {
  /** Show what happened (e.g. animate it). The screen still shows `before`; resolve when done. */
  present(events: readonly GameEvent[], before: GameState, after: GameState): Promise<void>;
  /** Redraw from the controller's current state. */
  update(): void;
}

/** How long each AI level takes to call or catch an UNO, in ms (min, max). */
const REACTION_TIMES: Record<Difficulty, [number, number]> = {
  easy: [1300, 2400],
  medium: [900, 1700],
  hard: [700, 1300],
};

/** How long each AI level takes to jump in, in ms (min, max). Often quicker than the next player. */
const JUMP_IN_TIMES: Record<Difficulty, [number, number]> = {
  easy: [700, 1500],
  medium: [450, 1100],
  hard: [300, 800],
};

export interface RoundResult {
  round: number;
  winner: number;
  points: number;
  /** Everyone's total after the round. */
  scores: number[];
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs a game for the screen: applies actions one at a time, lets the view animate them,
 * plays AI turns at a human pace, and gives everyone a chance to catch a forgotten UNO.
 * No DOM code lives here.
 */
export class GameController {
  state: GameState;
  readonly seats: readonly SeatConfig[];
  /** The human seats, in seat order. */
  readonly humans: readonly number[];
  /** The seat whose cards the screen shows (changes hands in pass-and-play). */
  viewer: number;
  /**
   * Pass-and-play: the screen is covered until the human whose turn it is
   * confirms they have the device. Null when no handoff is needed.
   */
  handoffTo: number | null = null;
  /** Results of the rounds played so far. */
  readonly history: RoundResult[] = [];
  /** The human pressed UNO before playing their second-to-last card. */
  unoArmed = false;
  /** An action is being applied/animated. */
  busy = false;

  private readonly ais: (AiPlayer | null)[];
  private readonly hooks: ControllerHooks;
  private readonly thinkMs: number;
  private readonly reactionMs: number;
  /** Pace multiplier (1 = normal). */
  readonly speed: number;
  private readonly random: () => number;
  private queue: Promise<unknown> = Promise.resolve();
  private changeListeners: (() => void)[] = [];
  private windowToken = 0;
  private stopped = false;
  private initialEvents: GameEvent[];

  constructor(options: ControllerOptions, hooks: ControllerHooks) {
    const humans = options.seats.flatMap((s, i) => (s.type === 'human' ? [i] : []));
    if (humans.length === 0) throw new Error('Need at least one human seat');
    this.seats = options.seats;
    this.humans = humans;
    this.viewer = humans[0]!;
    this.hooks = hooks;
    this.speed = options.speed ?? 1;
    this.thinkMs = (options.thinkMs ?? 650) * this.speed;
    this.reactionMs = (options.reactionMs ?? 1800) * this.speed;
    this.random = options.random ?? Math.random;
    const seed = options.seed ?? Math.floor(Math.random() * 2 ** 32);
    this.ais = options.seats.map((s, i) => (s.type === 'ai' ? createAi(s.difficulty, seed + 101 * (i + 1)) : null));
    const { state, events } = createGame({
      players: options.seats.map((s) => ({ name: s.name })),
      seed,
      targetScore: options.targetScore,
      rules: options.rules,
    });
    this.state = state;
    this.initialEvents = events;
    this.broadcast(events);
  }

  /** Shows the opening deal, then runs AI turns until the game ends or `stop()` is called. */
  async start(): Promise<void> {
    this.busy = true;
    try {
      await this.hooks.present(this.initialEvents, this.state, this.state);
    } finally {
      this.busy = false;
    }
    this.checkHandoff();
    this.hooks.update();
    this.scheduleReactions();
    await this.run();
  }

  stop(): void {
    this.stopped = true;
    this.notifyChange();
  }

  /** What the viewing seat is allowed to see. */
  get view(): PlayerView {
    return createView(this.state, this.viewer);
  }

  /** More than one human shares the screen. */
  get passAndPlay(): boolean {
    return this.humans.length > 1;
  }

  /** It is some human's turn (the AIs wait). */
  isHumanTurn(): boolean {
    const p = this.state.phase.type;
    return p !== 'roundOver' && p !== 'gameOver' && this.seats[this.state.currentPlayer]?.type === 'human';
  }

  /** It is the viewing human's turn, and they have the screen. */
  isMyTurn(): boolean {
    return this.isHumanTurn() && this.state.currentPlayer === this.viewer && this.handoffTo === null;
  }

  /** Pass-and-play: the viewer's cards are hidden while it is not their turn. */
  handHidden(): boolean {
    return this.passAndPlay && (this.handoffTo !== null || this.state.currentPlayer !== this.viewer || !this.isHumanTurn());
  }

  /** The human named by `handoffTo` has the device: show their cards. */
  confirmHandoff(): void {
    if (this.handoffTo === null) return;
    this.viewer = this.handoffTo;
    this.handoffTo = null;
    this.unoArmed = false;
    this.hooks.update();
    this.notifyChange();
  }

  difficultyOf(seat: number): Difficulty | null {
    const s = this.seats[seat];
    return s?.type === 'ai' ? s.difficulty : null;
  }

  // ---------------------------------------------------------------------------
  // Human input. Each returns whether the action was accepted.
  // ---------------------------------------------------------------------------

  /** Plays a card on your turn, or jumps in with it. `target` is who a 7 swaps with (7-0 rule). */
  playCard(cardId: number, color?: Color, target?: number): Promise<boolean> {
    if (this.handoffTo !== null) return Promise.resolve(false);
    const h = this.viewer;
    const uno = this.unoArmed && this.view.hand.length === 2;
    const action: Action = { type: 'play', player: h, cardId, uno };
    if (color !== undefined) action.color = color;
    if (target !== undefined) action.target = target;
    return this.perform(action);
  }

  /** Can the viewer jump in with this card right now? */
  canJumpIn(cardId: number): boolean {
    const view = this.view;
    const card = view.hand.find((c) => c.id === cardId);
    return !!card && !this.handHidden() && canJumpIn(view, card);
  }

  draw(): Promise<boolean> {
    return this.mine({ type: 'draw', player: this.viewer });
  }

  /** Keep the card just drawn. */
  pass(): Promise<boolean> {
    return this.mine({ type: 'pass', player: this.viewer });
  }

  respondToWild4(challenge: boolean): Promise<boolean> {
    return this.mine({ type: challenge ? 'challenge' : 'accept', player: this.viewer });
  }

  chooseColor(color: Color): Promise<boolean> {
    return this.mine({ type: 'chooseColor', player: this.viewer, color });
  }

  /** The UNO button: calls it late if you forgot, or arms it for your next play when you hold two cards. */
  pressUno(): Promise<boolean> {
    if (this.state.unoVulnerable === this.viewer) return this.perform({ type: 'callUno', player: this.viewer });
    if (this.canArmUno()) {
      this.unoArmed = !this.unoArmed;
      this.hooks.update();
      return Promise.resolve(true);
    }
    return Promise.resolve(false);
  }

  /** You hold two cards and can play one of them now (on your turn, or by jumping in). */
  canArmUno(): boolean {
    const view = this.view;
    if (view.hand.length !== 2 || this.handoffTo !== null) return false;
    if (!this.isMyTurn()) return view.hand.some((c) => this.canJumpIn(c.id));
    if (view.phase.type === 'afterDraw') return true;
    return view.phase.type === 'play' && view.hand.some((c) => isPlayableInView(view, c));
  }

  catchUno(target: number): Promise<boolean> {
    return this.perform({ type: 'catchUno', player: this.viewer, target });
  }

  nextRound(): Promise<boolean> {
    return this.perform({ type: 'nextRound' });
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  /** A turn action by the viewer: refused while the screen is waiting for a handoff. */
  private mine(action: Action): Promise<boolean> {
    return this.handoffTo !== null ? Promise.resolve(false) : this.perform(action);
  }

  /** Pass-and-play: cover the screen when a different human is up. */
  private checkHandoff(): void {
    if (this.passAndPlay && this.isHumanTurn() && this.state.currentPlayer !== this.viewer) this.handoffTo = this.state.currentPlayer;
  }

  /**
   * Applies actions one at a time, in order. Illegal actions are ignored (resolve false).
   * With `expected`, the action is dropped if anything else happened first.
   */
  private perform(action: Action, expected?: GameState): Promise<boolean> {
    const run = async (): Promise<boolean> => {
      if (this.stopped || (expected && this.state !== expected)) return false;
      let result;
      try {
        result = applyAction(this.state, action);
      } catch (e) {
        if (e instanceof IllegalActionError) return false;
        throw e;
      }
      const before = this.state;
      this.busy = true;
      this.hooks.update();
      this.broadcast(result.events);
      for (const e of result.events) {
        if (e.type === 'roundOver') this.history.push({ round: before.round, winner: e.winner, points: e.points, scores: e.scores });
      }
      try {
        await this.hooks.present(result.events, before, result.state);
      } finally {
        this.state = result.state;
        this.busy = false;
        this.checkHandoff();
        if (!this.canArmUno()) this.unoArmed = false;
      }
      this.hooks.update();
      this.scheduleReactions();
      this.notifyChange();
      return true;
    };
    const next = this.queue.then(run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private broadcast(events: GameEvent[]): void {
    this.ais.forEach((ai, seat) => {
      ai?.observe(
        events.map((e) => redactEvent(e, seat)),
        createView(this.state, seat),
      );
    });
  }

  /** The AI turn loop. Waits for the human whenever it is their move. */
  private async run(): Promise<void> {
    while (!this.stopped) {
      const s = this.state;
      const phase = s.phase.type;
      if (phase === 'gameOver') return;
      if (phase === 'roundOver' || this.isHumanTurn() || this.busy) {
        await this.waitForChange();
        continue;
      }
      // Give everyone a moment to catch a forgotten UNO before the next AI moves on.
      if (s.unoVulnerable !== null) await this.waitForChange(this.reactionMs);
      if (this.state !== s || this.stopped) continue;
      // Follow-up decisions (keep a drawn card, pick a color, answer a Wild Draw 4) are quicker.
      // Meanwhile others may jump in (scheduled in scheduleReactions).
      await sleep(phase === 'play' ? this.thinkMs : this.thinkMs * 0.4);
      if (this.state !== s || this.stopped || this.busy) continue;
      const seat = s.currentPlayer;
      const ai = this.ais[seat];
      if (!ai) continue;
      const action = ai.chooseAction(createView(s, seat));
      // Someone may jump in while this is queued; then the move no longer applies and is dropped.
      if (!(await this.perform(action, s)) && this.state === s && !this.stopped) {
        throw new Error(`AI at seat ${seat} chose an illegal action: ${JSON.stringify(action)}`);
      }
    }
  }

  /**
   * After every change, AIs get a chance to react (call or catch a forgotten UNO, or jump in)
   * after a human-like delay. A reaction is dropped if anything else happens first.
   */
  private scheduleReactions(): void {
    const state = this.state;
    const token = ++this.windowToken;
    if (state.unoVulnerable === null && !state.settings.rules.jumpIn) return;
    this.ais.forEach((ai, seat) => {
      if (!ai) return;
      const reaction = ai.react(createView(state, seat));
      if (!reaction) return;
      const [min, max] = (reaction.type === 'play' ? JUMP_IN_TIMES : REACTION_TIMES)[ai.difficulty];
      setTimeout(
        () => {
          if (this.windowToken === token && this.state === state && !this.stopped) void this.perform(reaction, state);
        },
        (min + this.random() * (max - min)) * this.speed,
      );
    });
  }

  /** Resolves on the next state change, or after `timeoutMs` if given. */
  private waitForChange(timeoutMs?: number): Promise<void> {
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = () => {
        if (timer) clearTimeout(timer);
        this.changeListeners = this.changeListeners.filter((l) => l !== done);
        resolve();
      };
      this.changeListeners.push(done);
      if (timeoutMs !== undefined) timer = setTimeout(done, timeoutMs);
    });
  }

  private notifyChange(): void {
    for (const listener of [...this.changeListeners]) listener();
  }
}
