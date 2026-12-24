// Plays the game for the UI: walks the protocol (engine/protocol.ts, mirroring Game.par) step by
// step, asking the player through the bridge whenever the protocol needs an answer. Every branch here is
// a branch of the Par session type. (The log is not written here: it is the game's history in words.)
import type { ParProgram } from "../engine/par";
import type { Bot } from "../bot/bot";
import {
  load,
  loadEnded,
  newGame,
  openMenu,
  openPick,
  randomSetUp,
  readSetupView,
  readView,
  startReplay,
  step,
  type Cave,
  type Game,
  type Give,
  type Outcome,
  type Market,
  type Marlon,
  type Menu,
  type Merchant,
  type Pick,
  type SetupView,
  type View,
  type Reveal,
  type Sage,
  type Village,
  type SavedState,
} from "../engine/protocol";
import type { GameConfig, Position, Recipe } from "../engine/model";
import type { Bridge } from "./prompts";

// What the game offers after a pick in the setup: the setup so far, and the next pick.
type SetupRest = { receive(): [SetupView, Pick<Position, unknown>] };
import {
  alchemyStr,
  artifactStr,
  dialectStr,
  inventoryOptStr,
  lostPageStr,
  recipeStr,
  skillStr,
  swapStr,
  tradeStr,
} from "./text";

// With `random`, the setup is not asked of the player: it is the random one from the seed.
export async function play(program: ParProgram, bot: Bot, seed: string, random: boolean, config: GameConfig, ui: Bridge): Promise<void> {
  const { world, setup } = await newGame(program, seed, config);
  ui.board(world);
  // What the player (or the random setup) picks at each step.
  const chosen = random ? await randomSetUp(program, seed) : null;
  const steps = [
    "Choose your starting point (one of the banners).",
    "Place the beehive 🍯 (on a mountain).",
    "Place the lily pond 🌺 (on a lake).",
    "Place the mushroom farm 🍄 (in a forest).",
  ];
  const randomPick = chosen && [chosen.start, chosen.beehive, chosen.lilyPond, chosen.mushroomFarm];
  // Each pick is shown on the board and in the log (the game says how the setup stands after it).
  let pick: Pick<Position, unknown> = setup;
  const picked: Position[] = [];
  for (let i = 0; i < 4; i++) {
    const open = await openPick(pick);
    // (With what the bot would pick: the bot's action, and letting it play, takes that.)
    const p =
      randomPick?.[i] ??
      (await ui.ask({ kind: "positions", text: steps[i]!, positions: open.options, bot: bot.setUp(open.options, picked) }));
    picked.push(p);
    const [, rest] = await open.take(p);
    if (i === 3) return playOn(rest as Game, bot, ui);
    const [view, next] = (rest as SetupRest).receive();
    const shown = await readSetupView(view);
    ui.setup(shown.world, shown.history);
    pick = next;
  }
}

// Plays a recorded game again from event `from` on (from the last point at or before it where an action
// had just been completed), one action at a time, until the game is where it was saved. If it was saved
// when it had ended (`ended`), the action that ended it is played too. Then play goes on from there. If the history can't be replayed (the rules changed since it was recorded), the game carries
// on from where it was saved, and says so.
export async function replay(
  program: ParProgram,
  bot: Bot,
  seed: string,
  state: SavedState,
  ended: SavedState | undefined,
  from: number,
  snapshot: SavedState | undefined,
  ui: Bridge
): Promise<void> {
  // From a state the game went through before, if there is one (the replay is then short to get going);
  // if the history doesn't fit it, from the beginning.
  let started = await startReplay(program, seed, state, from, snapshot);
  if (started.kind === "diverged" && snapshot !== undefined) started = await startReplay(program, seed, state, from);
  if (started.kind === "diverged") {
    ui.endReplay(`⚠️ This game can't be replayed by this version of the game (it falls apart at event ${started.at}).`);
    return resume(program, bot, state, ended, ui, seed);
  }
  let running = started.running;
  for (;;) {
    const [view, withState] = running.receive();
    const shown = await readView(view);
    const [here, rest] = await withState.receive();
    ui.show(shown);
    // (Each step passed is a state a later replay can start from.)
    ui.snapshot(shown.history.length, here);
    const next = await rest.next();
    if (next.kind === "done") {
      // The game ended with one more action, which the game plays again when it comes back to the ending:
      // after the same pause as the others.
      if (ended !== undefined && !(await ui.replayPause())) return;
      ui.endReplay(null);
      return resume(program, bot, next.value, ended, ui, seed);
    }
    if (next.kind === "diverged") {
      ui.endReplay(`⚠️ The replay stopped: the game can't be replayed by this version of the game (event ${next.value}).`);
      return resume(program, bot, state, ended, ui, seed);
    }
    if (!(await ui.replayPause())) {
      next.rest.quit();
      return;
    }
    running = next.rest.next();
  }
}

// Continues a saved game; one that had ended (`ended`), at its ending.
// With the game's seed, its past can be undone too (it is replayed in the background to know it).
export async function resume(program: ParProgram, bot: Bot, state: SavedState, ended: SavedState | undefined, ui: Bridge, seed?: string): Promise<void> {
  await playOn(ended === undefined ? load(program, state, seed) : loadEnded(program, ended, seed), bot, ui);
}

async function playOn(game: Game, bot: Bot, ui: Bridge): Promise<void> {
  let recipes: Recipe[] = [];
  let autoCollect = true; // Main.Load starts with automatic collecting on
  let saved = false; // whether this position is saved already
  for (;;) {
    const s = await step(game);
    const view = await readView(s.view);
    recipes = view.recipes;
    ui.show(view);
    if (s.kind !== "turn") {
      ui.over(s.kind);
      // Saved as it ended, so that a reload or a replay comes back to the ending.
      const [ended, ending] = await s.ending.save();
      ui.savedEnded(ended);
      await ui.ask({ kind: "ending", text: "The game is over. You can still undo the last move." });
      ui.over(null);
      ui.rewind();
      game = ending.undo();
      saved = false;
      continue;
    }
    if (ui.autoCollect() !== autoCollect) {
      autoCollect = ui.autoCollect();
      game = s.turn.autoCollect(autoCollect);
      continue;
    }
    if (!saved) {
      const [state, rest] = await s.turn.save();
      ui.saved(state);
      saved = true;
      game = rest;
      continue;
    }
    const ask = () =>
      ui.ask({
        kind: "action",
        text: `Turn ${view.turn}: click a hex to move there, or long-press a hex next to you to interact with it.`,
        actions: view.actions,
      });
    let answer = await ask();
    // (A hint is nothing to the game.)
    while (answer.kind === "hint") {
      ui.hint(bot.advise(view));
      answer = await ask();
    }
    ui.hint(null);
    if (answer.kind !== "bot") bot.forget();
    saved = false;
    if (answer.kind === "undo") {
      ui.rewind();
      game = s.turn.undo();
      continue;
    }
    if (answer.kind === "autoCollect") {
      autoCollect = answer.on;
      game = s.turn.autoCollect(answer.on);
      continue;
    }
    if (answer.kind === "bot") {
      ui.checkpoint();
      ui.botActs();
      game = await bot.act(view, s.turn);
      continue;
    }
    ui.checkpoint();
    const [, outcome] = await (await openPick(s.turn.act())).take(answer.action);
    game = await outcomeOf(ui, outcome, recipes);
  }
}

async function pickPosition<K>(ui: Bridge, pick: Pick<Position, K>, text: string): Promise<K> {
  const open = await openPick(pick);
  const p = await ui.ask({ kind: "positions", text, positions: open.options });
  return (await open.take(p))[1];
}

async function buttons(ui: Bridge, text: string, options: string[]): Promise<number> {
  const i = await ui.ask({ kind: "buttons", text, options });
  return i;
}

// A die roll: shown, or (with the Golden Die) kept or rerolled. Gives what it came to, and what follows.
async function rolled<T, K>(ui: Bridge, reveal: Reveal<T, K>, what: string, show: (t: T) => string): Promise<[T, K]> {
  const r = await reveal.next();
  // What was drawn is in the game's history (so in the log); only the Golden Die's choice is here.
  if (r.kind === "shown") return [r.value, r.rest];
  const choice = await buttons(ui, `🎲 ${what}: ${show(r.value)}`, ["Keep it", "Roll again (Golden Die)"]);
  if (choice === 0) return [r.value, r.rest.keep()];
  return r.rest.reroll();
}

// A die roll whose result the view shows right after it, so only what follows is needed.
async function roll<T, K>(ui: Bridge, reveal: Reveal<T, K>, what: string, show: (t: T) => string): Promise<K> {
  return (await rolled(ui, reveal, what, show))[1];
}

// The view the game shows in the middle of an interaction: put on the screen (the log and the inventory
// are not left to the end of the visit); gives what follows.
async function shown<K>(ui: Bridge, step: { receive(): [View, K] }): Promise<K> {
  const [view, rest] = step.receive();
  ui.show(await readView(view));
  return rest;
}

// A menu: one of the options, or leave. `chosen` continues after an option is taken.
async function menu<T, C, K>(
  ui: Bridge,
  m: Menu<T, C, K>,
  text: string,
  label: (t: T) => string,
  leave: string
): Promise<{ chosen: T; rest: C } | { left: K }> {
  const open = await openMenu(m);
  const i = await buttons(ui, text, [...open.options.map(label), leave]);
  const option = open.options[i];
  if (option === undefined) return { left: open.leave() };
  const [chosen, rest] = await open.take(option);
  return { chosen, rest };
}

async function outcomeOf(ui: Bridge, outcome: Outcome<Game>, recipes: Recipe[]): Promise<Game> {
  const h = await outcome.next();
  switch (h.kind) {
    case "moved":
      return h.rest;
    case "collected":
    case "built":
      return h.rest;
    case "market":
      return market(ui, h.rest);
    case "merchant":
      return merchant(ui, h.rest);
    case "sage":
      return sage(ui, h.rest);
    case "marlon":
      return marlon(ui, h.rest, recipes);
    case "village":
      return village(ui, h.rest);
    case "cave":
      return cave(ui, h.rest);
    case "portal":
      return pickPosition(ui, h.rest, "Where do you come out? (next to another portal)");
  }
}

async function market<K>(ui: Bridge, m: Market<K>): Promise<K> {
  for (;;) {
    const r = await menu(ui, m, "The market: what do you trade?", tradeStr, "Leave the market");
    if ("left" in r) return r.left;
    // Each trade shows at once: the inventory and the log are not left to the end of the visit.
    const [view, again] = r.rest.receive();
    ui.show(await readView(view));
    m = again;
  }
}

async function merchant<K>(ui: Bridge, m: Merchant<K>): Promise<K> {
  for (;;) {
    const r = await menu(ui, m, "The merchant: which pages do you swap?", swapStr, "Leave the merchant");
    if ("left" in r) return r.left;
    // Each trade shows at once: the inventory and the log are not left to the end of the visit.
    const [view, again] = r.rest.receive();
    ui.show(await readView(view));
    m = again;
  }
}

async function sage<K>(ui: Bridge, s: Sage<K>): Promise<K> {
  for (;;) {
    const r = await menu(ui, s, "The sage: which page do you have translated (1💎)?", (d) => `a ${dialectStr(d)} page`, "Leave the sage");
    if ("left" in r) return r.left;
    // The translation shows at once, before the sage offers a skill.
    const [translated, learnt] = r.rest.receive();
    ui.show(await readView(translated));
    const teaching = await learnt.next();
    if (teaching.kind === "nothing") {
      s = teaching.rest;
      continue;
    }
    const learn = await menu(ui, teaching.rest, "Learn a skill (1💎)?", skillStr, "No, thanks");
    if ("left" in learn) {
      s = learn.left;
    } else {
      const [view, again] = learn.rest.receive();
      ui.show(await readView(view));
      s = again;
    }
  }
}

async function marlon<K>(ui: Bridge, m: Marlon<K>, recipes: Recipe[]): Promise<K> {
  const label = (i: number) => (recipes[i] ? recipeStr(i, recipes[i]) : `recipe ${i}`);
  for (;;) {
    const service = await buttons(ui, "Marlon: what have you come for?", [
      "Reveal a recipe's dialect (rubies)",
      "Reveal a recipe's ingredients (translated pages)",
      "Bring ingredients",
      "Leave",
    ]);
    if (service === 0) {
      const r = await menu(ui, m.revealDialect(), "Whose dialect?", label, "Back");
      if ("left" in r) m = r.left;
      else m = await shown(ui, await roll(ui, r.rest, `${label(r.chosen)} is written in`, dialectStr));
    } else if (service === 1) {
      const r = await menu(ui, m.revealIngredients(), "Whose ingredients?", label, "Back");
      if ("left" in r) {
        m = r.left;
        continue;
      }
      // The view shows the three rolls only after the last one, so each question says what the rolls
      // before it came to (a rerolled result would otherwise not be seen until the end).
      const needs = `${label(r.chosen)} needs`;
      const [[a, b], amounts] = await rolled(ui, r.rest, needs, (pair) => pair.map(alchemyStr).join(" and "));
      const [n, second] = await rolled(ui, amounts, `${needs} ${alchemyStr(a)} and ${alchemyStr(b)}. How many ${alchemyStr(a)}`, String);
      m = await shown(ui, await roll(ui, second, `${needs} ${n} ${alchemyStr(a)} and some ${alchemyStr(b)}. How many ${alchemyStr(b)}`, String));
    } else if (service === 2) {
      const r = await menu(ui, m.give(), "Ingredients for which recipe?", label, "Back");
      m = "left" in r ? r.left : await give(ui, r.rest);
    } else {
      return m.leave();
    }
  }
}

async function give<K>(ui: Bridge, g: Give<K>): Promise<K> {
  for (;;) {
    const s = await g.next();
    if (s.kind === "done") {
      return shown(ui, s.rest);
    }
    const open = await openPick(s.rest);
    const i = await buttons(ui, `How many ${alchemyStr(s.value)} do you give?`, open.options.map(String));
    g = (await open.take(open.options[i]!))[1];
  }
}

async function village<K>(ui: Bridge, v: Village<K>): Promise<K> {
  const at = await v.next();
  if (at.kind === "revealed") return shown(ui, await roll(ui, at.rest, "The village has a page for sale", lostPageStr));
  // The purchase shows at once, before the second page is revealed.
  const after = await (await shown(ui, at.rest)).next();
  if (after.kind === "soldOut") return after.rest;
  return shown(ui, await roll(ui, after.rest, "The village's second page", lostPageStr));
}

async function cave<K>(ui: Bridge, c: Cave<K>): Promise<K> {
  // The first barrel shows at once (in the log and the inventory): it may decide which way to go.
  const path = await shown(ui, await roll(ui, c, "The first barrel holds", inventoryOptStr));
  const way = await buttons(ui, "Which way in the cave?", ["Left, to the treasure chest", "Right, to the second barrel"]);
  let exit: Pick<Position, K>;
  if (way === 1) {
    exit = await shown(ui, await roll(ui, path.barrel(), "The second barrel holds", inventoryOptStr));
  } else {
    const chest = await path.treasure().next();
    if (chest.kind === "empty") {
      exit = await shown(ui, chest.rest);
    } else {
      exit = await shown(ui, await roll(ui, chest.rest, "The chest holds", artifactStr));
    }
  }
  return pickPosition(ui, exit, "Leave the cave: where do you come out?");
}

