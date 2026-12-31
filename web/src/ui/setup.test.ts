// The game's setup: its file, the game played with it, and games saved before it was kept.
import { beforeAll, describe, expect, it } from "vitest";
import { botSetUp, loadEngineSync, playOut } from "../bot/games";
import { Bot } from "../bot/bot";
import type { Planner } from "../bot/planner";
import { DEFAULT_CONFIG, SageId, Skill, type GameConfig } from "../engine/model";
import type { ParProgram } from "../engine/par";
import { load, readView, sandbox, startReplay, step, type Game, type SavedState } from "../engine/protocol";
import { migrateSave } from "./save";
import { parseSetupFile, serializeSetup } from "./setupFile";

let program: ParProgram;
let planner: Planner;

beforeAll(() => {
  ({ program, planner } = loadEngineSync());
});

// Skills moved about, one taught by two sages, one by none, and no portal stone.
const CUSTOM: GameConfig = {
  skills: {
    [SageId.WithChimney]: [Skill.Spelunking, Skill.SwiftBoots],
    [SageId.SharpRoof]: [Skill.HeftyPockets, Skill.WoodlandExplorer],
    [SageId.SmoothRoof]: [Skill.Negotiation, Skill.SwiftBoots],
  },
  treasures: [DEFAULT_CONFIG.treasures[0]!],
};

// The view and the saved state of a game at a turn.
async function look(game: Game) {
  const s = await step(game);
  const view = await readView(s.view);
  if (s.kind !== "turn") throw new Error("expected a turn");
  const [state, rest] = await s.turn.save();
  return { view, state, rest };
}

describe("the setup file", () => {
  const setup = { seed: "a seed", randomStart: true, config: CUSTOM };

  it("gives back what was saved", () => {
    expect(parseSetupFile(serializeSetup(setup))).toEqual({ setup });
  });

  it("refuses what isn't a setup", () => {
    for (const text of ["nonsense", "{}", serializeSetup(setup).replace("SwiftBoots", "Flying")]) {
      expect(parseSetupFile(text)).toHaveProperty("error");
    }
  });
});

describe("a game's setup", () => {
  it("is the printed one unless said otherwise", async () => {
    const { view } = await look(sandbox(program, "default"));
    expect(view.config).toEqual(DEFAULT_CONFIG);
  });

  it("stays with the game through saving, loading and replaying", async () => {
    const bot = new Bot(planner);
    const set = await look(await botSetUp(program, bot, "custom", undefined, CUSTOM));
    expect(set.view.config).toEqual(CUSTOM);
    let game = set.rest;
    for (let i = 0; i < 40; i++) {
      const s = await step(game);
      const view = await readView(s.view);
      if (s.kind !== "turn") throw new Error("the game ended early");
      game = await bot.act(view, s.turn);
    }
    const later = await look(game);
    expect((await look(load(program, later.state))).view.config).toEqual(CUSTOM);
    expect((await startReplay(program, "custom", later.state, 0)).kind).toBe("running");
  });

  it("can be played to the end", async () => {
    const bot = new Bot(planner);
    const ended = await playOut(bot, await botSetUp(program, bot, "custom", undefined, CUSTOM));
    expect(ended.kind).toBe("won");
  });

  it("is the printed one for a game saved before it was kept", async () => {
    const { state } = await look(sandbox(program, "old"));
    // As saved then: the state's tuple without its last part.
    const without = (rest: unknown): unknown => {
      const [head, tail] = rest as [unknown, unknown];
      return Array.isArray(tail) && tail[1] === null ? [head, null] : [head, without(tail)];
    };
    const old: SavedState = without(state);
    expect(old).not.toEqual(state);
    expect(migrateSave({ version: 3, state: old, bot: [] })?.state).toEqual(state);
    expect(migrateSave({ version: 3, state, bot: [] })?.state).toEqual(state);
  });
});
