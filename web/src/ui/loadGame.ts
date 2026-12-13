// Loading a game from a file: either an export (exportGame.ts) or a bare save. Only the cheap checks are
// made here (is it a game file, is it from the same version of the rules); whether the history still
// replays is found out when it is played.
import { RULES_VERSION } from "./exportGame";
import { migrateSave, type Save } from "./save";

export type Loaded = { save: Save } | { error: string };

export function parseGameFile(text: string): Loaded {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "That isn't a game file (it isn't JSON)." };
  }
  if (typeof data !== "object" || data === null) return { error: "That isn't a game file." };
  const file = data as Record<string, unknown>;
  // An export: its saved game is inside.
  if (file.format === "a-cure-for-my-dragon/game") {
    if (file.rulesVersion !== RULES_VERSION) {
      return { error: "This game was saved by another version of the rules, so it can't be loaded." };
    }
    const save = migrateSave(file.save);
    if (save === null) return { error: "This file has no saved game in it to carry on from." };
    // The seed is in the file even if the save predates it.
    const seed = typeof file.seed === "string" ? file.seed : save.seed;
    return { save: seed === undefined ? save : { ...save, seed } };
  }
  // A bare save, as the browser keeps it.
  const bare = migrateSave(data);
  if (bare !== null) return { save: bare };
  return { error: "That isn't a game file." };
}
