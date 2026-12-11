// A TypeScript mirror of the game protocol in par/src/dragon/Game.par, written by hand (Phase 5
// generates it). Each class stands for one Par session type and offers exactly the operations that
// type allows: a `choice` becomes methods, an `either` becomes `await next()` returning a
// discriminated union, plain data is decoded by data.ts.
//
// Protocol objects are linear, like the Par values they stand for: each can be used once, and
// using one again throws. The host guards the handles too.
import * as D from "./data";
import type { Decoder } from "./data";
import type { AlchemicalResource, Artifact, Dialect, GameView, InventoryOpt, LostPage, Position, Recipe, Skill, World } from "./model";
import { LOAD, NEW_GAME, SANDBOX, type ParHandle, type ParProgram } from "./par";

// How to continue the protocol after a step: what the rest of the handle stands for.
export type Cont<K> = (h: ParHandle) => K;

// Whether two decoded values are the same. Decoded values are plain data built in a fixed order.
export function same<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

class Linear {
  private handle: ParHandle | null;

  public constructor(h: ParHandle) {
    this.handle = h;
  }

  protected use(what: string): ParHandle {
    const h = this.handle;
    if (h === null) throw new Error(`${what}: this part of the protocol was already used`);
    this.handle = null;
    return h;
  }
}

// ---- Building blocks ----

// `Pick<a, k>`: choose one element of a list the game offers.
export class Pick<T, K> extends Linear {
  public constructor(h: ParHandle, private readonly item: Decoder<T>, private readonly k: Cont<K>) {
    super(h);
  }

  // Receives the offered elements.
  public async open(): Promise<OpenPick<T, K>> {
    const h = this.use("Pick.open");
    const options = D.list(this.item)(await h.receiveData());
    return new OpenPick(h, options, this.item, this.k);
  }
}

// `Walk<a, k>`, with the offered elements known.
export class OpenPick<T, K> extends Linear {
  public constructor(
    h: ParHandle,
    public readonly options: T[],
    private readonly item: Decoder<T>,
    private readonly k: Cont<K>
  ) {
    super(h);
  }

  // Takes the first offered element that is `wanted`. If none of the offered elements is, it throws
  // before taking anything: a bug in the caller never picks the wrong thing.
  public async choose(wanted: (t: T) => boolean): Promise<[T, K]> {
    if (!this.options.some(wanted)) throw new Error("Pick.choose: nothing offered is wanted");
    const h = this.use("Pick.choose");
    // The game offers the elements in the order of `options`, going round; one round is enough.
    for (let i = 0; i < this.options.length; i++) {
      const x = this.item(await h.receiveData());
      if (wanted(x)) {
        h.signal("take");
        return [x, this.k(h)];
      }
      h.signal("skip");
    }
    throw new Error("Pick.choose: the wanted element wasn't offered when walking the list");
  }

  // Takes the offered element equal to `value`.
  public take(value: T): Promise<[T, K]> {
    return this.choose((x) => same(x, value));
  }
}

// `Menu<a, chosen, k>`: choose one of the offered options, or leave.
export class Menu<T, C, K> extends Linear {
  public constructor(
    h: ParHandle,
    private readonly item: Decoder<T>,
    private readonly chosen: Cont<C>,
    private readonly left: Cont<K>
  ) {
    super(h);
  }

  public async open(): Promise<OpenMenu<T, C, K>> {
    const h = this.use("Menu.open");
    const options = D.list(this.item)(await h.receiveData());
    return new OpenMenu(h, options, this.item, this.chosen, this.left);
  }
}

export class OpenMenu<T, C, K> extends Linear {
  public constructor(
    h: ParHandle,
    public readonly options: T[],
    private readonly item: Decoder<T>,
    private readonly chosen: Cont<C>,
    private readonly left: Cont<K>
  ) {
    super(h);
  }

  public leave(): K {
    const h = this.use("Menu.leave");
    h.signal("leave");
    return this.left(h);
  }

  // Takes the first offered option that is `wanted`; throws before taking anything if none is.
  public async choose(wanted: (t: T) => boolean): Promise<[T, C]> {
    if (!this.options.some(wanted)) throw new Error("Menu.choose: nothing offered is wanted");
    const h = this.use("Menu.choose");
    // One round over the options (plus the end marker after the last one) is enough.
    for (let i = 0; i <= this.options.length; i++) {
      h.signal("next");
      if ((await h.case()) === "end") continue;
      const x = this.item(await h.receiveData());
      if (wanted(x)) {
        h.signal("take");
        return [x, this.chosen(h)];
      }
      h.signal("skip");
    }
    throw new Error("Menu.choose: the wanted option wasn't offered when walking the list");
  }

  // Takes the offered option equal to `value`.
  public take(value: T): Promise<[T, C]> {
    return this.choose((x) => same(x, value));
  }
}

// `Reveal<a, k>`: a die roll, with the Golden Die's reroll when offered.
export type Rolled<T, K> =
  | { kind: "shown"; value: T; rest: K }
  | { kind: "offer"; value: T; keep(): K; reroll(): Promise<[T, K]> };

export class Reveal<T, K> extends Linear {
  public constructor(h: ParHandle, private readonly item: Decoder<T>, private readonly k: Cont<K>) {
    super(h);
  }

  public async next(): Promise<Rolled<T, K>> {
    const h = this.use("Reveal.next");
    const tag = await h.case();
    const value = this.item(await h.receiveData());
    if (tag === "shown") return { kind: "shown", value, rest: this.k(h) };
    let decided = false;
    const decide = (what: string) => {
      if (decided) throw new Error(`Reveal.${what}: already decided`);
      decided = true;
    };
    return {
      kind: "offer",
      value,
      keep: () => {
        decide("keep");
        h.signal("keep");
        return this.k(h);
      },
      reroll: async () => {
        decide("reroll");
        h.signal("reroll");
        const second = this.item(await h.receiveData());
        return [second, this.k(h)];
      },
    };
  }
}

// ---- The game ----

// `View`: what the player sees. Read it once; it then closes.
export class View extends Linear {
  public async read(): Promise<GameView> {
    const h = this.use("View.read");
    const field = async (name: string) => {
      const copy = h.duplicate();
      copy.signal(name);
      return await copy.data();
    };
    const fields: D.ViewFields = {
      turn: await field("turn"),
      pos: await field("pos"),
      world: await field("world"),
      character: await field("character"),
      capacity: await field("capacity"),
      recipes: await field("recipes"),
      wheel: await field("wheel"),
      lastCave: await field("lastCave"),
      generator: await field("generator"),
      actions: await field("actions"),
    };
    h.close();
    return D.gameView(fields);
  }
}

// The game as the browser plays it: `Main.Play` in par/src/dragon/Main.par, i.e. the game flow
// (Game.par) with automatic collecting and undo layered on by session transformers.

// `Main.NewGame`: starts a game from a seed. The board comes first, then the four setup picks: home,
// beehive, lily pond, mushroom farm.
export type Setup = Pick<Position, Pick<Position, Pick<Position, Pick<Position, Game>>>>;

export async function newGame(program: ParProgram, seed: string): Promise<{ world: World; setup: Setup }> {
  const h = program.start(NEW_GAME);
  h.send().provideData(seed);
  const world = D.world(await h.receiveData());
  const pickPos = <K>(then: Cont<K>): Cont<Pick<Position, K>> => (x) => new Pick(x, D.pos, then);
  const game: Cont<Game> = (x) => new Game(x);
  return { world, setup: pickPos(pickPos(pickPos(pickPos(game))))(h) };
}

// A saved game: the state `Turn.save` gave, as plain data. The UI stores it without looking inside.
export type SavedState = D.Raw;

// `Main.Load`: continues a saved game.
export function load(program: ParProgram, state: SavedState): Game {
  const h = program.start(LOAD);
  h.send().provideData(state);
  return new Game(h);
}

// `Main.Sandbox`: a game already set up, with every skill and artifact. Not part of normal play.
export function sandbox(program: ParProgram, seed: string): Game {
  const h = program.start(SANDBOX);
  h.send().provideData(seed);
  return new Game(h);
}

export type GameStep =
  | { kind: "won"; view: View; ending: Ending }
  | { kind: "deadEnd"; view: View; ending: Ending }
  | { kind: "turn"; view: View; turn: Turn };

// `Play`: one step at a time, the view, then the turn or the end of the game.
export class Game extends Linear {
  public async next(): Promise<GameStep> {
    const h = this.use("Game.next");
    const view = new View(h.receive());
    const tag = await h.case();
    switch (tag) {
      case "won":
      case "deadEnd":
        return { kind: tag, view, ending: new Ending(h) };
      case "turn":
        return { kind: "turn", view, turn: new Turn(h) };
      default:
        throw new Error(`Game.next: unexpected ${tag}`);
    }
  }
}

// `Ending<k>`: the game is over, but the last action can still be undone.
export class Ending extends Linear {
  public undo(): Game {
    const h = this.use("Ending.undo");
    h.signal("undo");
    return new Game(h);
  }

  public quit(): void {
    const h = this.use("Ending.quit");
    h.signal("quit");
    h.end();
  }
}

export class Turn extends Linear {
  public act(): Pick<D.Action, Outcome<Game>> {
    const h = this.use("Turn.act");
    h.signal("act");
    return new Pick(h, D.action, outcome((x) => new Game(x)));
  }

  // Back to before the last action.
  public undo(): Game {
    const h = this.use("Turn.undo");
    h.signal("undo");
    return new Game(h);
  }

  // The current state, to store; the game goes on.
  public async save(): Promise<[SavedState, Game]> {
    const h = this.use("Turn.save");
    h.signal("save");
    const state = await h.receiveData();
    return [state, new Game(h)];
  }

  public autoCollect(on: boolean): Game {
    const h = this.use("Turn.autoCollect");
    h.signal("autoCollect");
    h.sendData({ tag: on ? "true" : "false", value: null });
    return new Game(h);
  }

  public quit(): void {
    const h = this.use("Turn.quit");
    h.signal("quit");
    h.end();
  }
}

// `Outcome<k>`: the game's answer to the chosen action.
export type Happened<K> =
  | { kind: "moved"; rest: K }
  | { kind: "collected"; resource: AlchemicalResource; rest: K }
  | { kind: "built"; resource: AlchemicalResource; rest: K }
  | { kind: "market"; market: Market<K> }
  | { kind: "merchant"; merchant: Merchant<K> }
  | { kind: "sage"; sage: Sage<K> }
  | { kind: "marlon"; marlon: Marlon<K> }
  | { kind: "village"; village: Village<K> }
  | { kind: "cave"; cave: Cave<K> }
  | { kind: "portal"; exit: Pick<Position, K> };

export class Outcome<K> extends Linear {
  public constructor(h: ParHandle, private readonly k: Cont<K>) {
    super(h);
  }

  public async next(): Promise<Happened<K>> {
    const h = this.use("Outcome.next");
    const tag = await h.case();
    const k = this.k;
    switch (tag) {
      case "moved":
        return { kind: "moved", rest: k(h) };
      case "collected":
      case "built":
        return { kind: tag, resource: D.resource(await h.receiveData()), rest: k(h) };
      case "market":
        return { kind: "market", market: market(k)(h) };
      case "merchant":
        return { kind: "merchant", merchant: merchant(k)(h) };
      case "sage":
        return { kind: "sage", sage: sage(k)(h) };
      case "marlon":
        return { kind: "marlon", marlon: new Marlon(h, k) };
      case "village":
        return { kind: "village", village: new Village(h, k) };
      case "cave":
        return { kind: "cave", cave: cave(k)(h) };
      case "portal":
        return { kind: "portal", exit: new Pick(h, D.pos, k) };
      default:
        throw new Error(`Outcome.next: unexpected ${tag}`);
    }
  }
}

function outcome<K>(then: Cont<K>): Cont<Outcome<K>> {
  return (h) => new Outcome(h, then);
}

// ---- Interactions ----

// `Market<k>`: trade as many times as you like.
export interface Market<K> extends Menu<D.Trade, Market<K>, K> {}
function market<K>(then: Cont<K>): Cont<Market<K>> {
  return (h) => new Menu(h, D.trade, market(then), then);
}

// `Merchant<k>`: swap a page in one dialect for a raw page in another.
export interface Merchant<K> extends Menu<D.Swap, Merchant<K>, K> {}
function merchant<K>(then: Cont<K>): Cont<Merchant<K>> {
  return (h) => new Menu(h, D.swap, merchant(then), then);
}

// `Sage<k>`: translate pages; after each, maybe learn a skill.
export interface Sage<K> extends Menu<Dialect, Learn<Sage<K>>, K> {}
function sage<K>(then: Cont<K>): Cont<Sage<K>> {
  return (h) => new Menu(h, D.dialect, (x) => new Learn(x, sage(then)), then);
}

export type Teaching<K> = { kind: "nothing"; rest: K } | { kind: "offer"; skills: Menu<Skill, K, K> };

export class Learn<K> extends Linear {
  public constructor(h: ParHandle, private readonly k: Cont<K>) {
    super(h);
  }

  public async next(): Promise<Teaching<K>> {
    const h = this.use("Learn.next");
    const tag = await h.case();
    if (tag === "nothing") return { kind: "nothing", rest: this.k(h) };
    return { kind: "offer", skills: new Menu(h, D.skill, this.k, this.k) };
  }
}

// `Marlon<k>`: his three services, each with the recipes (by index) it applies to.
export class Marlon<K> extends Linear {
  public constructor(h: ParHandle, private readonly k: Cont<K>) {
    super(h);
  }

  private again(): Cont<Marlon<K>> {
    return (h) => new Marlon(h, this.k);
  }

  public leave(): K {
    const h = this.use("Marlon.leave");
    h.signal("leave");
    return this.k(h);
  }

  public revealDialect(): Menu<number, Reveal<Dialect, Marlon<K>>, Marlon<K>> {
    const h = this.use("Marlon.revealDialect");
    h.signal("revealDialect");
    return new Menu(h, D.nat, (x) => new Reveal(x, D.dialect, this.again()), this.again());
  }

  public revealIngredients(): Menu<
    number,
    Reveal<[AlchemicalResource, AlchemicalResource], Reveal<number, Reveal<number, Marlon<K>>>>,
    Marlon<K>
  > {
    const h = this.use("Marlon.revealIngredients");
    h.signal("revealIngredients");
    const amount = <J>(then: Cont<J>): Cont<Reveal<number, J>> => (x) => new Reveal(x, D.nat, then);
    return new Menu(h, D.nat, (x) => new Reveal(x, D.resourcePair, amount(amount(this.again()))), this.again());
  }

  public give(): Menu<number, Give<Marlon<K>>, Marlon<K>> {
    const h = this.use("Marlon.give");
    h.signal("give");
    return new Menu(h, D.nat, (x) => new Give(x, this.again()), this.again());
  }
}

// `Give<k>`: how many of each still-needed ingredient to give; then the updated recipe.
export type Giving<K> =
  | { kind: "amount"; resource: AlchemicalResource; amounts: Pick<number, Give<K>> }
  | { kind: "done"; recipe: Recipe; rest: K };

export class Give<K> extends Linear {
  public constructor(h: ParHandle, private readonly k: Cont<K>) {
    super(h);
  }

  public async next(): Promise<Giving<K>> {
    const h = this.use("Give.next");
    const tag = await h.case();
    if (tag === "amount") {
      const resource = D.resource(await h.receiveData());
      return { kind: "amount", resource, amounts: new Pick(h, D.nat, (x) => new Give(x, this.k)) };
    }
    return { kind: "done", recipe: D.recipe(await h.receiveData()), rest: this.k(h) };
  }
}

// `Village<k>`: a page is revealed, or the page on sale is bought (revealing the next, if any).
export type AtVillage<K> =
  | { kind: "revealed"; page: Reveal<LostPage, K> }
  | { kind: "bought"; page: LostPage; next: Bought<K> };

export type AfterPurchase<K> = { kind: "revealed"; page: Reveal<LostPage, K> } | { kind: "soldOut"; rest: K };

export class Village<K> extends Linear {
  public constructor(h: ParHandle, private readonly k: Cont<K>) {
    super(h);
  }

  public async next(): Promise<AtVillage<K>> {
    const h = this.use("Village.next");
    const tag = await h.case();
    if (tag === "revealed") return { kind: "revealed", page: new Reveal(h, D.lostPage, this.k) };
    const page = D.lostPage(await h.receiveData());
    return { kind: "bought", page, next: new Bought(h, this.k) };
  }
}

export class Bought<K> extends Linear {
  public constructor(h: ParHandle, private readonly k: Cont<K>) {
    super(h);
  }

  public async next(): Promise<AfterPurchase<K>> {
    const h = this.use("Bought.next");
    const tag = await h.case();
    if (tag === "revealed") return { kind: "revealed", page: new Reveal(h, D.lostPage, this.k) };
    return { kind: "soldOut", rest: this.k(h) };
  }
}

// `Cave<k>`: the first barrel, then a path, then out.
export type Cave<K> = Reveal<InventoryOpt, CavePath<K>>;
function cave<K>(then: Cont<K>): Cont<Cave<K>> {
  return (h) => new Reveal(h, D.inventoryOpt, (x) => new CavePath(x, then));
}

export type Chest<K> = { kind: "found"; artifact: Reveal<Artifact, Pick<Position, K>> } | { kind: "empty"; exit: Pick<Position, K> };

export class CavePath<K> extends Linear {
  public constructor(h: ParHandle, private readonly k: Cont<K>) {
    super(h);
  }

  private exit(): Cont<Pick<Position, K>> {
    return (h) => new Pick(h, D.pos, this.k);
  }

  // Right, to the second barrel.
  public barrel(): Reveal<InventoryOpt, Pick<Position, K>> {
    const h = this.use("Cave.barrel");
    h.signal("barrel");
    return new Reveal(h, D.inventoryOpt, this.exit());
  }

  // Left, to the treasure chest.
  public async treasure(): Promise<Chest<K>> {
    const h = this.use("Cave.treasure");
    h.signal("treasure");
    const tag = await h.case();
    if (tag === "found") return { kind: "found", artifact: new Reveal(h, D.artifact, this.exit()) };
    return { kind: "empty", exit: this.exit()(h) };
  }
}
