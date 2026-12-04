import type { Difficulty } from '../ai/index.ts';
import type { SeatConfig } from './controller.ts';

export interface SetupChoice {
  seats: SeatConfig[];
  targetScore: number;
}

interface Saved {
  name: string;
  opponents: number;
  difficulty: Difficulty;
  targetScore: number;
}

const STORAGE_KEY = 'uno.setup';
const BOT_NAMES = ['Ada', 'Max', 'Juno', 'Rex', 'Ivy'];
const DEFAULTS: Saved = { name: 'You', opponents: 3, difficulty: 'medium', targetScore: 500 };

function load(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Shows the new-game screen and calls `onStart` with the chosen setup. */
export function showSetup(root: HTMLElement, onStart: (choice: SetupChoice) => void): void {
  const saved = load();
  const radio = (name: string, value: string | number, label: string, checked: boolean, hint = '') =>
    `<label class="choice"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>`;

  root.innerHTML = `
    <main class="setup">
      <h1 class="logo">UNO</h1>
      <p class="tagline">Match colors and numbers. Be first to empty your hand.</p>
      <form class="setup__form">
        <label class="field"><span>Your name</span>
          <input name="name" maxlength="16" value="${escapeAttr(saved.name)}" autocomplete="off" required>
        </label>
        <fieldset><legend>Opponents</legend>
          <div class="choices">${[1, 2, 3, 4, 5].map((n) => radio('opponents', n, String(n), n === saved.opponents)).join('')}</div>
        </fieldset>
        <fieldset><legend>Difficulty</legend>
          <div class="choices">
            ${radio('difficulty', 'easy', 'Easy', saved.difficulty === 'easy', 'plays at random')}
            ${radio('difficulty', 'medium', 'Medium', saved.difficulty === 'medium', 'plays sensibly')}
            ${radio('difficulty', 'hard', 'Hard', saved.difficulty === 'hard', 'counts cards')}
          </div>
        </fieldset>
        <fieldset><legend>Play to</legend>
          <div class="choices">${[100, 250, 500].map((n) => radio('target', n, `${n} pts`, n === saved.targetScore)).join('')}</div>
        </fieldset>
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
          <li>Winning a round scores the cards left in everyone else's hands. Keys: D draw, K keep, U UNO, C catch, 1–4 colors.</li>
        </ul>
      </details>
    </main>`;

  const form = root.querySelector('form')!;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const choice: Saved = {
      name: String(data.get('name') ?? '').trim() || 'You',
      opponents: Number(data.get('opponents')),
      difficulty: data.get('difficulty') as Difficulty,
      targetScore: Number(data.get('target')),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
    const bots = BOT_NAMES.filter((n) => n.toLowerCase() !== choice.name.toLowerCase());
    onStart({
      targetScore: choice.targetScore,
      seats: [
        { name: choice.name, type: 'human' },
        ...Array.from({ length: choice.opponents }, (_, i) => ({ name: bots[i]!, type: 'ai' as const, difficulty: choice.difficulty })),
      ],
    });
  });
}
