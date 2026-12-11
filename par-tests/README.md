# Tests for the Par game

Two packages, so that each compiles only what it tests (see `../par/README.md` on memory):
- `rules/` tests `../par-rules`. The expected values for the board and movement come from an
  independent port of the TypeScript code.
- `game/` plays scripted sessions through the game protocol in `../par`, as a player would, and
  checks what the game answers and shows.

Each test is a definition of type `[Test] !`.

```bash
cd rules && par test --max_interactions 0
```
```bash
cd game && par test --max_interactions 0
```
