// Plays many AI-vs-AI games and prints how each seat type does.
// Usage: npm run simulate -- [--ais easy,medium,hard] [--games 200] [--seed 1] [--target 500] [--samples 300]
//        [--rules stacking,drawToMatch,sevenO,jumpIn]
// --samples sets Hard's look-ahead per decision (0 = rules only, ~100x faster).
// Seats rotate every game so no AI benefits from going first.
import { DIFFICULTIES, createAi, type Difficulty } from '../src/ai/index.ts';
import { STANDARD_RULES, type HouseRules } from '../src/engine/index.ts';
import { playMatch } from '../src/sim/playMatch.ts';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
}
function numArg(name: string, fallback: number): number {
  const value = Number(arg(name, String(fallback)));
  if (!Number.isFinite(value)) throw new Error(`--${name} must be a number`);
  return value;
}

const lineup = arg('ais', 'easy,medium,hard').split(',') as Difficulty[];
for (const d of lineup) if (!DIFFICULTIES.includes(d)) throw new Error(`Unknown AI "${d}" (use ${DIFFICULTIES.join(', ')})`);
if (lineup.length < 2 || lineup.length > 10) throw new Error('Need 2 to 10 AIs');
const games = numArg('games', 200);
const samples = process.argv.includes('--samples') ? numArg('samples', 300) : undefined;
const seed = numArg('seed', 1);
const targetScore = numArg('target', 500);
const n = lineup.length;
const rules: Partial<HouseRules> = {};
for (const r of arg('rules', '').split(',').filter(Boolean)) {
  if (!(r in STANDARD_RULES)) throw new Error(`Unknown rule "${r}" (use ${Object.keys(STANDARD_RULES).join(', ')})`);
  rules[r as keyof HouseRules] = true;
}

const gameWins = new Array<number>(n).fill(0);
const roundWins = new Array<number>(n).fill(0);
const points = new Array<number>(n).fill(0);
let rounds = 0;
const start = performance.now();
for (let g = 0; g < games; g++) {
  // Entry i sits in seat (i + g) % n.
  const seatOf = (i: number) => (i + g) % n;
  const ais = new Array(n);
  lineup.forEach((d, i) => (ais[seatOf(i)] = createAi(d, seed * 7919 + g * 31 + i, { samples })));
  const result = playMatch({ ais, seed: seed + g, targetScore, rules });
  rounds += result.rounds;
  lineup.forEach((_, i) => {
    if (result.winner === seatOf(i)) gameWins[i]!++;
    roundWins[i]! += result.roundWins[seatOf(i)]!;
    points[i]! += result.points[seatOf(i)]!;
  });
}
const seconds = (performance.now() - start) / 1000;

const pct = (x: number, total: number) => `${((100 * x) / total).toFixed(1)}%`.padStart(7);
console.log(`${games} games to ${targetScore} points, ${rounds} rounds, seeds ${seed}..${seed + games - 1}`);
if (Object.keys(rules).length > 0) console.log(`house rules: ${Object.keys(rules).join(', ')}`);
if (lineup.includes('hard')) console.log(`hard look-ahead: ${samples ?? 'default'} samples`);
console.log(`fair share would be ${pct(1, n)}\n`);
console.log('  AI       games won  rounds won  points/round');
lineup.forEach((d, i) => {
  console.log(
    `  ${d.padEnd(8)} ${pct(gameWins[i]!, games)}    ${pct(roundWins[i]!, rounds)}     ${(points[i]! / rounds).toFixed(1).padStart(6)}`,
  );
});
console.log(`\n${seconds.toFixed(2)}s (${(games / seconds).toFixed(0)} games/s)`);
