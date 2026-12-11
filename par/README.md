# The game in Par

`src/dragon/` holds the rules as pure functions over plain data (Phase 1 of `../docs/par-rewrite-plan.md`):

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
| `Rules` | Setup, moving, victory, and every interaction: what's legal now, and applying a choice |

Randomness enters `Rules` as already-drawn numbers; the game session (Phase 2) decides when to draw,
and lets the Golden Die reroll. `src/Spike.par` is the Phase 0 spike, still used by `../host/tests`.

Tests live in their own package, `../par-tests`, so the compiled game doesn't contain them.

Build with `--max_interactions 0`, which turns off the compiler's ahead-of-time evaluation of
definitions. With it on (the default), memory grows with every definition evaluated: compiling the
game plus tests took about 13.5 GB, versus 8 GB without. `par check` has no such flag, so use
`par test` in `../par-tests` as the check.

```bash
par compile --max_interactions 0
```
The `par` CLI must be built from the rev pinned in `../host/Cargo.toml`.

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
