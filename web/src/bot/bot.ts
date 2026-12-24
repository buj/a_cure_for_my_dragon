// The bot: a player of the game protocol (engine/protocol.ts), like the UI's driver, with the planner's
// decisions for answers. It sees what the player sees, and can only choose what the game offers.
import type { Action, Advice, Reason } from "../engine/data";
import { AlchemicalResource, SageId, Skill, WorldTerrainType, type GameView, type InventoryOpt, type Position } from "../engine/model";
import {
  openMenu,
  openPick,
  readView,
  same,
  type Cave,
  type Game,
  type Give,
  type Market,
  type Marlon,
  type Merchant,
  type Outcome,
  type Pick,
  type Reveal,
  type Sage,
  type Turn,
  type View,
  type Village,
} from "../engine/protocol";
import type { Plan, Planner, Rolled, Step } from "./planner";
import { SETUPS } from "./setups";

const TAUGHT_BY: Record<Skill, SageId> = {
  [Skill.HeftyPockets]: SageId.WithChimney,
  [Skill.Negotiation]: SageId.WithChimney,
  [Skill.Mountaineering]: SageId.SharpRoof,
  [Skill.Spelunking]: SageId.SharpRoof,
  [Skill.WoodlandExplorer]: SageId.SmoothRoof,
  [Skill.SwiftBoots]: SageId.SmoothRoof,
};

// What the bot does next: one of the actions offered, for a step of the plan or its move.
type Next = { action: Action; step: Step | null; reason: Reason; target: Position };

export class Bot {
  // What's left of the last decision. It holds as long as only the bot plays (see `forget`).
  private plan: Plan | null = null;

  public constructor(private readonly planner: Planner) {}

  // What the bot picks in the setup, of the hexes offered: the start, then the hexes of the beehive, the lily
  // pond and the mushroom farm; `picked` are the picks before this one.
  public setUp(options: Position[], picked: Position[]): Position {
    const setup = SETUPS.find((s) => same(s.slice(0, 1), picked.slice(0, 1))) ?? SETUPS[0]!;
    const wanted = setup[picked.length];
    return options.find((p) => same(p, wanted)) ?? options[0]!;
  }

  // Something else happened than what the bot planned (the player played, or undid something).
  public forget(): void {
    this.plan = null;
  }

  // What the bot would do now, and why.
  public advise(view: GameView): Advice {
    const { action, target, reason } = this.next(view);
    return { action, target, reason };
  }

  // Plays one action, and all that follows it.
  public async act(view: GameView, turn: Turn): Promise<Game> {
    const next = this.next(view);
    const plan = this.plan;
    const [, outcome] = await (await openPick(turn.act())).take(next.action);
    const [game, surprise] = await this.play(view, next, outcome);
    // After the dice, or a move, it's time to decide again; otherwise the plan goes on.
    if (plan !== null && next.step === plan.steps[0]) plan.steps.shift();
    this.plan = surprise || (next.step === null && next.action.kind !== "collect") ? null : plan;
    return game;
  }

  private next(view: GameView): Next {
    // Collecting is free. (With automatic collecting on, there's nothing left to collect.)
    const { inventory, capacity } = view.character;
    const collect = view.actions.find((a) => a.kind === "collect" && inventory.alchemy[a.resource] < capacity);
    if (collect?.kind === "collect") {
      return { action: collect, step: null, reason: { kind: "collect", resource: collect.resource }, target: collect.pos };
    }
    // (A plan that no longer fits is made again.)
    const planned = (this.plan && nextOf(this.plan, view)) ?? nextOf((this.plan = this.planner.decide(view)), view);
    if (planned !== null) return planned;
    this.plan = null;
    const action = view.actions[0]!;
    return { action, step: null, reason: { kind: "wander" }, target: action.pos };
  }

  // Plays what follows an action; says whether the dice were rolled.
  private async play(view: GameView, { action, step }: Next, outcome: Outcome<Game>): Promise<[Game, boolean]> {
    const h = await outcome.next();
    switch (h.kind) {
      case "moved":
      case "collected":
      case "built":
        return [h.rest, false];
      case "market":
        return [await market(h.rest, step), false];
      case "merchant":
        return [await merchant(h.rest, step), false];
      case "sage":
        return [await sage(h.rest, step), false];
      case "marlon":
        return this.marlon(view, h.rest, step);
      case "village":
        return this.village(view, h.rest, action.pos);
      case "cave":
        return [await this.cave(view, h.rest, action.pos), true];
      case "portal": {
        const to = this.plan?.move;
        const open = await openPick(h.rest);
        return [(await open.take(open.options.find((p) => same(p, to)) ?? open.options[0]!))[1], false];
      }
    }
  }

  // A die roll; with the Golden Die, the planner says whether to roll again. Gives what it came to.
  private async roll<T, K>(view: GameView, reveal: Reveal<T, K>, rolled: (t: T) => Rolled): Promise<[T, K]> {
    const r = await reveal.next();
    if (r.kind === "shown") return [r.value, r.rest];
    if (this.planner.rollAgain(view, rolled(r.value))) return r.rest.reroll();
    return [r.value, r.rest.keep()];
  }

  private async marlon<K>(view: GameView, m: Marlon<K>, step: Step | null): Promise<[K, boolean]> {
    if (step?.kind === "dialect") {
      const { recipe } = step;
      const open = await openMenu(m.revealDialect());
      if (!open.options.includes(recipe)) return [open.leave().leave(), true];
      const [, reveal] = await open.take(recipe);
      const [, shown] = await this.roll(view, reveal, (dialect) => ({ kind: "dialect", recipe, dialect }));
      return [shown.receive()[1].leave(), true];
    }
    if (step?.kind === "ingredients") {
      const { recipe } = step;
      const open = await openMenu(m.revealIngredients());
      if (!open.options.includes(recipe)) return [open.leave().leave(), true];
      const [, reveal] = await open.take(recipe);
      const [pair, amounts] = await this.roll(view, reveal, (pair) => ({ kind: "pair", recipe, pair }));
      const [first, more] = await this.roll(view, amounts, (amount) => ({ kind: "first", recipe, pair, amount }));
      const [, shown] = await this.roll(view, more, (amount) => ({ kind: "second", recipe, pair, first, amount }));
      return [shown.receive()[1].leave(), true];
    }
    if (step?.kind === "give") {
      const open = await openMenu(m.give());
      if (!open.options.includes(step.recipe)) return [open.leave().leave(), true];
      return [(await give((await open.take(step.recipe))[1])).leave(), false];
    }
    return [m.leave(), false];
  }

  private async village<K>(view: GameView, v: Village<K>, pos: Position): Promise<[K, boolean]> {
    const at = await v.next();
    if (at.kind === "revealed") {
      const [, shown] = await this.roll(view, at.rest, (page) => ({ kind: "page", pos, page }));
      return [shown.receive()[1], true];
    }
    const [now, after] = await receiveView(at.rest);
    const next = await after.next();
    if (next.kind === "soldOut") return [next.rest, false];
    const [, shown] = await this.roll(now, next.rest, (page) => ({ kind: "page", pos, page }));
    return [shown.receive()[1], true];
  }

  private async cave<K>(view: GameView, c: Cave<K>, pos: Position): Promise<K> {
    const [, first] = await this.roll(view, c, (found) => ({ kind: "firstBarrel", pos, found }));
    const [inside, path] = await receiveView(first);
    let shown: { receive(): [View, Pick<Position, K>] };
    if (this.planner.toTheChest(inside, pos)) {
      const chest = await path.treasure().next();
      if (chest.kind === "empty") shown = chest.rest;
      else [, shown] = await this.roll(inside, chest.rest, (artifact) => ({ kind: "artifact", pos, artifact }));
    } else {
      [, shown] = await this.roll(inside, path.barrel(), (found) => ({ kind: "secondBarrel", pos, found }));
    }
    const [leaving, exits] = await receiveView(shown);
    const open = await openPick(exits);
    const to = this.planner.exit(leaving, pos, open.options);
    return (await open.take(open.options.find((p) => same(p, to)) ?? open.options[0]!))[1];
  }
}

// The game's view in the middle of an interaction, and what follows.
async function receiveView<K>(step: { receive(): [View, K] }): Promise<[GameView, K]> {
  const [view, rest] = step.receive();
  return [await readView(view), rest];
}

// The next action of a plan, if the game offers it.
function nextOf(plan: Plan | null, view: GameView): Next | null {
  if (plan === null) return null;
  const step = plan.steps[0];
  if (step !== undefined) {
    const action = view.actions.find((a) => isFor(a, step));
    return action === undefined ? null : { action, step, reason: reasonOf(action), target: action.pos };
  }
  const to = plan.move;
  if (to === null) return null;
  // (A hex that no move reaches is next to another portal.)
  const action = view.actions.find((a) => a.kind === "move" && same(a.pos, to)) ?? view.actions.find((a) => a.kind === "portal");
  if (action === undefined) return null;
  const goal = plan.goal;
  if (goal === null) {
    const done = view.recipes.every((r) => "finished" in r);
    return { action, step: null, reason: { kind: done ? "home" : "wander" }, target: to };
  }
  const reason: Reason = goal.kind === "build" ? buildReason(view, goal.pos) : { kind: goal.kind };
  return { action, step: null, reason, target: goal.pos };
}

function isFor(a: Action, step: Step): boolean {
  switch (step.kind) {
    case "build":
    case "village":
    case "cave":
      return a.kind === step.kind && same(a.pos, step.pos);
    case "market":
    case "merchant":
      return a.kind === step.kind;
    case "sage":
      return a.kind === "sage" && step.lessons.every(([, skill]) => skill === null || TAUGHT_BY[skill] === a.sage);
    case "dialect":
    case "ingredients":
    case "give":
      return a.kind === "marlon";
  }
}

function reasonOf(a: Action): Reason {
  if (a.kind === "collect" || a.kind === "build") return { kind: a.kind, resource: a.resource };
  return { kind: a.kind === "move" || a.kind === "portal" ? "wander" : a.kind };
}

function buildReason(view: GameView, pos: Position): Reason {
  const resource = PRODUCED_ON[view.world.get(pos)?.terrain ?? WorldTerrainType.Void];
  return resource === undefined ? { kind: "wander" } : { kind: "build", resource };
}

const PRODUCED_ON: Partial<Record<WorldTerrainType, AlchemicalResource>> = {
  [WorldTerrainType.Mountain]: AlchemicalResource.Honey,
  [WorldTerrainType.Forest]: AlchemicalResource.Mushroom,
  [WorldTerrainType.Lake]: AlchemicalResource.Waterlily,
};

// Whether two holdings are the same (what is left out is none).
function sameHolding(a: InventoryOpt, b: InventoryOpt): boolean {
  const goods = Object.values(AlchemicalResource);
  return (a.rubies ?? 0) === (b.rubies ?? 0) && goods.every((g) => (a.alchemy?.[g] ?? 0) === (b.alchemy?.[g] ?? 0));
}

// The interactions without dice: each choice of the step that the game offers, then leave.

async function market<K>(m: Market<K>, step: Step | null): Promise<K> {
  for (const { paid, got } of step?.kind === "market" ? step.trades : []) {
    const open = await openMenu(m);
    const wanted = open.options.find((t) => sameHolding(t.cost, paid) && sameHolding(t.gain, got));
    if (wanted === undefined) return open.leave();
    m = (await open.take(wanted))[1].receive()[1];
  }
  return (await openMenu(m)).leave();
}

async function merchant<K>(m: Merchant<K>, step: Step | null): Promise<K> {
  for (const swap of step?.kind === "merchant" ? step.swaps : []) {
    const open = await openMenu(m);
    if (!open.options.some((s) => same(s, swap))) return open.leave();
    m = (await open.take(swap))[1].receive()[1];
  }
  return (await openMenu(m)).leave();
}

async function sage<K>(s: Sage<K>, step: Step | null): Promise<K> {
  for (const [dialect, skill] of step?.kind === "sage" ? step.lessons : []) {
    const open = await openMenu(s);
    if (!open.options.includes(dialect)) return open.leave();
    const teaching = await (await open.take(dialect))[1].receive()[1].next();
    if (teaching.kind === "nothing") {
      s = teaching.rest;
      continue;
    }
    const skills = await openMenu(teaching.rest);
    s = skill !== null && skills.options.includes(skill) ? (await skills.take(skill))[1].receive()[1] : skills.leave();
  }
  return (await openMenu(s)).leave();
}

// Gives as much as the game takes.
async function give<K>(g: Give<K>): Promise<K> {
  for (;;) {
    const s = await g.next();
    if (s.kind === "done") return s.rest.receive()[1];
    const open = await openPick(s.rest);
    g = (await open.take(Math.max(...open.options)))[1];
  }
}
