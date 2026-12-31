// The messages between the web app and the planner (`../../../planner`, in Rust) are JSON, with the types written on
// both sides: here in planner.ts and ../engine/model.ts, there in api.rs and read.rs. This checks that they fit: the
// planner reads an example of every message and writes it again (`echo`), and nothing may be missing, added or renamed.
// The compiler sees to it that the examples have all that the types here have. Needs `npm run engine` first.
import { beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  AlchemicalResource as Good,
  Artifact,
  Dialect,
  SageId,
  Skill,
  World,
  WorldObjectType as Type,
  WorldTerrainType as Terrain,
  type Cell,
  type GameView,
  type InventoryOpt,
  type WorldObject,
} from "../engine/model";
import type { ParProgram } from "../engine/par";
import { anyPlan, echo, names } from "../engine/planner/dragon_planner.js";
import { sandbox } from "../engine/protocol";
import { Bot } from "./bot";
import { loadEngineSync, playOut } from "./games";
import { plannerView, type GoalKind, type Plan, type Planner, type Rolled, type Step } from "./planner";

let program: ParProgram;
let planner: Planner;

beforeAll(() => {
  ({ program, planner } = loadEngineSync());
});

// ---- The examples: one of everything, and nothing that could pass for a default ----

// Each kind of a message, with one like it.
type OneOfEach<T extends { kind: string }> = { [K in T["kind"]]: T & { kind: K } };

const pos = { x: 1, y: 2 };
const page = { dialect: Dialect.Fish, cost: Good.Honey };
const pair: [Good, Good] = [Good.Honey, Good.Waterlily];
const barrel: Required<Pick<InventoryOpt, "rubies" | "alchemy">> = {
  rubies: 1,
  alchemy: { [Good.Honey]: 2, [Good.Mushroom]: 3, [Good.Waterlily]: 4 },
};

const STEPS: OneOfEach<Step> = {
  build: { kind: "build", pos },
  village: { kind: "village", pos },
  market: { kind: "market", trades: [{ paid: barrel, got: { rubies: 2, alchemy: { [Good.Honey]: 1 } } }] },
  merchant: { kind: "merchant", swaps: [[Dialect.Fish, Dialect.Bird]] },
  sage: { kind: "sage", lessons: [[Dialect.Mouse, null], [Dialect.Bird, Skill.SwiftBoots]] },
  dialect: { kind: "dialect", recipe: 1 },
  ingredients: { kind: "ingredients", recipe: 2 },
  give: { kind: "give", recipe: 1 },
  cave: { kind: "cave", pos },
};

const GOALS: Record<GoalKind, true> = { build: true, village: true, market: true, merchant: true, sage: true, marlon: true, cave: true };

const ROLLS: OneOfEach<Rolled> = {
  dialect: { kind: "dialect", recipe: 1, dialect: Dialect.Bird },
  pair: { kind: "pair", recipe: 1, pair },
  first: { kind: "first", recipe: 1, pair, amount: 3 },
  second: { kind: "second", recipe: 1, pair, first: 3, amount: 4 },
  page: { kind: "page", pos, page },
  firstBarrel: { kind: "firstBarrel", pos, found: barrel },
  secondBarrel: { kind: "secondBarrel", pos, found: barrel },
  artifact: { kind: "artifact", pos, artifact: Artifact.GoldenDie },
};

const OBJECTS: { [T in Type]: Extract<WorldObject, { type: T }> } = {
  [Type.Village]: { type: Type.Village, data: { pages: [{ page, cost: 1, purchased: true }] } },
  [Type.ProductionBuilding]: { type: Type.ProductionBuilding, data: { produces: Good.Honey } },
  [Type.PreviouslyVisited]: { type: Type.PreviouslyVisited, data: { turnNumber: 5 } },
  [Type.Sage]: { type: Type.Sage, data: { id: SageId.SharpRoof } },
  [Type.Cave]: { type: Type.Cave },
  [Type.Market]: { type: Type.Market },
  [Type.Marlon]: { type: Type.Marlon },
  [Type.Merchant]: { type: Type.Merchant },
  [Type.Portal]: { type: Type.Portal },
};

const cells: Required<Cell>[] = [
  ...Object.values(OBJECTS).map((object) => ({ terrain: Terrain.Plains, object, isStartingPosition: true as const })),
  ...Object.values(Terrain).map((terrain) => ({ terrain, object: OBJECTS.Cave, isStartingPosition: true as const })),
];
const goods = { [Good.Honey]: 1, [Good.Mushroom]: 2, [Good.Waterlily]: 3 };
const pages = { [Dialect.Dragonfly]: 1, [Dialect.Mouse]: 2, [Dialect.Fish]: 3, [Dialect.Bird]: 4 };

const VIEW: Required<GameView> = {
  turn: 7,
  pos,
  config: DEFAULT_CONFIG,
  world: new World(cells.map((value, i) => ({ pos: { x: i + 1, y: 1 }, value }))),
  character: {
    inventory: { rubies: 2, alchemy: goods, rawPages: pages, translatedPages: pages },
    skills: Object.values(Skill),
    artifacts: Object.values(Artifact),
    capacity: 3,
  },
  recipes: [
    { dialect: null, numPages: 4, rubiesCost: 1 },
    { dialect: Dialect.Bird, numPages: 3 },
    { dialect: Dialect.Fish, numPages: 2, ingredients: goods, ingredientsCollected: goods },
    { dialect: Dialect.Mouse, numPages: 2, ingredients: goods, finished: true },
  ],
  lostPages: { wheel: [page], pos: 1 },
  lastVisitedCave: pos,
  recipeGenerator: {
    remainingDialects: [Dialect.Mouse],
    ingredientsRemainingCombinations: [pair],
    ingredientsRemainingCounts: [3],
  },
  history: [],
  actions: [],
};

// What the planner is sent but doesn't read, on purpose: it knows these from the rules, or has no use for them.
const NOT_READ = [
  "character.capacity",
  "recipes.*.numPages",
  "recipes.*.rubiesCost",
  "world.*.value.object.data.pages.*.cost",
  "world.*.value.object.data.produces",
  "world.*.value.object.data.turnNumber",
];

// ---- Comparing ----

// Every value in a message with where it is, but for those that say "none" (which may also be left out).
function values(message: unknown, at: string[] = []): Array<[string, unknown]> {
  if (message === null || message === undefined || message === false || message === 0) return [];
  if (typeof message !== "object") return [[at.join("."), message]];
  return Object.entries(message).flatMap(([key, value]) => values(value, [...at, key]));
}
const general = (path: string) => path.replace(/\b\d+\b/g, "*");

// What the planner reads of a message, and what it was sent (but for what it needn't read).
const read = (message: string, json: string) => Object.fromEntries(values(JSON.parse(echo(message, json))));
const sent = (json: string) => Object.fromEntries(values(JSON.parse(json)).filter(([path]) => !NOT_READ.includes(general(path))));

// The kinds of a message that the planner knows: it names them when it's sent another.
function kindsKnown(message: string, unknown: unknown): string[] {
  let error = "";
  try {
    echo(message, JSON.stringify(unknown));
  } catch (e) {
    error = String(e);
  }
  expect(error).toContain("unknown variant `?`");
  return [...error.split("expected")[1]!.matchAll(/`(\w+)`/g)].map((m) => m[1]!).sort();
}

describe("the messages between the app and the planner", () => {
  it("use the same names", () => {
    const sorted = (all: object) => Object.values(all).sort();
    const known = JSON.parse(names()) as Record<string, string[]>;
    expect(Object.fromEntries(Object.entries(known).map(([what, all]) => [what, sorted(all)]))).toEqual({
      dialects: sorted(Dialect),
      goods: sorted(Good),
      skills: sorted(Skill),
      artifacts: sorted(Artifact),
      sages: sorted(SageId),
    });
  });

  it("have the same kinds", () => {
    expect(kindsKnown("roll", { kind: "?" })).toEqual(Object.keys(ROLLS).sort());
    expect(kindsKnown("plan", { steps: [{ kind: "?" }], move: null, goal: null })).toEqual(Object.keys(STEPS).sort());
    expect(kindsKnown("plan", { steps: [], move: null, goal: { kind: "?", pos } })).toEqual(Object.keys(GOALS).sort());
  });

  it("the planner reads all of the view", () => {
    const json = plannerView(VIEW);
    expect(read("view", json)).toEqual(sent(json));
    // (What it needn't read is still there.)
    const paths = new Set(values(JSON.parse(json)).map(([path]) => general(path)));
    expect(NOT_READ.filter((path) => !paths.has(path))).toEqual([]);
  });

  it.each(Object.values(ROLLS))("the planner reads all of a roll: $kind", (roll) => {
    expect(JSON.parse(echo("roll", JSON.stringify(roll)))).toEqual(roll);
  });

  it("the planner answers with the plans the bot expects", () => {
    const plan: Plan = { steps: Object.values(STEPS), move: pos, goal: { kind: "build", pos } };
    expect(JSON.parse(echo("plan", JSON.stringify(plan)))).toEqual(plan);
    const nothing: Plan = { steps: [], move: null, goal: null };
    expect(JSON.parse(echo("plan", JSON.stringify(nothing)))).toStrictEqual(nothing);
  });

  it("the planner reads all it is sent in a real game", async () => {
    const rolls = new Set<string>();
    const asked = new Set<string>();
    const check = (question: string, view: GameView) => {
      asked.add(question);
      const json = plannerView(view);
      expect(read("view", json)).toEqual(sent(json));
      return json;
    };
    // It does something at random, which takes less time than thinking.
    let seed = 0;
    const player: Planner = {
      decide: (view) => JSON.parse(anyPlan(check("decide", view), seed++)) as Plan,
      rollAgain(view, roll) {
        check("rollAgain", view);
        expect(read("roll", JSON.stringify(roll))).toEqual(Object.fromEntries(values(roll)));
        // (The planner is asked once about each kind.)
        return !rolls.has(roll.kind) && rolls.add(roll.kind) && planner.rollAgain(view, roll);
      },
      toTheChest(view, cave) {
        check("toTheChest", view);
        planner.toTheChest(view, cave);
        return seed % 2 === 0;
      },
      exit(view, cave, exits) {
        check("exit", view);
        const exit = planner.exit(view, cave, exits);
        expect(exits).toContainEqual(exit);
        return exit;
      },
    };
    // (The sandbox has every artifact from the start, so none is found.)
    const missing = () => Object.keys(ROLLS).filter((kind) => kind !== "artifact" && !rolls.has(kind));
    for (let i = 0; i < 20 && missing().length > 0; i++) await playOut(new Bot(player), sandbox(program, `messages ${i}`), 60);
    expect(missing()).toEqual([]);
    expect([...asked].sort()).toEqual(["decide", "exit", "rollAgain", "toTheChest"]);
  });
});
