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
- `Undoable` wraps AutoCollect. It remembers the state before each of the player's actions, and adds
  `.undo` (also after the game ended). An automatic collect is never an undo step of its own.

They forward everything they don't change through `src/dragon/Relay.par`: one relay per sub-protocol,
which passes it through while what comes after it changes. Relay.par is generated from the protocol
types by `../tools/protogen`. `src/dragon/Main.par` stacks them: it's what
the browser plays (`Main.NewGame`, `Main.Load` for a saved state, `Main.Sandbox` for tests).

The rules themselves live in `../par-rules`, imported as `@rules`. `src/Spike.par` is the Phase 0
spike, still used by `../host/tests`.

## Building
Build with `--max_interactions 0`, which turns off the compiler's ahead-of-time evaluation of
definitions. With it on (the default), memory grows with every definition evaluated: the game plus
tests once took about 13.5 GB. For the same reason the code is split into layered packages:
- `../par-rules`: the rules;
- `../par`: the flow, which depends on the rules;
- `../par-tests/rules` and `../par-tests/game`: tests for each.

Each package compiles everything it depends on. With the split, every build stays around 7–9 GB.
`par check` has no such flag, so the test packages serve as the check.

```bash
par compile --max_interactions 0
```
The `par` CLI must be built from the rev pinned in `../host/Cargo.toml`.
