// What the game is currently waiting for from the player, as the UI sees it.
import type { Action, Advice, HistoryEntry } from "../engine/data";
import type { GameView, Position, World } from "../engine/model";
import type { SavedState } from "../engine/protocol";

// What the driver asks for (and gets back).
export type AskSpec =
  // Pick a hex on the board. `bot` is the hex the bot would pick (in the setup), if it is known.
  | { kind: "positions"; text: string; positions: Position[]; bot?: Position }
  // A turn: pick an action on the board (click = move, long press = interact) or in the panel,
  // undo the last action, or switch automatic collecting.
  | { kind: "action"; text: string; actions: Action[] }
  // The game is over; the last action can still be undone.
  | { kind: "ending"; text: string }
  // Press one of some buttons; answers the index of the button pressed.
  | { kind: "buttons"; text: string; options: string[] };

export type TurnAnswer =
  | { kind: "action"; action: Action }
  | { kind: "undo" }
  | { kind: "autoCollect"; on: boolean }
  // Let the bot play one action, or ask it what it would do.
  | { kind: "bot" }
  | { kind: "hint" };

export type Answer<S extends AskSpec> = S extends { kind: "positions" }
  ? Position
  : S extends { kind: "action" }
    ? TurnAnswer
    : S extends { kind: "ending" }
      ? "undo"
      : number;

// The same, with a way to answer it.
export type Ask =
  | { kind: "positions"; text: string; positions: Position[]; bot?: Position; answer: (p: Position) => void }
  | { kind: "action"; text: string; actions: Action[]; answer: (a: TurnAnswer) => void }
  | { kind: "ending"; text: string; answer: (a: "undo") => void }
  | { kind: "buttons"; text: string; options: string[]; answer: (index: number) => void };

// How the driver talks to the UI.
export interface Bridge {
  board(world: World): void;
  // The setup so far (after a pick): the board with what was chosen, and the history.
  setup(world: World, history: HistoryEntry[]): void;
  show(view: GameView): void;
  // The bot's action begins here (what it wrote in the history is marked in the log).
  botActs(): void;
  ask<S extends AskSpec>(spec: S): Promise<Answer<S>>;
  over(ending: "won" | "deadEnd" | null): void;
  // Remembers how long the log is (before an action), and goes back to the last such point (undo).
  checkpoint(): void;
  rewind(): void;
  // The game was saved at this point.
  saved(state: SavedState): void;
  // The game ended, and this is how (see `ended` in save.ts): it is saved with it.
  savedEnded(ended: SavedState): void;
  // Whether automatic collecting should be on.
  autoCollect(): boolean;
  // The bot's advice for this turn (null once something is done).
  hint(advice: Advice | null): void;
  // A state the game went through, when its history was this long: a point to start a later replay from.
  snapshot(at: number, state: SavedState): void;
  // A replay goes on after a pause (a short one, none when skipping); false if it was abandoned.
  replayPause(): Promise<boolean>;
  // The replay is over: the game goes on from where it was (with a note, if the replay stopped early).
  endReplay(note: string | null): void;
}
