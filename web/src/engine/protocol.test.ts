// Plays the compiled Par game through the TS mirror, in Node. Needs `npm run engine` first.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { Action } from "./data";
import { Position } from "./model";
import { loadProgramSync, type ParProgram } from "./par";
import {
  load,
  newGame,
  sandbox,
  type Game,
  type Happened,
  type Market,
  type Marlon,
  type Merchant,
  type OpenMenu,
  type OpenPick,
  type Reveal,
  type Sage,
  type Give,
} from "./protocol";

let program: ParProgram;

beforeAll(() => {
  program = loadProgramSync(
    readFileSync(new URL("./host/dragon_host_bg.wasm", import.meta.url)),
    readFileSync(new URL("../../public/dragon.pvm", import.meta.url))
  );
});

const at = (x: number, y: number) => (p: Position) => Position.equal(p, { x, y });

describe("a scripted session", () => {
  it("sets up and moves", async () => {
    const { world, setup } = await newGame(program, "dragon");
    expect(world.listHexes()).toHaveLength(217);

    const home = await setup.open();
    expect(home.options).toHaveLength(3);
    const [, beehiveSetup] = await home.choose(at(-5, 0));
    const beehive = await beehiveSetup.open();
    expect(beehive.options).toHaveLength(4);
    const [, lilySetup] = await beehive.choose(at(0, 5));
    const [, farmSetup] = await (await lilySetup.open()).choose(at(4, 8));
    const farm = await farmSetup.open();
    expect(farm.options).toHaveLength(12);
    const [, game] = await farm.choose(at(-8, 3));

    const step = await game.next();
    const view = await step.view.read();
    expect(view.turn).toBe(0);
    expect(view.pos).toEqual({ x: -5, y: 0 });
    expect(view.character.inventory.rubies).toBe(2);
    expect(view.character.capacity).toBe(2);
    expect(view.recipes.map((r) => r.dialect)).toEqual([null, null, null]);
    expect(view.world.get({ x: 0, y: 5 })?.object).toEqual({ type: "ProductionBuilding", data: { produces: "Honey" } });
    expect(view.world.get({ x: -5, y: 0 })?.isStartingPosition).toBe(true);
    expect(view.recipeGenerator.ingredientsRemainingCounts).toEqual([1, 2, 2, 3, 3, 4]);

    if (step.kind !== "turn") throw new Error("expected a turn");
    const actions = await step.turn.act().open();
    expect(actions.options).toHaveLength(10);
    expect(actions.options.every((a) => a.kind === "move")).toBe(true);
    // A UI bug can't pick a wrong action: asking for something not offered throws, taking nothing.
    await expect(actions.choose((a) => a.kind === "market")).rejects.toThrow("nothing offered");

    const [, outcome] = await actions.choose((a) => a.kind === "move" && Position.equal(a.pos, { x: -4, y: 1 }));
    const happened = await outcome.next();
    expect(happened.kind).toBe("moved");
    if (happened.kind !== "moved") return;
    const next = await happened.rest.next();
    const after = await next.view.read();
    expect(after.turn).toBe(1);
    expect(after.pos).toEqual({ x: -4, y: 1 });
    expect(after.world.get({ x: -4, y: 1 })?.object).toEqual({ type: "PreviouslyVisited", data: { turnNumber: 1 } });
    if (next.kind === "turn") next.turn.quit();
  });
});

describe("undo, saving and loading", () => {
  it("undoes a move, and a saved game loads where it was", async () => {
    const { setup } = await newGame(program, "undo");
    const [, b] = await (await setup.open()).choose(at(-5, 0));
    const [, l] = await (await b.open()).choose(at(0, 5));
    const [, f] = await (await l.open()).choose(at(4, 8));
    const [, game] = await (await f.open()).choose(at(-8, 3));

    const move = async (g: Game, x: number, y: number): Promise<Game> => {
      const step = await g.next();
      await step.view.read();
      if (step.kind !== "turn") throw new Error("expected a turn");
      const [, outcome] = await (await step.turn.act().open()).choose(
        (a) => a.kind === "move" && Position.equal(a.pos, { x, y })
      );
      const h = await outcome.next();
      if (h.kind !== "moved") throw new Error("expected a move");
      return h.rest;
    };
    const turnOf = async (g: Game) => {
      const step = await g.next();
      if (step.kind !== "turn") throw new Error("expected a turn");
      return { view: await step.view.read(), turn: step.turn };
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

  private async pick<T, K>(open: OpenPick<T, K>): Promise<K> {
    return (await open.take(this.oneOf(open.options)))[1];
  }

  private async menu<T, C, K>(open: OpenMenu<T, C, K>, leaveChance: number): Promise<{ chosen: C } | { left: K }> {
    if (open.options.length === 0 || this.rnd() < leaveChance) return { left: open.leave() };
    return { chosen: (await open.take(this.oneOf(open.options)))[1] };
  }

  private async roll<T, K>(reveal: Reveal<T, K>): Promise<K> {
    const r = await reveal.next();
    if (r.kind === "shown") return r.rest;
    this.note("goldenDie");
    if (this.rnd() < 0.5) return r.keep();
    return (await r.reroll())[1];
  }

  private async market<K>(m: Market<K>): Promise<K> {
    for (let i = 0; ; i++) {
      const r = await this.menu(await m.open(), i >= 2 ? 1 : 0.3);
      if ("left" in r) return r.left;
      this.note("traded");
      m = r.chosen;
    }
  }

  private async merchant<K>(m: Merchant<K>): Promise<K> {
    for (let i = 0; ; i++) {
      const r = await this.menu(await m.open(), i >= 2 ? 1 : 0.3);
      if ("left" in r) return r.left;
      this.note("swapped");
      m = r.chosen;
    }
  }

  private async sage<K>(s: Sage<K>): Promise<K> {
    for (let i = 0; ; i++) {
      const r = await this.menu(await s.open(), i >= 2 ? 1 : 0.2);
      if ("left" in r) return r.left;
      this.note("translated");
      const teaching = await r.chosen.next();
      if (teaching.kind === "nothing") {
        s = teaching.rest;
        continue;
      }
      const learn = await this.menu(await teaching.skills.open(), 0.2);
      if ("chosen" in learn) this.note("learned");
      s = "chosen" in learn ? learn.chosen : learn.left;
    }
  }

  private async give<K>(g: Give<K>): Promise<K> {
    for (;;) {
      const step = await g.next();
      if (step.kind === "done") {
        this.note(step.recipe.dialect !== null && "finished" in step.recipe ? "finishedRecipe" : "gave");
        return step.rest;
      }
      g = await this.pick(await step.amounts.open());
    }
  }

  private async marlon<K>(m: Marlon<K>): Promise<K> {
    for (let i = 0; i < 4; i++) {
      const service = this.oneOf(["revealDialect", "revealIngredients", "give"] as const);
      if (service === "revealDialect") {
        const r = await this.menu(await m.revealDialect().open(), 0.1);
        if ("left" in r) m = r.left;
        else {
          this.note("dialect");
          m = await this.roll(r.chosen);
        }
      } else if (service === "revealIngredients") {
        const r = await this.menu(await m.revealIngredients().open(), 0.1);
        if ("left" in r) m = r.left;
        else {
          this.note("ingredients");
          m = await this.roll(await this.roll(await this.roll(r.chosen)));
        }
      } else {
        const r = await this.menu(await m.give().open(), 0.1);
        m = "left" in r ? r.left : await this.give(r.chosen);
      }
    }
    return m.leave();
  }

  private async outcome(h: Happened<Game>): Promise<Game> {
    this.note(h.kind);
    switch (h.kind) {
      case "moved":
      case "collected":
      case "built":
        return h.rest;
      case "market":
        return this.market(h.market);
      case "merchant":
        return this.merchant(h.merchant);
      case "sage":
        return this.sage(h.sage);
      case "marlon":
        return this.marlon(h.marlon);
      case "village": {
        const v = await h.village.next();
        if (v.kind === "revealed") return this.roll(v.page);
        this.note("boughtPage");
        const after = await v.next.next();
        return after.kind === "revealed" ? this.roll(after.page) : after.rest;
      }
      case "cave": {
        const path = await this.roll(h.cave);
        if (this.rnd() < 0.5) return this.pick(await (await this.roll(path.barrel())).open());
        const chest = await path.treasure();
        if (chest.kind === "empty") {
          this.note("emptyChest");
          return this.pick(await chest.exit.open());
        }
        this.note("artifact");
        return this.pick(await (await this.roll(chest.artifact)).open());
      }
      case "portal":
        return this.pick(await h.exit.open());
    }
  }

  // Plays up to `steps` actions; prefers interactions to moves, so that more of the protocol is used.
  public async play(seed: string, steps: number, fromSandbox: boolean): Promise<string> {
    let game: Game;
    if (fromSandbox) {
      game = sandbox(program, seed);
    } else {
      const { setup } = await newGame(program, seed);
      const beehive = await this.pick(await setup.open());
      const lily = await this.pick(await beehive.open());
      const farm = await this.pick(await lily.open());
      game = await this.pick(await farm.open());
    }
    for (let i = 0; i < steps; i++) {
      const step = await game.next();
      await step.view.read();
      if (step.kind !== "turn") {
        // An ending can be undone; sometimes do, to play on.
        if (this.rnd() < 0.5) {
          step.ending.quit();
          return step.kind;
        }
        this.note("undoneEnding");
        game = step.ending.undo();
        continue;
      }
      const r = this.rnd();
      if (r < 0.05) {
        this.note("undo");
        game = step.turn.undo();
        continue;
      }
      if (r < 0.08) {
        this.note("save");
        const [saved, rest] = await step.turn.save();
        // Half the time, carry on from the saved game instead, loaded afresh.
        if (this.rnd() < 0.5) {
          game = rest;
        } else {
          const next = await rest.next();
          if (next.kind === "turn") next.turn.quit();
          else next.ending.quit();
          game = load(program, JSON.parse(JSON.stringify(saved)));
        }
        continue;
      }
      if (r < 0.1) {
        this.note("autoCollect");
        game = step.turn.autoCollect(this.rnd() < 0.5);
        continue;
      }
      const open = await step.turn.act().open();
      const interactions = open.options.filter((a: Action) => a.kind !== "move");
      const pool = interactions.length > 0 && this.rnd() < 0.6 ? interactions : open.options;
      const wanted = this.oneOf(pool);
      if (process.env.TRACE) console.log(`step ${i}:`, JSON.stringify(wanted));
      const [, outcome] = await open.take(wanted);
      game = await this.outcome(await outcome.next());
    }
    const step = await game.next();
    if (step.kind === "turn") step.turn.quit();
    else step.ending.quit();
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
