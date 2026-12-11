# Tests for the Par game

Tests for the game package in `../par` (imported as `@game`), kept in their own package so the
compiled game doesn't contain them. Each test is a definition of type `[Test] !`. Expected values
for the board and movement come from an independent port of the TypeScript code.

```bash
par test --max_interactions 0
```
See `../par/README.md` for why `--max_interactions 0`.
