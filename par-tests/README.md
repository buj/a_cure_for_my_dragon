# Tests for the Par game

One package per package tested:
- `rules/` tests `../par-rules`. The expected values for the board and movement come from an
  independent port of the TypeScript code.
- `game/` plays scripted sessions through the game protocol in `../par`, as a player would, and
  checks what the game answers and shows.
- `app/` checks what the browser plays (`../par-app`).

Each test is a definition of type `[Test] !`.

```bash
cd rules && par test --max_interactions 0
```
```bash
cd game && par test --max_interactions 0
```
```bash
cd app && par test --max_interactions 0
```
