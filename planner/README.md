# The planner

The bot's strategy, in Rust. The bot itself is `../web/src/bot/`: a player of the game's protocol, like the
UI, that asks the planner what to do.

It lives outside the Par game because it works by trying things out: a decision looks at about 240,000
positions, in about 45 ms (native, on one core). In the compiled Par game, the rules alone take about 1 ms for a
move, so the same decision would take about 5 minutes. So the planner has its own copy of the rules. The game is
still the judge: the bot can only choose what the game offers, and what comes of it is what the game says.

## The two copies of the rules

`../web/src/bot/rules.test.ts` (part of `npm test` in `../web`) keeps them the same. It plays the Par game at random,
and at every step asks the planner (`src/check.rs`) whether the game offers the moves, portals and caves it expects,
and whether what an action did is what it would have worked out; for dice, whether it is one of the possible results.
It doesn't check how likely each result is, nor that the planner thinks of everything else the game allows.

After a change to the rules in Par, build both (`npm run engine`) and run it with more positions than usual:

```bash
POSITIONS=5000 npx vitest run src/bot/rules.test.ts      # in ../web; SEED=2 for other games
```

## How it decides

1. It reads the game's view (`src/read.rs`): what the player sees, and no more. The view doesn't have the
   game's random generator, so the planner can't know what the dice will bring.
2. It imagines a few futures (`src/dice.rs`): for each, it rolls dice of its own for all that is still unknown,
   from what the sheet shows can still come up.
3. In each future it looks for good play some turns ahead (`src/search.rs`), keeping the best positions of each
   turn. `src/options.rs` lists what can be done at a hex, `src/evaluate.rs` guesses on which turn a position
   will win; that guess only uses what is visible.
4. It compares the decisions the futures suggest over all the futures, and takes the one that does best on
   average (`src/plan.rs`): up to the next roll of the dice, or the next move. Then it decides again.

One weakness is left: inside an imagined future, the search knows that future's dice, so it is a little too
optimistic about luck. Looking only some turns ahead, and comparing over several futures, keeps that small.

`src/api.rs` has the questions the web app asks (in JSON), `src/web.rs` their JavaScript bindings. The types of
these messages are written on both sides (`../web/src/bot/planner.ts` and `../web/src/engine/model.ts`);
`../web/src/bot/interface.test.ts` checks that they fit. When a field, kind or name changes on one side, it fails
until the other follows. What the planner leaves unread on purpose is listed there (`NOT_READ`).

## How well it plays

In the real game (`npm run bot` in `../web`), with the seeds as names:

| Seeds | Won | By turn 80 | By turn 70 | Average turn |
|---|---|---|---|---|
| 0 to 39 | 40 of 40 | 40 | 33 | 65.0 |
| 40 to 79 (never tried while working on it) | 40 of 40 | 40 | 36 | 64.6 |

(The bot before this one, written in Par, won 8 of seeds 0 to 39, on turn 115 on average.)

It can still lose: in simulated games, about one in a hundred. The lost games looked at ran out of free hexes
next to Marlon before the last ingredients were brought.

## Trying out changes

```bash
cargo test --release
```
`src/bin/sim.rs` plays quick simulated games with the planner's own copy of the rules, about one a second on
four cores. It needs the view of a new game as JSON (what `plannerView` in `../web/src/bot/planner.ts` gives):
```bash
cargo run --release --bin sim -- view.json 0 100
```
Then check in the real game:
```bash
cd ../web && npm run engine && npm run bot -- 0 40
```
