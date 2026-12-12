# Tests for the Par game

One package per package tested:
- `rules/` tests `../par-rules`. The expected values for the board and movement come from an
  independent port of the TypeScript code.
- `game/` plays scripted sessions through the game protocol in `../par`, as a player would, and
  checks what the game answers and shows.
- `bot/` checks the bot's decisions in set-up situations (`../par-bot`), that its hints and actions
  work in the game the browser plays, and lets it play the first 40 actions of a game. Whole games:
  `par run --max_interactions 0 bot/Runs` in `../par-bot`.

Each test is a definition of type `[Test] !`.

```bash
cd rules && par test --max_interactions 0
```
```bash
cd game && par test --max_interactions 0
```
```bash
cd bot && par test --max_interactions 0
```
