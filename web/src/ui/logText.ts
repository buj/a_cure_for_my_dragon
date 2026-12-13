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

// What an event says in the log.
function eventLines(e: HistoryEvent): string[] {
  switch (e.kind) {
    case "start":
      return [`Set out from ${posStr(e.pos)}.`];
    case "placed":
      return [`Built a ${alchemyStr(e.resource)} building at ${posStr(e.pos)}.`];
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
    case "traded":
      return [`Traded ${tradeStr({ cost: e.paid, gain: e.got })}.`];
    case "swapped":
      return [`Swapped: ${swapStr([e.give, e.get])}.`];
    case "translated":
      return [`Translated a ${dialectStr(e.dialect)} page.`];
    case "learned":
      return [`Learned ${skillStr(e.skill)}.`];
    case "dialect":
      return [`🎲 Recipe ${e.recipe} is written in ${dialectStr(e.dialect)}.`];
    case "ingredients":
      return [`🎲 Recipe ${e.recipe} needs ${unaryStr(e.amounts[0], alchemyStr(e.pair[0]))} and ${unaryStr(e.amounts[1], alchemyStr(e.pair[1]))}.`];
    case "gave": {
      const goods = Object.values(AlchemicalResource).map((r) => unaryStr(e.goods[r], alchemyStr(r))).join("");
      return [`Gave Marlon ${goods || "nothing"} for recipe ${e.recipe}.`];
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
    case "leftCave":
      return [`You come out of the cave at ${posStr(e.to)}.`];
    case "portal":
      return [`You step through the portal and come out at ${posStr(e.to)}.`];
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

// The log: the history in words, the bot's actions marked.
export function buildLog(bot: BotRanges, history: HistoryEntry[]): LogRow[] {
  const out: LogRow[] = [];
  history.forEach((entry, at) => {
    const byBot = bot.some(([from, to]) => at >= from && at < to);
    for (const text of entryLines(entry)) {
      // (The turn's marker is not the bot's.)
      out.push({ text: byBot && !text.startsWith("—") ? `🤖 ${text}` : text, at });
    }
  });
  return out;
}
