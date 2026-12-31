// Short text and emoji for game values, as in the old UI.
import type { Action, Advice, Trade } from "../engine/data";
import {
  AlchemicalResource,
  Artifact,
  Dialect,
  type InventoryOpt,
  type LostPage,
  type Position,
  type Recipe,
  SageId,
  Skill,
} from "../engine/model";

export function dialectStr(d: Dialect): string {
  return { Bird: "🐤", Dragonfly: "🦋", Fish: "🐟", Mouse: "🐭" }[d];
}

export function alchemyStr(a: AlchemicalResource): string {
  return { Honey: "🍯", Mushroom: "🍄", Waterlily: "🌺" }[a];
}

export function lostPageStr(page: LostPage): string {
  return `[${alchemyStr(page.cost)}→${dialectStr(page.dialect)}]`;
}

export function unaryStr(n: number, unit: string = "☐"): string {
  return unit.repeat(n);
}

export function progressBarStr(done: number, total: number): string {
  return unaryStr(done, "☑") + unaryStr(Math.max(0, total - done));
}

export function inventoryOptStr(x: InventoryOpt): string {
  const parts: string[] = [];
  if (x.rubies) parts.push(unaryStr(x.rubies, "💎"));
  for (const [r, n] of Object.entries(x.alchemy ?? {})) parts.push(unaryStr(n ?? 0, alchemyStr(r as AlchemicalResource)));
  for (const [d, n] of Object.entries(x.rawPages ?? {})) parts.push(unaryStr(n ?? 0, `[${dialectStr(d as Dialect)}]`));
  for (const [d, n] of Object.entries(x.translatedPages ?? {})) parts.push(unaryStr(n ?? 0, `[${dialectStr(d as Dialect)}✓]`));
  return parts.join(" ") || "nothing";
}

export function tradeStr(t: Trade): string {
  return `${inventoryOptStr(t.cost)} → ${inventoryOptStr(t.gain)}`;
}

export function swapStr([give, get]: [Dialect, Dialect]): string {
  return `give a ${dialectStr(give)} page, get a ${dialectStr(get)} page`;
}

export function skillStr(s: Skill): string {
  return {
    HeftyPockets: "Hefty Pockets",
    Negotiation: "Negotiation",
    WoodlandExplorer: "Woodland Explorer",
    SwiftBoots: "Swift Boots",
    Spelunking: "Spelunking",
    Mountaineering: "Mountaineering",
  }[s];
}

// The sage's picture.
export function sageImage(id: SageId): string {
  return { WithChimney: "sageWithChimney.svg", SharpRoof: "sageSharp.svg", SmoothRoof: "sageSmooth.svg" }[id];
}

// The skill's symbol from the game sheet.
export function skillIcon(s: Skill): string {
  return `icons/skill-${{
    HeftyPockets: "hefty",
    Negotiation: "negotiation",
    WoodlandExplorer: "woodland",
    SwiftBoots: "swift",
    Spelunking: "spelunking",
    Mountaineering: "mountaineering",
  }[s]}.png`;
}

export function artifactStr(a: Artifact): string {
  return { LeatherBackpack: "Leather Backpack", PortalStone: "Portal Stone", GoldenDie: "Golden Die" }[a];
}

export function posStr(p: Position): string {
  return `(${p.x}, ${p.y})`;
}

export function recipeStr(index: number, r: Recipe): string {
  const pages = r.dialect === null ? `${r.numPages} pages` : `${r.numPages} ${dialectStr(r.dialect)} pages`;
  return `recipe ${index} (${pages})`;
}

export function actionStr(a: Action): string {
  switch (a.kind) {
    case "move":
      return `move to ${posStr(a.pos)}`;
    case "collect":
      return `collect ${alchemyStr(a.resource)} at ${posStr(a.pos)}`;
    case "build":
      return `build a ${alchemyStr(a.resource)} building at ${posStr(a.pos)} (1💎)`;
    case "sage":
      return `visit the sage at ${posStr(a.pos)}`;
    case "marlon":
      return `visit Marlon at ${posStr(a.pos)}`;
    default:
      return `visit the ${a.kind} at ${posStr(a.pos)}`;
  }
}

function reasonStr(a: Advice): string {
  const at = posStr(a.target);
  switch (a.reason.kind) {
    case "collect":
      return `to collect ${alchemyStr(a.reason.resource)} at ${at}`;
    case "build":
      return `to have ${alchemyStr(a.reason.resource)} at hand`;
    case "home":
      return "home: all the potions are made";
    case "wander":
      return "nowhere in particular: there's nothing worth a trip right now";
    case "marlon":
      return `to Marlon at ${at}`;
    case "sage":
      return `to the sage at ${at}`;
    default:
      return `to the ${a.reason.kind} at ${at}`;
  }
}

// The bot's advice, as a sentence.
export function adviceStr(a: Advice): string {
  return a.action.kind === "move" ? `${actionStr(a.action)}, heading ${reasonStr(a)}` : `${actionStr(a.action)} (heading ${reasonStr(a)})`;
}
