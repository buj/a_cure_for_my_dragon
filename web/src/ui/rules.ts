// The rules, as shown in tooltips. The wording is the rule book's and the game sheet's own, with
// "\n\n" between paragraphs. Edit the texts here.
//
// Icons: {sage:chimney} {sage:smooth} {sage:sharp}, {ruby}, {honey} {waterlily} {mushroom},
// {dragonfly} {mouse} {fish} {bird}, and {icon:name} for any picture in public/icons/ (see Tooltips.tsx).
import { AlchemicalResource, Artifact, Dialect, SageId, Skill, teachers, type GameConfig } from "../engine/model";
import { skillStr } from "./text";

const sageIcon: Record<SageId, string> = {
  [SageId.WithChimney]: "chimney",
  [SageId.SharpRoof]: "sharp",
  [SageId.SmoothRoof]: "smooth",
};

const taughtBy = (config: GameConfig, s: Skill) => {
  const sages = teachers(config, s);
  return sages.length > 0 ? `taught by ${sages.map((id) => `{sage:${sageIcon[id]}}`).join(" ")}` : "not taught in this game";
};

const has = (config: GameConfig, a: Artifact) => config.treasures.includes(a);

// The ways to carry more that this game has.
function upgrades(config: GameConfig): string {
  const ways = [
    ...(teachers(config, Skill.HeftyPockets).length > 0 ? ["learning the Hefty Pockets skill from a sage"] : []),
    ...(has(config, Artifact.LeatherBackpack) ? ["finding the Leather Backpack artifact in a cave"] : []),
  ];
  if (ways.length === 0) return "In this game there is no way to upgrade this limit.";
  if (ways.length === 1) return `You may upgrade this limit by 1 by ${ways[0]}.`;
  return `You may upgrade this limit by 1 by ${ways[0]}, and by 1 by ${ways[1]}.`;
}

const startCapacity =
  "When you start the game, your storage capacity is 2, which means that you can carry up to two resources of each kind (2 mushrooms + 2 waterlilies + 2 honey + 2 rubies). ";

const skillText: Record<Skill, (config: GameConfig) => [string, string]> = {
  [Skill.HeftyPockets]: (config) => [
    "{icon:skill-hefty} Hefty Pockets",
    "increases your storage capacity by 1.\n\n" +
      "There is a limit to how much you can carry at any given time. " + startCapacity + upgrades(config),
  ],
  [Skill.Negotiation]: () => [
    "{icon:skill-negotiation} Negotiation",
    "trade pages with the merchants.\n\n" +
    "After you have learned this skill, you may trade one page that you own for any other type of page with a merchant {icon:loc-merchant} (in a corner of the map). Cross out the page that you give up and add a circle for the page that you want to acquire, just like when buying it from a village. Regardless of the state of the page that you discard (translated or not), the page that you receive from the merchant is always not translated, so you will have to take it to one of the sages for translation to make use of it. You may do this action multiple times in the same turn.",
  ],
  [Skill.WoodlandExplorer]: () => [
    "{icon:skill-woodland} Woodland Explorer",
    "enter forest hexes {icon:loc-forest}.\n\n" +
    "Until you learn it, you may not travel through or stop on forest hexes. You may still interact with anything adjacent to a forest: you may always interact with any mushroom farm (because you can do so from outside the forest), but you can not interact with the three villages that are in the forests before you learn this skill (because you would have to stop on a forest hex in order to be adjacent to those villages).",
  ],
  [Skill.SwiftBoots]: () => [
    "{icon:skill-swift} Swift Boots",
    "move up to 3 hexes per turn.\n\n" +
    "You may move up to two hexes in each turn. From your current location, count one or two hexes in any direction and write there the next turn number. After you learn the Swift Boots skill, you may move up to three hexes in one turn.",
  ],
  [Skill.Spelunking]: () => [
    "{icon:skill-spelunking} Spelunking",
    "enter the caves {icon:loc-cave}.\n\n" +
    "You may never travel through or stop on the two mountain hexes that depict cave entrances, but you may interact with them after you have learned this skill. Each visit to a cave costs 4 turns: entering, moving to the first barrel, moving to the treasure chest or the second barrel, and exiting. You can't travel backwards in a cave, and caves have to be visited alternatively. You can't enter a cave if there is no adjacent empty hex on which to exit.",
  ],
  [Skill.Mountaineering]: () => [
    "{icon:skill-mountaineering} Mountaineering",
    "pass over or stop on mountain hexes {icon:loc-mountains}.\n\n" +
    "Until you learn it, you may not travel through or stop on mountain hexes. Additionally, you may never travel through or stop on the two mountain hexes that depict cave entrances (you may interact with those later in the game, after you have learned the Spelunking skill).",
  ],
};

export function skillRule(config: GameConfig, s: Skill): string {
  const [name, rest] = skillText[s](config);
  return `${name} (${taughtBy(config, s)}): ${rest}`;
}

export const artifactRule: Record<Artifact, string> = {
  [Artifact.LeatherBackpack]:
    "{icon:artifact-backpack} Leather Backpack (cave treasure chest, roll 1 or 2): increases your storage capacity by 1.\n\n" +
    "When you upgrade your storage capacity, add another black circle at the top of your inventory.",
  [Artifact.PortalStone]:
    "{icon:artifact-portal-stone} Portal Stone (cave treasure chest, roll 3 or 4): you may travel from one portal {icon:loc-portal} to another.\n\n" +
    "After you gain it, you may travel from one portal to any other portal. Travelling through portals costs one turn: when you are near a portal, on turn 63 for example, if you choose to use the portal, mark turn 64 on any free hex adjacent to one of the other two portals, then continue your journey from there.",
  [Artifact.GoldenDie]:
    "{icon:artifact-golden-die} Golden Die (cave treasure chest, roll 5 or 6): you may roll again once.\n\n" +
    "It allows you to roll again once every time you roll the die to determine a random result. If you don't like the first result, roll again, but then you must use the second result. During the game, you will most likely have to reroll because you got a result that you have previously used (e.g. for lost pages or recipes). Those rerolls don't count as using the Golden Die. Only after you get a valid roll, if you own the Golden Die, you may choose to use its power to roll again (and reroll if needed to get a valid result).",
};

export const goodRule: Record<AlchemicalResource, string> = {
  [AlchemicalResource.Honey]:
    "{honey} Honey, produced by beehives.\n\n" +
    "Beehives can be built only on the 4 mountain hexes {icon:loc-mountains} (you can not build a beehive on the hexes that are entrances into caves). Every time you interact with a building, you get the goods that it produces for free (including on the turn when you build it), as many as your storage capacity allows.\n\n" +
    "Goods are paid for lost pages, exchanged at the markets and required by Marlon for the potions.",
  [AlchemicalResource.Waterlily]:
    "{waterlily} Waterlilies, produced by lily ponds.\n\n" +
    "Lily ponds can only be built on one of the 4 lakes {icon:loc-lake}. Every time you interact with a building, you get the goods that it produces for free (including on the turn when you build it), as many as your storage capacity allows.\n\n" +
    "Goods are paid for lost pages, exchanged at the markets and required by Marlon for the potions.",
  [AlchemicalResource.Mushroom]:
    "{mushroom} Mushrooms, produced by mushroom farms.\n\n" +
    "Mushroom farms can only be built on the forest hexes {icon:loc-forest} available in the three forests of the land where there is no village (12 locations in total). Every time you interact with a building, you get the goods that it produces for free (including on the turn when you build it), as many as your storage capacity allows.\n\n" +
    "Goods are paid for lost pages, exchanged at the markets and required by Marlon for the potions.",
};

const tribe = "Each of the four ancient tribes in the land spoke and wrote in a different dialect and each had a different creature as their symbol. ";
export const dialectRule: Record<Dialect, string> = {
  [Dialect.Dragonfly]: "{dragonfly} Dragonfly dialect. " + tribe + "Each recipe is written in a different dialect: Marlon needs translated pages in a recipe's dialect to decipher it.",
  [Dialect.Mouse]: "{mouse} Mouse dialect. " + tribe + "Each recipe is written in a different dialect: Marlon needs translated pages in a recipe's dialect to decipher it.",
  [Dialect.Fish]: "{fish} Sunfish dialect. " + tribe + "Each recipe is written in a different dialect: Marlon needs translated pages in a recipe's dialect to decipher it.",
  [Dialect.Bird]: "{bird} Robin dialect. " + tribe + "Each recipe is written in a different dialect: Marlon needs translated pages in a recipe's dialect to decipher it.",
};

export const capacityRule = (config: GameConfig) =>
  "Storage capacity: how much you can carry of each kind of resource at once.\n\n" + startCapacity + upgrades(config);

export const skillsRule = (config: GameConfig) =>
  "{sage:chimney}{sage:smooth}{sage:sharp} Skills: sages can teach you skills that will aid you on your journey. As soon as you learn a skill you can benefit from it for the rest of the game.\n\n" +
  "There are three sages in Noriande. Each of them can translate lost pages for you and, optionally, teach you some skills. Each translation job costs 1 {ruby} and learning a new skill costs 1 {ruby}. Learning the skill is optional, but you can not pay 1 ruby to learn a skill without bringing a page for translation. You can learn only one skill per page that you bring for translation. You can only learn the skills known by the sage you are currently visiting, in any order you want. In this game:\n\n" +
  Object.values(SageId)
    .map((id) => `{sage:${sageIcon[id]}} ${config.skills[id].map(skillStr).join(", ") || "no skills"}`)
    .join("\n");

export const rules = {
  recipes:
    "{icon:loc-marlon} The three recipes (the potions Kaspen needs).\n\n" +
    "Marlon isn't versed enough in the language of Old Noriande to decipher the recipes without the help of additional text samples, but he can tell apart the dialects. This will help you know what lost pages, and how many, you need to buy and get translated.\n\n" +
    "1. Reveal the dialect of a recipe, for 1 / 2 / 3 {ruby}. You can do this at any time, in any order, and for more than one recipe at once.\n" +
    "2. Bring Marlon the required number of translated pages (4 / 3 / 2) in that dialect, and he deciphers the recipe.\n" +
    "3. Bring him the ingredients: he prepares the potion.\n\n" +
    "When you have all three potions, return to the hex where you started to finish the game.",
  recipeUnknown:
    "Recipe whose dialect isn't revealed yet.\n\n" +
    "Visit Marlon {icon:loc-marlon} and pay the stated number of rubies (1 / 2 / 3 {ruby}) to reveal its dialect: pay the rubies, roll the die and choose the result from the row of dialects. Each recipe must have a different dialect: if you roll a number that has already been used, or if you roll 5 or 6, which are not used, roll again until you get a valid number.\n\n" +
    "The number after ⨉ is how many translated pages in that dialect Marlon needs to decipher the recipe (4 / 3 / 2).",
  recipeDialect:
    "Dialect revealed. Marlon needs this many translated pages in this dialect (shown after ⨉) to decipher the recipe, and can decipher it only after you provide them.\n\n" +
    "Buy lost pages in this dialect from the villages and have a sage translate them (1 {ruby} each). Then visit Marlon: to find out the ingredients you roll the die at least 3 times: for the pair of ingredients, then for the amount of each of the two.",
  recipeIngredients:
    "Ingredients Marlon needs for this recipe: each ☐ is one still to bring, each ☑ is brought.\n\n" +
    "You may bring as many ingredients as you want in one turn (you don't have to bring all of them at once) and you may bring ingredients for more recipes in one turn. Bringing an ingredient spends it from your inventory. As soon as you have brought all the ingredients for a recipe, Marlon finishes making it and gives you the potion.",
  recipeGenerator:
    "What can still come up when Marlon's dice are rolled.\n\n" +
    "Each recipe must have a different dialect, and in the end all 3 different pairs of ingredients and all 6 amounts (1, 2, 2, 3, 3, 4) must be used: cross out any value that you use. If you get a value that you have already used, reroll until you get a valid result. These lists are what is left.",
  lostPages:
    "{icon:loc-village} The 16 lost pages for sale by the villages.\n\n" +
    "To determine which page a village sells, roll the die. For the first page revealed in the game, count that many pages from the top left, going to the right. For subsequent pages: find the last page that you have revealed and cross it out, roll the die and count, starting with the next available page and skipping any crossed pages. If you reach the end of the first row, continue onto the second row going from right to left. If you roll a number higher than the number of available pages, go round the circle and count each available page, even if you have to pass them twice.\n\n" +
    "Here, the highlighted pages are the ones the next roll can give, with the die faces that give them.",
  inventory:
    "Your inventory: goods and rubies, as well as the lost pages that you acquire.\n\n" +
    "There is a limit to how much you can carry at any given time (your storage capacity). The inventory has 36 slots for each type of resource. When you acquire some good, you add it; whenever the rules instruct you to spend or pay a resource, you lose it.",
  rubies:
    "{ruby} Rubies are a different type of resource from goods. You start the game with 2 rubies ({ruby}{ruby}).\n\n" +
    "You get rubies by interacting with the two markets {icon:loc-market} and paying some goods: you may exchange, as many times as you want, any good for any other good, any 2 goods for 1 ruby (can be the same good or different goods), and 1 ruby for any 2 goods.\n\n" +
    "Rubies are required by Marlon (to reveal the dialects of recipes), the sages (1 to translate, 1 to learn a skill) and for constructing the buildings (1 each).",
  pages:
    "Lost pages you own, per dialect. ☑ is translated, ☐ is not translated yet.\n\n" +
    "You buy pages from villages, paying goods, then take them to the sages for translation: pay 1 {ruby} and add a checkmark to the page to mark it as translated. Marlon needs translated pages in a recipe's dialect to decipher it.\n\n" +
    "Pages from the merchants (after you learn Negotiation) are always not translated.",
  wizard:
    "You are here.\n\n" +
    "Each turn has two parts: moving to a new hex (one or two hexes in any direction, three with Swift Boots), then interacting with the hexes adjacent to your location, as many times as you want and in any order. After you are done interacting with the nearby locations, your turn is over and you can move to a new location.",
  home:
    "{icon:loc-start} The starting point, where your dragon Kaspen is resting. This is where you start your journey and where you must end.\n\n" +
    "When you have all three potions, travel to this hex to finish the game. Your goal is to complete your journey in 80 turns or less.",
  visited:
    "A hex you stopped on in a previous turn, marked with that turn's number.\n\n" +
    "You may not stop on a hex where you have been in a previous turn. However, you may pass over (travel through) such hexes. You can not construct buildings on hexes that you've visited in the past.\n\n" +
    "Dead end: if you cannot move anymore, because all the reachable hexes have been visited earlier, you lose immediately; so you have to plan your moves carefully.",
  production:
    "A production building (beehive, lily pond or mushroom farm).\n\n" +
    "Whenever you interact with such a building (you have stopped near it), including the turn in which you construct it, you may get from it for free as many goods as your storage capacity allows. You construct these buildings by spending 1 ruby each, when you stop near the hex on which you want to build; buildings can't be built on hexes that you've visited.",
  villagePage:
    "{icon:loc-village} A lost page for sale: the dialect of the page (the creature) and the price in goods.\n\n" +
    "Each village has two pages to sell. The first page costs 1 good and the second costs 2 goods. The first one is available once it is revealed; the second can only be revealed and purchased after you have bought the first one. When you interact with a village for the first time, you roll the die to determine what the dialect of the first page is and what they ask for it. If you don't have the required goods or choose not to purchase the page yet, you may return and purchase it in a future turn. A purchased page is crossed out.",
};

// Short texts for hovering the map, so as not to cover much of it. What a sage teaches is only named
// here; the skills' own tooltips (in the Skills panel) say what they do.
const skillIconName: Record<Skill, string> = {
  [Skill.HeftyPockets]: "skill-hefty",
  [Skill.Negotiation]: "skill-negotiation",
  [Skill.WoodlandExplorer]: "skill-woodland",
  [Skill.SwiftBoots]: "skill-swift",
  [Skill.Spelunking]: "skill-spelunking",
  [Skill.Mountaineering]: "skill-mountaineering",
};
const withIcon = (s: Skill) => `{icon:${skillIconName[s]}} ${skillStr(s)}`;

function andList(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function sageMapRule(config: GameConfig, id: SageId): string {
  const skills = config.skills[id];
  return skills.length > 0
    ? `{sage:${sageIcon[id]}} This sage can teach you ${andList(skills.map(withIcon))}.`
    : `{sage:${sageIcon[id]}} This sage teaches no skills in this game, but still translates pages.`;
}

// "once you have learned it", or that nobody teaches it.
const onceLearned = (config: GameConfig, s: Skill) =>
  teachers(config, s).length > 0 ? `once you have learned ${withIcon(s)}` : `only with ${withIcon(s)}, which no sage teaches in this game`;

export const mapRules = (config: GameConfig) => ({
  market: "{icon:loc-market} At a market you can exchange any good for another, 2 goods for 1 ruby, or 1 ruby for 2 goods.",
  merchant: `{icon:loc-merchant} A merchant will swap one of your pages for a page of another dialect, ${onceLearned(config, Skill.Negotiation)}.`,
  portal: has(config, Artifact.PortalStone)
    ? "{icon:loc-portal} A portal takes you to another portal, once you have found the {icon:artifact-portal-stone} Portal Stone."
    : "{icon:loc-portal} A portal takes you to another portal with the {icon:artifact-portal-stone} Portal Stone, which can't be found in this game.",
  cave: `{icon:loc-cave} A cave visit costs 4 turns, and you can enter ${onceLearned(config, Skill.Spelunking)}.`,
  marlon: "{icon:loc-marlon} Marlon reveals the recipes' dialects and ingredients, and brews the potions.",
  village: "{icon:loc-village} A village sells 2 lost pages: the first for 1 good, the second for 2 goods.",
  villagePage: "This lost page shows its dialect and its price; the second page is revealed once the first is bought.",
  forest: `{icon:loc-forest} You can enter forests ${onceLearned(config, Skill.WoodlandExplorer)}. Mushroom farms are built here.`,
  mountain: `{icon:loc-mountains} You can cross mountains ${onceLearned(config, Skill.Mountaineering)}. Beehives are built here.`,
  lake: "{icon:loc-lake} Lakes can never be entered or crossed, and lily ponds are built here.",
  start: "{icon:loc-start} Kaspen, your dragon, rests at your starting point: come back here with all three potions to win.",
  production: "This production building gives you its goods for free whenever you interact with it.",
  wizard: "You are here.",
  visited: (turn: number) => `You visited this hex on turn ${turn}, so you can't stop or build here, but you may pass over it.`,
  artifact: {
    [Artifact.LeatherBackpack]: "{icon:artifact-backpack} The Leather Backpack increases your storage capacity by 1.",
    [Artifact.PortalStone]: "{icon:artifact-portal-stone} The Portal Stone lets you travel between portals.",
    [Artifact.GoldenDie]: "{icon:artifact-golden-die} The Golden Die lets you roll again once, and you must keep the second result.",
  } as Record<Artifact, string>,
});
