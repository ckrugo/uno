import type { Difficulty } from '../ai/index.ts';
import { STANDARD_RULES, type HouseRules } from '../engine/index.ts';
import type { SeatConfig } from './controller.ts';

export type Speed = 'relaxed' | 'normal' | 'fast';
export const SPEEDS: Record<Speed, number> = { relaxed: 1.6, normal: 1, fast: 0.55 };

export interface SetupChoice {
  seats: SeatConfig[];
  targetScore: number;
  rules: HouseRules;
  speed: Speed;
}

type SeatType = 'human' | Difficulty;
interface SavedSeat {
  name: string;
  type: SeatType;
}
interface Saved {
  players: SavedSeat[];
  targetScore: number;
  rules: HouseRules;
  speed: Speed;
}

const STORAGE_KEY = 'uno.setup.v2';
const OLD_STORAGE_KEY = 'uno.setup';
const BOT_NAMES = ['Ada', 'Max', 'Juno', 'Rex', 'Ivy', 'Otto', 'Pia', 'Zed'];
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6;
const TYPE_LABELS: Record<SeatType, string> = { human: 'Human', easy: 'Easy AI', medium: 'Medium AI', hard: 'Hard AI' };

const RULE_INFO: Record<keyof HouseRules, [string, string]> = {
  stacking: ['Stacking', 'Answer a +2 with a +2 (or +4) to pass the penalty on. +4 can’t be challenged.'],
  drawToMatch: ['Draw to match', 'Drawing means drawing until you get a card you can play.'],
  sevenO: ['7-0', 'A 7 swaps hands with a player you pick; a 0 passes every hand along.'],
  jumpIn: ['Jump-in', 'Hold the exact same card as the top card? Play it out of turn.'],
};

function defaults(): Saved {
  return {
    players: [
      { name: 'You', type: 'human' },
      { name: 'Ada', type: 'medium' },
      { name: 'Max', type: 'medium' },
      { name: 'Juno', type: 'medium' },
    ],
    targetScore: 500,
    rules: { ...STANDARD_RULES },
    speed: 'normal',
  };
}

function load(): Saved {
  const base = defaults();
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<Saved>;
      const players = Array.isArray(parsed.players) && parsed.players.length >= MIN_PLAYERS ? parsed.players.slice(0, MAX_PLAYERS) : base.players;
      return { ...base, ...parsed, players, rules: { ...base.rules, ...parsed.rules } };
    }
    // The first version saved one name, a number of opponents and one difficulty.
    const old = JSON.parse(localStorage.getItem(OLD_STORAGE_KEY) ?? 'null') as {
      name?: string;
      opponents?: number;
      difficulty?: Difficulty;
      targetScore?: number;
    } | null;
    if (old) {
      const n = Math.min(Math.max(old.opponents ?? 3, 1), MAX_PLAYERS - 1);
      return {
        ...base,
        targetScore: old.targetScore ?? base.targetScore,
        players: [
          { name: old.name ?? 'You', type: 'human' },
          ...BOT_NAMES.slice(0, n).map((name) => ({ name, type: old.difficulty ?? 'medium' })),
        ],
      };
    }
  } catch {
    // Fall through to the defaults.
  }
  return base;
}

const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Shows the new-game screen and calls `onStart` with the chosen setup. */
export function showSetup(root: HTMLElement, onStart: (choice: SetupChoice) => void): void {
  const saved = load();
  const players = saved.players.map((p) => ({ ...p }));

  const radio = (name: string, value: string | number, label: string, checked: boolean, hint = '') =>
    `<label class="choice"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
  const ruleBoxes = (Object.keys(RULE_INFO) as (keyof HouseRules)[])
    .map(
      (r) =>
        `<label class="toggle"><input type="checkbox" name="rule-${r}" ${saved.rules[r] ? 'checked' : ''}><span><b>${RULE_INFO[r][0]}</b><small>${RULE_INFO[r][1]}</small></span></label>`,
    )
    .join('');

  root.innerHTML = `
    <main class="setup">
      <h1 class="logo">UNO</h1>
      <p class="tagline">Match colors and numbers. Be first to empty your hand.</p>
      <form class="setup__form" novalidate>
        <fieldset><legend>Players <small class="muted">(play order)</small></legend>
          <div class="players" id="players"></div>
          <button type="button" class="btn btn--ghost add-player" data-action="add">+ Add player</button>
          <p class="hint muted" id="players-hint"></p>
        </fieldset>
        <fieldset><legend>Play to</legend>
          <div class="choices">${[100, 250, 500].map((n) => radio('target', n, `${n} pts`, n === saved.targetScore)).join('')}</div>
        </fieldset>
        <fieldset><legend>Game speed</legend>
          <div class="choices">
            ${radio('speed', 'relaxed', 'Relaxed', saved.speed === 'relaxed')}
            ${radio('speed', 'normal', 'Normal', saved.speed === 'normal')}
            ${radio('speed', 'fast', 'Fast', saved.speed === 'fast')}
          </div>
        </fieldset>
        <details class="house-rules" ${Object.values(saved.rules).some(Boolean) ? 'open' : ''}>
          <summary>House rules <small class="muted" id="rules-count"></small></summary>
          <div class="toggles">${ruleBoxes}</div>
        </details>
        <p class="error" id="error" role="alert"></p>
        <button class="btn btn--primary btn--big" type="submit">Deal</button>
      </form>
      <details class="rules">
        <summary>How to play</summary>
        <ul>
          <li>Play a card that matches the top card's <b>color</b>, <b>number</b> or <b>symbol</b>, or play a <b>Wild</b>.</li>
          <li>Can't (or don't want to) play? <b>Draw</b> a card. If it fits you may play it right away.</li>
          <li><b>Skip</b> skips the next player, <b>Reverse</b> changes direction, <b>+2</b> makes the next player draw 2 and miss their turn.</li>
          <li><b>Wild Draw 4</b> is only allowed if you have no card of the current color. The next player may challenge it.</li>
          <li>Press <b>UNO</b> before playing your second-to-last card, or you can be caught and draw 2. Catch others who forget!</li>
          <li>Winning a round scores the cards left in everyone else's hands.</li>
          <li>With more than one human, pass the device when the game asks: your cards stay hidden from the others.</li>
          <li>Keys: D draw, K keep, U UNO, C catch, 1–4 colors, M sound.</li>
        </ul>
      </details>
    </main>`;

  const form = root.querySelector('form')!;
  const list = root.querySelector<HTMLElement>('#players')!;
  const hint = root.querySelector<HTMLElement>('#players-hint')!;
  const addButton = root.querySelector<HTMLButtonElement>('[data-action="add"]')!;
  const error = root.querySelector<HTMLElement>('#error')!;
  const rulesCount = root.querySelector<HTMLElement>('#rules-count')!;

  const unusedBotName = () => BOT_NAMES.find((n) => !players.some((p) => p.name.toLowerCase() === n.toLowerCase())) ?? `Bot ${players.length + 1}`;
  const unusedHumanName = () => {
    for (let i = 1; ; i++) if (!players.some((p) => p.name === `Player ${i}`)) return `Player ${i}`;
  };

  const renderPlayers = () => {
    list.innerHTML = players
      .map((p, i) => {
        const options = (Object.keys(TYPE_LABELS) as SeatType[])
          .map((t) => `<option value="${t}" ${t === p.type ? 'selected' : ''}>${TYPE_LABELS[t]}</option>`)
          .join('');
        return `<div class="player-row" data-index="${i}">
          <span class="avatar avatar--${p.type}" aria-hidden="true">${escapeAttr((p.name || '?').slice(0, 1).toUpperCase())}</span>
          <input class="player-row__name" data-field="name" maxlength="14" value="${escapeAttr(p.name)}" aria-label="Player ${i + 1} name" autocomplete="off">
          <select data-field="type" aria-label="Player ${i + 1} type">${options}</select>
          <button type="button" class="btn btn--ghost btn--icon" data-action="remove" aria-label="Remove player ${i + 1}" ${players.length <= MIN_PLAYERS ? 'disabled' : ''}>✕</button>
        </div>`;
      })
      .join('');
    addButton.disabled = players.length >= MAX_PLAYERS;
    const humans = players.filter((p) => p.type === 'human').length;
    hint.textContent =
      humans === 0
        ? 'Make at least one player human.'
        : humans > 1
          ? `Pass-and-play: ${humans} people share this screen and pass it on their turn.`
          : '';
  };
  const updateRulesCount = () => {
    const n = (Object.keys(RULE_INFO) as (keyof HouseRules)[]).filter((r) => form.querySelector<HTMLInputElement>(`[name="rule-${r}"]`)!.checked).length;
    rulesCount.textContent = n ? `(${n} on)` : '(standard rules)';
  };

  list.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const row = el.closest<HTMLElement>('.player-row');
    if (!row) return;
    const p = players[Number(row.dataset.index)]!;
    if (el.dataset.field === 'name') {
      p.name = el.value;
      row.querySelector('.avatar')!.textContent = (p.name.trim() || '?').slice(0, 1).toUpperCase();
    }
  });
  list.addEventListener('change', (e) => {
    const el = e.target as HTMLSelectElement;
    const row = el.closest<HTMLElement>('.player-row');
    if (!row || el.dataset.field !== 'type') return;
    const p = players[Number(row.dataset.index)]!;
    const wasHuman = p.type === 'human';
    p.type = el.value as SeatType;
    // Give a fresh name when switching between people and computer players.
    if (wasHuman !== (p.type === 'human')) {
      p.name = '';
      p.name = p.type === 'human' ? unusedHumanName() : unusedBotName();
    }
    renderPlayers();
    list.querySelector<HTMLSelectElement>(`[data-index="${row.dataset.index}"] select`)?.focus();
  });
  list.addEventListener('click', (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>('[data-action="remove"]');
    if (!button || players.length <= MIN_PLAYERS) return;
    players.splice(Number(button.closest<HTMLElement>('.player-row')!.dataset.index), 1);
    renderPlayers();
  });
  addButton.addEventListener('click', () => {
    if (players.length >= MAX_PLAYERS) return;
    const lastAi = [...players].reverse().find((p) => p.type !== 'human');
    players.push({ name: unusedBotName(), type: lastAi?.type ?? 'medium' });
    renderPlayers();
  });
  form.addEventListener('change', (e) => {
    if ((e.target as HTMLInputElement).name?.startsWith('rule-')) updateRulesCount();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const cleaned = players.map((p, i) => ({ ...p, name: p.name.trim() || (p.type === 'human' ? `Player ${i + 1}` : BOT_NAMES[i]!) }));
    if (!cleaned.some((p) => p.type === 'human')) {
      error.textContent = 'At least one player must be human.';
      return;
    }
    const rules = { ...STANDARD_RULES };
    for (const r of Object.keys(RULE_INFO) as (keyof HouseRules)[]) rules[r] = data.get(`rule-${r}`) === 'on';
    const choice: Saved = {
      players: cleaned,
      targetScore: Number(data.get('target')),
      rules,
      speed: data.get('speed') as Speed,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
    onStart({
      targetScore: choice.targetScore,
      rules: choice.rules,
      speed: choice.speed,
      seats: cleaned.map((p): SeatConfig => (p.type === 'human' ? { name: p.name, type: 'human' } : { name: p.name, type: 'ai', difficulty: p.type })),
    });
  });

  renderPlayers();
  updateRulesCount();
}
