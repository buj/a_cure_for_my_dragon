import { describe, expect, it } from "vitest";
import type { HistoryEntry } from "../engine/data";
import { AlchemicalResource, Dialect } from "../engine/model";
import { buildLog as buildRows, type UiLine } from "./logText";

// The texts of the rows.
const buildLog = (lines: UiLine[], history: HistoryEntry[]) => buildRows(lines, history).map((row) => row.text);

const pos = (x: number, y: number) => ({ x, y });
const setup: HistoryEntry[] = [
  { turn: 0, event: { kind: "start", pos: pos(-5, 0) } },
  { turn: 0, event: { kind: "placed", resource: AlchemicalResource.Honey, pos: pos(0, 5) } },
  { turn: 0, event: { kind: "placed", resource: AlchemicalResource.Waterlily, pos: pos(-3, 2) } },
  { turn: 0, event: { kind: "placed", resource: AlchemicalResource.Mushroom, pos: pos(-8, 3) } },
];

describe("buildLog", () => {
  it("puts the setup's questions first, then turn 0", () => {
    const lines: UiLine[] = [
      { at: 0, text: "❓ Choose your starting point ➜ (-5, 0)" },
      { at: 0, text: "❓ Place the mushroom farm ➜ (-8, 3)" },
    ];
    expect(buildLog(lines, setup)).toEqual(["❓ Choose your starting point ➜ (-5, 0)", "❓ Place the mushroom farm ➜ (-8, 3)", "— Turn 0 —"]);
  });

  it("writes an action's events after its line and before the next line", () => {
    const history: HistoryEntry[] = [
      ...setup,
      { turn: 1, event: { kind: "moved", pos: pos(-4, 1) } },
      { turn: 1, event: { kind: "collected", resource: AlchemicalResource.Waterlily } },
      { turn: 1, event: { kind: "page", pos: pos(-2, 0), page: { dialect: Dialect.Mouse, cost: AlchemicalResource.Honey } } },
    ];
    const lines: UiLine[] = [
      { at: 4, text: "▶ move to (-4, 1)" },
      { at: 6, text: "▶ visit the village at (-2, 0)" },
    ];
    const log = buildLog(lines, history);
    expect(log.slice(0, 1)).toEqual(["— Turn 0 —"]);
    expect(log.slice(1)).toEqual([
      "▶ move to (-4, 1)",
      "Moved to (-4, 1).",
      "— Turn 1 —",
      "Collected 🌺 (as much as fits).",
      "▶ visit the village at (-2, 0)",
      expect.stringContaining("has the page"),
    ]);
  });

  it("shows what is left of the history after an undo", () => {
    // The undone action's lines are gone; a later line says more history than there is.
    const lines: UiLine[] = [{ at: 9, text: "↩ Undone." }];
    expect(buildLog(lines, setup)).toEqual(["— Turn 0 —", "↩ Undone."]);
  });

  it("says what the Golden Die offered, and what the player did", () => {
    const history: HistoryEntry[] = [
      ...setup,
      { turn: 3, event: { kind: "goldenDie", first: { kind: "dialect", dialect: Dialect.Mouse }, rerolled: true } },
      { turn: 3, event: { kind: "dialect", recipe: 0, dialect: Dialect.Fish } },
    ];
    expect(buildLog([], history).slice(1)).toEqual([
      "🎲 Golden Die: the first roll was 🐭; rolled again.",
      "🎲 Recipe 0 is written in 🐟.",
    ]);
  });

  it("tells each row where in the history it is, for replaying from there", () => {
    const history: HistoryEntry[] = [...setup, { turn: 1, event: { kind: "moved", pos: pos(-4, 1) } }, { turn: 1, event: { kind: "collected", resource: AlchemicalResource.Waterlily } }];
    const rows = buildRows([{ at: 4, text: "▶ move to (-4, 1)" }], history);
    expect(rows).toEqual([
      { text: "— Turn 0 —", at: 3 },
      { text: "▶ move to (-4, 1)", at: 4 },
      { text: "Moved to (-4, 1).", at: 4 },
      { text: "— Turn 1 —", at: 4 },
      { text: "Collected 🌺 (as much as fits).", at: 5 },
    ]);
  });

  it("marks what the game wrote for the bot's action with a bot, and the turn's marker not", () => {
    const history: HistoryEntry[] = [
      ...setup,
      { turn: 1, event: { kind: "moved", pos: pos(-4, 1) } },
      { turn: 1, event: { kind: "collected", resource: AlchemicalResource.Waterlily } },
    ];
    // The bot acts (it has no text of its own); later the player's own line.
    const lines: UiLine[] = [{ at: 4, text: "", bot: true }, { at: 6, text: "▶ visit the village at (-2, 0)" }];
    expect(buildLog(lines, history).slice(1)).toEqual([
      "🤖 Moved to (-4, 1).",
      "— Turn 1 —",
      "🤖 Collected 🌺 (as much as fits).",
      "▶ visit the village at (-2, 0)",
    ]);
  });

  it("marks the turn after leaving a cave", () => {
    const history: HistoryEntry[] = [...setup, { turn: 5, event: { kind: "leftCave", from: pos(0, 11), to: pos(1, 11) } }];
    expect(buildLog([], history).slice(1)).toEqual(["You come out of the cave at (1, 11).", "— Turn 5 —"]);
  });
});
