import { COLORS, createView, describeCard, isPlayableInView, type Card, type Color, type GameEvent, type GameState, type PlayerView } from '../engine/index.ts';
import { cardBack, cardFace } from './cards.ts';
import type { GameController } from './controller.ts';

const COLOR_NAMES: Record<Color, string> = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };
const DIFFICULTY_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, reducedMotion() ? 0 : ms));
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
    this.statusOverride = null;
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
    const view = createView(state, c.humanSeat);
    const opponents = view.players.filter((p) => p.id !== view.me);
    const myTurn = c.isHumanTurn() && !c.busy && state === c.state;

    const seatsHtml = opponents
      .map((p, i) => {
        // Spread opponents over the top of the table, left to right in turn order.
        const t = Math.PI - ((i + 0.5) * Math.PI) / opponents.length;
        const left = 50 + 40 * Math.cos(t);
        const top = 46 - 34 * Math.sin(t);
        const difficulty = c.difficultyOf(p.id);
        const shown = this.dealing ? 0 : Math.min(p.handSize, 10);
        const fan = Array.from({ length: shown }, (_, k) => {
          const rot = (k - (shown - 1) / 2) * 5;
          return `<div class="fan-card" style="--rot:${rot}deg">${cardBack('card--mini')}</div>`;
        }).join('');
        const isTurn = view.currentPlayer === p.id && !this.isOver(view);
        const catchable = view.unoVulnerable === p.id;
        return `<div class="seat${isTurn ? ' is-turn' : ''}${catchable ? ' is-vulnerable' : ''}" data-seat="${p.id}" style="left:${left}%;top:${top}%">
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
    const handHtml = this.dealing ? '' : this.handHtml(view, myTurn);
    const unoState =
      view.unoVulnerable === view.me ? 'urgent' : c.unoArmed ? 'armed' : c.canArmUno() && !c.busy ? 'ready' : 'idle';
    const unoLabel = unoState === 'urgent' ? 'Call UNO!' : unoState === 'armed' ? 'UNO!' : 'UNO';
    const canDraw = myTurn && view.phase.type === 'play';
    const canKeep = myTurn && view.phase.type === 'afterDraw';

    this.root.innerHTML = `
      <div class="table${myTurn ? ' my-turn' : ''}" style="--current:var(--${view.currentColor})">
        <header class="topbar">
          <div class="topbar__title">UNO <span>Round ${view.round} · to ${view.settings.targetScore}</span></div>
          <button class="btn btn--ghost" data-action="new-game">New game</button>
        </header>
        <div class="seats">${seatsHtml}</div>
        <div class="center">
          <button class="pile draw-pile${canDraw ? ' is-active' : ''}" id="draw-pile" data-action="draw" ${canDraw ? '' : 'disabled'} aria-label="Draw a card (D)">
            ${cardBack()}${cardBack('pile__under')}
            <span class="pile__count">${this.dealing ? '' : view.drawPileSize}</span>
          </button>
          <div class="pile discard-pile" id="discard-pile">${discard}</div>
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

  private handHtml(view: PlayerView, myTurn: boolean): string {
    const phase = view.phase;
    return view.hand
      .map((card) => {
        let playable = false;
        if (myTurn && phase.type === 'play') playable = isPlayableInView(view, card);
        if (myTurn && phase.type === 'afterDraw') playable = card.id === phase.cardId;
        const cls = myTurn ? (playable ? ' is-playable' : ' is-dim') : '';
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
    const phase = view.phase;
    const name = view.players[view.currentPlayer]!.name;
    if (phase.type === 'roundOver' || phase.type === 'gameOver') return '';
    if (view.unoVulnerable === view.me) return 'You forgot to call UNO! Press UNO before someone catches you.';
    if (view.unoVulnerable !== null) return `${view.players[view.unoVulnerable]!.name} forgot to call UNO! Catch them!`;
    if (!myTurn) return this.controller.busy ? '' : `${name} is thinking…`;
    switch (phase.type) {
      case 'play':
        return view.hand.some((c) => isPlayableInView(view, c))
          ? 'Your turn: play a matching card, or draw.'
          : 'Your turn: nothing matches, so draw a card.';
      case 'afterDraw':
        return 'You drew a card you can play. Play it or keep it.';
      case 'chooseColor':
        return 'Choose the starting color.';
      case 'challenge':
        return 'Wild Draw 4! Challenge it, or draw 4.';
    }
  }

  private overlayHtml(view: PlayerView, myTurn: boolean): string {
    const phase = view.phase;
    if (phase.type === 'gameOver') {
      const winner = view.players[phase.winner]!;
      const youWon = phase.winner === view.me;
      return this.dialog(
        youWon ? 'You win the game! 🎉' : `${escapeHtml(winner.name)} wins the game`,
        this.scoreTable(view, phase.winner),
        `<button class="btn btn--primary" data-action="new-game-now">New game</button>`,
      );
    }
    if (phase.type === 'roundOver') {
      const winner = view.players[phase.winner]!;
      const youWon = phase.winner === view.me;
      return this.dialog(
        youWon ? `You won the round! +${phase.points}` : `${escapeHtml(winner.name)} won the round (+${phase.points})`,
        this.scoreTable(view, phase.winner),
        `<button class="btn btn--primary" data-action="next-round" autofocus>Next round</button>`,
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

  private scoreTable(view: PlayerView, winner: number): string {
    const rows = [...view.players]
      .sort((a, b) => b.score - a.score)
      .map(
        (p) =>
          `<tr class="${p.id === winner ? 'is-winner' : ''}"><td>${escapeHtml(p.name)}${p.id === view.me ? ' (you)' : ''}</td><td>${p.score}</td></tr>`,
      )
      .join('');
    return `<table class="scores"><thead><tr><th>Player</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table>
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
    if (this.pendingWild !== null || (view.phase.type === 'chooseColor' && c.isHumanTurn())) {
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
    const card = c.view.hand.find((x) => x.id === cardId);
    if (!card || !c.isHumanTurn() || c.busy) return;
    if (card.color === null) {
      this.pendingWild = cardId;
      this.render();
    } else {
      void c.playCard(cardId);
    }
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
    const view = createView(after, this.controller.humanSeat);
    const name = (seat: number) => (seat === view.me ? 'You' : view.players[seat]!.name);

    for (const e of events) {
      switch (e.type) {
        case 'roundStarted':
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
          await this.fly(cardFace(e.card), from, this.rectOf('#discard-pile'), 380);
          this.setDiscardTop(e.card, e.color);
          if (e.card.color === null) this.bubble(e.player, COLOR_NAMES[e.color], `bubble--${e.color}`);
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
          if (e.reason !== 'draw') this.bubble(e.player, `+${e.count}`, 'bubble--bad');
          await Promise.all(flights);
          break;
        }
        case 'turnSkipped':
          this.bubble(e.player, 'Skipped', 'bubble--bad');
          await wait(550);
          break;
        case 'directionReversed':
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
          this.bubble(e.player, 'UNO!', 'bubble--uno');
          await wait(700);
          break;
        case 'unoCaught':
          this.bubble(e.target, 'Caught!', 'bubble--bad');
          this.banner(`${name(e.catcher)} caught ${e.target === view.me ? 'you' : name(e.target)} without UNO: +2`);
          await wait(800);
          break;
        case 'wild4Accepted':
          break;
        case 'wild4Challenged': {
          const hand = e.revealedHand.length > 0 ? `<div class="reveal">${e.revealedHand.map((c) => cardFace(c, 'card--mini')).join('')}</div>` : '';
          const verdict = e.guilty ? 'Bluff! They draw 4.' : 'It was legal: the challenger draws 6.';
          this.banner(`${name(e.challenger)} challenged ${e.target === view.me ? 'you' : name(e.target)}. ${verdict}`, hand, 2200);
          await wait(e.revealedHand.length > 0 ? 2200 : 1400);
          break;
        }
        case 'deckReshuffled':
          this.banner('Shuffling the discard pile into a new deck');
          await wait(700);
          break;
        case 'roundOver':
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
      { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' },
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
    if (seat === this.controller.humanSeat) {
      const hand = this.root.querySelector('#hand');
      const last = hand?.querySelector('.hand-card:last-child');
      return (last ?? hand)?.getBoundingClientRect() ?? null;
    }
    return this.rectOf(`[data-seat="${seat}"] .seat__fan`) ?? this.rectOf(`[data-seat="${seat}"]`);
  }

  private handCardRect(seat: number, cardId: number): DOMRect | null {
    if (seat === this.controller.humanSeat) {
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
    const anchor = seat === this.controller.humanSeat ? this.rectOf('.me__bar') : this.rectOf(`[data-seat="${seat}"] .seat__info`);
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
