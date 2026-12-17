# UNO

An UNO-style card game that runs in your browser, with any mix of human and AI players.

> **Status:** playable: against AIs, or with friends on one device. See the [roadmap](#roadmap).

[Play online](https://ckrugo.github.io/uno/)

## Features

- 2–6 players, each one a human or an Easy, Medium or Hard computer player
- Pass-and-play: several people share one screen; each hand stays hidden until its owner takes the device
- Full standard rules: Skip, Reverse, Draw 2, Wild, Wild Draw 4 (with challenges), calling UNO, scoring
- Optional house rules (see below)
- Catch opponents who forget to call UNO (and get caught if you forget!)
- Round-by-round score sheet, games to 100, 250 or 500 points
- Animated, original card graphics; synthesized sound effects (mute with **M**); works on desktop and phones
- Relaxed, Normal or Fast game speed
- Keyboard shortcuts: **D** draw, **K** keep a drawn card, **U** UNO, **C** catch, **1–4** pick a color (or a player to swap with), **M** sound

### House rules

| Rule | What changes |
| ---- | ------------ |
| Stacking | Answer a Draw 2 with a Draw 2, or either with a Wild Draw 4, to pass the growing penalty on. The first player who can't (or won't) stack draws it all and misses their turn. Wild Draw 4 can then be played any time and can't be challenged. |
| Draw to match | Drawing means drawing until you get a card you can play. |
| 7-0 | Playing a 7 swaps hands with a player you choose; playing a 0 passes every hand on in the direction of play. |
| Jump-in | Hold a card identical to the top card (same color and number or symbol)? Play it out of turn; play continues from you. The AIs jump in too. |

## Getting started

Requires [Node.js](https://nodejs.org/) 22.18+.

```bash
npm install
npm run dev      # start the dev server at http://localhost:5173
npm test         # run unit tests
npm run build    # type-check and build to dist/
npm run simulate -- --ais easy,medium,hard   # AI-vs-AI games, prints stats (see scripts/simulate.ts)
npm run simulate -- --rules stacking,jumpIn  # ...with house rules
```

## Project layout

```
src/
  engine/   pure game rules and state (no DOM), unit tested
  ai/       computer players (Easy / Medium / Hard)
  sim/      AI-vs-AI match runner
  ui/       game controller (pacing, UNO windows, jump-ins, pass-and-play), table view,
            setup screen, card art, sound
  main.ts   browser entry point
scripts/    command-line tools (simulation)
```

### How the engine works

The engine is a pure, deterministic reducer:

```ts
import { applyAction, createGame, legalActions } from './src/engine/index.ts';

let { state } = createGame({ players: [{ name: 'You' }, { name: 'Bot' }], seed: 42, rules: { stacking: true } });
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
start-card effects, reshuffling the discard pile, and scoring to 500, plus the
house rules above (`GameConfig.rules`).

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
5. [x] Per-seat setup, pass-and-play, house rules, score sheet, sound, game speed
6. [x] Deploy to GitHub Pages

## Disclaimer

This is a fan-made, non-commercial project. UNO is a trademark of Mattel, Inc.
This project is not affiliated with or endorsed by Mattel. All card art is original.

## License

[MIT](LICENSE)
