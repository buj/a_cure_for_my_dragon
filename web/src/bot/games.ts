// Whole games played by the bot, without a browser (scripts/bot.mjs runs them).
import { readFileSync } from "node:fs";
import type { Position } from "../engine/model";
import { loadProgramSync, type ParProgram } from "../engine/par";
import { newGame, openPick, readView, step, type Game, type Pick, type SetupView } from "../engine/protocol";
import { Bot } from "./bot";
import { loadPlannerSync, type Planner } from "./planner";

const read = (path: string) => readFileSync(new URL(path, import.meta.url));

export function loadEngineSync(): { program: ParProgram; planner: Planner } {
  return {
    program: loadProgramSync(read("../engine/host/dragon_host_bg.wasm"), read("../engine/dragon.pvm")),
    planner: loadPlannerSync(read("../engine/planner/dragon_planner_bg.wasm")),
  };
}

// A new game, set up by the bot (from the start it is given, if any).
export async function botSetUp(program: ParProgram, bot: Bot, seed: string, start?: Position): Promise<Game> {
  let pick: Pick<Position, unknown> = (await newGame(program, seed)).setup;
  const picked: Position[] = [];
  for (;;) {
    const open = await openPick(pick);
    const [p, rest] = await open.take(start !== undefined && picked.length === 0 ? start : bot.setUp(open.options, picked));
    picked.push(p);
    if (picked.length === 4) return rest as Game;
    pick = (rest as { receive(): [SetupView, Pick<Position, unknown>] }).receive()[1];
  }
}

export type Ended = { kind: "won" | "deadEnd" | "gaveUp"; turn: number };

// Plays a game to its end, or until a turn.
export async function playOut(bot: Bot, game: Game, untilTurn = 200): Promise<Ended> {
  for (;;) {
    const s = await step(game);
    const view = await readView(s.view);
    if (s.kind !== "turn") {
      s.ending.quit();
      return { kind: s.kind, turn: view.turn };
    }
    if (view.turn >= untilTurn) {
      s.turn.quit();
      return { kind: "gaveUp", turn: view.turn };
    }
    game = await bot.act(view, s.turn);
  }
}
