// Plays many games between random-move bots and prints statistics.
// Usage: npm run simulate -- [--games 1000] [--players 4] [--seed 1]
import { playRandomGame } from '../src/sim/playRandomGame.ts';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? Number(process.argv[i + 1]) : fallback;
  if (!Number.isFinite(value)) throw new Error(`--${name} must be a number`);
  return value;
}

const games = arg('games', 1000);
const players = arg('players', 4);
const seed = arg('seed', 1);

const wins = new Array<number>(players).fill(0);
let rounds = 0;
let actions = 0;
const start = performance.now();
for (let g = 0; g < games; g++) {
  const result = playRandomGame({ players, seed: seed + g });
  wins[result.winner]! += 1;
  rounds += result.rounds;
  actions += result.actions;
}
const seconds = (performance.now() - start) / 1000;

console.log(`${games} games, ${players} random players, seeds ${seed}..${seed + games - 1}`);
console.log(`avg rounds/game:  ${(rounds / games).toFixed(2)}`);
console.log(`avg actions/game: ${(actions / games).toFixed(1)}`);
console.log(`wins by seat:     ${wins.map((w, i) => `${i}: ${((100 * w) / games).toFixed(1)}%`).join('  ')}`);
console.log(`time:             ${seconds.toFixed(2)}s (${(games / seconds).toFixed(0)} games/s)`);
