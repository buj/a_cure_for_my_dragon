// Runs the driver for one game and turns its requests into React state. Also keeps the game saved
// in localStorage (the state the game hands over, and which actions were the bot's, cut back on undo).
// What happened in the game is in the log as the game's history says (see logText.ts).
import React from "react";
import { Bot } from "../bot/bot";
import type { Planner } from "../bot/planner";
import type { Advice, HistoryEntry } from "../engine/data";
import type { GameConfig, GameView, World } from "../engine/model";
import type { ParProgram } from "../engine/par";
import type { SavedState } from "../engine/protocol";
import { play, replay, resume } from "./driver";
import { buildLog, type BotRanges, type LogRow } from "./logText";
import type { Answer, Ask, AskSpec, Bridge } from "./prompts";
import { SAVE_KEY, type Save } from "./save";

// What starts a game: a new value starts a new game.
export type Start =
  // `random`: the start and the buildings are drawn from the seed instead of being picked. `config`: what the
  // sages teach and what can be found (a saved game has its own).
  | { kind: "new"; seed: string; random: boolean; config: GameConfig; n: number }
  | { kind: "load"; save: Save; n: number }
  // A game that is played again from event `from` (see `replay` in driver.ts), then carried on: `save` is
  // the game as it is, to come back to.
  | { kind: "replay"; seed: string; save: Save; from: number; snapshot?: SavedState; n: number };

export type GameUi = {
  world: World | null;
  view: GameView | null;
  ask: Ask | null;
  // Which events of the history the bot's actions wrote (the history itself comes with the view).
  bot: BotRanges;
  ended: "won" | "deadEnd" | null;
  error: string | null;
  // The bot's advice for this turn, once asked for.
  hint: Advice | null;
  // What the setup has so far (the history that is not in a view yet).
  setupHistory: HistoryEntry[];
  // Whether a game is being played again.
  replaying: boolean;
  // Something to tell about (a replay that couldn't go through).
  note: string | null;
};

const empty: GameUi = { world: null, view: null, ask: null, bot: [], ended: null, error: null, hint: null, setupHistory: [], replaying: false, note: null };

// How long the bot waits between actions when it plays on its own, so that each can be followed.
const AUTOPLAY_DELAY_MS = 350;
// How long a replay waits between actions, unless it is skipped to the end.
const REPLAY_DELAY_MS = 600;
// States of the game are kept to start a replay from (see `snapshotFor`), this many events apart at most: a
// state is big, and a replay then has no more than this to play before the point it was asked for.
const SNAPSHOT_EVERY = 20;

// The compiled game, and the planner behind the bot.
export type Engine = { program: ParProgram; planner: Planner };

export function useGame(engine: Engine | null, start: Start | null, autoCollect: React.RefObject<boolean>) {
  const [ui, setUi] = React.useState<GameUi>(empty);
  // Whether the replay in progress is to go on without pauses; and the game as it was last saved.
  const skipping = React.useRef(false);
  const lastSave = React.useRef<Save | null>(null);
  // States the game went through, when its history was `at` long, the shortest first.
  const snapshots = React.useRef<Array<{ at: number; state: SavedState }>>([]);

  React.useEffect(() => {
    if (engine === null || start === null) return;
    const { program } = engine;
    const player = new Bot(engine.planner);
    // Updates from a game that was replaced (or from React's double effects in dev) are ignored.
    let live = true;
    const update = (f: (u: GameUi) => GameUi) => {
      if (live) setUi(f);
    };
    // Which events the bot's actions wrote, kept here too so that saves and undo can use it at once; how long
    // the game's history was when the last view came; and where it was when a bot's action began.
    let bot: BotRanges = start.kind === "load" ? start.save.bot : [];
    skipping.current = false;
    let historyLength = 0;
    let botFrom: number | null = null;
    const seed = start.kind === "load" ? start.save.seed : start.seed;
    if (start.kind === "load") lastSave.current = start.save;
    // (A replay goes on with the states of the game it replays; any other start is another game.)
    if (start.kind !== "replay") snapshots.current = [];
    const keep = (at: number, state: SavedState) => {
      const list = snapshots.current;
      const i = list.findIndex((s) => s.at === at);
      if (i >= 0) list[i] = { at, state };
      else if (!list.some((s) => Math.abs(s.at - at) < SNAPSHOT_EVERY)) snapshots.current = [...list, { at, state }].sort((a, b) => a.at - b.at);
    };
    const marks: number[] = [];
    setUi({ ...empty, bot, replaying: start.kind === "replay" });
    const bridge: Bridge = {
      board: (world) => update((u) => ({ ...u, world })),
      setup: (world, history) => update((u) => ({ ...u, world, setupHistory: history })),
      show: (view) => {
        historyLength = view.history.length;
        // (After an undo, the states from the undone part are another game's.)
        if (start.kind !== "replay") snapshots.current = snapshots.current.filter((s) => s.at <= historyLength);
        // The bot's action is done: what it wrote is what the history gained.
        if (botFrom !== null && historyLength > botFrom) bot = [...bot, [botFrom, historyLength]];
        botFrom = null;
        update((u) => ({ ...u, view, world: view.world, bot }));
      },
      botActs: () => {
        botFrom = historyLength;
      },
      over: (ended) => update((u) => ({ ...u, ended })),
      checkpoint: () => marks.push(bot.length),
      rewind: () => {
        const mark = marks.pop();
        if (mark !== undefined) bot = bot.slice(0, mark);
        botFrom = null;
        update((u) => ({ ...u, bot }));
      },
      saved: (state) => {
        if (!live) return;
        const save: Save = { version: 3, state, bot, seed };
        lastSave.current = save;
        keep(historyLength, state);
        localStorage.setItem(SAVE_KEY, JSON.stringify(save));
      },
      savedEnded: (ended) => {
        if (!live) return;
        const last = lastSave.current;
        if (last === null) return;
        const save: Save = { ...last, bot, seed, ended };
        lastSave.current = save;
        localStorage.setItem(SAVE_KEY, JSON.stringify(save));
      },
      snapshot: (at, state) => keep(at, state),
      replayPause: () => new Promise<boolean>((resolve) => setTimeout(() => resolve(live), skipping.current ? 0 : REPLAY_DELAY_MS)),
      endReplay: (note) => {
        // Back to the game as it was (and a note, if the replay didn't go through).
        if (start.kind === "replay") bot = [...start.save.bot];
        marks.length = 0;
        update((u) => ({ ...u, bot, replaying: false, note }));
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
        ? resume(program, player, start.save.state, start.save.ended, bridge, start.save.seed)
        : start.kind === "replay"
          ? replay(program, player, start.seed, start.save.state, start.save.ended, start.from, start.snapshot, bridge)
          : play(program, player, start.seed, start.random, start.config, bridge);
    run.catch((e: unknown) => {
      console.error(e);
      update((u) => ({ ...u, error: String(e) }));
    });
    return () => {
      live = false;
    };
  }, [engine, start, autoCollect]);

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
  // The bot: at a turn, it can give advice, or play one action; in the setup, it picks one hex.
  const atTurn = ask?.kind === "action";
  const botCanAct = atTurn || (ask?.kind === "positions" && ask.bot !== undefined);
  const askHint = () => {
    if (ask?.kind === "action") ask.answer({ kind: "hint" });
  };
  const botStep = () => {
    if (ask?.kind === "action") ask.answer({ kind: "bot" });
    else if (ask?.kind === "positions" && ask.bot !== undefined) ask.answer(ask.bot);
  };
  // Autoplay: the bot sets up the game and plays each turn, until switched off or the game ends.
  const [autoplay, setAutoplay] = React.useState(false);
  React.useEffect(() => {
    if (!autoplay) return;
    if (ui.ended !== null || ui.error !== null) {
      setAutoplay(false);
      return;
    }
    if (ask?.kind !== "action" && !(ask?.kind === "positions" && ask.bot !== undefined)) return;
    const timer = setTimeout(() => {
      if (ask.kind === "action") ask.answer({ kind: "bot" });
      else if (ask.kind === "positions" && ask.bot !== undefined) ask.answer(ask.bot);
    }, AUTOPLAY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoplay, ask, ui.ended, ui.error]);
  // The log as shown: the game's history, with the log's own lines among it.
  const log: LogRow[] = React.useMemo(() => buildLog(ui.bot, ui.view?.history ?? ui.setupHistory), [ui.bot, ui.view, ui.setupHistory]);
  // Plays the rest of a replay without pauses.
  const skipReplay = () => {
    skipping.current = true;
  };
  // The game as it was last saved, to replay it from.
  const snapshot = () => lastSave.current;
  // The latest state the game is known to have gone through at or before event `at`, to start a replay from.
  const snapshotFor = (at: number): SavedState | undefined => [...snapshots.current].reverse().find((s) => s.at <= at)?.state;
  // The setup of the game on the board: before its first view (in the setup), the one it was started with.
  const config = ui.view?.config ?? (start?.kind === "new" ? start.config : undefined);
  return { ...ui, config, log, skipReplay, snapshot, snapshotFor, canUndo, undo, setAutoCollect, atTurn, botCanAct, askHint, botStep, autoplay, setAutoplay };
}
