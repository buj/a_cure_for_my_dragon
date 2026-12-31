# The game in the browser

A Vite + React app that runs the Par game (`../par-app`: the game in `../par` with its transformers) in the
browser, through the wasm host (`../host`).

- `src/engine/` talks to the game:
  - `par.ts` loads the wasm host and the compiled game;
  - `protocol.gen.ts` is the TypeScript mirror of the game protocol, generated from the Par types by
    `../tools/protogen` (`npm run protogen`): one class per session type, and each object can be used
    only once;
  - `protocol.ts` adds a little on top: choosing from picks and menus by value, reading the view, and
    one step of the game at a time;
  - `data.ts` decodes the plain data the game sends into the types in `model.ts`.
- `src/bot/` is the bot: a player of the same protocol. `bot.ts` plays, `planner.ts` asks the planner
  (`../planner`, in Rust) what to do, telling it only what the view shows, `setups.ts` has the setups it
  plays, and `games.ts` plays whole games without a browser.
- `src/ui/` is the interface:
  - `driver.ts` walks the protocol and asks the player whenever the protocol needs an answer;
  - `useGame.ts` turns that into React state;
  - `Board.tsx` and `widgets.tsx` come from the earlier TypeScript version's UI;
  - on a turn, click a hex to move there, or long-press a hex next to you to interact with it;
  - undo (button or ctrl + z) and automatic collecting come from the Par game's transformers;
  - after every action the game is saved in localStorage (the state the game hands over, and the
    log's own lines), and a reload carries on from there;
  - the game keeps its own history in its state (`../par-rules` `History`: every move, trade, draw of
    the dice and so on, with the turn), so undo and saves carry it along, and the view shows it. The
    log panel is written from it (`src/ui/logText.ts`), with the UI's own lines (the questions and
    answers, hints, undo) put among it, each by how much history there was when it was said. The
    game menu's "💾 Export this game" downloads the history as JSON, with the log, the outcome and
    the saved state (`src/ui/exportGame.ts`), for keeping and analysing games. "📂 Load a game…" in the
    same menu loads such a file (or a bare save) again (`src/ui/loadGame.ts`); a file from other rules
    (`RULES_VERSION` in `exportGame.ts`, to be raised when a change to the rules stops old games from
    replaying) is refused;
  - every row of the log has a ⟲ button that replays the game from there (`replay` in `driver.ts`,
    and `../par/src/dragon/Replay.par`): the game shows each recorded action in turn (⏭ skips to the
    last), and when it is back at the last move you play on. A game that ended is saved with how it ended (the
    ending's `save`: the state before the last action, and what it wrote), so that a replay plays the winning
    (or last) move too, and a reload comes back to the ending. A history that doesn't replay (the rules
    changed) says so, and the game carries on from where it was;
  - the bot: 💡 Hint shows what it would do (on the board and in the
    log), 🤖 plays one action for you, "let the bot play" lets it play on its own. In the setup, 🤖 picks the next
    hex (the starting hex, then the three buildings) and "let the bot play" goes on to set up and play. What it plays can be undone like anything else. 
  - "New game…" in the game menu opens the new game window (`NewGameDialog.tsx`): the seed; "random start",
    with which the start and the three buildings are drawn from the seed instead of being picked
    (`Main.RandomSetUp`); which skills each sage teaches (any of them, by several sages or by none) and which
    treasures can be found (`Types.Config`, part of the game's state from then on); the default setup; and
    saving and loading the setup as JSON (`setupFile.ts`). The skill lists, tooltips, the bot and the crosses
    on treasures that aren't in the game follow the setup of the game on the board.

There is no game logic in TypeScript: legal moves, trades, rolls and so on all come from the Par game. (The
planner has its own copy of the rules, to think ahead with; what it decides is played in the Par game.)

## Building
The engine needs the `par` CLI and `wasm-bindgen`, both at the versions pinned in `../host/Cargo.toml`
(build `par` with `../tools/par/build.sh`; the pinned fork has a fix for the compiler's memory use),
and a Rust toolchain with the `wasm32-unknown-unknown` target. It also checks that the generated
protocol code is up to date.
```bash
PAR=/path/to/par npm run engine
```
```bash
npm install && npm run dev
```

## Deploying
By hand, to GitHub Pages (the `gh-pages` branch), as before:
```bash
PAR=/path/to/par npm run deploy
```
This builds the engine and the app, then pushes `dist/` to the `gh-pages` branch.

## Tests
```bash
npm test
```
This runs, in Node:
- a scripted session;
- undo, and saving and loading (through JSON, as in localStorage);
- a random player that plays several games (half from `Game.Sandbox`, which has every skill and
  artifact) through every part of the protocol;
- the bot: its setups and hints, two games that differ only in the dice to come (it must play them the
  same until the dice are rolled), and whole games;
- the messages between the bot and the planner: the same fields, kinds and names on both sides
  (`src/bot/interface.test.ts`);
- the planner's copy of the rules, against the Par game (`src/bot/rules.test.ts`, about 40 seconds; see
  `../planner/README.md`).

A mismatch between the mirror and the Par types would crash the game, so this catches one.

How well the bot plays (whole games, one process per core; about two to three minutes for 20 on four cores):
```bash
npm run bot -- 0 40            # the bot sets up the games
npm run bot -- 0 40 random     # random starts, as in the app
```

End to end, against a production build:
```bash
npm run build && npx vite preview --port 4173
```
```bash
node e2e/smoke.mjs
```
```bash
node e2e/bot.mjs
```
The second one lets the bot set up a game, asks for a hint, lets the bot play, and undoes its last
action.
