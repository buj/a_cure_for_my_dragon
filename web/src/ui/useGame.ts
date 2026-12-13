// Runs the driver for one game and turns its requests into React state. Also keeps the game saved
// in localStorage (the state the game hands over, and the log's own lines), and cuts those back on undo.
// What happened in the game is in the log as the game's history says (see logText.ts).
import React from "react";
import type { Advice } from "../engine/data";
import type { GameView, World } from "../engine/model";
import type { ParProgram } from "../engine/par";
import type { SavedState } from "../engine/protocol";
import { play, resume, watch } from "./driver";
import { buildLog, type UiLine } from "./logText";
import type { Answer, Ask, AskSpec, Bridge } from "./prompts";

// `seed`: the game's seed, shown again in the seed box when the game is carried on. `uiLog`: the log's
// own lines (what happened in the game is in the state's history). `version`: 2 since the game keeps
// its history in the state; a version 1 save can't be read by it.
export type Save = { version: 2; state: SavedState; uiLog: UiLine[]; seed?: string };

const SAVE_KEY = "a-cure-for-my-dragon/save";

export function readSave(): Save | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw === null) return null;
    const save = JSON.parse(raw) as Save;
    return save.version === 2 ? save : null;
  } catch {
    return null;
  }
}

// What starts a game: a new value starts a new game.
export type Start =
  | { kind: "new"; seed: string; n: number }
  // A new game set up by the bot.
  | { kind: "bot"; seed: string; n: number }
  | { kind: "load"; save: Save; n: number };

export type GameUi = {
  world: World | null;
  view: GameView | null;
  ask: Ask | null;
  // The log's own lines (the game's history comes with the view).
  lines: UiLine[];
  ended: "won" | "deadEnd" | null;
  error: string | null;
  // The bot's advice for this turn, once asked for.
  hint: Advice | null;
};

const empty: GameUi = { world: null, view: null, ask: null, lines: [], ended: null, error: null, hint: null };

// How long the bot waits between actions when it plays on its own, so that each can be followed.
const AUTOPLAY_DELAY_MS = 350;

export function useGame(program: ParProgram | null, start: Start | null, autoCollect: React.RefObject<boolean>) {
  const [ui, setUi] = React.useState<GameUi>(empty);

  React.useEffect(() => {
    if (program === null || start === null) return;
    // Updates from a game that was replaced (or from React's double effects in dev) are ignored.
    let live = true;
    const update = (f: (u: GameUi) => GameUi) => {
      if (live) setUi(f);
    };
    // The log's own lines, kept here too so that saves and undo can use them at once; and how long the
    // game's history was when the last view came, for the lines said since.
    let lines: UiLine[] = start.kind === "load" ? start.save.uiLog : [];
    let historyLength = 0;
    const seed = start.kind === "load" ? start.save.seed : start.seed;
    const marks: number[] = [];
    setUi({ ...empty, lines });
    const bridge: Bridge = {
      board: (world) => update((u) => ({ ...u, world })),
      show: (view) => {
        historyLength = view.history.length;
        update((u) => ({ ...u, view, world: view.world }));
      },
      log: (text) => {
        lines = [...lines, { at: historyLength, text }];
        update((u) => ({ ...u, lines }));
      },
      over: (ended) => update((u) => ({ ...u, ended })),
      checkpoint: () => marks.push(lines.length),
      rewind: () => {
        const mark = marks.pop();
        if (mark !== undefined) lines = lines.slice(0, mark);
        update((u) => ({ ...u, lines }));
      },
      saved: (state) => {
        if (live) localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 2, state, uiLog: lines, seed } satisfies Save));
      },
      autoCollect: () => autoCollect.current ?? true,
      hint: (hint) => update((u) => ({ ...u, hint })),
      ask: <S extends AskSpec>(spec: S) =>
        new Promise<Answer<S>>((resolve) => {
          const answer = (value: unknown) => {
            update((u) => ({ ...u, ask: null }));
            resolve(value as Answer<S>);
          };
          update((u) => ({ ...u, ask: { ...spec, answer } as Ask }));
        }),
    };
    const run =
      start.kind === "load"
        ? resume(program, start.save.state, bridge)
        : start.kind === "bot"
          ? watch(program, start.seed, bridge)
          : play(program, start.seed, bridge);
    run.catch((e: unknown) => {
      console.error(e);
      update((u) => ({ ...u, error: String(e) }));
    });
    return () => {
      live = false;
    };
  }, [program, start, autoCollect]);

  const ask = ui.ask;
  // Undo works at a turn, or after the game ended.
  const canUndo = ask !== null && (ask.kind === "action" || ask.kind === "ending");
  const undo = () => {
    if (ask?.kind === "action") ask.answer({ kind: "undo" });
    else if (ask?.kind === "ending") ask.answer("undo");
  };
  // Takes effect at once at a turn; otherwise at the next turn.
  const setAutoCollect = (on: boolean) => {
    autoCollect.current = on;
    if (ask?.kind === "action") ask.answer({ kind: "autoCollect", on });
  };
  // The bot: at a turn, it can give advice, or play one action.
  const atTurn = ask?.kind === "action";
  const askHint = () => {
    if (ask?.kind === "action") ask.answer({ kind: "hint" });
  };
  const botStep = () => {
    if (ask?.kind === "action") ask.answer({ kind: "bot" });
  };
  // Autoplay: the bot plays each turn, until switched off or the game ends.
  const [autoplay, setAutoplay] = React.useState(false);
  React.useEffect(() => {
    if (!autoplay) return;
    if (ui.ended !== null || ui.error !== null) {
      setAutoplay(false);
      return;
    }
    if (ask?.kind !== "action") return;
    const timer = setTimeout(() => ask.answer({ kind: "bot" }), AUTOPLAY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoplay, ask, ui.ended, ui.error]);
  // The log as shown: the game's history, with the log's own lines among it.
  const log = React.useMemo(() => buildLog(ui.lines, ui.view?.history ?? []), [ui.lines, ui.view]);
  return { ...ui, log, canUndo, undo, setAutoCollect, atTurn, askHint, botStep, autoplay, setAutoplay };
}
