# The game as the browser plays it

`src/dragon/Main.par`: the game flow (`../par`), with automatic collecting and undo
(`../par/src/dragon/Transformers.par`).
`../web/scripts/build-engine.sh` compiles this package for the browser, and `../tools/protogen`
generates the TypeScript mirror of what it exports.

```bash
par compile --max_interactions 0
```
