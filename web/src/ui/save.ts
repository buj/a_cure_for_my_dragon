// The game as the browser keeps it (and as an export carries it): the state the game hands over, and which
// actions of the history were the bot's. What happened is in the state's history; nothing else is kept.
import { encodeConfig } from "../engine/data";
import { DEFAULT_CONFIG } from "../engine/model";
import type { SavedState } from "../engine/protocol";
import type { BotRanges } from "./logText";

// `seed`: the game's seed, shown again in the seed box when the game is carried on. `bot`: the events
// the bot's actions wrote (see logText.ts). `version`: 3 since the log is written from the history (2 had
// the log's own lines in it; those are read, see `migrateSave`). A version 1 save can't be read at all: the
// game keeps its history in the state since 2. `ended`: if the game ended, how (the ending's `save`: the state
// before the last action, and what that action wrote), so that the game comes back to its ending, and a
// replay plays the last action too; `state` is then the state before that action.
export type Save = { version: 3; state: SavedState; bot: BotRanges; seed?: string; ended?: SavedState };

export const SAVE_KEY = "a-cure-for-my-dragon/save";

// How many parts the game's state (the Par `State` tuple) had before it kept its setup (`Types.Config`).
const PARTS_WITHOUT_CONFIG = 10;

// A state saved before the setup could be changed: it was the printed one.
function withConfig(state: unknown): unknown {
  const add = (rest: unknown, parts: number): unknown => {
    if (parts === 0) return rest === null ? [encodeConfig(DEFAULT_CONFIG), null] : rest;
    return Array.isArray(rest) && rest.length === 2 ? [rest[0], add(rest[1], parts - 1)] : rest;
  };
  return add(state, PARTS_WITHOUT_CONFIG);
}

// How a game ended is `(state before the last action, what it wrote)!`.
function withConfigEnded(ended: unknown): unknown {
  return Array.isArray(ended) && ended.length === 2 ? [withConfig(ended[0]), ended[1]] : ended;
}

// A save as it was written by this version or the one before it, as this version's; null if it is neither.
export function migrateSave(data: unknown): Save | null {
  if (typeof data !== "object" || data === null) return null;
  const s = data as Record<string, unknown>;
  if (!("state" in s)) return null;
  const seed = typeof s.seed === "string" ? { seed: s.seed } : {};
  const ended = s.ended !== undefined && s.ended !== null ? { ended: withConfigEnded(s.ended) } : {};
  const state = withConfig(s.state);
  if (s.version === 3 && Array.isArray(s.bot)) return { version: 3, state, bot: s.bot as BotRanges, ...seed, ...ended };
  if (s.version === 2 && Array.isArray(s.uiLog)) {
    // The bot's actions were lines that said so; each ran up to the next line.
    const lines = s.uiLog as Array<{ at: number; text: string; bot?: true }>;
    const bot: BotRanges = [];
    lines.forEach((line, i) => {
      if (line.bot || line.text.startsWith("🤖")) bot.push([line.at, lines[i + 1]?.at ?? Number.MAX_SAFE_INTEGER]);
    });
    return { version: 3, state, bot, ...seed };
  }
  return null;
}

export function readSave(): Save | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw === null ? null : migrateSave(JSON.parse(raw));
  } catch {
    return null;
  }
}
