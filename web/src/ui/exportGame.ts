// Exports the game being played as a JSON file, so that finished (or unfinished) games can be kept and
// analysed. The log is the whole history, as the log panel shows it (every question with its answer,
// the bot's actions, each turn's marker; undone moves are cut out). The stored save (the game's own
// state, as of the start of the last turn) is included so that a game can be carried on from it.
import type { GameView } from "../engine/model";
import { readSave } from "./useGame";

export type GameExport = {
  format: "a-cure-for-my-dragon/game";
  version: 1;
  exportedAt: string;
  seed: string | null;
  // How the game stands: won, a dead end, or still being played.
  status: "won" | "deadEnd" | "inProgress";
  turn: number | null;
  // The state at the end of the history: position, character (inventory, skills, artifacts), recipes.
  final: { pos: GameView["pos"]; character: GameView["character"]; recipes: GameView["recipes"] } | null;
  log: string[];
  // The game's saved state, which the game can be resumed from (opaque; ignore it when reading the log).
  save: ReturnType<typeof readSave>;
};

export function buildExport(args: {
  log: string[];
  view: GameView | null;
  ended: "won" | "deadEnd" | null;
  seed: string | undefined;
}): GameExport {
  const { log, view, ended, seed } = args;
  return {
    format: "a-cure-for-my-dragon/game",
    version: 1,
    exportedAt: new Date().toISOString(),
    seed: seed ?? null,
    status: ended ?? "inProgress",
    turn: view?.turn ?? null,
    final: view ? { pos: view.pos, character: view.character, recipes: view.recipes } : null,
    log,
    save: readSave(),
  };
}

export function exportFileName(e: GameExport): string {
  const seed = (e.seed ?? "unknown").replace(/[^\w.-]+/g, "_").slice(0, 40);
  const stamp = e.exportedAt.slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  return `dragon-${seed}-turn${e.turn ?? 0}-${e.status}-${stamp}.json`;
}

// Hands the file to the browser as a download.
export function downloadExport(e: GameExport): void {
  const blob = new Blob([JSON.stringify(e, null, 1)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = exportFileName(e);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
