# A cure for my dragon

An implementation of this print-and-play game:
[https://boardgamegeek.com/blogpost/141155/print-and-play-cure-my-dragon](https://boardgamegeek.com/blogpost/141155/print-and-play-cure-my-dragon)

more info here:
[https://boardgamegeek.com/thread/2969899/wip-cure-my-dragon-13th-roll-write-game-design-con/page/1](https://boardgamegeek.com/thread/2969899/wip-cure-my-dragon-13th-roll-write-game-design-con/page/1)

(disclaimer: I am not the author of the game, credits to them, I am not affiliated in any way. I just implemented it)

If you find any bugs, feel free to file an issue.

# How it's made

The game is written in [Par](https://github.com/par-team/par-lang), a language built on linear logic
and session types, and runs in the browser through WebAssembly.

- `par-rules/`: the rules (board, inventory, recipes, dice, …) as plain Par functions.
- `par/`: the game flow. `par/src/dragon/Game.par` is a session type that *is* the game's protocol:
  what the game offers at each point, what the player can answer, in what order, and how it ends.
  Session transformers add automatic collecting and undo.
- `par-app/`: what the browser runs: the game with its transformers.
- `par-tests/`: tests for each.
- `host/`: a small Rust host that runs the compiled game in the browser (wasm-bindgen), knowing nothing
  about the game itself.
- `tools/protogen/`: generates the TypeScript mirror of the protocol, and Par's relays, from the Par types.
- `tools/par/`: builds the `par` compiler at the pinned version, from a fork with a fix for its memory use.
- `web/`: the React interface, which drives the game through the generated mirror. No game logic in
  TypeScript. It also has the bot (`web/src/bot/`), which gives hints, plays an action for you, or plays on
  its own, through the same mirror.
- `planner/`: the bot's strategy, in Rust: it thinks ahead from what a player can see.

See `web/README.md` for building, testing and deploying, and `docs/` for the design.

# Trailer

(Purpose of trailer is mainly to show controls, not to be an exhaustive rules explanation. For that, see one of the above links.)

Your dragon is sick. What can be done? You have to set out on a journey to brew the spiciest most arcane recipes of all time to bring him back!

![](./readme_res/0.png)

Trade ingredients on the markets

![](./readme_res/trade.png)

accumulate a ton of ingredients and learn new skills to help you along the way

![](./readme_res/inventory_skills.png)

discover legendary artifacts

![](./readme_res/artifacts.png)

and a shit ton of other stuff (among them collecting pages from old books, translating them then assembling them to obtain the recipes) so that finally,
your recipe is finished!

![](./readme_res/fin.png)

And then you have to go back to your original position, where your dragon is resting, to feed him the brewed stuff. And then you win!

[https://buj.github.io/a_cure_for_my_dragon/](https://buj.github.io/a_cure_for_my_dragon/)
