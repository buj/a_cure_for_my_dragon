// The bot, playing the compiled game with the planner's decisions. Needs `npm run engine` first.
import { beforeAll, describe, expect, it } from "vitest";
import type { Position } from "../engine/model";
import type { ParProgram } from "../engine/par";
import { load, newGame, openPick, readView, sandbox, startReplay, step, type Game, type SavedState } from "../engine/protocol";
import { Bot } from "./bot";
import { botSetUp, loadEngineSync, playOut } from "./games";
import type { Planner } from "./planner";
import { SETUPS } from "./setups";

let program: ParProgram;
let planner: Planner;

beforeAll(() => {
  ({ program, planner } = loadEngineSync());
});

async function turnOf(game: Game) {
  const s = await step(game);
  if (s.kind !== "turn") throw new Error("expected a turn");
  return { view: await readView(s.view), turn: s.turn };
}

// The same game with other dice to come. (The random generator is the last of the state's ten parts.)
function withOtherDice(state: SavedState): SavedState {
  const copy = JSON.parse(JSON.stringify(state)) as unknown;
  let rest = copy as [unknown, unknown];
  for (let i = 0; i < 9; i++) rest = rest[1] as [unknown, unknown];
  expect(typeof rest[0]).toMatch(/number|string/);
  rest[0] = typeof rest[0] === "number" ? 12345 : "12345";
  return copy as SavedState;
}

describe("the bot", () => {
  it("sets up from any start, with hexes the game offers", async () => {
    for (const setup of SETUPS) {
      let options: Position[] = (await openPick((await newGame(program, "setup")).setup)).options;
      expect(options).toContainEqual(setup[0]);
      const bot = new Bot(planner);
      options = [setup[1], setup[2], setup[3]];
      expect([1, 2, 3].map((n) => bot.setUp(options, setup.slice(0, n)))).toEqual(options);
      const { view, turn } = await turnOf(await botSetUp(program, bot, "setup", setup[0]));
      expect(view.pos).toEqual(setup[0]);
      turn.quit();
    }
  });

  it("gives as a hint what it then does", async () => {
    const bot = new Bot(planner);
    const { view, turn } = await turnOf(await botSetUp(program, bot, "hint"));
    const { action } = bot.advise(view);
    expect(view.actions).toContainEqual(action);
    const after = await turnOf(await bot.act(view, turn));
    const last = after.view.history.at(-1)!.event;
    expect(action.kind === "move" && last.kind === "moved" && last.pos).toEqual(action.pos);
    after.turn.quit();
  });

  it("can't tell what the dice will be", async () => {
    const start = await turnOf(await botSetUp(program, new Bot(planner), "dice"));
    const [state, rest] = await start.turn.save();
    (await turnOf(rest)).turn.quit();
    // Until the dice are rolled, it plays both games the same.
    const [one, other] = [load(program, state), load(program, withOtherDice(state))].map((game) => ({ game, bot: new Bot(planner) }));
    let rolled = false;
    for (let i = 0; i < 40 && !rolled; i++) {
      const turns = [await turnOf(one!.game), await turnOf(other!.game)];
      const history = turns.map((t) => JSON.stringify(t.view.history));
      rolled = history[0] !== history[1];
      if (!rolled) expect(one!.bot.advise(turns[0]!.view)).toEqual(other!.bot.advise(turns[1]!.view));
      one!.game = await one!.bot.act(turns[0]!.view, turns[0]!.turn);
      other!.game = await other!.bot.act(turns[1]!.view, turns[1]!.turn);
    }
    expect(rolled).toBe(true);
  });

  it("plays with every skill and artifact, and without automatic collecting", async () => {
    const { turn } = await turnOf(sandbox(program, "sandbox"));
    const ended = await playOut(new Bot(planner), turn.autoCollect(false));
    expect(ended.kind).toBe("won");
    expect(ended.turn).toBeLessThan(60);
  });

  it("wins a game, which can be replayed", async () => {
    const bot = new Bot(planner);
    let game = await botSetUp(program, bot, "0");
    let state: SavedState | undefined;
    for (;;) {
      const s = await step(game);
      const view = await readView(s.view);
      if (s.kind !== "turn") {
        expect(s.kind).toBe("won");
        expect(view.turn).toBeLessThanOrEqual(80);
        s.ending.quit();
        break;
      }
      const [saved, rest] = await s.turn.save();
      state = saved;
      const next = await step(rest);
      if (next.kind !== "turn") throw new Error("saving changes nothing");
      game = await bot.act(view, next.turn);
    }
    // Replayed from the seed, it comes to the same state (the one before the last action).
    const started = await startReplay(program, "0", state!, 0);
    if (started.kind !== "running") throw new Error(`the history makes no sense at ${started.at}`);
    for (let running = started.running; ; ) {
      const next = await (await running.receive()[1].receive())[1].next();
      if (next.kind === "diverged") throw new Error(`the replay diverged at ${next.value}`);
      if (next.kind === "done") {
        expect(next.value).toEqual(state);
        break;
      }
      running = next.rest.next();
    }
  });
});
