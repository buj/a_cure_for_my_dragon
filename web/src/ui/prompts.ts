// What the game is currently waiting for from the player, as the UI sees it.
import type { Action } from "../engine/data";
import type { GameView, Position, World } from "../engine/model";

// What the driver asks for (and gets back).
export type AskSpec =
  // Pick a hex on the board.
  | { kind: "positions"; text: string; positions: Position[] }
  // A turn: pick an action on the board (click = move, long press = interact) or in the panel.
  | { kind: "action"; text: string; actions: Action[] }
  // Press one of some buttons; answers the index of the button pressed.
  | { kind: "buttons"; text: string; options: string[] };

export type Answer<S extends AskSpec> = S extends { kind: "positions" }
  ? Position
  : S extends { kind: "action" }
    ? Action
    : number;

// The same, with a way to answer it.
export type Ask =
  | { kind: "positions"; text: string; positions: Position[]; answer: (p: Position) => void }
  | { kind: "action"; text: string; actions: Action[]; answer: (a: Action) => void }
  | { kind: "buttons"; text: string; options: string[]; answer: (index: number) => void };

// How the driver talks to the UI.
export interface Bridge {
  board(world: World): void;
  show(view: GameView): void;
  log(line: string): void;
  ask<S extends AskSpec>(spec: S): Promise<Answer<S>>;
  over(ending: "won" | "deadEnd"): void;
}
