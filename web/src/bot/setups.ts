// The setups the bot plays, the best first: the start, then the hexes of the beehive, the lily pond and the
// mushroom farm. The board is always the same, so they were found by playing many games from each.
import type { Position } from "../engine/model";

const at = (x: number, y: number): Position => ({ x, y });

export const SETUPS: Array<[Position, Position, Position, Position]> = [
  [at(8, 11), at(1, 12), at(4, 8), at(4, 5)],
  [at(-5, 0), at(0, 5), at(-3, 2), at(-7, 5)],
  [at(-3, 13), at(1, 12), at(-3, 10), at(3, 15)],
];
