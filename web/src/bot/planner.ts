// The planner (`../../../planner`, in Rust) that makes the bot's decisions. It is asked in JSON, and told only what
// the game's view shows: the types here mirror planner/src/api.rs.
import type { AlchemicalResource, Artifact, Dialect, GameView, InventoryOpt, LostPage, Position, Skill } from "../engine/model";
import init, { decide, exit, initSync, rollAgain, toTheChest } from "../engine/planner/dragon_planner.js";

export type Lesson = [Dialect, Skill | null];
export type PlannedTrade = { paid: InventoryOpt; got: InventoryOpt };

// One of the game's actions, and the choices to make in it.
export type Step =
  | { kind: "build"; pos: Position }
  | { kind: "village"; pos: Position }
  | { kind: "market"; trades: PlannedTrade[] }
  | { kind: "merchant"; swaps: Array<[Dialect, Dialect]> }
  // The pages to translate, and the skill to learn after each.
  | { kind: "sage"; lessons: Lesson[] }
  | { kind: "dialect" | "ingredients" | "give"; recipe: number }
  | { kind: "cave"; pos: Position };

export type GoalKind = "build" | "village" | "market" | "merchant" | "sage" | "marlon" | "cave";

// Steps to take, then a move (none if the last step rolls dice: then it's time to decide again).
export type Plan = { steps: Step[]; move: Position | null; goal: { kind: GoalKind; pos: Position } | null };

// A roll of the dice that the Golden Die could roll again.
export type Rolled =
  | { kind: "dialect"; recipe: number; dialect: Dialect }
  | { kind: "pair"; recipe: number; pair: [AlchemicalResource, AlchemicalResource] }
  | { kind: "first"; recipe: number; pair: [AlchemicalResource, AlchemicalResource]; amount: number }
  | { kind: "second"; recipe: number; pair: [AlchemicalResource, AlchemicalResource]; first: number; amount: number }
  | { kind: "page"; pos: Position; page: LostPage }
  | { kind: "firstBarrel" | "secondBarrel"; pos: Position; found: InventoryOpt }
  | { kind: "artifact"; pos: Position; artifact: Artifact };

export interface Planner {
  decide(view: GameView): Plan | null;
  rollAgain(view: GameView, roll: Rolled): boolean;
  // In a cave, after the first barrel: whether to go to the treasure chest.
  toTheChest(view: GameView, cave: Position): boolean;
  exit(view: GameView, cave: Position, exits: Position[]): Position | null;
}

// What the planner reads of the view.
export function plannerView(view: GameView): string {
  const { history: _, actions: __, ...seen } = view;
  return JSON.stringify({ ...seen, world: view.world.listHexes() });
}

const planner: Planner = {
  decide: (view) => JSON.parse(decide(plannerView(view))) as Plan | null,
  rollAgain: (view, roll) => rollAgain(plannerView(view), JSON.stringify(roll)),
  toTheChest: (view, cave) => toTheChest(plannerView(view), JSON.stringify(cave)),
  exit: (view, cave, exits) => JSON.parse(exit(plannerView(view), JSON.stringify(cave), JSON.stringify(exits))) as Position | null,
};

// In the browser.
export async function loadPlanner(): Promise<Planner> {
  await init();
  return planner;
}

// In Node (tests): from bytes already read.
export function loadPlannerSync(wasm: Uint8Array): Planner {
  initSync({ module: wasm });
  return planner;
}
