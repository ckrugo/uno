# UNO

An UNO-style card game that runs in your browser, with any mix of human and AI players.

> **Status:** playable against AI opponents. See the [roadmap](#roadmap).

## Features

- You against 1–5 computer players: Easy, Medium or Hard
- Full standard rules: Skip, Reverse, Draw 2, Wild, Wild Draw 4 (with challenges), calling UNO, scoring
- Catch opponents who forget to call UNO (and get caught if you forget!)
- Animated, original card graphics; works on desktop and phones
- Keyboard shortcuts: **D** draw, **K** keep a drawn card, **U** UNO, **C** catch, **1–4** pick a color

Planned: per-seat setup and pass-and-play for several humans, house rules (stacking,
draw until you can play, 7-0, jump-in), and sound.

## Getting started

Requires [Node.js](https://nodejs.org/) 22.18+.

```bash
npm install
npm run dev      # start the dev server at http://localhost:5173
npm test         # run unit tests
npm run build    # type-check and build to dist/
npm run simulate -- --ais easy,medium,hard   # AI-vs-AI games, prints stats (see scripts/simulate.ts)
```

## Project layout

```
src/
  engine/   pure game rules and state (no DOM), unit tested
  ai/       computer players (Easy / Medium / Hard)
  sim/      AI-vs-AI match runner
  ui/       game controller (pacing, UNO windows), table view, setup screen, card art
  main.ts   browser entry point
scripts/    command-line tools (simulation)
```

### How the engine works

The engine is a pure, deterministic reducer:

```ts
import { applyAction, createGame, legalActions } from './src/engine/index.ts';

let { state } = createGame({ players: [{ name: 'You' }, { name: 'Bot' }], seed: 42 });
const [action] = legalActions(state, state.currentPlayer);
const { state: next, events } = applyAction(state, action!);
```

- `applyAction` never mutates its input; it returns a new state plus a list of
  `events` (card played, cards drawn, turn skipped, …) for the UI to animate.
- Illegal actions throw `IllegalActionError`.
- The shuffle is seeded, so the same seed and actions always replay the same game.

Implemented rules: the standard 108-card deck, Skip, Reverse (acts as Skip with two
players), Draw 2, Wild, Wild Draw 4 (legal only without a card of the current color;
the victim may challenge), draw-then-play, calling UNO and being caught (+2),
start-card effects, reshuffling the discard pile, and scoring to 500.

### AI players

Each AI sees only a `PlayerView` (its own hand, hand sizes, the discard pile) and
events with other players' drawn cards hidden, so it cannot cheat.

| Level  | How it plays |
| ------ | ------------ |
| Easy   | Random legal card; random wild colors; often forgets to call UNO. |
| Medium | Saves wilds, sticks to the color it holds most of, sheds high cards, hits a player about to win. Never bluffs or challenges. |
| Hard   | Medium's ideas plus card counting: remembers which colors each opponent drew on, targets whoever is closest to winning, bluffs and challenges Wild Draw 4 based on the odds, and catches forgotten UNOs. |

Compare them with `npm run simulate` (seats rotate each game so nobody gets the
first-turn edge).

## Roadmap

1. [x] Project setup
2. [x] Game engine with full rules and tests
3. [x] AI players (Easy / Medium / Hard) plus a simulation harness
4. [x] Graphical table: play against AIs
5. [ ] Setup screen, house rules, multi-round scoring, sound
6. [ ] Deploy to GitHub Pages

## Disclaimer

This is a fan-made, non-commercial project. UNO is a trademark of Mattel, Inc.
This project is not affiliated with or endorsed by Mattel. All card art is original.

## License

[MIT](LICENSE)
