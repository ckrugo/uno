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

Requires [Node.js](https://nodejs.org/) 20+.

```bash
npm install
npm run dev      # start the dev server at http://localhost:5173
npm test         # run unit tests
npm run build    # type-check and build to dist/
```

## Project layout

```
src/
  engine/   pure game rules and state (no DOM), unit tested
  main.ts   browser entry point
```

## Roadmap

1. [x] Project setup
2. [ ] Game engine with full rules and tests
3. [ ] AI players (Easy / Medium / Hard) plus a simulation harness
4. [ ] Graphical table: play against AIs
5. [ ] Setup screen, house rules, multi-round scoring, sound
6. [ ] Deploy to GitHub Pages

## Disclaimer

This is a fan-made, non-commercial project. UNO is a trademark of Mattel, Inc.
This project is not affiliated with or endorsed by Mattel. All card art is original.

## License

[MIT](LICENSE)
