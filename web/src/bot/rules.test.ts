// The planner has its own copy of the rules (`../../../planner`), to think ahead with. This checks it against the Par
// game: it plays games at random, and at every step asks the planner whether the game offers what it expects, and
// whether what an action did is what it would have worked out. Needs `npm run engine` first.
//   POSITIONS=20000 npx vitest run src/bot/rules.test.ts      (more than the few hundred of a normal run)
import { beforeAll, expect, it } from "vitest";
import { DEFAULT_CONFIG, SageId, Skill, type GameConfig, type GameView } from "../engine/model";
import type { ParProgram } from "../engine/par";
import { anyPlan, checkOffers, checkResult } from "../engine/planner/dragon_planner.js";
import { readView, sandbox, step, type Game } from "../engine/protocol";
import { Bot } from "./bot";
import { botSetUp, loadEngineSync } from "./games";
import { plannerView, type Plan, type Planner } from "./planner";
import { SETUPS } from "./setups";

const POSITIONS = Number(process.env.POSITIONS ?? 500);
const SEED = Number(process.env.SEED ?? 1);

const KINDS = ["move", "portal", "build", "village", "market", "merchant", "sage", "dialect", "ingredients", "give", "cave"];

let program: ParProgram;
let planner: Planner;

beforeAll(() => {
  ({ program, planner } = loadEngineSync());
});

function random(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

// Any setup: each sage teaches any of the skills (so some are taught twice, or not at all), and any of the
// artifacts can be found.
function randomConfig(rnd: (n: number) => number): GameConfig {
  const some = <T>(all: T[]) => all.filter(() => rnd(2) === 0);
  const skills = () => some(Object.values(Skill));
  return {
    skills: { [SageId.WithChimney]: skills(), [SageId.SharpRoof]: skills(), [SageId.SmoothRoof]: skills() },
    treasures: some(DEFAULT_CONFIG.treasures),
  };
}

// Plays a game until it ends (or for `most` actions), checking each; counts what was done.
async function playChecked(game: Game, rnd: (n: number) => number, most: number, seen: Map<string, number>): Promise<number> {
  let plan: Plan | null = null;
  // Any legal thing, but for some of the actions what the planner would do, to get further into the game.
  const player: Planner = {
    decide: () => structuredClone(plan), // (The bot takes the steps off its plan.)
    rollAgain: () => rnd(2) === 0,
    toTheChest: () => rnd(2) === 0,
    exit: (_, __, exits) => exits[rnd(exits.length)]!,
  };
  let before: { view: GameView; did: string } | null = null;
  for (let i = 0; ; i++) {
    const s = await step(game);
    const view = await readView(s.view);
    const json = plannerView(view);
    if (before !== null) {
      const [did, to] = [JSON.stringify(plan!.steps[0] ?? null), JSON.stringify(plan!.move)];
      const wrong = checkResult(plannerView(before.view), did, to, json, s.kind !== "turn");
      expect(wrong, `after ${before.did} on turn ${before.view.turn}`).toBeUndefined();
    }
    const wrong = checkOffers(json, JSON.stringify(view.actions), s.kind === "turn" ? undefined : s.kind);
    expect(wrong, `what is offered on turn ${view.turn}`).toBeUndefined();
    if (s.kind !== "turn" || i === most) {
      if (s.kind === "turn") s.turn.quit();
      else {
        s.ending.quit();
        seen.set(s.kind, (seen.get(s.kind) ?? 0) + 1);
      }
      return i;
    }
    const decided = rnd(4) === 0 ? planner.decide(view) : null;
    plan = decided ?? (JSON.parse(anyPlan(json, rnd(2 ** 31))) as Plan | null);
    if (plan === null) throw new Error(`the planner finds nothing to do on turn ${view.turn}`);
    // (One action at a time.)
    plan = { steps: plan.steps.slice(0, 1), move: plan.steps.length > 0 ? null : plan.move, goal: null };
    const portal = plan.move !== null && !view.actions.some((a) => a.kind === "move" && a.pos.x === plan!.move!.x && a.pos.y === plan!.move!.y);
    const kind = plan.steps[0]?.kind ?? (portal ? "portal" : "move");
    seen.set(kind, (seen.get(kind) ?? 0) + 1);
    before = { view, did: JSON.stringify(plan.steps[0] ?? plan.move) };
    game = await new Bot(player).act(view, s.turn);
  }
}

it("the planner's rules are the game's", async () => {
  const seen = new Map<string, number>();
  let positions = 0;
  const missing = () => KINDS.filter((kind) => !seen.has(kind));
  // (Until everything has been done at least once.)
  for (let i = 0; positions < POSITIONS || (missing().length > 0 && positions < 10 * POSITIONS); i++) {
    const seed = `rules ${SEED} ${i}`;
    // Every other game starts with every skill and artifact, for all that they allow; of the others, every
    // other one is set up at random.
    const config = i % 4 === 3 ? randomConfig(random(SEED * 2000 + i)) : DEFAULT_CONFIG;
    const game =
      i % 2 === 0 ? sandbox(program, seed) : await botSetUp(program, new Bot(planner), seed, SETUPS[((i - 1) >> 1) % SETUPS.length]![0], config);
    positions += await playChecked(game, random(SEED * 1000 + i), 150, seen);
  }
  console.log(`${positions} positions:`, Object.fromEntries([...seen].sort()));
  expect(missing()).toEqual([]);
}, 3_600_000);
