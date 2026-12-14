// The log panel's text, written from the game's history (Par's `History`): everything it says is what
// the game recorded, so the log is not kept anywhere. The one thing the history can't know is who played:
// the actions the bot took are marked with a 🤖, from `BotRanges`.
import type { Drawn, HistoryEntry, HistoryEvent } from "../engine/data";
import { AlchemicalResource } from "../engine/model";
import { alchemyStr, artifactStr, dialectStr, inventoryOptStr, lostPageStr, posStr, skillStr, swapStr, tradeStr, unaryStr } from "./text";

// A row of the log as shown: its text, and the position in the game's history of the event it is about.
// Replaying the game from a row starts there.
export type LogRow = { text: string; at: number };

// Which events of the history the bot's actions wrote: ranges of indices `[from, to)`.
export type BotRanges = Array<[number, number]>;

// A result of the dice in words.
function drawnStr(d: Drawn): string {
  switch (d.kind) {
    case "dialect":
      return dialectStr(d.dialect);
    case "pair":
      return d.pair.map(alchemyStr).join(" and ");
    case "amount":
      return String(d.amount);
    case "page":
      return lostPageStr(d.page);
    case "barrel":
      return inventoryOptStr(d.found);
    case "artifact":
      return artifactStr(d.artifact);
  }
}

// A question the game asked, with the answer the history has for it. The questions are the game's fixed
// wording, so they are not stored anywhere: they are written here from the answers.
const ask = (question: string, answer: string) => `❓ ${question} ➜ ${answer}`;

const marlonAsks = (service: string, which: string, recipe: number) => [
  ask("Marlon: what have you come for?", service),
  ask(which, `recipe ${recipe}`),
];

// What an event says in the log: the question it answers (if it answers one), with the answer; and what
// came of it, when that says more than the answer does.
function eventLines(e: HistoryEvent): string[] {
  switch (e.kind) {
    case "start":
      return [ask("Choose your starting point (one of the banners).", posStr(e.pos))];
    case "placed": {
      const question = {
        [AlchemicalResource.Honey]: "Place the beehive 🍯 (on a mountain).",
        [AlchemicalResource.Waterlily]: "Place the lily pond 🌺 (on a lake).",
        [AlchemicalResource.Mushroom]: "Place the mushroom farm 🍄 (in a forest).",
      }[e.resource];
      return [ask(question, posStr(e.pos))];
    }
    case "moved":
      return [`Moved to ${posStr(e.pos)}.`];
    case "won":
      return ["🐉 Kaspen is cured! You won."];
    case "deadEnd":
      return ["☠️ A dead end: there is nowhere left to go."];
    case "collected":
      return [`Collected ${alchemyStr(e.resource)} (as much as fits).`];
    case "built":
      return [`Built a ${alchemyStr(e.resource)} building at ${posStr(e.pos)}.`];
    case "traded": {
      const trade = tradeStr({ cost: e.paid, gain: e.got });
      return [ask("The market: what do you trade?", trade)];
    }
    case "swapped": {
      const swap = swapStr([e.give, e.get]);
      return [ask("The merchant: which pages do you swap?", swap)];
    }
    case "translated":
      return [ask("The sage: which page do you have translated (1💎)?", `a ${dialectStr(e.dialect)} page`)];
    case "learned":
      return [ask("Learn a skill (1💎)?", skillStr(e.skill))];
    case "dialect":
      return [...marlonAsks("Reveal a recipe's dialect (rubies)", "Whose dialect?", e.recipe), `🎲 Recipe ${e.recipe} is written in ${dialectStr(e.dialect)}.`];
    case "ingredients":
      return [
        ...marlonAsks("Reveal a recipe's ingredients (translated pages)", "Whose ingredients?", e.recipe),
        `🎲 Recipe ${e.recipe} needs ${unaryStr(e.amounts[0], alchemyStr(e.pair[0]))} and ${unaryStr(e.amounts[1], alchemyStr(e.pair[1]))}.`,
      ];
    case "gave": {
      const goods = Object.values(AlchemicalResource).map((r) => unaryStr(e.goods[r], alchemyStr(r))).join("");
      return [...marlonAsks("Bring ingredients", "Ingredients for which recipe?", e.recipe), `Gave Marlon ${goods || "nothing"} for recipe ${e.recipe}.`];
    }
    case "potion":
      return [`Marlon made the potion for recipe ${e.recipe}!`];
    case "goldenDie":
      return [`🎲 Golden Die: the first roll was ${drawnStr(e.first)}; ${e.rerolled ? "rolled again" : "kept it"}.`];
    case "page":
      return [`🎲 The village at ${posStr(e.pos)} has the page ${lostPageStr(e.page)} for sale.`];
    case "bought":
      return [`Bought the page ${lostPageStr(e.page)}.`];
    case "barrel":
      return [`🎲 A barrel held ${inventoryOptStr(e.found)}.`];
    case "artifact":
      return [`🎲 The chest held the ${artifactStr(e.artifact)}.`];
    case "emptyChest":
      return ["The chest is empty: you have every artifact already."];
    case "nothingToDo":
      return [
        e.why === "market"
          ? "The market has nothing to offer: no trade would gain anything, there is no room for what you would get."
          : e.why === "marlon"
            ? "Marlon has nothing to do for you: no recipe you can pay to reveal, and none you hold ingredients for."
            : "You have nothing to give Marlon: none of the ingredients that recipe still needs.",
      ];
    case "leftCave":
      return [ask("Leave the cave: where do you come out?", posStr(e.to))];
    case "portal":
      return [ask("Where do you come out? (next to another portal)", posStr(e.to))];
  }
}

// What an entry adds to the log: the turn's marker where a turn begins (the setup ends with turn 0;
// a move, leaving a cave or using a portal begins the entry's turn), and the event's own lines.
function entryLines(entry: HistoryEntry): string[] {
  const { event } = entry;
  const marker = `— Turn ${entry.turn} —`;
  switch (event.kind) {
    case "placed":
      // The mushroom farm is the last of the setup, which ends with turn 0.
      return event.resource === AlchemicalResource.Mushroom ? [...eventLines(event), marker] : eventLines(event);
    case "moved":
    case "leftCave":
    case "portal":
      return [...eventLines(event), marker];
    default:
      return eventLines(event);
  }
}

// In a cave, after the first barrel, the player chose the way: to the second barrel or to the treasure chest.
// That choice is not an event of its own; it is what came next. For each entry that shows it: where the
// question goes (before the rolls of what is found), and its text.
function caveWays(history: HistoryEntry[]): Map<number, string> {
  const ways = new Map<number, string>();
  history.forEach((entry, j) => {
    const kind = entry.event.kind;
    let before = j - 1;
    while (before >= 0 && history[before]!.event.kind === "goldenDie") before--;
    const second = kind === "barrel" && before >= 0 && history[before]!.event.kind === "barrel";
    if (!second && kind !== "artifact" && kind !== "emptyChest") return;
    ways.set(before + 1, ask("Which way in the cave?", second ? "Right, to the second barrel" : "Left, to the treasure chest"));
  });
  return ways;
}

// The log: the history in words, the bot's actions marked.
export function buildLog(bot: BotRanges, history: HistoryEntry[]): LogRow[] {
  const out: LogRow[] = [];
  const ways = caveWays(history);
  history.forEach((entry, at) => {
    const byBot = bot.some(([from, to]) => at >= from && at < to);
    const way = ways.get(at);
    for (const text of way === undefined ? entryLines(entry) : [way, ...entryLines(entry)]) {
      // (The turn's marker is not the bot's.)
      out.push({ text: byBot && !text.startsWith("—") ? `🤖 ${text}` : text, at });
    }
  });
  return out;
}
