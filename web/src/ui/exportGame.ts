// Exports the game being played as a JSON file, so that finished (or unfinished) games can be kept and
// analysed. `history` is the game's own record of what happened (kept by the Par game in its state:
// every move, trade, draw of the dice and so on, with the turn; undone moves are not in it). The log panel
// is not in the file: it is that history in words (logText.ts), the bot's actions marked (`save.bot`). The
// stored save (the game's state, as of the start of the last turn) is included so that a game can be
// carried on from it.
import type { HistoryEntry } from "../engine/data";
import type { GameView } from "../engine/model";
import { readSave } from "./save";

// Which rules the game was recorded under. Raise it when a change to the rules makes the games recorded
// before it stop replaying (a file with another number is not loaded).
export const RULES_VERSION = 1;

export type GameExport = {
  format: "a-cure-for-my-dragon/game";
  version: 2;
  rulesVersion: number;
  exportedAt: string;
  seed: string | null;
  // How the game stands: won, a dead end, or still being played.
  status: "won" | "deadEnd" | "inProgress";
  turn: number | null;
  // The state at the end of the history: position, character (inventory, skills, artifacts), recipes.
  final: { pos: GameView["pos"]; character: GameView["character"]; recipes: GameView["recipes"] } | null;
  // What happened, in order, from the setup to now: the game's own record.
  history: HistoryEntry[];
  // The game's saved state, which the game can be resumed from. Opaque (and it holds the history again),
  // except for `bot`: which events of the history the bot's actions wrote, as ranges `[from, to)` of indices.
  save: ReturnType<typeof readSave>;
};

export function buildExport(args: {
  view: GameView | null;
  ended: "won" | "deadEnd" | null;
  seed: string | undefined;
}): GameExport {
  const { view, ended, seed } = args;
  return {
    format: "a-cure-for-my-dragon/game",
    version: 2,
    rulesVersion: RULES_VERSION,
    exportedAt: new Date().toISOString(),
    seed: seed ?? null,
    status: ended ?? "inProgress",
    turn: view?.turn ?? null,
    final: view ? { pos: view.pos, character: view.character, recipes: view.recipes } : null,
    history: view?.history ?? [],
    save: readSave(),
  };
}

export function exportFileName(e: GameExport): string {
  const seed = (e.seed ?? "unknown").replace(/[^\w.-]+/g, "_").slice(0, 40);
  const stamp = e.exportedAt.slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  return `dragon-${seed}-turn${e.turn ?? 0}-${e.status}-${stamp}.json`;
}

// JSON with one history entry per line, and the rest compact: the saved state is
// deeply nested, and indenting it would make the file many times larger.
export function serialize(e: GameExport): string {
  const lines = (items: unknown[]) => (items.length === 0 ? "[]" : `[\n${items.map((x) => " " + JSON.stringify(x)).join(",\n")}\n]`);
  const fields = Object.entries(e).map(([key, value]) =>
    `${JSON.stringify(key)}: ${key === "history" ? lines(value as unknown[]) : JSON.stringify(value)}`,
  );
  return `{\n${fields.join(",\n")}\n}\n`;
}

// Hands the file to the browser as a download.
export function downloadExport(e: GameExport): void {
  const blob = new Blob([serialize(e)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = exportFileName(e);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
