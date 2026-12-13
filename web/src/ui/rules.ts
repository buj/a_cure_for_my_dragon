// The rules, as shown in tooltips. Wording follows the game's rule book; edit the texts here.
import { AlchemicalResource, Artifact, Dialect, Skill } from "../engine/model";

export const skillRule: Record<Skill, string> = {
  [Skill.HeftyPockets]: "Storage capacity +1: you can carry one more of each resource.",
  [Skill.Negotiation]:
    "Lets you trade with the merchants: give up any page (translated or not) for a page of another dialect. The page you get is never translated.",
  [Skill.WoodlandExplorer]: "You may travel through and stop on forest hexes.",
  [Skill.SwiftBoots]: "You may move up to three hexes per turn instead of two.",
  [Skill.Spelunking]: "Lets you interact with the two cave entrances, and so enter the caves.",
  [Skill.Mountaineering]: "You may travel through and stop on mountain hexes (but never on cave entrances).",
};

export const artifactRule: Record<Artifact, string> = {
  [Artifact.LeatherBackpack]: "Storage capacity +1.",
  [Artifact.PortalStone]: "Lets you travel from one portal to another. Using a portal costs one turn.",
  [Artifact.GoldenDie]:
    "Every time you roll for a random result, you may roll again once, but then you must use the second result. Rerolls caused by invalid results don't count.",
};

export const goodRule: Record<AlchemicalResource, string> = {
  [AlchemicalResource.Honey]:
    "Honey: produced by beehives (built on mountain hexes, not cave entrances). Used to buy pages, trade at markets and brew potions.",
  [AlchemicalResource.Waterlily]:
    "Waterlilies: produced by lily ponds (built on lakes). Used to buy pages, trade at markets and brew potions.",
  [AlchemicalResource.Mushroom]:
    "Mushrooms: produced by mushroom farms (built on forest hexes with no village). Used to buy pages, trade at markets and brew potions.",
};

export const dialectRule: Record<Dialect, string> = {
  [Dialect.Dragonfly]: "Dragonfly dialect. Pages in the same dialect are needed together to decipher a recipe.",
  [Dialect.Mouse]: "Mouse dialect. Pages in the same dialect are needed together to decipher a recipe.",
  [Dialect.Fish]: "Sunfish dialect. Pages in the same dialect are needed together to decipher a recipe.",
  [Dialect.Bird]: "Robin dialect. Pages in the same dialect are needed together to decipher a recipe.",
};

export const rules = {
  recipes:
    "Three potions to brew. Pay Marlon rubies (1 / 2 / 3) to reveal the dialect of a recipe, which also tells how many translated pages in that dialect he needs. Once you bring them, he reveals the two ingredients and their amounts; bring those too to get the potion. Each recipe has its own dialect.",
  recipeUnknown:
    "Dialect not revealed yet. Pay Marlon the shown rubies to reveal it; the number is how many translated pages in that dialect he then needs to decipher the recipe.",
  recipeDialect: "Bring Marlon this many translated pages in this dialect and he will decipher the recipe.",
  recipeIngredients: "Ingredients still to bring to Marlon. A ☑ is brought, a ☐ is still missing. Bring them all to get the potion.",
  recipeGenerator: "What can still be drawn when a recipe's dialect, ingredient pair or amount is rolled. Each is used once, so repeated rolls are rerolled.",
  lostPages:
    "The 16 lost pages that villages sell. Rolling the die counts forward from the last revealed page (skipping those already revealed); the highlighted pages are the ones the next roll can give, with the die face to roll.",
  inventory:
    "Goods, rubies and pages you carry. Capacity limits how many of each resource you can hold. Rubies: from markets, needed by Marlon, sages and to build.",
  capacity: "At most this many of each resource (goods and rubies). Starts at 2; +1 from Hefty Pockets, +1 from the Leather Backpack.",
  rubies: "Rubies come from the markets (2 goods for 1 ruby). They pay Marlon, the sages (1 ruby to translate, 1 to learn a skill) and constructing buildings (1 ruby).",
  pages: "Pages you own, per dialect. A page must be translated by a sage (1 ruby) before Marlon can use it. ☑ = translated, ☐ = not yet.",
  skills: "Learned from the three sages: each knows two skills. Translating a page costs 1 ruby, and learning a skill costs 1 more, only while you bring a page. One skill per page.",
  wizard: "You are here. You may interact with any hex next to you, as many times and in any order as you like.",
  home: "Your starting point, and your dragon. Come back here with all three potions, within 80 turns, to win.",
  visited: "A hex you stopped on at this turn number. You may not stop (or build) on visited hexes, but you may pass over them.",
  production: "A production building: interact with it to get its goods for free, up to your storage capacity.",
  villagePage:
    "A page for sale: its price in goods on top, its dialect below. The first page costs 1 good, the second 2. The second is only revealed once the first is bought.",
};
