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
export function tuple(raw: Raw, n: number): Raw[] {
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
  const [x, y] = tuple(raw, 2);
  return { x: int(x), y: int(y) };
}

// (honey, mushroom, waterlily)!
export function perResource(raw: Raw): PerResource {
  const [honey, mushroom, waterlily] = tuple(raw, 3).map(nat);
  return { Honey: honey!, Mushroom: mushroom!, Waterlily: waterlily! };
}

// (dragonfly, mouse, fish, bird)!
export function perDialect(raw: Raw): PerDialect {
  const [dragonfly, mouse, fish, bird] = tuple(raw, 4).map(nat);
  return { Dragonfly: dragonfly!, Mouse: mouse!, Fish: fish!, Bird: bird! };
}

// (rubies, goods, raw pages, translated pages)!
export function inventory(raw: Raw): Inventory {
  const [rubies, alchemy, rawPages, translatedPages] = tuple(raw, 4);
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
  const [cost, gain] = tuple(raw, 2);
  return { cost: inventoryOpt(cost), gain: inventoryOpt(gain) };
}

// (dialect, good)!
export function lostPage(raw: Raw): LostPage {
  const [d, r] = tuple(raw, 2);
  return { dialect: dialect(d), cost: resource(r) };
}

// (pages, position)!
export function wheel(raw: Raw): LostPagesGenerator {
  const [pages, position] = tuple(raw, 2);
  return { wheel: list(lostPage)(pages), pos: nat(position) };
}

// List<(page, price, purchased)!>
export function village(raw: Raw): Village {
  return {
    pages: list((p) => {
      const [page, cost, purchased] = tuple(p, 3);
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
  const [t, object, start] = tuple(raw, 3);
  const out: Cell = { terrain: terrain(t) };
  const o = option(worldObject)(object);
  if (o !== undefined) out.object = o;
  if (either(start).tag === "chosen") out.isStartingPosition = true;
  return out;
}

export function world(raw: Raw): World {
  return new World(
    list((entry) => {
      const [p, c] = tuple(entry, 2);
      return { pos: pos(p), value: cell(c) };
    })(raw)
  );
}

// (inventory, skills, artifacts)!, plus the capacity the game computes.
export function character(raw: Raw, capacity: number): Character {
  const [inv, skills, artifacts] = tuple(raw, 3);
  return { inventory: inventory(inv), skills: list(skill)(skills), artifacts: list(artifact)(artifacts), capacity };
}

export function recipe(raw: Raw): Recipe {
  const { tag, value } = either(raw);
  switch (tag) {
    case "unknown": {
      const [pages, price] = tuple(value, 2);
      return { dialect: null, numPages: nat(pages), rubiesCost: nat(price) };
    }
    case "dialect": {
      const [d, pages] = tuple(value, 2);
      return { dialect: dialect(d), numPages: nat(pages) };
    }
    case "collecting": {
      const [d, pages, required, collected] = tuple(value, 4);
      return {
        dialect: dialect(d),
        numPages: nat(pages),
        ingredients: nonZero(perResource(required)),
        ingredientsCollected: perResource(collected),
      };
    }
    case "finished": {
      const [d, pages, required] = tuple(value, 3);
      return { dialect: dialect(d), numPages: nat(pages), ingredients: nonZero(perResource(required)), finished: true };
    }
    default:
      return fail("Recipe", raw);
  }
}

// (dialects, ingredient pairs, amounts)!
export function generator(raw: Raw): RecipeGenerator {
  const [dialects, pairs, amounts] = tuple(raw, 3);
  return {
    remainingDialects: list(dialect)(dialects),
    ingredientsRemainingCombinations: list((p) => {
      const [a, b] = tuple(p, 2);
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
      const [p, r] = tuple(value, 2);
      return { kind: tag, pos: pos(p), resource: resource(r) };
    }
    case "sage": {
      const [p, s] = tuple(value, 2);
      return { kind: "sage", pos: pos(p), sage: sageId(s) };
    }
    default:
      return fail("Action", raw);
  }
}

// (give, get)!
export type Swap = { give: Dialect; get: Dialect };
export function swap(raw: Raw): Swap {
  const [give, get] = tuple(raw, 2);
  return { give: dialect(give), get: dialect(get) };
}

// (first, second)!
export function resourcePair(raw: Raw): [AlchemicalResource, AlchemicalResource] {
  const [a, b] = tuple(raw, 2);
  return [resource(a), resource(b)];
}

export type ViewFields = {
  turn: Raw;
  pos: Raw;
  world: Raw;
  character: Raw;
  capacity: Raw;
  recipes: Raw;
  wheel: Raw;
  lastCave: Raw;
  generator: Raw;
  actions: Raw;
};

export function gameView(f: ViewFields): GameView {
  const view: GameView = {
    turn: nat(f.turn),
    pos: pos(f.pos),
    world: world(f.world),
    character: character(f.character, nat(f.capacity)),
    recipes: list(recipe)(f.recipes),
    lostPages: wheel(f.wheel),
    recipeGenerator: generator(f.generator),
    actions: list(action)(f.actions),
  };
  const lastCave = option(pos)(f.lastCave);
  if (lastCave !== undefined) view.lastVisitedCave = lastCave;
  return view;
}
