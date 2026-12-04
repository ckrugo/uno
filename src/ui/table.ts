import {
  COLORS,
  createView,
  describeCard,
  isPlayableInView,
  needsSwapTarget,
  type Card,
  type Color,
  type GameEvent,
  type GameState,
  type HouseRules,
  type PlayerView,
} from '../engine/index.ts';
import { cardBack, cardFace } from './cards.ts';
import type { GameController } from './controller.ts';
import { Sound } from './sound.ts';

const COLOR_NAMES: Record<Color, string> = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };
const DIFFICULTY_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;

const RULE_NAMES: Record<keyof HouseRules, string> = { stacking: 'Stacking', drawToMatch: 'Draw to match', sevenO: '7-0', jumpIn: 'Jump-in' };

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Animation pace: the game speed setting (1 = normal). */
let pace = 1;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, reducedMotion() ? 0 : ms * pace));
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface TableCallbacks {
  /** The player asked for a new game. */
  onNewGame(): void;
}

/** Draws the game table and animates what happens on it. */
export class TableView {
  private readonly root: HTMLElement;
  private controller!: GameController;
  private readonly callbacks: TableCallbacks;
  /** A wild card the player clicked, waiting for a color. */
  private pendingWild: number | null = null;
  /** A 7 the player clicked (7-0 rule), waiting for who to swap with. */
  private pendingSeven: number | null = null;
  /** For the "your turn" chime. */
  private wasMyTurn = false;
  readonly sound = new Sound();
  /** Hide hands and piles (during the deal). */
  private dealing = false;
  /** Overrides the status line while something is being shown. */
  private statusOverride: string | null = null;
  /** A game is attached and on screen. */
  private active = false;

  constructor(root: HTMLElement, callbacks: TableCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    root.addEventListener('click', (e) => this.onClick(e));
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('resize', () => this.active && this.fitHand());
  }

  /** Shows `controller`'s game. The table stays empty until the opening deal is animated. */
  attach(controller: GameController): void {
    this.controller = controller;
    this.active = true;
    this.dealing = true;
    this.pendingWild = null;
    this.pendingSeven = null;
    this.statusOverride = null;
    this.wasMyTurn = false;
    pace = controller.speed;
  }

  /** Stops responding to input (e.g. when going back to the setup screen). */
  detach(): void {
    this.active = false;
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  render(state: GameState = this.controller.state): void {
    const c = this.controller;
    const view = createView(state, c.viewer);
    const opponents = view.players.filter((p) => p.id !== view.me);
    const myTurn = c.isMyTurn() && !c.busy && state === c.state;
    if (myTurn && !this.wasMyTurn && !this.dealing) this.sound.play('turn');
    this.wasMyTurn = myTurn;
    const hidden = c.handHidden();

    const seatsHtml = opponents
      .map((p, i) => {
        // Spread opponents over the top of the table, left to right in turn order.
        const t = Math.PI - ((i + 0.5) * Math.PI) / opponents.length;
        const cx = Math.cos(t).toFixed(3);
        const cy = Math.sin(t).toFixed(3);
        const difficulty = c.difficultyOf(p.id);
        const shown = this.dealing ? 0 : Math.min(p.handSize, 10);
        const fan = Array.from({ length: shown }, (_, k) => {
          const rot = (k - (shown - 1) / 2) * 5;
          return `<div class="fan-card" style="--rot:${rot}deg">${cardBack('card--mini')}</div>`;
        }).join('');
        const isTurn = view.currentPlayer === p.id && !this.isOver(view);
        const catchable = view.unoVulnerable === p.id;
        return `<div class="seat${isTurn ? ' is-turn' : ''}${catchable ? ' is-vulnerable' : ''}" data-seat="${p.id}" style="--cx:${cx};--cy:${cy};z-index:${Math.round(10 * Math.sin(t))}">
          <div class="seat__fan">${fan}</div>
          <div class="seat__info">
            <div class="avatar avatar--${difficulty ?? 'human'}">${escapeHtml(p.name.slice(0, 1).toUpperCase())}</div>
            <div class="seat__text">
              <div class="seat__name">${escapeHtml(p.name)}</div>
              <div class="seat__meta">${difficulty ? DIFFICULTY_NAMES[difficulty] : 'Human'} · ${p.score} pts</div>
            </div>
            <div class="seat__count" title="Cards in hand">${this.dealing ? 0 : p.handSize}</div>
          </div>
          ${catchable ? `<button class="catch-btn" data-action="catch" data-seat="${p.id}">Catch! <small>(C)</small></button>` : ''}
        </div>`;
      })
      .join('');

    const discard = this.dealing ? '' : this.discardHtml(view);
    const me = view.players[view.me]!;
    const handHtml = this.dealing ? '' : hidden ? this.hiddenHandHtml(view) : this.handHtml(view, myTurn);
    const rules = (Object.keys(RULE_NAMES) as (keyof HouseRules)[]).filter((r) => view.settings.rules[r]);
    const rulesHtml = rules.length
      ? `<span class="rule-chips">${rules.map((r) => `<span class="rule-chip">${RULE_NAMES[r]}</span>`).join('')}</span>`
      : '';
    const pending = view.pendingDraw > 0 && !this.dealing ? `<span class="pile__pending" title="Stacked penalty">+${view.pendingDraw}</span>` : '';
    const unoState =
      view.unoVulnerable === view.me ? 'urgent' : c.unoArmed ? 'armed' : c.canArmUno() && !c.busy ? 'ready' : 'idle';
    const unoLabel = unoState === 'urgent' ? 'Call UNO!' : unoState === 'armed' ? 'UNO!' : 'UNO';
    const canDraw = myTurn && view.phase.type === 'play';
    const canKeep = myTurn && view.phase.type === 'afterDraw';

    this.root.innerHTML = `
      <div class="table${myTurn ? ' my-turn' : ''}${hidden ? ' hand-hidden' : ''}" style="--current:var(--${view.currentColor})">
        <header class="topbar">
          <div class="topbar__title">UNO <span>Round ${view.round} · to ${view.settings.targetScore}</span>${rulesHtml}</div>
          <div class="topbar__actions">
            <button class="btn btn--ghost btn--icon" data-action="mute" aria-pressed="${this.sound.muted}" title="${this.sound.muted ? 'Sound off' : 'Sound on'} (M)">${this.sound.muted ? '🔇' : '🔊'}</button>
            <button class="btn btn--ghost" data-action="new-game">New game</button>
          </div>
        </header>
        <div class="seats">${seatsHtml}</div>
        <div class="center">
          <button class="pile draw-pile${canDraw ? ' is-active' : ''}" id="draw-pile" data-action="draw" ${canDraw ? '' : 'disabled'} aria-label="Draw a card (D)">
            ${cardBack()}${cardBack('pile__under')}
            <span class="pile__count">${this.dealing ? '' : view.drawPileSize}</span>
            ${canDraw && view.pendingDraw > 0 ? `<span class="pile__take">Take ${view.pendingDraw}</span>` : ''}
          </button>
          <div class="pile discard-pile" id="discard-pile">${discard}</div>${pending}
          <div class="direction direction--${view.direction === 1 ? 'cw' : 'ccw'}" title="Direction of play">
            <span>${view.direction === 1 ? '↻' : '↺'}</span>
          </div>
          <div class="color-chip" title="Color in play"><span></span>${COLOR_NAMES[view.currentColor]}</div>
        </div>
        <section class="me${myTurn ? ' is-turn' : ''}" data-seat="${view.me}">
          <div class="status" role="status" aria-live="polite">${escapeHtml(this.statusText(view, myTurn))}</div>
          <div class="me__bar">
            <div class="me__name">${escapeHtml(me.name)} <span>${me.score} pts</span></div>
            <div class="me__actions">
              ${canKeep ? '<button class="btn" data-action="pass">Keep it <small>(K)</small></button>' : ''}
              <button class="uno-btn uno-btn--${unoState}" data-action="uno" ${unoState === 'idle' ? 'disabled' : ''} title="Press before playing your second-to-last card (U)">${unoLabel}</button>
            </div>
          </div>
          <div class="hand" id="hand">${handHtml}</div>
        </section>
        ${this.overlayHtml(view, myTurn)}
      </div>`;
    this.fitHand();
  }

  private isOver(view: PlayerView): boolean {
    return view.phase.type === 'roundOver' || view.phase.type === 'gameOver';
  }

  private discardHtml(view: PlayerView): string {
    const pile = view.discardPile.slice(-3);
    return pile
      .map((card, i) => {
        const rot = ((card.id * 37) % 21) - 10;
        const top = i === pile.length - 1;
        return `<div class="discard-card${top ? ' is-top' : ''}" style="--rot:${top ? rot / 2 : rot}deg">${cardFace(card)}</div>`;
      })
      .join('');
  }

  private hiddenHandHtml(view: PlayerView): string {
    return view.hand.map(() => `<div class="hand-card is-hidden">${cardBack()}</div>`).join('');
  }

  private handHtml(view: PlayerView, myTurn: boolean): string {
    const phase = view.phase;
    const c = this.controller;
    return view.hand
      .map((card) => {
        let playable = false;
        if (myTurn && phase.type === 'play') playable = isPlayableInView(view, card);
        if (myTurn && phase.type === 'afterDraw') playable = card.id === phase.cardId;
        const jump = !myTurn && !c.busy && c.canJumpIn(card.id);
        if (jump) playable = true;
        const cls = myTurn ? (playable ? ' is-playable' : ' is-dim') : jump ? ' is-playable is-jump' : '';
        return `<button class="hand-card${cls}" data-action="play" data-card-id="${card.id}" ${playable ? '' : 'tabindex="-1"'} aria-label="${describeCard(card)}${playable ? '' : ' (cannot play)'}">${cardFace(card)}</button>`;
      })
      .join('');
  }

  /** Overlap hand cards so they fit the screen. */
  private fitHand(): void {
    const hand = this.root.querySelector<HTMLElement>('#hand');
    const first = hand?.querySelector<HTMLElement>('.hand-card');
    if (!hand || !first) return;
    const count = hand.children.length;
    const cardWidth = first.offsetWidth;
    const available = hand.clientWidth - 16;
    const gap = count > 1 ? Math.min(8, (available - cardWidth * count) / (count - 1)) : 0;
    hand.style.setProperty('--gap', `${gap}px`);
  }

  private statusText(view: PlayerView, myTurn: boolean): string {
    if (this.statusOverride) return this.statusOverride;
    if (this.dealing) return '';
    const c = this.controller;
    const phase = view.phase;
    const name = view.players[view.currentPlayer]!.name;
    if (phase.type === 'roundOver' || phase.type === 'gameOver') return '';
    if (view.unoVulnerable === view.me) return 'You forgot to call UNO! Press UNO before someone catches you.';
    if (view.unoVulnerable !== null) return `${view.players[view.unoVulnerable]!.name} forgot to call UNO! Catch them!`;
    if (!myTurn) {
      if (c.busy) return '';
      if (!c.handHidden() && view.hand.some((card) => c.canJumpIn(card.id))) return 'You have the same card: jump in!';
      if (c.isHumanTurn()) return `${name}'s turn`;
      return `${name} is thinking…`;
    }
    const you = c.passAndPlay ? `${view.players[view.me]!.name}, your turn` : 'Your turn';
    switch (phase.type) {
      case 'play':
        if (view.pendingDraw > 0) {
          return view.hand.some((card) => isPlayableInView(view, card))
            ? `${you}: stack a draw card, or take ${view.pendingDraw}.`
            : `${you}: you can't stack, so take ${view.pendingDraw} cards.`;
        }
        return view.hand.some((card) => isPlayableInView(view, card))
          ? `${you}: play a matching card, or draw.`
          : `${you}: nothing matches, so draw ${view.settings.rules.drawToMatch ? 'until you can play' : 'a card'}.`;
      case 'afterDraw':
        return `${you}: you drew a card you can play. Play it or keep it.`;
      case 'chooseColor':
        return `${you}: choose the starting color.`;
      case 'challenge':
        return `${you}: Wild Draw 4! Challenge it, or draw 4.`;
    }
  }

  private overlayHtml(view: PlayerView, myTurn: boolean): string {
    const phase = view.phase;
    const c = this.controller;
    const youWon = (seat: number) => (c.passAndPlay ? false : seat === view.me);
    if (phase.type === 'gameOver') {
      const winner = view.players[phase.winner]!;
      return this.dialog(
        youWon(phase.winner) ? 'You win the game! 🎉' : `${escapeHtml(winner.name)} wins the game${c.seats[phase.winner]?.type === 'human' ? ' 🎉' : ''}`,
        this.scoreTable(view, phase.winner),
        `<button class="btn btn--primary" data-action="new-game-now">New game</button>`,
      );
    }
    if (phase.type === 'roundOver') {
      const winner = view.players[phase.winner]!;
      return this.dialog(
        youWon(phase.winner) ? `You won the round! +${phase.points}` : `${escapeHtml(winner.name)} won the round (+${phase.points})`,
        this.scoreTable(view, phase.winner),
        `<button class="btn btn--primary" data-action="next-round" autofocus>Next round</button>`,
      );
    }
    if (c.handoffTo !== null && !c.busy && !this.dealing) {
      const next = view.players[c.handoffTo]!.name;
      return `<div class="overlay overlay--cover"><div class="dialog handoff" role="dialog" aria-modal="true" aria-label="Pass the device">
        <p class="muted">Pass the device to</p><h2>${escapeHtml(next)}</h2>
        <p class="muted">${this.handoffNote(view)}</p>
        <div class="dialog__actions"><button class="btn btn--primary btn--big" data-action="handoff" autofocus>I'm ${escapeHtml(next)}: show my cards</button></div>
      </div></div>`;
    }
    if (this.pendingSeven !== null) {
      const buttons = view.players
        .filter((p) => p.id !== view.me)
        .map(
          (p, i) =>
            `<button class="btn target-btn" data-action="target" data-seat="${p.id}"><b>${escapeHtml(p.name)}</b> <span>${p.handSize} card${p.handSize === 1 ? '' : 's'}</span> <small>(${i + 1})</small></button>`,
        )
        .join('');
      return this.dialog(
        'Swap hands with…',
        `<p>Your 7 lets you swap hands with anyone.</p><div class="target-grid">${buttons}</div>`,
        '<button class="btn btn--ghost" data-action="cancel-wild">Cancel</button>',
      );
    }
    if (!myTurn) return '';
    if (this.pendingWild !== null || phase.type === 'chooseColor') {
      const buttons = COLORS.map(
        (color, i) =>
          `<button class="color-btn color-btn--${color}" data-action="color" data-color="${color}">${COLOR_NAMES[color]} <small>(${i + 1})</small></button>`,
      ).join('');
      const cancel = this.pendingWild !== null ? '<button class="btn btn--ghost" data-action="cancel-wild">Cancel</button>' : '';
      return this.dialog('Choose a color', `<div class="color-grid">${buttons}</div>`, cancel);
    }
    if (phase.type === 'challenge') {
      const player = view.players[phase.wild4Player]!;
      const color = COLOR_NAMES[phase.previousColor];
      return this.dialog(
        `${escapeHtml(player.name)} played Wild Draw 4`,
        `<p>That card is only allowed if they had no <b class="text--${phase.previousColor}">${color}</b> card.</p>
         <p>Think they bluffed? <b>Challenge</b>: if they did, they draw 4 and you play normally. If not, you draw 6.</p>`,
        `<button class="btn" data-action="accept">Draw 4</button>
         <button class="btn btn--primary" data-action="challenge">Challenge</button>`,
      );
    }
    return '';
  }

  private dialog(title: string, body: string, actions: string): string {
    return `<div class="overlay"><div class="dialog" role="dialog" aria-modal="true" aria-label="${title.replace(/<[^>]*>/g, '')}">
      <h2>${title}</h2><div class="dialog__body">${body}</div><div class="dialog__actions">${actions}</div>
    </div></div>`;
  }

  /** What happened since the last human turn, for the handoff screen. */
  private handoffNote(view: PlayerView): string {
    if (view.phase.type === 'challenge') return `${escapeHtml(view.players[view.phase.wild4Player]!.name)} played a Wild Draw 4 on you.`;
    if (view.pendingDraw > 0) return `A +${view.pendingDraw} is coming your way.`;
    return 'Everyone else, look away!';
  }

  /** Points per round (the winner scores) and totals, one column per player. */
  private scoreTable(view: PlayerView, winner: number): string {
    const players = view.players;
    const you = (id: number) => (id === view.me && !this.controller.passAndPlay ? ' (you)' : '');
    const head = players.map((p) => `<th class="${p.id === winner ? 'is-winner' : ''}">${escapeHtml(p.name)}${you(p.id)}</th>`).join('');
    const history = this.controller.history;
    const shown = history.slice(-8);
    const rows = shown
      .map(
        (r) =>
          `<tr><td>${r.round}</td>${players.map((p) => `<td>${p.id === r.winner ? `+${r.points}` : '<span class="muted">–</span>'}</td>`).join('')}</tr>`,
      )
      .join('');
    const more = history.length > shown.length ? `<tr><td colspan="${players.length + 1}" class="muted">…${history.length - shown.length} earlier rounds</td></tr>` : '';
    const leader = Math.max(...players.map((p) => p.score));
    const totals = players.map((p) => `<td class="${p.score === leader ? 'is-winner' : ''}">${p.score}</td>`).join('');
    return `<div class="scores-wrap"><table class="scores"><thead><tr><th>Round</th>${head}</tr></thead>
      <tbody>${more}${rows}</tbody><tfoot><tr><th>Total</th>${totals}</tr></tfoot></table></div>
      <p class="muted">First to ${view.settings.targetScore} points wins.</p>`;
  }

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------

  private onClick(e: MouseEvent): void {
    if (!this.active) return;
    const target = (e.target as Element).closest<HTMLElement>('[data-action]');
    if (!target || (target as HTMLButtonElement).disabled) return;
    const c = this.controller;
    switch (target.dataset.action) {
      case 'play':
        this.playCard(Number(target.dataset.cardId));
        break;
      case 'draw':
        void c.draw();
        break;
      case 'pass':
        void c.pass();
        break;
      case 'uno':
        void c.pressUno();
        break;
      case 'catch':
        void c.catchUno(Number(target.dataset.seat));
        break;
      case 'color':
        this.chooseColor(target.dataset.color as Color);
        break;
      case 'cancel-wild':
        this.pendingWild = null;
        this.pendingSeven = null;
        this.render();
        break;
      case 'target':
        this.chooseTarget(Number(target.dataset.seat));
        break;
      case 'handoff':
        c.confirmHandoff();
        break;
      case 'mute':
        this.sound.toggle();
        this.render();
        break;
      case 'challenge':
        void c.respondToWild4(true);
        break;
      case 'accept':
        void c.respondToWild4(false);
        break;
      case 'next-round':
        void c.nextRound();
        break;
      case 'new-game':
        if (c.state.phase.type === 'gameOver' || window.confirm('Leave this game and start a new one?')) this.callbacks.onNewGame();
        break;
      case 'new-game-now':
        this.callbacks.onNewGame();
        break;
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.active || e.ctrlKey || e.metaKey || e.altKey) return;
    const c = this.controller;
    const key = e.key.toLowerCase();
    const view = c.view;
    if (key === 'm') {
      this.sound.toggle();
      this.render();
      return;
    }
    if (c.handoffTo !== null) {
      if (key === 'enter' || key === ' ') {
        e.preventDefault();
        c.confirmHandoff();
      }
      return;
    }
    if (this.pendingSeven !== null) {
      const others = view.players.filter((p) => p.id !== view.me);
      const pick = others[Number(key) - 1];
      if (pick) this.chooseTarget(pick.id);
      if (key === 'escape') {
        this.pendingSeven = null;
        this.render();
      }
      return;
    }
    if (this.pendingWild !== null || (view.phase.type === 'chooseColor' && c.isMyTurn())) {
      const color = COLORS[Number(key) - 1];
      if (color) this.chooseColor(color);
      if (key === 'escape') {
        this.pendingWild = null;
        this.render();
      }
      return;
    }
    if (key === 'd') void c.draw();
    else if (key === 'k') void c.pass();
    else if (key === 'u') void c.pressUno();
    else if (key === 'c' && view.unoVulnerable !== null && view.unoVulnerable !== view.me) void c.catchUno(view.unoVulnerable);
    else if (key === 'enter' && view.phase.type === 'roundOver') void c.nextRound();
  }

  private playCard(cardId: number): void {
    const c = this.controller;
    const view = c.view;
    const card = view.hand.find((x) => x.id === cardId);
    if (!card || c.busy || !(c.isMyTurn() || c.canJumpIn(cardId))) return;
    if (card.color === null) {
      this.pendingWild = cardId;
      this.render();
    } else if (needsSwapTarget(view, card)) {
      this.pendingSeven = cardId;
      this.render();
    } else {
      void c.playCard(cardId);
    }
  }

  private chooseTarget(seat: number): void {
    if (this.pendingSeven === null) return;
    const id = this.pendingSeven;
    this.pendingSeven = null;
    void this.controller.playCard(id, undefined, seat).then((ok) => ok || this.render());
  }

  private chooseColor(color: Color): void {
    const c = this.controller;
    if (this.pendingWild !== null) {
      const id = this.pendingWild;
      this.pendingWild = null;
      void c.playCard(id, color);
    } else {
      void c.chooseColor(color);
    }
  }

  // ---------------------------------------------------------------------------
  // Animation
  // ---------------------------------------------------------------------------

  /** Animates events. The screen shows `before` until this resolves. */
  async present(events: readonly GameEvent[], after: GameState): Promise<void> {
    this.pendingWild = null;
    this.pendingSeven = null;
    const c = this.controller;
    const view = createView(after, c.viewer);
    const name = (seat: number) => (seat === view.me && !c.passAndPlay ? 'You' : view.players[seat]!.name);
    const object = (seat: number) => (seat === view.me && !c.passAndPlay ? 'you' : view.players[seat]!.name);
    const sound = this.sound;

    for (const e of events) {
      switch (e.type) {
        case 'roundStarted':
          sound.play('shuffle');
          this.dealing = true;
          this.render(after);
          await this.dealAnimation(after);
          this.dealing = false;
          this.render(after);
          break;
        case 'startCard':
          await this.fly(cardFace(e.card), this.rectOf('#draw-pile'), this.rectOf('#discard-pile'));
          this.setDiscardTop(e.card);
          break;
        case 'cardPlayed': {
          const from = this.handCardRect(e.player, e.card.id);
          this.hideHandCard(e.card.id);
          sound.play('play');
          await this.fly(cardFace(e.card), from, this.rectOf('#discard-pile'), 380);
          this.setDiscardTop(e.card, e.color);
          if (e.card.color === null) {
            sound.play('wild');
            this.bubble(e.player, COLOR_NAMES[e.color], `bubble--${e.color}`);
          }
          break;
        }
        case 'jumpedIn':
          this.banner(`${name(e.player)} jumped in!`);
          this.bubble(e.player, 'Jump in!', 'bubble--uno');
          await wait(350);
          break;
        case 'drawStacked':
          sound.play('penalty');
          this.bubble(e.victim, `+${e.total}?`, 'bubble--bad');
          await wait(450);
          break;
        case 'handsSwapped': {
          sound.play('swap');
          const a = this.seatRect(e.player);
          const b = this.seatRect(e.target);
          await Promise.all([this.fly(cardBack(), a, b, 520), this.fly(cardBack(), b, a, 520)]);
          this.banner(`${name(e.player)} swapped hands with ${object(e.target)}`);
          this.render(after);
          await wait(700);
          break;
        }
        case 'handsRotated': {
          sound.play('swap');
          const n = view.players.length;
          await Promise.all(
            view.players.map((p) => this.fly(cardBack(), this.seatRect(p.id), this.seatRect((((p.id + e.direction) % n) + n) % n), 520)),
          );
          this.banner('Everyone passes their hand on!');
          this.render(after);
          await wait(700);
          break;
        }
        case 'cardsDrawn': {
          if (e.count === 0) break;
          const to = this.seatRect(e.player);
          const flights = Array.from({ length: e.count }, async (_, i) => {
            await wait(i * 90);
            const card = e.cards[i];
            await this.fly(card ? cardFace(card) : cardBack(), this.rectOf('#draw-pile'), to, 360);
            this.bumpCount(e.player, 1);
          });
          sound.play(e.reason === 'draw' ? 'draw' : 'penalty');
          if (e.reason !== 'draw') this.bubble(e.player, `+${e.count}`, 'bubble--bad');
          await Promise.all(flights);
          break;
        }
        case 'turnSkipped':
          sound.play('skip');
          this.bubble(e.player, 'Skipped', 'bubble--bad');
          await wait(550);
          break;
        case 'directionReversed':
          sound.play('reverse');
          this.root.querySelector('.direction')?.classList.add('is-flipping');
          this.banner('Reverse!');
          await wait(600);
          break;
        case 'turnPassed':
          this.bubble(e.player, 'Pass');
          await wait(350);
          break;
        case 'colorChosen':
          this.setDiscardTop(null, e.color);
          this.banner(`${name(e.player)} chose ${COLOR_NAMES[e.color]}`);
          await wait(700);
          break;
        case 'unoCalled':
          sound.play('uno');
          this.bubble(e.player, 'UNO!', 'bubble--uno');
          await wait(700);
          break;
        case 'unoCaught':
          sound.play('penalty');
          this.bubble(e.target, 'Caught!', 'bubble--bad');
          this.banner(`${name(e.catcher)} caught ${object(e.target)} without UNO: +2`);
          await wait(800);
          break;
        case 'wild4Accepted':
          break;
        case 'wild4Challenged': {
          const hand = e.revealedHand.length > 0 ? `<div class="reveal">${e.revealedHand.map((c) => cardFace(c, 'card--mini')).join('')}</div>` : '';
          const verdict = e.guilty ? 'Bluff! They draw 4.' : 'It was legal: the challenger draws 6.';
          this.banner(`${name(e.challenger)} challenged ${object(e.target)}. ${verdict}`, hand, 2200 * pace);
          await wait(e.revealedHand.length > 0 ? 2200 : 1400);
          break;
        }
        case 'deckReshuffled':
          sound.play('shuffle');
          this.banner('Shuffling the discard pile into a new deck');
          await wait(700);
          break;
        case 'roundOver':
          sound.play(c.seats[e.winner]?.type === 'human' ? 'win' : 'lose');
          await wait(500);
          break;
        case 'gameOver':
          await wait(500);
          break;
      }
    }
  }

  private async dealAnimation(state: GameState): Promise<void> {
    const n = state.players.length;
    const flights: Promise<void>[] = [];
    let k = 0;
    for (let r = 0; r < state.settings.handSize; r++) {
      for (let i = 1; i <= n; i++) {
        const seat = (state.dealer + i) % n;
        const delay = k++ * 35;
        flights.push(
          (async () => {
            await wait(delay);
            await this.fly(cardBack(), this.rectOf('#draw-pile'), this.seatRect(seat), 260);
          })(),
        );
      }
    }
    await Promise.all(flights);
  }

  /** Moves a temporary card from one box to another. */
  private async fly(html: string, from: DOMRect | null, to: DOMRect | null, ms = 320): Promise<void> {
    if (!from || !to || reducedMotion()) return;
    const el = document.createElement('div');
    el.className = 'flying';
    el.innerHTML = html;
    this.root.appendChild(el);
    const w = el.offsetWidth || 80;
    const h = el.offsetHeight || 120;
    const x0 = from.left + from.width / 2 - w / 2;
    const y0 = from.top + from.height / 2 - h / 2;
    const x1 = to.left + to.width / 2 - w / 2;
    const y1 = to.top + to.height / 2 - h / 2;
    const s0 = Math.min(1, from.height / h) || 1;
    const s1 = Math.min(1, to.height / h) || 1;
    const animation = el.animate(
      [
        { transform: `translate(${x0}px, ${y0}px) scale(${s0})` },
        { transform: `translate(${x1}px, ${y1}px) scale(${s1}) rotate(${(Math.random() - 0.5) * 16}deg)` },
      ],
      { duration: ms * pace, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' },
    );
    try {
      await animation.finished;
    } finally {
      el.remove();
    }
  }

  private rectOf(selector: string): DOMRect | null {
    return this.root.querySelector(selector)?.getBoundingClientRect() ?? null;
  }

  /** Where a seat's cards are: the hand for you, the fan for others. */
  private seatRect(seat: number): DOMRect | null {
    if (seat === this.controller.viewer) {
      const hand = this.root.querySelector('#hand');
      const last = hand?.querySelector('.hand-card:last-child');
      return (last ?? hand)?.getBoundingClientRect() ?? null;
    }
    return this.rectOf(`[data-seat="${seat}"] .seat__fan`) ?? this.rectOf(`[data-seat="${seat}"]`);
  }

  private handCardRect(seat: number, cardId: number): DOMRect | null {
    if (seat === this.controller.viewer) {
      return this.rectOf(`[data-card-id="${cardId}"]`) ?? this.seatRect(seat);
    }
    return this.seatRect(seat);
  }

  private hideHandCard(cardId: number): void {
    const el = this.root.querySelector<HTMLElement>(`[data-card-id="${cardId}"]`);
    if (el) el.style.visibility = 'hidden';
  }

  private bumpCount(seat: number, delta: number): void {
    const el = this.root.querySelector(`[data-seat="${seat}"] .seat__count`);
    if (el) el.textContent = String(Number(el.textContent) + delta);
  }

  private setDiscardTop(card: Card | null, color?: Color): void {
    const pile = this.root.querySelector('#discard-pile');
    const table = this.root.querySelector<HTMLElement>('.table');
    if (color && table) {
      table.style.setProperty('--current', `var(--${color})`);
      const chip = this.root.querySelector('.color-chip');
      if (chip) chip.innerHTML = `<span></span>${COLOR_NAMES[color]}`;
    }
    if (!pile || !card) return;
    const div = document.createElement('div');
    div.className = 'discard-card is-top';
    div.style.setProperty('--rot', `${(((card.id * 37) % 21) - 10) / 2}deg`);
    div.innerHTML = cardFace(card);
    pile.querySelectorAll('.is-top').forEach((el) => el.classList.remove('is-top'));
    pile.appendChild(div);
    while (pile.children.length > 3) pile.firstElementChild?.remove();
  }

  /** A short speech bubble over a seat. */
  private bubble(seat: number, text: string, cls = ''): void {
    if (reducedMotion()) return;
    const anchor = seat === this.controller.viewer ? this.rectOf('.me__bar') : this.rectOf(`[data-seat="${seat}"] .seat__info`);
    if (!anchor) return;
    const el = document.createElement('div');
    el.className = `bubble ${cls}`;
    el.textContent = text;
    el.style.left = `${anchor.left + anchor.width / 2}px`;
    el.style.top = `${anchor.top}px`;
    this.root.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }

  /** A message across the middle of the table. */
  private banner(text: string, extraHtml = '', ms = 1300): void {
    const el = document.createElement('div');
    el.className = 'banner';
    el.innerHTML = `<div>${escapeHtml(text)}</div>${extraHtml}`;
    this.root.appendChild(el);
    setTimeout(() => el.remove(), reducedMotion() ? 1500 : ms);
  }
}
