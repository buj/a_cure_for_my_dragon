// Decoding the plain data the Par game sends into the UI's types (model.ts).
//
// The host hands plain Par values over unchanged in shape: unit is `null`, a pair `(a) b` is
// `[a, b]` (so a tuple `(a, b, c)!` is `[a, [b, [c, null]]]`), an `either` is `{ tag, value }`, and
// numbers and strings are themselves. A `List` is a chain of `{tag: "item", value: [x, rest]}` ending
// in `{tag: "end", value: null}`. Each decoder below follows the Par type it is named after.
import {
  AlchemicalResource,
  Artifact,
  Cell,
  Character,
  Dialect,
  GameView,
  Inventory,
  InventoryOpt,
  LostPage,
  LostPagesGenerator,
  PerDialect,
  PerResource,
  Position,
  Recipe,
  RecipeGenerator,
  SageId,
  Skill,
  Village,
  World,
  WorldObject,
  WorldObjectType,
  WorldTerrainType,
} from "./model";

export type Raw = unknown;
export type Decoder<T> = (raw: Raw) => T;

function fail(what: string, raw: Raw): never {
  throw new Error(`cannot decode ${what} from ${JSON.stringify(raw)}`);
}

function isEither(raw: Raw): raw is { tag: string; value: Raw } {
  return typeof raw === "object" && raw !== null && "tag" in raw && "value" in raw;
}

export function either(raw: Raw): { tag: string; value: Raw } {
  return isEither(raw) ? raw : fail("either", raw);
}

export function nat(raw: Raw): number {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) return raw;
  return fail("Nat", raw);
}

export function int(raw: Raw): number {
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  return fail("Int", raw);
}

export function string(raw: Raw): string {
  return typeof raw === "string" ? raw : fail("String", raw);
}

export function bool(raw: Raw): boolean {
  const { tag } = either(raw);
  if (tag === "true") return true;
  if (tag === "false") return false;
  return fail("Bool", raw);
}

// The `n` parts of a tuple `(a, b, …)!`.
export function parts(raw: Raw, n: number): Raw[] {
  const parts: Raw[] = [];
  let rest = raw;
  for (let i = 0; i < n; i++) {
    if (!Array.isArray(rest) || rest.length !== 2) fail(`${n}-tuple`, raw);
    parts.push(rest[0]);
    rest = rest[1];
  }
  if (rest !== null) fail(`${n}-tuple`, raw);
  return parts;
}

// A tuple `(a, b, …)!`, decoded part by part into a TS tuple.
export function tuple<T extends unknown[]>(...items: { [I in keyof T]: Decoder<T[I]> }): Decoder<T> {
  return (raw) => parts(raw, items.length).map((part, i) => items[i]!(part)) as T;
}

// Plain data passed on as it is (a saved game: the UI stores it without looking inside).
export function raw(value: Raw): Raw {
  return value;
}

// Encoding what the UI sends to the game.
export function encodeString(s: string): Raw {
  return s;
}
export function encodeBool(b: boolean): Raw {
  return { tag: b ? "true" : "false", value: null };
}
export function encodeRaw(value: Raw): Raw {
  return value;
}

export function list<T>(item: Decoder<T>): Decoder<T[]> {
  return (raw) => {
    const out: T[] = [];
    let rest = either(raw);
    while (rest.tag === "item") {
      if (!Array.isArray(rest.value) || rest.value.length !== 2) fail("List", raw);
      out.push(item(rest.value[0]));
      rest = either(rest.value[1]);
    }
    if (rest.tag !== "end") fail("List", raw);
    return out;
  };
}

export function option<T>(item: Decoder<T>): Decoder<T | undefined> {
  return (raw) => {
    const { tag, value } = either(raw);
    if (tag === "some") return item(value);
    if (tag === "none") return undefined;
    return fail("Option", raw);
  };
}

// Par's `.camelCase` tags become the enums' `PascalCase` values.
function enumOf<E extends string>(values: Record<string, E>, what: string): Decoder<E> {
  const all = new Set<string>(Object.values(values));
  return (raw) => {
    const { tag, value } = either(raw);
    const name = tag.charAt(0).toUpperCase() + tag.slice(1);
    if (value !== null || !all.has(name)) fail(what, raw);
    return name as E;
  };
}

export const resource = enumOf(AlchemicalResource, "Resource");
export const dialect = enumOf(Dialect, "Dialect");
export const skill = enumOf(Skill, "Skill");
export const artifact = enumOf(Artifact, "Artifact");
export const sageId = enumOf(SageId, "SageId");
export const terrain = enumOf(WorldTerrainType, "Terrain");

export function pos(raw: Raw): Position {
  const [x, y] = parts(raw, 2);
  return { x: int(x), y: int(y) };
}

// (honey, mushroom, waterlily)!
export function perResource(raw: Raw): PerResource {
  const [honey, mushroom, waterlily] = parts(raw, 3).map(nat);
  return { Honey: honey!, Mushroom: mushroom!, Waterlily: waterlily! };
}

// (dragonfly, mouse, fish, bird)!
export function perDialect(raw: Raw): PerDialect {
  const [dragonfly, mouse, fish, bird] = parts(raw, 4).map(nat);
  return { Dragonfly: dragonfly!, Mouse: mouse!, Fish: fish!, Bird: bird! };
}

// (rubies, goods, raw pages, translated pages)!
export function inventory(raw: Raw): Inventory {
  const [rubies, alchemy, rawPages, translatedPages] = parts(raw, 4);
  return {
    rubies: nat(rubies),
    alchemy: perResource(alchemy),
    rawPages: perDialect(rawPages),
    translatedPages: perDialect(translatedPages),
  };
}

function nonZero<K extends string>(counts: Record<K, number>): Partial<Record<K, number>> {
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => (n as number) > 0)) as Partial<Record<K, number>>;
}

// An inventory used as a cost or gain: only what isn't zero.
export function inventoryOpt(raw: Raw): InventoryOpt {
  const inv = inventory(raw);
  const out: InventoryOpt = {};
  if (inv.rubies > 0) out.rubies = inv.rubies;
  const alchemy = nonZero(inv.alchemy);
  if (Object.keys(alchemy).length > 0) out.alchemy = alchemy;
  const rawPages = nonZero(inv.rawPages);
  if (Object.keys(rawPages).length > 0) out.rawPages = rawPages;
  const translatedPages = nonZero(inv.translatedPages);
  if (Object.keys(translatedPages).length > 0) out.translatedPages = translatedPages;
  return out;
}

// (cost, gain)!
export type Trade = { cost: InventoryOpt; gain: InventoryOpt };
export function trade(raw: Raw): Trade {
  const [cost, gain] = parts(raw, 2);
  return { cost: inventoryOpt(cost), gain: inventoryOpt(gain) };
}

// (dialect, good)!
export function lostPage(raw: Raw): LostPage {
  const [d, r] = parts(raw, 2);
  return { dialect: dialect(d), cost: resource(r) };
}

// (pages, position)!
export function wheel(raw: Raw): LostPagesGenerator {
  const [pages, position] = parts(raw, 2);
  return { wheel: list(lostPage)(pages), pos: nat(position) };
}

// List<(page, price, purchased)!>
export function village(raw: Raw): Village {
  return {
    pages: list((p) => {
      const [page, cost, purchased] = parts(p, 3);
      return { page: lostPage(page), cost: nat(cost), purchased: bool(purchased) };
    })(raw),
  };
}

export function worldObject(raw: Raw): WorldObject {
  const { tag, value } = either(raw);
  switch (tag) {
    case "village":
      return { type: WorldObjectType.Village, data: village(value) };
    case "production":
      return { type: WorldObjectType.ProductionBuilding, data: { produces: resource(value) } };
    case "visited":
      return { type: WorldObjectType.PreviouslyVisited, data: { turnNumber: nat(value) } };
    case "sage":
      return { type: WorldObjectType.Sage, data: { id: sageId(value) } };
    case "cave":
      return { type: WorldObjectType.Cave };
    case "market":
      return { type: WorldObjectType.Market };
    case "marlon":
      return { type: WorldObjectType.Marlon };
    case "merchant":
      return { type: WorldObjectType.Merchant };
    case "portal":
      return { type: WorldObjectType.Portal };
    default:
      return fail("Object", raw);
  }
}

// (terrain, object, start)!
export function cell(raw: Raw): Cell {
  const [t, object, start] = parts(raw, 3);
  const out: Cell = { terrain: terrain(t) };
  const o = option(worldObject)(object);
  if (o !== undefined) out.object = o;
  if (either(start).tag === "chosen") out.isStartingPosition = true;
  return out;
}

export function world(raw: Raw): World {
  return new World(
    list((entry) => {
      const [p, c] = parts(entry, 2);
      return { pos: pos(p), value: cell(c) };
    })(raw)
  );
}

// (inventory, skills, artifacts)!
export type CharacterParts = Omit<Character, "capacity">;
export function characterParts(raw: Raw): CharacterParts {
  const [inv, skills, artifacts] = parts(raw, 3);
  return { inventory: inventory(inv), skills: list(skill)(skills), artifacts: list(artifact)(artifacts) };
}

export function recipe(raw: Raw): Recipe {
  const { tag, value } = either(raw);
  switch (tag) {
    case "unknown": {
      const [pages, price] = parts(value, 2);
      return { dialect: null, numPages: nat(pages), rubiesCost: nat(price) };
    }
    case "dialect": {
      const [d, pages] = parts(value, 2);
      return { dialect: dialect(d), numPages: nat(pages) };
    }
    case "collecting": {
      const [d, pages, required, collected] = parts(value, 4);
      return {
        dialect: dialect(d),
        numPages: nat(pages),
        ingredients: nonZero(perResource(required)),
        ingredientsCollected: perResource(collected),
      };
    }
    case "finished": {
      const [d, pages, required] = parts(value, 3);
      return { dialect: dialect(d), numPages: nat(pages), ingredients: nonZero(perResource(required)), finished: true };
    }
    default:
      return fail("Recipe", raw);
  }
}

// (dialects, ingredient pairs, amounts)!
export function generator(raw: Raw): RecipeGenerator {
  const [dialects, pairs, amounts] = parts(raw, 3);
  return {
    remainingDialects: list(dialect)(dialects),
    ingredientsRemainingCombinations: list((p) => {
      const [a, b] = parts(p, 2);
      return [resource(a), resource(b)] as [AlchemicalResource, AlchemicalResource];
    })(pairs),
    ingredientsRemainingCounts: list(nat)(amounts),
  };
}

// What a turn offers.
export type Action =
  | { kind: "move"; pos: Position }
  | { kind: "collect"; pos: Position; resource: AlchemicalResource }
  | { kind: "build"; pos: Position; resource: AlchemicalResource }
  | { kind: "market"; pos: Position }
  | { kind: "merchant"; pos: Position }
  | { kind: "sage"; pos: Position; sage: SageId }
  | { kind: "marlon"; pos: Position }
  | { kind: "village"; pos: Position }
  | { kind: "cave"; pos: Position }
  | { kind: "portal"; pos: Position };

export function action(raw: Raw): Action {
  const { tag, value } = either(raw);
  switch (tag) {
    case "move":
    case "market":
    case "merchant":
    case "marlon":
    case "village":
    case "cave":
    case "portal":
      return { kind: tag, pos: pos(value) };
    case "collect":
    case "build": {
      const [p, r] = parts(value, 2);
      return { kind: tag, pos: pos(p), resource: resource(r) };
    }
    case "sage": {
      const [p, s] = parts(value, 2);
      return { kind: "sage", pos: pos(p), sage: sageId(s) };
    }
    default:
      return fail("Action", raw);
  }
}



// What happened while the bot played an action (`Bot.Event` in par-bot/src/bot/Bot.par).
export type BotEvent =
  | { kind: "moved" | "exit"; pos: Position }
  | { kind: "collected" | "built"; resource: AlchemicalResource }
  | { kind: "traded"; trade: Trade }
  | { kind: "swapped"; give: Dialect; get: Dialect }
  | { kind: "translated"; dialect: Dialect }
  | { kind: "learned"; skill: Skill }
  | { kind: "dialect"; recipe: number; dialect: Dialect }
  | { kind: "ingredients"; recipe: number; pair: [AlchemicalResource, AlchemicalResource]; amounts: [number, number] }
  | { kind: "gave"; recipe: number; now: Recipe }
  | { kind: "page" | "bought"; page: LostPage }
  | { kind: "barrel"; found: InventoryOpt }
  | { kind: "artifact"; artifact: Artifact }
  | { kind: "emptyChest" };

export function botEvent(raw: Raw): BotEvent {
  const { tag, value } = either(raw);
  switch (tag) {
    case "moved":
    case "exit":
      return { kind: tag, pos: pos(value) };
    case "collected":
    case "built":
      return { kind: tag, resource: resource(value) };
    case "traded":
      return { kind: "traded", trade: trade(value) };
    case "swapped": {
      const [give, get] = parts(value, 2);
      return { kind: "swapped", give: dialect(give), get: dialect(get) };
    }
    case "translated":
      return { kind: "translated", dialect: dialect(value) };
    case "learned":
      return { kind: "learned", skill: skill(value) };
    case "dialect": {
      const [i, d] = parts(value, 2);
      return { kind: "dialect", recipe: nat(i), dialect: dialect(d) };
    }
    case "ingredients": {
      const [i, pair, first, second] = parts(value, 4);
      const [a, b] = parts(pair, 2);
      return { kind: "ingredients", recipe: nat(i), pair: [resource(a), resource(b)], amounts: [nat(first), nat(second)] };
    }
    case "gave": {
      const [i, r] = parts(value, 2);
      return { kind: "gave", recipe: nat(i), now: recipe(r) };
    }
    case "page":
    case "bought":
      return { kind: tag, page: lostPage(value) };
    case "barrel":
      return { kind: "barrel", found: inventoryOpt(value) };
    case "artifact":
      return { kind: "artifact", artifact: artifact(value) };
    case "emptyChest":
      return { kind: "emptyChest" };
    default:
      return fail("Bot.Event", raw);
  }
}

// What happened in the game (`History.Entry`): the turn, and the event. The game keeps them latest
// first; `gameView` turns them around.
export type HistoryEvent =
  | { kind: "start"; pos: Position }
  | { kind: "placed"; resource: AlchemicalResource; pos: Position }
  | { kind: "moved"; pos: Position }
  | { kind: "collected"; resource: AlchemicalResource }
  | { kind: "built"; pos: Position; resource: AlchemicalResource }
  | { kind: "traded"; paid: InventoryOpt; got: InventoryOpt }
  | { kind: "swapped"; give: Dialect; get: Dialect }
  | { kind: "translated"; dialect: Dialect }
  | { kind: "learned"; skill: Skill }
  | { kind: "dialect"; recipe: number; dialect: Dialect }
  | { kind: "ingredients"; recipe: number; pair: [AlchemicalResource, AlchemicalResource]; amounts: [number, number] }
  | { kind: "gave"; recipe: number; goods: PerResource }
  | { kind: "potion"; recipe: number }
  | { kind: "page" | "bought"; pos: Position; page: LostPage }
  | { kind: "barrel"; found: InventoryOpt }
  | { kind: "artifact"; artifact: Artifact }
  | { kind: "emptyChest" }
  | { kind: "leftCave" | "portal"; from: Position; to: Position };
export type HistoryEntry = { turn: number; event: HistoryEvent };

export function historyEntry(raw: Raw): HistoryEntry {
  const [t, e] = parts(raw, 2);
  const { tag, value } = either(e);
  let event: HistoryEvent;
  switch (tag) {
    case "start":
    case "moved":
      event = { kind: tag, pos: pos(value) };
      break;
    case "placed": {
      const [r, p] = parts(value, 2);
      event = { kind: "placed", resource: resource(r), pos: pos(p) };
      break;
    }
    case "collected":
      event = { kind: "collected", resource: resource(value) };
      break;
    case "built": {
      const [p, r] = parts(value, 2);
      event = { kind: "built", pos: pos(p), resource: resource(r) };
      break;
    }
    case "traded": {
      const [paid, got] = parts(value, 2);
      event = { kind: "traded", paid: inventoryOpt(paid), got: inventoryOpt(got) };
      break;
    }
    case "swapped": {
      const [give, get] = parts(value, 2);
      event = { kind: "swapped", give: dialect(give), get: dialect(get) };
      break;
    }
    case "translated":
      event = { kind: "translated", dialect: dialect(value) };
      break;
    case "learned":
      event = { kind: "learned", skill: skill(value) };
      break;
    case "dialect": {
      const [i, d] = parts(value, 2);
      event = { kind: "dialect", recipe: nat(i), dialect: dialect(d) };
      break;
    }
    case "ingredients": {
      const [i, pair, first, second] = parts(value, 4);
      const [a, b] = parts(pair, 2);
      event = { kind: "ingredients", recipe: nat(i), pair: [resource(a), resource(b)], amounts: [nat(first), nat(second)] };
      break;
    }
    case "gave": {
      const [i, goods] = parts(value, 2);
      event = { kind: "gave", recipe: nat(i), goods: perResource(goods) };
      break;
    }
    case "potion":
      event = { kind: "potion", recipe: nat(value) };
      break;
    case "page":
    case "bought": {
      const [p, page] = parts(value, 2);
      event = { kind: tag, pos: pos(p), page: lostPage(page) };
      break;
    }
    case "barrel":
      event = { kind: "barrel", found: inventoryOpt(value) };
      break;
    case "artifact":
      event = { kind: "artifact", artifact: artifact(value) };
      break;
    case "emptyChest":
      event = { kind: "emptyChest" };
      break;
    case "leftCave":
    case "portal": {
      const [from, to] = parts(value, 2);
      event = { kind: tag, from: pos(from), to: pos(to) };
      break;
    }
    default:
      return fail("History.Event", e);
  }
  return { turn: nat(t), event };
}

// What the bot would do (`Plan.Advice`): the action, the hex it heads for, and why.
export type Reason =
  | { kind: "collect" | "build"; resource: AlchemicalResource }
  | { kind: "market" | "merchant" | "sage" | "marlon" | "village" | "cave" | "home" | "wander" };
export type Advice = { action: Action; target: Position; reason: Reason };

export function advice(raw: Raw): Advice {
  const [a, target, why] = parts(raw, 3);
  const { tag, value } = either(why);
  let reason: Reason;
  switch (tag) {
    case "collect":
    case "build":
      reason = { kind: tag, resource: resource(value) };
      break;
    case "market":
    case "merchant":
    case "sage":
    case "marlon":
    case "village":
    case "cave":
    case "home":
    case "wander":
      reason = { kind: tag };
      break;
    default:
      return fail("Plan.Reason", why);
  }
  return { action: action(a), target: pos(target), reason };
}

// The UI's view, from the fields of the game's `View` record (as protocol.gen.ts reads them).
export function gameView(f: {
  turn: number;
  pos: Position;
  world: World;
  character: CharacterParts;
  capacity: number;
  recipes: Recipe[];
  wheel: LostPagesGenerator;
  lastCave: Position | undefined;
  generator: RecipeGenerator;
  history: HistoryEntry[];
  actions: Action[];
}): GameView {
  const view: GameView = {
    turn: f.turn,
    pos: f.pos,
    world: f.world,
    character: { ...f.character, capacity: f.capacity },
    recipes: f.recipes,
    lostPages: f.wheel,
    recipeGenerator: f.generator,
    // The game keeps the latest first; here it is in the order it happened.
    history: [...f.history].reverse(),
    actions: f.actions,
  };
  if (f.lastCave !== undefined) view.lastVisitedCave = f.lastCave;
  return view;
}
