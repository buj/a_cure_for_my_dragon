// The log panel's text. The game keeps its own history (Par's `History`), and what happened in the
// game is written from it here; the log's own lines (the questions asked and the answers, hints, undo,
// how the game ended) are kept by the UI, each with how much of the history there was when it was said.
// `buildLog` puts the two together, in order.
import type { Drawn, HistoryEntry, HistoryEvent } from "../engine/data";
import { AlchemicalResource } from "../engine/model";
import { alchemyStr, artifactStr, dialectStr, inventoryOptStr, lostPageStr, posStr, skillStr, swapStr, tradeStr, unaryStr } from "./text";

// A row of the log as shown: its text, and the length of the game's history at the point it tells of (the
// event it is about, or for the log's own lines how much had happened when it was said). Replaying the
// game from a row starts there.
export type LogRow = { text: string; at: number };

// A line of the log that isn't about what happened in the game. `at`: the length of the history when
// it was said, so that it comes before what its answer led to.
//
// `bot`: the bot's action begins here (it has no text of its own): what the game wrote for it, up to the
// next line, is marked with a 🤖.
export type UiLine = { at: number; text: string; bot?: true };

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

// What an event says in the log (nothing for the setup, whose questions and answers are in the log
// already).
function eventLines(e: HistoryEvent): string[] {
  switch (e.kind) {
    case "start":
    case "placed":
      return [];
    case "moved":
      return [`Moved to ${posStr(e.pos)}.`];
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
      // The mushroom farm is the last of the setup.
      return event.resource === AlchemicalResource.Mushroom ? [marker] : [];
    case "moved":
    case "leftCave":
    case "portal":
      return [...eventLines(event), marker];
    default:
      return eventLines(event);
  }
}

// The log: the UI's lines, each followed by what happened in the game up to the next of them. (After an
// undo the history is shorter than the lines say; then it is all there already.)
export function buildLog(lines: UiLine[], history: HistoryEntry[]): LogRow[] {
  const out: LogRow[] = [];
  let done = 0;
  // What the next entries are marked with: a 🤖 after the line that says the bot acts (not a turn's marker).
  let mark = "";
  const upTo = (n: number) => {
    for (; done < Math.min(n, history.length); done++) {
      for (const text of entryLines(history[done]!)) out.push({ text: text.startsWith("—") ? text : mark + text, at: done });
    }
  };
  for (const line of lines) {
    // The history up to where the line was said comes before it.
    upTo(line.at);
    mark = line.bot ? "🤖 " : "";
    if (!line.bot) out.push({ text: line.text, at: line.at });
  }
  upTo(history.length);
  return out;
}
