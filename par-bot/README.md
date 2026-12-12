# The bot

A player of the game, written in Par against the game's session types (`../par/src/dragon/Game.par`).
The compiler holds it to the protocol: it can only answer what the game asks and only choose what
the game offers, and, like the game, it is total (every loop in it is bounded).

- `src/bot/Plan.par` is the strategy: pure functions from what a player can see to what to do. The
  bot never sees the dice: it plans with `Plan.Known(view)`, the game's view with a fixed random
  generator, so it can't learn upcoming rolls by trying things out. The comment at the top of the
  file says how it plays.
- `src/bot/Bot.par` plays the protocol with that strategy: one action at a time (`Bot.Act`), a
  setup (`Bot.SetUp`), or a whole game (`Bot.Play`, `Bot.PlayNew`), and tells what happened
  (`Bot.Event`).
- `src/bot/Assist.par` is a session transformer for the browser: it adds `.bot` (the bot plays one
  action) and `.hint` (what it would do, and why) to each turn of the game with undo.
- `src/bot/Runs.par` plays whole games without a browser:

```bash
par run --max_interactions 0 bot/Runs          # seeds 0 to 19: how each ended, and how many it won
```
```bash
par run --max_interactions 0 bot/Runs.Trace    # seed 0, logging every action
```
Tests: `../par-tests/bot`.
