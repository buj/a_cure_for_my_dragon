import { describe, expect, it } from "vitest";
import type { HistoryEntry } from "../engine/data";
import { AlchemicalResource, Dialect } from "../engine/model";
import { buildLog as buildRows, type BotRanges } from "./logText";
import { migrateSave } from "./save";

// The texts of the rows.
const buildLog = (bot: BotRanges, history: HistoryEntry[]) => buildRows(bot, history).map((row) => row.text);

const pos = (x: number, y: number) => ({ x, y });
const setup: HistoryEntry[] = [
  { turn: 0, event: { kind: "start", pos: pos(-5, 0) } },
  { turn: 0, event: { kind: "placed", resource: AlchemicalResource.Honey, pos: pos(0, 5) } },
  { turn: 0, event: { kind: "placed", resource: AlchemicalResource.Waterlily, pos: pos(-3, 2) } },
  { turn: 0, event: { kind: "placed", resource: AlchemicalResource.Mushroom, pos: pos(-8, 3) } },
];

describe("buildLog", () => {
  it("writes the setup, then turn 0", () => {
    expect(buildLog([], setup)).toEqual([
      "Set out from (-5, 0).",
      "Built a 🍯 building at (0, 5).",
      "Built a 🌺 building at (-3, 2).",
      "Built a 🍄 building at (-8, 3).",
      "— Turn 0 —",
    ]);
  });

  it("writes what happened, with the turn's marker after a move", () => {
    const history: HistoryEntry[] = [
      ...setup,
      { turn: 1, event: { kind: "moved", pos: pos(-4, 1) } },
      { turn: 1, event: { kind: "collected", resource: AlchemicalResource.Waterlily } },
      { turn: 1, event: { kind: "page", pos: pos(-2, 0), page: { dialect: Dialect.Mouse, cost: AlchemicalResource.Honey } } },
    ];
    expect(buildLog([], history).slice(5)).toEqual([
      "Moved to (-4, 1).",
      "— Turn 1 —",
      "Collected 🌺 (as much as fits).",
      expect.stringContaining("has the page"),
    ]);
  });

  it("tells each row where in the history it is, for replaying from there", () => {
    const history: HistoryEntry[] = [...setup, { turn: 1, event: { kind: "moved", pos: pos(-4, 1) } }, { turn: 1, event: { kind: "collected", resource: AlchemicalResource.Waterlily } }];
    expect(buildRows([], history).slice(4)).toEqual([
      { text: "— Turn 0 —", at: 3 },
      { text: "Moved to (-4, 1).", at: 4 },
      { text: "— Turn 1 —", at: 4 },
      { text: "Collected 🌺 (as much as fits).", at: 5 },
    ]);
  });

  it("marks what the bot's actions wrote with a bot, and a turn's marker not", () => {
    const history: HistoryEntry[] = [
      ...setup,
      { turn: 1, event: { kind: "moved", pos: pos(-4, 1) } },
      { turn: 1, event: { kind: "collected", resource: AlchemicalResource.Waterlily } },
      { turn: 2, event: { kind: "moved", pos: pos(-3, 0) } },
    ];
    // The bot's action wrote events 4 and 5; the next move is the player's.
    expect(buildLog([[4, 6]], history).slice(5)).toEqual([
      "🤖 Moved to (-4, 1).",
      "— Turn 1 —",
      "🤖 Collected 🌺 (as much as fits).",
      "Moved to (-3, 0).",
      "— Turn 2 —",
    ]);
  });

  it("says what the Golden Die offered, and what the player did", () => {
    const history: HistoryEntry[] = [
      ...setup,
      { turn: 3, event: { kind: "goldenDie", first: { kind: "dialect", dialect: Dialect.Mouse }, rerolled: true } },
      { turn: 3, event: { kind: "dialect", recipe: 0, dialect: Dialect.Fish } },
    ];
    expect(buildLog([], history).slice(5)).toEqual([
      "🎲 Golden Die: the first roll was 🐭; rolled again.",
      "🎲 Recipe 0 is written in 🐟.",
    ]);
  });

  it("marks the turn after leaving a cave", () => {
    const history: HistoryEntry[] = [...setup, { turn: 5, event: { kind: "leftCave", from: pos(0, 11), to: pos(1, 11) } }];
    expect(buildLog([], history).slice(5)).toEqual(["You come out of the cave at (1, 11).", "— Turn 5 —"]);
  });

  it("says how the game ended, from the history", () => {
    const history: HistoryEntry[] = [...setup, { turn: 9, event: { kind: "won" } }];
    expect(buildLog([], history).slice(5)).toEqual(["🐉 Kaspen is cured! You won."]);
    expect(buildLog([], [...setup, { turn: 9, event: { kind: "deadEnd" } }]).slice(5)).toEqual(["☠️ A dead end: there is nowhere left to go."]);
  });
});

describe("migrateSave", () => {
  const state = { some: "state" };

  it("keeps a current save", () => {
    expect(migrateSave({ version: 3, state, bot: [[4, 6]], seed: "s" })).toEqual({ version: 3, state, bot: [[4, 6]], seed: "s" });
  });

  it("reads the one before, whose bot actions were lines that said so, each up to the next line", () => {
    const old = {
      version: 2,
      state,
      seed: "s",
      uiLog: [
        { at: 0, text: 'New game, seed "s", set up by the bot.' },
        { at: 4, text: "🤖 The bot plays an action." },
        { at: 6, text: "▶ visit the village at (-2, 0)" },
        { at: 9, text: "", bot: true },
      ],
    };
    expect(migrateSave(old)).toEqual({ version: 3, state, bot: [[4, 6], [9, Number.MAX_SAFE_INTEGER]], seed: "s" });
  });

  it("refuses what isn't a save", () => {
    expect(migrateSave({ version: 1, state })).toBeNull();
    expect(migrateSave("nonsense")).toBeNull();
    expect(migrateSave({ version: 3 })).toBeNull();
  });
});
