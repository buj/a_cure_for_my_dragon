// Plays the compiled Par game through the TS mirror, in Node. Needs `npm run engine` first.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Action } from "./data";
import { Position } from "./model";
import { loadProgramSync, type ParProgram } from "./par";
import {
  botSetUp,
  load,
  newGame,
  openMenu,
  openPick,
  randomSetUp,
  readSetupView,
  readView,
  sandbox,
  step,
  type Game,
  type Give,
  type Market,
  type Marlon,
  type Menu,
  type Merchant,
  type Outcome,
  type Pick,
  type Reveal,
  type Sage,
  type SetupView,
} from "./protocol";

let program: ParProgram;

beforeAll(() => {
  program = loadProgramSync(
    readFileSync(new URL("./host/dragon_host_bg.wasm", import.meta.url)),
    readFileSync(new URL("./dragon.pvm", import.meta.url))
  );
});

// After a pick in the setup, the game shows the setup so far, and then offers the next pick.
const afterPick = <P>(rest: { receive(): [SetupView, P] }): P => rest.receive()[1];

const at = (x: number, y: number) => (p: Position) => Position.equal(p, { x, y });

describe("a scripted session", () => {
  it("draws a random setup from the seed", async () => {
    const a = await randomSetUp(program, "random seed");
    expect(await randomSetUp(program, "random seed")).toEqual(a);
    const { setup } = await newGame(program, "random seed");
    const home = await openPick(setup);
    expect(home.options.some((p) => Position.equal(p, a.start))).toBe(true);
    const starts = await Promise.all(["a", "b", "c", "d", "e", "f", "g", "h"].map(async (s) => (await randomSetUp(program, s)).start));
    expect(new Set(starts.map((p) => `${p.x},${p.y}`)).size).toBeGreaterThan(1);
  });

  it("shows the setup so far after each pick", async () => {
    const { world, setup } = await newGame(program, "shown");
    const [, afterStart] = await (await openPick(setup)).choose(at(-5, 0));
    const [view, beehive] = afterStart.receive();
    const first = await readSetupView(view);
    expect(first.history).toHaveLength(1);
    expect(first.world.get({ x: -5, y: 0 })).not.toEqual(world.get({ x: -5, y: 0 }));
    const [, afterBeehive] = await (await openPick(beehive)).choose(at(0, 5));
    const second = await readSetupView(afterBeehive.receive()[0]);
    expect(second.history).toHaveLength(2);
    expect(second.history[0]!.event.kind).toBe("start");
  });

  it("takes the bot's setup choices, one step at a time", async () => {
    const picks = await botSetUp(program, "any seed");
    const { setup } = await newGame(program, "any seed");
    const home = await openPick(setup);
    expect(home.options.some((p) => Position.equal(p, picks.start))).toBe(true);
    const [, beehiveSetup] = await home.take(picks.start);
    const beehive = await openPick(afterPick(beehiveSetup));
    expect(beehive.options.some((p) => Position.equal(p, picks.beehive))).toBe(true);
    const [, lilySetup] = await beehive.take(picks.beehive);
    const lily = await openPick(afterPick(lilySetup));
    expect(lily.options.some((p) => Position.equal(p, picks.lilyPond))).toBe(true);
    const [, farmSetup] = await lily.take(picks.lilyPond);
    const farm = await openPick(afterPick(farmSetup));
    expect(farm.options.some((p) => Position.equal(p, picks.mushroomFarm))).toBe(true);
    const [, game] = await farm.take(picks.mushroomFarm);
    expect((await readView((await step(game)).view)).pos).toEqual(picks.start);
  });

  it("sets up and moves", async () => {
    const { world, setup } = await newGame(program, "dragon");
    expect(world.listHexes()).toHaveLength(217);

    const home = await openPick(setup);
    expect(home.options).toHaveLength(3);
    const [, beehiveSetup] = await home.choose(at(-5, 0));
    const beehive = await openPick(afterPick(beehiveSetup));
    expect(beehive.options).toHaveLength(4);
    const [, lilySetup] = await beehive.choose(at(0, 5));
    const [, farmSetup] = await (await openPick(afterPick(lilySetup))).choose(at(4, 8));
    const farm = await openPick(afterPick(farmSetup));
    expect(farm.options).toHaveLength(12);
    const [, game] = await farm.choose(at(-8, 3));

    const first = await step(game);
    const view = await readView(first.view);
    expect(view.turn).toBe(0);
    expect(view.pos).toEqual({ x: -5, y: 0 });
    expect(view.character.inventory.rubies).toBe(2);
    expect(view.character.capacity).toBe(2);
    expect(view.recipes.map((r) => r.dialect)).toEqual([null, null, null]);
    expect(view.world.get({ x: 0, y: 5 })?.object).toEqual({ type: "ProductionBuilding", data: { produces: "Honey" } });
    expect(view.world.get({ x: -5, y: 0 })?.isStartingPosition).toBe(true);
    expect(view.recipeGenerator.ingredientsRemainingCounts).toEqual([1, 2, 2, 3, 3, 4]);

    if (first.kind !== "turn") throw new Error("expected a turn");
    const actions = await openPick(first.turn.act());
    expect(actions.options).toHaveLength(10);
    expect(actions.options).toEqual(view.actions);
    expect(actions.options.every((a) => a.kind === "move")).toBe(true);
    // A UI bug can't pick a wrong action: asking for something not offered throws, taking nothing.
    await expect(actions.choose((a) => a.kind === "market")).rejects.toThrow("nothing offered");

    const [, outcome] = await actions.choose((a) => a.kind === "move" && Position.equal(a.pos, { x: -4, y: 1 }));
    const happened = await outcome.next();
    expect(happened.kind).toBe("moved");
    if (happened.kind !== "moved") return;
    const next = await step(happened.rest);
    const after = await readView(next.view);
    expect(after.turn).toBe(1);
    expect(after.pos).toEqual({ x: -4, y: 1 });
    expect(after.world.get({ x: -4, y: 1 })?.object).toEqual({ type: "PreviouslyVisited", data: { turnNumber: 1 } });
    if (next.kind === "turn") next.turn.quit();
  });
});

describe("undo, saving and loading", () => {
  it("undoes a move, and a saved game loads where it was", async () => {
    const { setup } = await newGame(program, "undo");
    const [, b0] = await (await openPick(setup)).choose(at(-5, 0));
    const [, l] = await (await openPick(afterPick(b0))).choose(at(0, 5));
    const [, f] = await (await openPick(afterPick(l))).choose(at(4, 8));
    const [, game] = await (await openPick(afterPick(f))).choose(at(-8, 3));

    const move = async (g: Game, x: number, y: number): Promise<Game> => {
      const s = await step(g);
      await readView(s.view);
      if (s.kind !== "turn") throw new Error("expected a turn");
      const [, outcome] = await (await openPick(s.turn.act())).choose(
        (a) => a.kind === "move" && Position.equal(a.pos, { x, y })
      );
      const h = await outcome.next();
      if (h.kind !== "moved") throw new Error("expected a move");
      return h.rest;
    };
    const turnOf = async (g: Game) => {
      const s = await step(g);
      if (s.kind !== "turn") throw new Error("expected a turn");
      return { view: await readView(s.view), turn: s.turn };
    };

    const moved = await turnOf(await move(game, -4, 1));
    expect(moved.view.turn).toBe(1);
    const undone = await turnOf(moved.turn.undo());
    expect(undone.view.turn).toBe(0);
    expect(undone.view.pos).toEqual({ x: -5, y: 0 });
    expect(undone.view.world.get({ x: -4, y: 1 })?.object).toBeUndefined();

    // Save after a move; the save goes through JSON, as it does in localStorage.
    const again = await turnOf(await move((undone.turn.autoCollect(true)), -4, 1));
    const [saved, rest] = await again.turn.save();
    const loaded = await turnOf(load(program, JSON.parse(JSON.stringify(saved))));
    expect(loaded.view.turn).toBe(1);
    expect(loaded.view.pos).toEqual({ x: -4, y: 1 });
    expect(loaded.view.world.get({ x: -4, y: 1 })?.object).toEqual({ type: "PreviouslyVisited", data: { turnNumber: 1 } });
    loaded.turn.quit();
    (await turnOf(rest)).turn.quit();
  });
});

// ---- A random player, to exercise the whole protocol ----

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

class RandomPlayer {
  public readonly seen = new Map<string, number>();
  public constructor(private readonly rnd: () => number) {}

  private note(what: string) {
    if (process.env.TRACE) console.log("  ", what);
    this.seen.set(what, (this.seen.get(what) ?? 0) + 1);
  }

  private oneOf<T>(xs: T[]): T {
    return xs[Math.floor(this.rnd() * xs.length)]!;
  }

  private async pick<T, K>(pick: Pick<T, K>): Promise<K> {
    const open = await openPick(pick);
    return (await open.take(this.oneOf(open.options)))[1];
  }

  private async menu<T, C, K>(menu: Menu<T, C, K>, leaveChance: number): Promise<{ chosen: C } | { left: K }> {
    const open = await openMenu(menu);
    if (open.options.length === 0 || this.rnd() < leaveChance) return { left: open.leave() };
    return { chosen: (await open.take(this.oneOf(open.options)))[1] };
  }

  private async roll<T, K>(reveal: Reveal<T, K>): Promise<K> {
    const r = await reveal.next();
    if (r.kind === "shown") return r.rest;
    this.note("goldenDie");
    if (this.rnd() < 0.5) return r.rest.keep();
    return (await r.rest.reroll())[1];
  }

  private async market<K>(m: Market<K>): Promise<K> {
    for (let i = 0; ; i++) {
      const r = await this.menu(m, i >= 2 ? 1 : 0.3);
      if ("left" in r) return r.left;
      this.note("traded");
      m = r.chosen.receive()[1];
    }
  }

  private async merchant<K>(m: Merchant<K>): Promise<K> {
    for (let i = 0; ; i++) {
      const r = await this.menu(m, i >= 2 ? 1 : 0.3);
      if ("left" in r) return r.left;
      this.note("swapped");
      m = r.chosen.receive()[1];
    }
  }

  private async sage<K>(s: Sage<K>): Promise<K> {
    for (let i = 0; ; i++) {
      const r = await this.menu(s, i >= 2 ? 1 : 0.2);
      if ("left" in r) return r.left;
      this.note("translated");
      const teaching = await r.chosen.receive()[1].next();
      if (teaching.kind === "nothing") {
        s = teaching.rest;
        continue;
      }
      const learn = await this.menu(teaching.rest, 0.2);
      if ("chosen" in learn) this.note("learned");
      s = "chosen" in learn ? learn.chosen.receive()[1] : learn.left;
    }
  }

  private async give<K>(g: Give<K>): Promise<K> {
    for (;;) {
      const s = await g.next();
      if (s.kind === "done") {
        this.note(s.value.dialect !== null && "finished" in s.value ? "finishedRecipe" : "gave");
        return s.rest.receive()[1];
      }
      g = await this.pick(s.rest);
    }
  }

  private async marlon<K>(m: Marlon<K>): Promise<K> {
    for (let i = 0; i < 4; i++) {
      const service = this.oneOf(["revealDialect", "revealIngredients", "give"] as const);
      if (service === "revealDialect") {
        const r = await this.menu(m.revealDialect(), 0.1);
        if ("left" in r) m = r.left;
        else {
          this.note("dialect");
          m = (await this.roll(r.chosen)).receive()[1];
        }
      } else if (service === "revealIngredients") {
        const r = await this.menu(m.revealIngredients(), 0.1);
        if ("left" in r) m = r.left;
        else {
          this.note("ingredients");
          m = (await this.roll(await this.roll(await this.roll(r.chosen)))).receive()[1];
        }
      } else {
        const r = await this.menu(m.give(), 0.1);
        m = "left" in r ? r.left : await this.give(r.chosen);
      }
    }
    return m.leave();
  }

  private async outcome(outcome: Outcome<Game>): Promise<Game> {
    const h = await outcome.next();
    this.note(h.kind);
    switch (h.kind) {
      case "moved":
      case "collected":
      case "built":
        return h.rest;
      case "market":
        return this.market(h.rest);
      case "merchant":
        return this.merchant(h.rest);
      case "sage":
        return this.sage(h.rest);
      case "marlon":
        return this.marlon(h.rest);
      case "village": {
        const v = await h.rest.next();
        if (v.kind === "revealed") return (await this.roll(v.rest)).receive()[1];
        this.note("boughtPage");
        const after = await v.rest.receive()[1].next();
        return after.kind === "revealed" ? (await this.roll(after.rest)).receive()[1] : after.rest;
      }
      case "cave": {
        const path = (await this.roll(h.rest)).receive()[1];
        if (this.rnd() < 0.5) return this.pick((await this.roll(path.barrel())).receive()[1]);
        const chest = await path.treasure().next();
        if (chest.kind === "empty") {
          this.note("emptyChest");
          return this.pick(chest.rest.receive()[1]);
        }
        this.note("artifact");
        return this.pick((await this.roll(chest.rest)).receive()[1]);
      }
      case "portal":
        return this.pick(h.rest);
    }
  }

  // Plays up to `steps` actions; prefers interactions to moves, so that more of the protocol is used.
  public async play(seed: string, steps: number, fromSandbox: boolean): Promise<string> {
    let game: Game;
    if (fromSandbox) {
      game = sandbox(program, seed);
    } else {
      const { setup } = await newGame(program, seed);
      const beehive = await this.pick(setup);
      const lily = await this.pick(afterPick(beehive));
      const farm = await this.pick(afterPick(lily));
      game = await this.pick(afterPick(farm));
    }
    for (let i = 0; i < steps; i++) {
      const s = await step(game);
      const view = await readView(s.view);
      if (s.kind !== "turn") {
        // An ending can be undone; sometimes do, to play on.
        if (this.rnd() < 0.5) {
          s.ending.quit();
          return s.kind;
        }
        this.note("undoneEnding");
        game = s.ending.undo();
        continue;
      }
      const r = this.rnd();
      if (r < 0.05) {
        this.note("undo");
        game = s.turn.undo();
        continue;
      }
      if (r < 0.08) {
        this.note("save");
        const [saved, rest] = await s.turn.save();
        // Half the time, carry on from the saved game instead, loaded afresh.
        if (this.rnd() < 0.5) {
          game = rest;
        } else {
          const next = await step(rest);
          if (next.kind === "turn") next.turn.quit();
          else next.ending.quit();
          game = load(program, JSON.parse(JSON.stringify(saved)));
        }
        continue;
      }
      if (r < 0.1) {
        this.note("autoCollect");
        game = s.turn.autoCollect(this.rnd() < 0.5);
        continue;
      }
      const open = await openPick(s.turn.act());
      expect(open.options).toEqual(view.actions);
      const interactions = open.options.filter((a: Action) => a.kind !== "move");
      const pool = interactions.length > 0 && this.rnd() < 0.6 ? interactions : open.options;
      const wanted = this.oneOf(pool);
      if (process.env.TRACE) console.log(`step ${i}:`, JSON.stringify(wanted));
      const [, outcome] = await open.take(wanted);
      game = await this.outcome(outcome);
    }
    const last = await step(game);
    if (last.kind === "turn") last.turn.quit();
    else last.ending.quit();
    return "playing";
  }
}

describe("a random player", () => {
  it("plays several games through every part of the protocol without a mismatch", async () => {
    const seen = new Map<string, number>();
    const endings: string[] = [];
    for (let i = 0; i < Number(process.env.GAMES ?? 6); i++) {
      const player = new RandomPlayer(random(1000 + i));
      // Half the games start fresh; half in the sandbox, which has the skills and artifacts that
      // open up sages, the merchant, caves, portals and the Golden Die.
      endings.push(await player.play(`random-${i}`, 120, i % 2 === 1));
      for (const [k, n] of player.seen) seen.set(k, (seen.get(k) ?? 0) + n);
    }
    console.log("endings:", endings.join(", "));
    console.log("seen:", Object.fromEntries([...seen].sort()));
    for (const kind of [
      "moved", "collected", "built", "market", "traded", "merchant", "swapped", "sage", "translated",
      "marlon", "dialect", "village", "boughtPage", "cave", "emptyChest", "portal", "goldenDie",
      "undo", "save", "autoCollect",
    ]) {
      expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(0);
    }
    // (Finding an artifact in a chest is covered by the Par tests' cave session.)
  }, 300_000);
});
