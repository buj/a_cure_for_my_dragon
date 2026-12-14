# The bot

A player of the game, written in Par against the game's session types (`../par/src/dragon/Game.par`).
The compiler holds it to the protocol: it can only answer what the game asks and only choose what
the game offers, and, like the game, it is total (every loop in it is bounded).

- `src/bot/Plan.par` is the strategy: pure functions from what a player can see to what to do. The
  bot never sees the dice: it plans with `Plan.Known(view)`, the game's view with a fixed random
  generator, so it can't learn upcoming rolls by trying things out. The comment at the top of the
  file says how it plays.
- `src/bot/Bot.par` plays the protocol with that strategy: one action at a time (`Bot.Act`), a
  setup (`Bot.SetUp`), or a whole game (`Bot.Play`, `Bot.PlayNew`). What it does is in the game's
  history, like anything a player does.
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

## How well it plays

It wins about one game in five: 9 of seeds 0 to 39 (`bot/Runs.Batch0` to `Batch7`, five seeds
each, to run side by side), in 115 turns on average (the goal in the rules is under 80; the two saved hand-played wins took 90 and 104). The other games end in a dead end, mostly
after 120 to 160 turns, half of them with two recipes made. (The first version won none. The
numbers move by a couple of wins between versions that play about as well, so compare over all 40
seeds.)

What decides a game is that each visit uses up a free hex next to what it visits, and the moves on
the way use up more. Marlon has six such hexes for the eight or so services a game needs from him,
the markets six each, and the board fills up until the dead-end rule ends the game. So the bot
keeps Marlon's hexes for visits to him and makes each visit count, keeps Marlon and home within
reach, and learns Woodland Explorer for the pages of the three forest villages. Where it still
loses:

- It plans one goal at a time, so it travels more than it needs to; routes that serve several
  goals per trip would save hexes and turns.
- The hexes next to the markets and the goods sites run out late in the game, and then a recipe
  can't be finished.
- The four-page recipe is often the one left: it needs every page of its dialect, or the merchant.
