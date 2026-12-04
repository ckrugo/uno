# UNO

An UNO-style card game that runs in your browser, with any mix of human and AI players.

> **Status:** early development. See the [roadmap](#roadmap).

## Features (planned)

- 2–6 players: each seat is a human or an AI (Easy / Medium / Hard)
- Pass-and-play for multiple humans on one computer
- Full standard rules: Skip, Reverse, Draw 2, Wild, Wild Draw 4 (with challenges), calling UNO, scoring
- Optional house rules: stacking, draw until you can play, 7-0, jump-in
- Animated card graphics

## Getting started

Requires [Node.js](https://nodejs.org/) 22.18+.

```bash
npm install
npm run dev      # start the dev server at http://localhost:5173
npm test         # run unit tests
npm run build    # type-check and build to dist/
npm run simulate -- --games 1000 --players 4   # bot-vs-bot games, prints stats
```

## Project layout

```
src/
  engine/   pure game rules and state (no DOM), unit tested
  ai/       computer players
  sim/      bot-vs-bot game runner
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

## Roadmap

1. [x] Project setup
2. [x] Game engine with full rules and tests
3. [ ] AI players (Easy / Medium / Hard) plus a simulation harness
4. [ ] Graphical table: play against AIs
5. [ ] Setup screen, house rules, multi-round scoring, sound
6. [ ] Deploy to GitHub Pages

## Disclaimer

This is a fan-made, non-commercial project. UNO is a trademark of Mattel, Inc.
This project is not affiliated with or endorsed by Mattel. All card art is original.

## License

[MIT](LICENSE)
