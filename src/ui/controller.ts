import { createAi, type AiPlayer, type Difficulty } from '../ai/index.ts';
import {
  IllegalActionError,
  applyAction,
  createGame,
  createView,
  isPlayableInView,
  redactEvent,
  type Action,
  type Color,
  type GameEvent,
  type GameState,
  type PlayerView,
} from '../engine/index.ts';

export type SeatConfig = { name: string; type: 'human' } | { name: string; type: 'ai'; difficulty: Difficulty };

export interface ControllerOptions {
  seats: SeatConfig[];
  seed?: number;
  targetScore?: number;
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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs a game for the screen: applies actions one at a time, lets the view animate them,
 * plays AI turns at a human pace, and gives everyone a chance to catch a forgotten UNO.
 * No DOM code lives here.
 */
export class GameController {
  state: GameState;
  readonly seats: readonly SeatConfig[];
  /** The seat whose cards the screen shows. */
  readonly humanSeat: number;
  /** The human pressed UNO before playing their second-to-last card. */
  unoArmed = false;
  /** An action is being applied/animated. */
  busy = false;

  private readonly ais: (AiPlayer | null)[];
  private readonly hooks: ControllerHooks;
  private readonly thinkMs: number;
  private readonly reactionMs: number;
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
    this.humanSeat = humans[0]!;
    this.hooks = hooks;
    this.thinkMs = options.thinkMs ?? 650;
    this.reactionMs = options.reactionMs ?? 1800;
    this.random = options.random ?? Math.random;
    const seed = options.seed ?? Math.floor(Math.random() * 2 ** 32);
    this.ais = options.seats.map((s, i) => (s.type === 'ai' ? createAi(s.difficulty, seed + 101 * (i + 1)) : null));
    const { state, events } = createGame({
      players: options.seats.map((s) => ({ name: s.name })),
      seed,
      targetScore: options.targetScore,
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
    this.hooks.update();
    await this.run();
  }

  stop(): void {
    this.stopped = true;
    this.notifyChange();
  }

  /** What the human seat is allowed to see. */
  get view(): PlayerView {
    return createView(this.state, this.humanSeat);
  }

  isHumanTurn(): boolean {
    const p = this.state.phase.type;
    return p !== 'roundOver' && p !== 'gameOver' && this.seats[this.state.currentPlayer]?.type === 'human';
  }

  difficultyOf(seat: number): Difficulty | null {
    const s = this.seats[seat];
    return s?.type === 'ai' ? s.difficulty : null;
  }

  // ---------------------------------------------------------------------------
  // Human input. Each returns whether the action was accepted.
  // ---------------------------------------------------------------------------

  playCard(cardId: number, color?: Color): Promise<boolean> {
    const h = this.humanSeat;
    const uno = this.unoArmed && this.view.hand.length === 2;
    return this.perform({ type: 'play', player: h, cardId, color, uno });
  }

  draw(): Promise<boolean> {
    return this.perform({ type: 'draw', player: this.humanSeat });
  }

  /** Keep the card just drawn. */
  pass(): Promise<boolean> {
    return this.perform({ type: 'pass', player: this.humanSeat });
  }

  respondToWild4(challenge: boolean): Promise<boolean> {
    return this.perform({ type: challenge ? 'challenge' : 'accept', player: this.humanSeat });
  }

  chooseColor(color: Color): Promise<boolean> {
    return this.perform({ type: 'chooseColor', player: this.humanSeat, color });
  }

  /** The UNO button: calls it late if you forgot, or arms it for your next play when you hold two cards. */
  pressUno(): Promise<boolean> {
    if (this.state.unoVulnerable === this.humanSeat) return this.perform({ type: 'callUno', player: this.humanSeat });
    if (this.canArmUno()) {
      this.unoArmed = !this.unoArmed;
      this.hooks.update();
      return Promise.resolve(true);
    }
    return Promise.resolve(false);
  }

  /** You hold two cards and can play one of them now. */
  canArmUno(): boolean {
    if (!this.isHumanTurn() || this.view.hand.length !== 2) return false;
    const view = this.view;
    if (view.phase.type === 'afterDraw') return true;
    return view.phase.type === 'play' && view.hand.some((c) => isPlayableInView(view, c));
  }

  catchUno(target: number): Promise<boolean> {
    return this.perform({ type: 'catchUno', player: this.humanSeat, target });
  }

  nextRound(): Promise<boolean> {
    return this.perform({ type: 'nextRound' });
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  /** Applies actions one at a time, in order. Illegal actions are ignored (resolve false). */
  private perform(action: Action): Promise<boolean> {
    const run = async (): Promise<boolean> => {
      if (this.stopped) return false;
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
      try {
        await this.hooks.present(result.events, before, result.state);
      } finally {
        this.state = result.state;
        this.busy = false;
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
      await sleep(phase === 'play' ? this.thinkMs : this.thinkMs * 0.4);
      if (this.state !== s || this.stopped) continue;
      const seat = s.currentPlayer;
      const ai = this.ais[seat];
      if (!ai) continue;
      const action = ai.chooseAction(createView(s, seat));
      if (!(await this.perform(action))) throw new Error(`AI at seat ${seat} chose an illegal action: ${JSON.stringify(action)}`);
    }
  }

  /** AIs (and the forgetful player) get a chance to react, after a human-like delay. */
  private scheduleReactions(): void {
    const target = this.state.unoVulnerable;
    if (target === null) return;
    const token = ++this.windowToken;
    this.ais.forEach((ai, seat) => {
      if (!ai) return;
      const reaction = ai.react(createView(this.state, seat));
      if (!reaction) return;
      const [min, max] = REACTION_TIMES[ai.difficulty];
      setTimeout(
        () => {
          if (this.windowToken === token && this.state.unoVulnerable === target) void this.perform(reaction);
        },
        min + this.random() * (max - min),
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
