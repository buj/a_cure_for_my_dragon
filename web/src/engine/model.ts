// The UI's view of the game: plain TypeScript types decoded from the Par game's `View`.
// They keep the shapes the old TypeScript engine used (src/game.ts), so the board and widgets carry
// over with few changes. There is no game logic here: everything is computed by the Par game.

export enum AlchemicalResource {
  Mushroom = "Mushroom",
  Honey = "Honey",
  Waterlily = "Waterlily",
}

export enum Dialect {
  Dragonfly = "Dragonfly",
  Mouse = "Mouse",
  Fish = "Fish",
  Bird = "Bird",
}

export enum Skill {
  HeftyPockets = "HeftyPockets",
  Negotiation = "Negotiation",
  WoodlandExplorer = "WoodlandExplorer",
  SwiftBoots = "SwiftBoots",
  Spelunking = "Spelunking",
  Mountaineering = "Mountaineering",
}

export enum Artifact {
  LeatherBackpack = "LeatherBackpack",
  PortalStone = "PortalStone",
  GoldenDie = "GoldenDie",
}

export enum SageId {
  WithChimney = "WithChimney",
  SharpRoof = "SharpRoof",
  SmoothRoof = "SmoothRoof",
}

export enum WorldTerrainType {
  Void = "Void",
  Plains = "Plains",
  Forest = "Forest",
  Mountain = "Mountain",
  Lake = "Lake",
}

export enum WorldObjectType {
  Village = "Village",
  Market = "Market",
  Portal = "Portal",
  Merchant = "Merchant",
  Cave = "Cave",
  Sage = "Sage",
  Marlon = "Marlon",
  PreviouslyVisited = "PreviouslyVisited",
  ProductionBuilding = "ProductionBuilding",
}

export type Position = { x: number; y: number };

export namespace Position {
  export function equal(a: Position, b: Position): boolean {
    return a.x === b.x && a.y === b.y;
  }
}

export type PerResource = Record<AlchemicalResource, number>;
export type PerDialect = Record<Dialect, number>;

export type Inventory = {
  rubies: number;
  alchemy: PerResource;
  rawPages: PerDialect;
  translatedPages: PerDialect;
};

// A cost or gain: only the non-zero parts.
export type InventoryOpt = {
  rubies?: number;
  alchemy?: Partial<PerResource>;
  rawPages?: Partial<PerDialect>;
  translatedPages?: Partial<PerDialect>;
};

export type LostPage = { dialect: Dialect; cost: AlchemicalResource };

export type LostPagesGenerator = { wheel: LostPage[]; pos: number };

export type VillagePage = { page: LostPage; cost: number; purchased: boolean };

export type Village = { pages: VillagePage[] };

export type Recipe =
  | { dialect: null; numPages: number; rubiesCost: number }
  | { dialect: Dialect; numPages: number }
  | {
      dialect: Dialect;
      numPages: number;
      ingredients: Partial<PerResource>;
      ingredientsCollected: Partial<PerResource>;
    }
  | { dialect: Dialect; numPages: number; ingredients: Partial<PerResource>; finished: true };

export type RecipeGenerator = {
  remainingDialects: Dialect[];
  ingredientsRemainingCombinations: [AlchemicalResource, AlchemicalResource][];
  ingredientsRemainingCounts: number[];
};

export type WorldObject =
  | { type: WorldObjectType.Village; data: Village }
  | { type: WorldObjectType.ProductionBuilding; data: { produces: AlchemicalResource } }
  | { type: WorldObjectType.PreviouslyVisited; data: { turnNumber: number } }
  | { type: WorldObjectType.Sage; data: { id: SageId } }
  | { type: WorldObjectType.Cave }
  | { type: WorldObjectType.Market }
  | { type: WorldObjectType.Marlon }
  | { type: WorldObjectType.Merchant }
  | { type: WorldObjectType.Portal };

export type Cell = {
  terrain: WorldTerrainType;
  object?: WorldObject;
  isStartingPosition?: true;
};

export class World {
  private readonly cells: Map<string, Cell>;

  public constructor(private readonly hexes: Array<{ pos: Position; value: Cell }>) {
    this.cells = new Map(hexes.map(({ pos, value }) => [World.key(pos), value]));
  }

  private static key(pos: Position): string {
    return `${pos.x},${pos.y}`;
  }

  public listHexes(): Array<{ pos: Position; value: Cell }> {
    return this.hexes;
  }

  public get(pos: Position): Cell | null {
    return this.cells.get(World.key(pos)) ?? null;
  }
}

export type Character = {
  inventory: Inventory;
  skills: Skill[];
  artifacts: Artifact[];
  // How many rubies, and of each good, can be carried.
  capacity: number;
};

import type { Action, HistoryEntry } from "./data";

// Everything the player sees.
export type GameView = {
  turn: number;
  pos: Position;
  world: World;
  character: Character;
  recipes: Recipe[];
  lostPages: LostPagesGenerator;
  lastVisitedCave?: Position;
  recipeGenerator: RecipeGenerator;
  // What the turn offers (as `Turn.act` will).
  // What happened so far, in order (kept by the game, so undo takes events away too).
  history: HistoryEntry[];
  actions: Action[];
};
