import './style.css';
import { GameController } from './ui/controller.ts';
import { SPEEDS, showSetup, type SetupChoice } from './ui/setup.ts';
import { TableView } from './ui/table.ts';

const app = document.querySelector<HTMLDivElement>('#app')!;
const table = new TableView(app, { onNewGame: newGame });
let controller: GameController | null = null;

function newGame(): void {
  controller?.stop();
  controller = null;
  table.detach();
  showSetup(app, startGame);
}

function startGame(choice: SetupChoice): void {
  const game = new GameController(
    { seats: choice.seats, targetScore: choice.targetScore, rules: choice.rules, speed: SPEEDS[choice.speed] },
    {
      present: (events, _before, after) => (controller === game ? table.present(events, after) : Promise.resolve()),
      update: () => {
        if (controller === game) table.render();
      },
    },
  );
  controller = game;
  table.attach(game);
  table.render();
  void game.start();
}

newGame();
