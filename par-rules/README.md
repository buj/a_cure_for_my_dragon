# The game's rules in Par

`src/dragon/` holds the rules as pure functions over plain data. The game flow that uses them lives in
`../par` (imported there as `@rules`).

| Module | What it covers |
|---|---|
| `Types` | Resources, dialects, skills, artifacts, sages, hex positions and adjacency |
| `Inventory` | Rubies, goods and pages; adding, paying, capacity limits |
| `Character` | Skills, artifacts, capacity, speed, which hexes can be crossed, trading |
| `World` | The board (parsed from the print-and-play map), lookups, movement BFS |
| `Pages` | The lost-pages wheel and villages selling pages |
| `Recipes` | The four recipe stages, the recipe generator, contributing ingredients |
| `Rng` | A seeded 48-bit LCG; its state lives in the game state |
| `State` | The whole game state: a plain tuple, plus `State.Fields`, a record object to read and set fields by name |
| `History` | The events a game is made of (moved, collected, traded, a draw of the dice, …); `State` keeps them, latest first, and the rules record each as they apply a choice |
| `Rules` | Setup, moving, victory, and every interaction: what's legal now, and applying a choice |

Randomness enters `Rules` as already-drawn numbers; the game flow decides when to draw, and lets the
Golden Die reroll.

## Checked against the official rules
The port follows the TypeScript version, which was checked against the rules PDF (see
"Rules check" in `../docs/par-rewrite-plan.md`). Differences from the TypeScript version:
- **Dead end** (from the rules): `Rules.DeadEnd` is true when nothing can take the player anywhere
  (no hex to move to, no usable portal, no enterable cave next to them); the game session will end
  the game there. The 80-turn limit is a score to beat, not a loss.
- **Page cap** (from the game sheet's 4 circles per dialect): at most 4 pages per dialect, raw and
  translated together. The TypeScript version allowed 4 raw + 4 translated, and village purchases
  ignored the cap. A page bought into a full dialect is lost, and the merchant only offers dialects
  with room.
