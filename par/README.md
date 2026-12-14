# The game in Par

**`src/dragon/Game.par` is the formal definition of the game flow.** Its session types spell out
everything the game offers, every answer the player can give, and in what order:
- setup,
- each turn's legal actions,
- one sub-protocol per interaction (market, merchant, sage, Marlon, village, cave, portal),
- every die roll with the Golden Die's reroll,
- the endings: won, or the rules' dead end.

The rest of `Game.par` implements the game's side. The compiler holds it to the protocol, and
checks that every interaction ends. The implementation passes the player's channel through one
helper per interaction (like the core library's `List.Copy`), so each part stays separate and the
whole stays total.

`src/dragon/Player.par` has helpers for the player's side: choosing from picks and menus by value,
keeping or rerolling dice, and quitting.

**Session transformers** wrap the game and serve a richer one (`src/dragon/Transformers.par`):
- `AutoCollect` collects at an adjacent production building by itself when there's room, and adds
  `.autoCollect(on)`.
- `Tidy` serves the same game with the options that do nothing left out (the same protocol, so it goes
  under the others): market trades whose gain would all be thrown away for lack of room; when giving to
  Marlon, more of an ingredient than the recipe still needs, ingredients that can't be given (they aren't
  asked about at all; if none can be given, the log says so). Marlon and the market are still offered when
  they have nothing to do; asking for one adds a `.nothingToDo` entry (with the reason) to the view's
  history. The game's own definition still allows all of these.
- `Undoable` wraps AutoCollect (and puts Tidy under it). It remembers the state before each of the player's actions, and adds
  `.undo` (also after the game ended). An automatic collect is never an undo step of its own.

They forward everything they don't change through `src/dragon/Relay.par`: one relay per sub-protocol,
which passes it through while what comes after it changes. Relay.par is generated from the protocol
types by `../tools/protogen`. `../par-app` stacks them, with the bot (`../par-bot`) on top: that's
what the browser plays.

**Replaying** (`src/dragon/Replay.par`): a recorded game (the history in a state, and the seed it began with)
can be played again by a player that takes its choices from the events instead of a strategy. The events
are cut into units (what one action left behind), each played on the plain game and checked against the
events it came from, so a history the rules no longer produce is found out at the first event that
differs. `Replay.Start` replays from the beginning (or from the last completed action at or before an
event), `Replay.From` from any state the game went through. The browser reaches it through
`Main.ReplayGame`.

The rules themselves live in `../par-rules`, imported as `@rules`. `src/Spike.par` is the Phase 0
spike, still used by `../host/tests`.

## Building
Build with `--max_interactions 0`, which turns off the compiler's ahead-of-time evaluation of
definitions, and with the `par` CLI built by `../tools/par/build.sh`: at the pinned revision, the
compiler's memory grows with the square of the program's size, and the pinned fork fixes that (the
game compiles in about 0.3 GB instead of 8.7). The code is in layered packages:
- `../par-rules`: the rules;
- `../par`: the flow, which depends on the rules;
- `../par-bot`: the bot, which plays the flow;
- `../par-app`: what the browser plays (the flow with its transformers and the bot);
- `../par-tests/rules`, `../par-tests/game` and `../par-tests/bot`: tests for each.

`par check` has no `--max_interactions` flag, so the test packages serve as the check.

```bash
par compile --max_interactions 0
```
The `par` CLI must be built from the rev pinned in `../host/Cargo.toml` (`../tools/par/build.sh` does it).
