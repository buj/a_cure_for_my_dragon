// A small hand-written layer on top of the generated protocol mirror (protocol.gen.ts, from the Par
// types by tools/protogen): choosing from picks and menus by value, reading the view into the UI's
// model, and one step of the game at a time.
import { gameView, type HistoryEntry, type Raw } from "./data";
import type { GameView, Position, World } from "./model";
import type { ParProgram } from "./par";
import * as G from "./protocol.gen";

export * from "./protocol.gen";

// The game as the browser plays it (`Main.Play`: the game with automatic collecting, undo, and the
// bot at the player's side).
export type Game = G.Play;
export type Turn = G.AssistedRestTurn;
// The setup: pick the starting hex; after that and each of the next two picks, the game shows the setup so far.
export type Setup = G.Pick<Position, G.SetupRestK<Game>>;
export type CavePath<K> = G.CaveK<K>;

// A saved game: the state a turn's `save` gave. The UI stores it without looking inside.
export type SavedState = Raw;

// Whether two decoded values are the same. Decoded values are plain data built in a fixed order.
export function same<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ---- Picks and menus ----

// A pick, with the offered elements received.
export class OpenPick<T, K> {
  private walk: G.Walk<T, K> | null;

  public constructor(public readonly options: T[], walk: G.Walk<T, K>) {
    this.walk = walk;
  }

  // Takes the first offered element that is `wanted`. If none of the offered elements is, it throws
  // before taking anything: a bug in the caller never picks the wrong thing.
  public async choose(wanted: (t: T) => boolean): Promise<[T, K]> {
    if (!this.options.some(wanted)) throw new Error("Pick.choose: nothing offered is wanted");
    let walk = this.walk;
    if (walk === null) throw new Error("Pick.choose: already chosen");
    this.walk = null;
    // The game offers the elements in the order of `options`, going round; one round is enough.
    for (let i = 0; i < this.options.length; i++) {
      const [x, step] = await walk.receive();
      if (wanted(x)) return [x, step.take()];
      walk = step.skip();
    }
    throw new Error("Pick.choose: the wanted element wasn't offered when walking the list");
  }

  public take(value: T): Promise<[T, K]> {
    return this.choose((x) => same(x, value));
  }
}

export async function openPick<T, K>(pick: G.Pick<T, K>): Promise<OpenPick<T, K>> {
  const [options, walk] = await pick.receive();
  return new OpenPick(options, walk);
}

// A menu, with the offered options received.
export class OpenMenu<T, C, K> {
  private menu: G.MenuRest<T, C, K> | null;

  public constructor(public readonly options: T[], menu: G.MenuRest<T, C, K>) {
    this.menu = menu;
  }

  private use(): G.MenuRest<T, C, K> {
    const menu = this.menu;
    if (menu === null) throw new Error("Menu: already used");
    this.menu = null;
    return menu;
  }

  public leave(): K {
    return this.use().leave();
  }

  // Takes the first offered option that is `wanted`; throws before taking anything if none is.
  public async choose(wanted: (t: T) => boolean): Promise<[T, C]> {
    if (!this.options.some(wanted)) throw new Error("Menu.choose: nothing offered is wanted");
    let menu = this.use();
    // One round over the options (plus the end marker after the last one) is enough.
    for (let i = 0; i <= this.options.length; i++) {
      const next = await menu.next().next();
      if (next.kind === "end") {
        menu = next.rest;
        continue;
      }
      if (wanted(next.value)) return [next.value, next.rest.take()];
      menu = next.rest.skip();
    }
    throw new Error("Menu.choose: the wanted option wasn't offered when walking the list");
  }

  public take(value: T): Promise<[T, C]> {
    return this.choose((x) => same(x, value));
  }
}

export async function openMenu<T, C, K>(menu: G.Menu<T, C, K>): Promise<OpenMenu<T, C, K>> {
  const [options, rest] = await menu.receive();
  return new OpenMenu(options, rest);
}

// ---- The game ----

export async function readView(view: G.View): Promise<GameView> {
  return gameView(await view.read());
}

export type GameStep =
  | { kind: "won" | "deadEnd"; view: G.View; ending: G.Ending<Game> }
  | { kind: "turn"; view: G.View; turn: Turn };

// One step: the view, then the turn or the end of the game.
export async function step(game: Game): Promise<GameStep> {
  const [view, rest] = game.receive();
  const next = await rest.next();
  if (next.kind === "turn") return { kind: "turn", view, turn: next.rest };
  return { kind: next.kind, view, ending: next.rest };
}

// A new game from a seed: the board, then the setup picks.
export async function newGame(program: ParProgram, seed: string): Promise<{ world: World; setup: Setup }> {
  const [world, setup] = await G.NewGame(program, seed).receive();
  return { world, setup };
}

// The setup so far, which the game shows after each pick: the board with what was chosen, and the history
// (in the order it happened).
export async function readSetupView(view: G.SetupView): Promise<{ world: World; history: HistoryEntry[] }> {
  const { world, history } = await view.read();
  return { world, history: [...history].reverse() };
}

// Replaying a recorded game: from the seed it began with and the state its history is taken from, at the
// last point at or before event `from` where an action had just been completed. With `snapshot`, a state
// the game went through before, the events before it are not played again. Either the history doesn't make
// sense (the index of the event where it falls apart), or the replay is running.
export async function startReplay(
  program: ParProgram,
  seed: string,
  state: SavedState,
  from: number,
  snapshot?: SavedState
): Promise<{ kind: "diverged"; at: number } | { kind: "running"; running: G.Running }> {
  const asked = G.ReplayGame(program, seed).state(state);
  const started = await (snapshot === undefined ? asked.from(from) : asked.snapshot(snapshot).from(from)).next();
  if (started.kind === "diverged") return { kind: "diverged", at: started.value };
  return { kind: "running", running: started.rest };
}

// A random setup from the seed (the same seed gives the same one): the same four positions.
export function randomSetUp(program: ParProgram, seed: string) {
  return G.RandomSetUp(program, seed).read();
}

// What the bot would pick in the setup: the starting hex, then the hexes of the beehive, the lily pond and
// the mushroom farm.
export function botSetUp(program: ParProgram, seed: string) {
  return G.BotSetUp(program, seed).read();
}

// A saved game, carried on. With the seed it began with, its past is replayed so that undo goes back through
// all of it (otherwise only back to this state).
export function load(program: ParProgram, state: SavedState, seed?: string): Game {
  return seed === undefined ? G.Load(program, state) : G.Restore(program, seed).game(state);
}

// A game that ended (what the ending's `save` gave), back at its ending.
export function loadEnded(program: ParProgram, ended: SavedState, seed?: string): Game {
  return seed === undefined ? G.LoadEnded(program, ended) : G.Restore(program, seed).ended(ended);
}

export function sandbox(program: ParProgram, seed: string): Game {
  return G.Sandbox(program, seed);
}
