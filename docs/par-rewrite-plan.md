# A Cure for My Dragon — re-implementation in Par (design + plan)

## Context

The current game (`src/game.ts`, ~2.5k lines) is TypeScript/React and hosted as a static site on GitHub Pages.
Its engine is already a coroutine that talks with the player: `runGame` asks questions through an
untyped `IPlayer` (`chooseFromList(prompt, any[])`, `chooseFromRange`, `show`), and `src/protocol.ts` lists the
conversation states as string tags. RNG is also an "input", and the Golden Die wraps it (`ControlledInput`).
That is a session protocol written without types.

**Goal (decided):** a Par showcase. The protocol should be as fine-grained as the game itself, so that the
session type *is* the game's rules of interaction (not "a Question type and an Answer type, checked against each other at runtime").
It runs **in the browser via wasm** so GitHub Pages hosting stays, with a **fresh save format**. Autocollect, undo and history are
**Par session transformers**. The UI is **React + Vite**, reusing the existing components.

What Par offers (`faiface/par-lang` HEAD, Dec 2026):
- `par compile` → `compiled.pvm`. The `par-runtime` crate (public modules `readback`, `linker`, `data`,
  `start_and_instantiate`) loads and runs it, and it builds for wasm (the playground runs in the browser).
- `readback::Handle` is a **public** API for stepping a running session from the host: `case()` (read an
  `either` label), `signal(label)` (select a `choice` branch), `send()`/`receive()` (sub-handles for
  function args and pair parts), `close()`, plus `receive_data()`/`send_data()`, which move a whole value of any
  `data`-constrained type (unit/either/pair/primitives, e.g. `List`, records, `Nat`) as a generic
  `Data` tree in one call. Par's own CLI (`run_definition_vm` in `src/main.rs`) and every builtin
  (`external_def!` handlers) use it.
- It's pre-1.0: no semver, not on crates.io, and the `.pvm` format is bincode of runtime structs. The Par Book
  (par.run/book, `docs/src`) only documents the language; it has nothing on embedding Par in a Rust or JS host,
  so we learn the API from the source. Public but unstable: pin one git rev for the CLI and the host.

## Architecture

```
 ┌──────────── browser ───────────────────────────────────────────────────────┐
 │ React UI ── generated TS session API ── host.wasm (generic Handle wrapper) ── compiled.pvm
 │ (Board,      (one class per protocol      JsHandle{case, signal, send,         Main.Main : Game'
 │  widgets)     state; linear-use checked)  receive, data→JSON, close}
 └────────────────────────────────────────────────────────────────────────────┘
 Par:  Main = History( Undoable( AutoCollect( NewGame ) ) )     (each: [Game…] Game…)
```

### 1. Par: rules + the game as a fine-grained session
- **Rules** are pure functions over `data` types (so the UI can read them back generically): `Resource`, `Dialect`,
  `Skill`, `Artifact`, `Inventory` (`Nat` counts, subtract returns `Option`), recipe stages as an `either`,
  and the world as a `List` of `(Pos, Cell)` (a `Map` is an iterative choice, so it isn't `data`). Movement BFS is
  depth-bounded by `movementSpeed`, so it's well-founded without `unfounded`.
- **RNG**: a pure seeded PRNG (`Int`/`Nat` + `Mod`; string seed hashed with FNV). Its state lives in `State`.
- **Game session**: one protocol state per game situation. The syntax below is a sketch, to be confirmed in the spike:
  ```par
  type Game = iterative@turn (View) either {         // View = UI projection of State
    .won!,
    .turn Pick<Action, either {               // offered only legal actions
      .moved self@turn,
      .collect  (Resource) self@turn,
      .build    (Resource) self@turn,
      .market   Market<self@turn>,
      .marlon   Marlon<self@turn>,
      .merchant Merchant<self@turn>,
      .sage     Sage<self@turn>,
      .village  Reveal<LostPage, self@turn>,
      .cave     Cave<self@turn>,
      .portal   Pick<Pos, self@turn>,
    }>,
  }
  // Choosing an element of a runtime list, correct by construction:
  type Pick<a, k> = (List<a>) Walk<a, k>             // whole list up front, for highlighting
  type Walk<a, k> = recursive either {
    .item(a) choice { .take => k, .skip => self },   // each decision is made on the element itself
    .end k',                                          // nothing taken: back/cancel branch
  }
  type Reveal<a, k> = either {                       // every random draw
    .shown(a) k,                                     // no Golden Die
    .offer(a) choice { .keep => k, .reroll => (a) k },
  }
  ```
  After `.take`, the game answers with a typed `either` naming what was picked. That is how the next
  protocol step can depend on a runtime choice without dependent types (see "Legality" below).
- **Session transformers** have the shape `[Game…] Game…`:
  - `AutoCollect` takes the `.collect` action itself when it applies, with an on/off toggle branch.
  - `Undoable` keeps a `List<State>` of turn-boundary snapshots, adds `.undo`, `.save → State` and
    `.load(State)`, and needs `Resume : [State] Game`. For TS, the saved `State` is an opaque blob that it
    stores in localStorage and hands back, never inspects.
  - `History` adds a log of events that the UI reads back.

### 2. Glue: the host is generic, and the TS side mirrors the Par types
- `host/` (Rust, wasm-bindgen, ~200 LOC) wraps `Handle` as `JsHandle`, `start(pvm, "Main.Main")`, and converts `Data` ↔ JSON
  generically (`.label` → `{tag, value}`, pair → tuple, primitives). It knows nothing about the game.
- `web/src/engine/session.ts` mirrors **only the interface types**, i.e. those reachable from `Main`'s type:
  the game protocol (`Game`, `Market`, `Cave`, `Pick`, `Reveal`, …) and a `View` data type. Rules, generators,
  PRNG and BFS code never appear in TS.
  `View` is a projection of `State` made for the UI. It hides internals such as the RNG state and the inner
  workings of the generators, so changing those never touches TS.
  Mapping: `choice` → methods, `either` → `await x.next()` returning a discriminated union, data → TS types.
  Each object can be used only once (runtime check, since TS can't enforce linearity). Write it by hand first, then
  **generate it** from Par's type definitions with a small Rust tool built on `par-core` (`frontend::TypeDefs`).
  The JSON route would need the same set of TS types (as zod schemas), plus encoders and decoders in Par, so it isn't less work.
- **How plain data crosses the wasm boundary** (the spike's `host/src/json.rs`): Rust's `Data` enum can't be
  handed to JS as is, so the host converts it to a JS value, mechanically and the same way for every type:
  unit → `null`, pair → `[a, b]`, either → `{tag, value}`, number, string. This is *not* the dropped "JSON
  route". That route flattened the whole protocol into hand-written JSON messages encoded in Par. Here:
  - Protocol steps (either/choice/pair/function) go through `ParHandle` ops (`case`, `signal`, `receive`, `send`).
  - Only plain-data payloads (`View`, `Pos`, a die roll) use this encoding.
  - The TS mirror is the only consumer: it turns the raw shape into typed values
    (e.g. `{tag:"item",value:[x,rest]}` chains → `Pos[]`, `[a,[b,null]]` → a tuple).
  - Follow-up: rename `json.rs` → `data_value.rs` and build JS values directly with `js_sys`
    (no stringify/parse round trip), so nothing suggests a JSON protocol.
- No JSON encoding and no hand-written adapter in Par. The only runtime-checked boundary is the TS mirror
  agreeing with the Par types, and codegen closes that gap. `par-core`'s typed readback isn't needed.
  It's an optional debug-build guard.

### 3. UI
- Vite + React. Reuse `src/ui/Board.tsx`, `RecipesWidget`, `LostPagesWidget`, the inventory and skills widgets in
  `src/ui/Game.tsx`, and `src/ui/utils.ts`, re-pointed at the TS `View`. Picking goes through one helper,
  `pick(walk, x => equal(x, clicked))`. It looks at each element the game delivers and takes the one that matches,
  so nothing relies on counting positions.
- Delete after parity: `src/game.ts`, `entities.ts`, `protocol.ts`, `ui/player.ts`, `ui/gameData.ts`, and the
  `GameTracker`/`UndoStack` in `ui/App.tsx`.

### Repo layout
```
par/   Par.toml; src/Main.par, Dragon/{Types,World,Rules,Rng,Game,Transformers}.par, Console.par
host/  Cargo.toml (par-runtime, par-builtin, par-core @ pinned par-lang rev), src/lib.rs
web/   Vite + React (moved from src/ui + public/)
```

## Legality (what types can and can't say)
- Par has no refinement or dependent types, so no type can mean "an element of *this* list value". Answering with
  a `Pos` or an index would need a runtime membership check, which is the "Question/Answer" pattern we want to avoid.
- The session-typed answer is `Walk`. It turns membership into protocol structure: the game hands over each
  element together with a `take`/`skip` decision about that element. The player can only take something
  the game offered, and the UI decides by comparing values, not by counting.
  - A UI bug (e.g. the clicked position isn't among the elements) ends in `.end`, so nothing is picked.
    It can never pick the wrong thing.
  - Cost: one host step per element, and lists are ≤ ~30 items, which is negligible.
- Ruled out: sending each candidate with its own continuation. Linearity forbids copying the rest of the game n times.
  Working around it with `poll`/`submit` would be far more machinery for no gain.
- Only legal actions are offered (e.g. no Merchant without Negotiation, no unaffordable trades), so the TS
  version's error results (`GameActionResult` left branches) mostly disappear. Reasons for unavailable actions
  can be sent as display data.
- Fixed menus (Marlon's three actions, keep/reroll, the cave's barrel/treasure) are plain `choice`s. A branch
  that may be unavailable either goes through `Pick` or answers `.unavailable(reason)` and returns.

## Undo: snapshots (chosen)
Snapshots: undo is O(1), simple, and a save is one `State` value. The downsides are small. Changing the `State`
type breaks old saves. A hand-edited save can load an illegal state. The history log has to be saved separately.
Undo only goes back to turn boundaries, which is today's behaviour anyway.
Replaying a log of answers was the alternative: small saves, any step can be reproduced, good for bug reports. It's slower
(replays the whole game on each undo) and more code. Not needed.

## Records and build setup (decided after Phase 1)
- **Records.** Par models a struct as an object you can ask for each field, repeatedly: `box choice { .field => T }`
  (cf. `Url`). Such an object isn't `data`, though: it can't be compared or read back whole. So:
  - Stored state stays a plain tuple.
  - `State.Fields(state)` is the record object: an `iterative box choice` with getters and
    `.setX(v) => self`, and `.state` to get the plain data back.
  - Phase 3: design `View` as a **queryable choice**, so its labels give the TS mirror named fields for free.
- **Build.** The Par compiler keeps every compiled definition and evaluates each ahead of time (10,000 steps by
  default), so memory adds up over all definitions (game + tests peaked at ~13.5 GB).
  - Tests live in their own package, `par-tests/`, which depends on `par/`.
  - Always build with `--max_interactions 0`: the game takes ~5 GB, the tests ~8.6 GB, and the `.pvm` is 1.7 MB.
  - `par check` can't take that flag, so `par test` is the check.

## Rules check (against the official rules PDF, after Phase 1)
- **The one deliberate change can't happen.** Buying a first page "when the wheel is empty" is unreachable: the board
  has 8 villages × 2 pages = 16 = the wheel's size, and a village draws at most 2. No behaviour change is needed.
  Add a test asserting that invariant (count villages on `World.Default` × 2 == wheel size), and drop the
  "deliberate change" wording.
- **Confirmed to match the rules:**
  - The board counts (4 mountains, 4 lakes, 12 free forest hexes, 3 starts).
  - Movement limits, and building only on unvisited hexes.
  - The market trades, page prices of 1 then 2, the second page revealed right after buying the first, and
    lost-page rolling (count from the next available page, wrap around).
  - Sages (translate for 1 ruby, at most one skill for 1 more ruby per page), Marlon's 1/2/3-ruby dialect
    reveals in any order, and ingredient pairs and amounts drawn without replacement.
  - Caves: 4 turns, alternating caves, the treasure is an artifact not yet owned.
  - Portals cost 1 turn; you start with 2 rubies.
- **Missing rules (inherited from the TS version).** Decided: enforce **only the dead end**. The 80-turn limit stays a score
  to beat (show the turn count, and mark a win within 80 turns), not a loss.
  - Dead end: once the player has to leave the current hex and nothing gets them anywhere, they lose:
    - there are no `Rules.Destinations`,
    - no usable portal (Portal Stone and `Rules.PortalExits` non-empty),
    - and no enterable cave next to them (`Rules.CanEnterCave`).
  - Interactions that don't move the player (collecting, trading, …) don't save them.
  - Add `Rules.DeadEnd : [State] Bool` to `par/src/dragon/Rules.par`, with tests.
    1. A state boxed in by visited hexes: dead end.
    2. The same state, with a portal reachable: not a dead end.
    3. A fresh game: not a dead end.
  - Phase 2: the turn loop checks it at the start of each turn, and the `Game` type gets a `.deadEnd!` ending next to `.won!`.
- **Checked against the game sheet:**
  - The cave barrel table matches: 1–2 give 2 rubies, 3–4 give 3 rubies, 5–6 give 1 ruby + one of each good, i.e. three equally likely outcomes.
  - The wheel order, the ingredient pairs and amounts, the treasure table, and what each sage teaches all match.
  - **Fixed:** the sheet has 4 page circles per dialect, so a dialect holds at most 4 pages, **raw and translated
    together**. The TS version allowed 4 + 4, and village purchases weren't capped at all.
    - `Inventory.LimitPages`/`PageRoom`: overflow drops raw pages; a page bought into a full dialect is lost.
    - The merchant only offers dialects with room.
- **Merchant:** the rules let you choose whether to give up a raw or a translated page. We always give a raw one
  first, which is never worse, so we keep it.

## Phase 2 design: the game flow as a session type (`par/src/dragon/Game.par`)

**Context.** Phase 1 gave the vocabulary (`Rules`, `State`). The interaction between game and player is still
unwritten: `src/protocol.ts` plus the untyped `IPlayer` calls in `src/game.ts`. Phase 2 writes it as the `Game`
session type: the formal definition of the game flow.

**Lessons from the spikes:**
- Every `iterative` `self` must sit under a `choice`. That rules out a `Walk` with an unguarded `.end`.
- `loop@turn` can't be passed to another definition as a closure: the totality checker rejects it.
  The user chose **full totality over modularity**.

### Protocol (types; syntax confirmed as we go)
```par
type NewGame = [String] Setup                       // the seed
type Setup = (World) Pick<Pos,                      // start: one of the 3 banner hexes
             Pick<Pos, Pick<Pos, Pick<Pos, Game>>>> // beehive, lily pond, mushroom farm sites

// Choose one element of a non-empty runtime list: all of it for display, then the elements one at a
// time, cycling; the player takes the one it wants. Only offered elements can be taken, and no `.end`
// branch is needed.
type Pick<a, k> = (List<a>) iterative@pick (a) choice { .take => k, .skip => self@pick }

// Every die roll. With the Golden Die (and more than one possible result) the player may reroll
// once and must keep the second result.
type Reveal<a, k> = either { .shown(a) k, .offer(a) choice { .keep => k, .reroll => (a) k } }

type Game = iterative@turn (View) either {
  .won!,                                            // all potions made, back home
  .deadEnd!,                                        // the rules' dead end (Rules.DeadEnd)
  .turn choice {
    .act => Pick<Action, Outcome<self@turn>>,       // Action = either { .move Pos, .interact Pos }
    .quit* => !,                                    // the transformers add .undo here later
  },
}

// The game's typed answer, naming what the chosen action turned out to be.
type Outcome<k> = either {
  .moved k, .collected(Resource, Nat)! k, .built(Resource) k,
  .market Market<k>, .merchant Merchant<k>, .sage Sage<k>, .marlon Marlon<k>,
  .village Village<k>, .cave Cave<k>, .portal Pick<Pos, k>,
}
```
**Sub-protocols.** They follow one pattern, the **menu**: a `Pick` over a data `either` of options that always
includes `.leave!`, so the list is never empty. After `.take`, the game replies with a typed `either`.
- **Market:** options `.trade(cost, gain)` (affordable only); replies `.left k` / `.traded self@market`.
- **Merchant:** options `.swap(give, get)` (dialects with room only); the same shape.
- **Sage:** options `.translate Dialect`; reply `.translated Learn<self@sage>`.
  - `Learn<k> = either { .nothing k, .offer Pick<either{.skip!, .learn Skill}, either{.skipped k, .learned(Skill) k}> }`.
- **Marlon:** options `.revealDialect Nat` / `.revealIngredients Nat` / `.give Nat`, i.e. recipe indices from
  `Rules.DialectRevealable` etc. Replies:
  - `.dialect Reveal<Dialect, self>`;
  - `.ingredients Reveal<pair, Reveal<Nat, Reveal<Nat, self>>>` (three rolls, each rerollable);
  - `.give Give<self>`, where `Give<k> = recursive either { .amount(Resource) Pick<Nat, self>, .done(Recipe) k }`.
- **Village:** `either { .revealed Reveal<LostPage, k>, .bought(LostPage) either { .revealed Reveal<LostPage, k>, .soldOut k } }`.
  This follows the rules: buying the first page reveals the second.
- **Cave:** `Reveal<Inventory, choice { .barrel => Reveal<Inventory, Exit>, .treasure => either { .found Reveal<Artifact, Exit>, .empty Exit } }>`,
  with `Exit = Pick<Pos, k>`. The rules allow the empty treasure path.
- **Portal:** `Pick<Pos, k>`. Using it costs a turn.

**The view.** `View` is a **record object**, `box choice { .turn, .pos, .world, .character, .recipes, .wheel, .lastCave }`.
The player can ask it for fields repeatedly. It hides the RNG and the generators.

**Turn loop.**
- Each iteration sends the `View` and checks `Rules.Victory` (→ `.won!`), then `Rules.DeadEnd` (→ `.deadEnd!`).
- Otherwise it offers `.turn`. The actions are `Rules.Destinations` as `.move`, plus the neighbours that offer
  something legal as `.interact`.
- All computation goes through `Rules`/`State.Fields`, and random draws through `State.Random`.
- `Resume : [State] Game` starts mid-game. The tests use it, and so will Undoable later.

### Implementation strategy
1. **Try obligation-passing helpers first**, as in Par's own `List.Copy : [dual List<a>, List<a>] dual List<a>`.
   - The game is written as `chan player { … }` (`player : dual Game`).
   - Helpers such as `PickFrom : [(a) List<a>, dual Pick<a, k>] (a) dual k` carry out a sub-protocol on the
     channel and hand back the rest, with no closures over `loop@turn`.
   - If the totality checker accepts `player.loop@turn` on a channel returned from a helper, we get modular **and**
     total code.
   - Prove it with one interaction (Pick + Market) before writing the rest.
2. **Otherwise go inline, as the user chose:** one total turn loop with each interaction nested in it.
   - Factor out all pure computation into `Rules`.
   - Keep each nested block short, with a comment naming its protocol type.

### As built (Phase 2, part 1)
- **Obligation-passing worked:** the game is modular and total, with no `unfounded`. Each interaction is a helper
  `[State, dual Sub<k>] (State) dual k`, and the turn loop calls `player.loop@turn` on the channel it gets back.
- **Menus have a static `.leave` branch:** `Menu<a, chosen, k>`, which may be empty. The option-element design
  was dropped: it let the game reply "traded" to "leave" forever, so no total player could be sure to get out.
  - Market, merchant and sage are single menus.
  - Marlon is a fixed `choice` of his three services, each with a menu of eligible recipes.
  - `Pick` (no leaving) stays for setup, actions and exits; its remainder is named `Walk<a, k>`.
- **Actions name what they do** (`.collect`, `.build`, `.market`, …), and the game's `Outcome` reply mirrors them.
- **Packages are layered to bound compile memory:** `par-rules/` (rules), `par/` (flow: `Game`, `Player`), and
  `par-tests/rules`, `par-tests/game`. Each build peaks at ~7–9 GB.
- **`Player`** has helpers for the player's side: `Choose`/`Take`/`Select`/`Leave`/`Keep`/`Reroll`/`Finish`/`Quit`.

### Drivers and tests
- **Scripted sessions** in `par-tests/src/GameTest.par`: Par code playing through the protocol on a fixed seed.
  - A full setup, a move, a market trade, a village reveal and purchase, a sage translation plus skill, a cave
    visit with exit, a portal trip.
  - A Golden Die reroll (via `Resume` from a state that owns it).
  - A win (via `Resume` from a near-finished state) and a dead end.
  - Each script asserts on the replies and the views it gets back.
- **`par/src/Console.par`:** a text driver for `par run`, like the Sokoban example. It prints the view and the
  options, reads a line per answer, and stops when input ends. It's for manual playthroughs.

## Phase 3 plan: host + TS mirror + React UI

**Context.** The game flow is formalized and tested in Par (`par/src/dragon/Game.par`). Phase 3 makes it playable in
the browser: the wasm host runs the compiled game, a hand-written TS mirror of the protocol drives it, and a Vite +
React UI shows it. Undo, saves, autocollect and history stay in Phase 4 (transformers). The old CRA app in `src/` stays
untouched until Phase 5.

**Step 1: host and protocol probe.**
- `host/src/web.rs`: add `ParHandle.duplicate()`. `View` is a `box choice`, and each field query needs its own copy.
- Find the definition key for `Game.NewGame`, then probe it in Node.
- Measure: wasm and `.pvm` size, start-up time, and latency per turn. `Actions` runs a BFS on the list-based board.
  If a turn takes over ~100 ms, profile it and speed up the board lookups in `par-rules`.

**Step 2: `View` gets the recipe generator.** The remaining dialects, pairs and amounts are public on the paper
sheet (crossed out as used), and the recipes widget shows them. So add `.generator` to `View` in `Game.par`; the RNG
stays hidden.

**Step 3: `web/`, a Vite + React + TS app, with the engine:**
- `scripts/build-engine.sh`:
  - runs `par compile --max_interactions 0` and copies the result to `web/public/dragon.pvm`;
  - runs `wasm-bindgen --target web` into `web/src/engine/host/`.
  - Both outputs are gitignored.
- `engine/par.ts` loads the wasm and the `.pvm`, and starts definitions.
- `engine/data.ts` decodes the raw data shapes into TS view-model types. Lists come as nested `{tag:"item",…}`
  chains, tuples as nested pairs.
- `engine/model.ts` holds those types: only the type parts of `src/game.ts` (`World` class, `Cell`, `Inventory`, `Recipe`,
  enums), so the copied components need few changes. No game logic.
- `engine/protocol.ts`, the **hand-written mirror**:
  - one class per protocol type: `Setup`, `Pick`/`Walk`, `Menu`, `Reveal`, `Game`, `Outcome`, `Market`, `Merchant`,
    `Sage`, `Learn`, `Marlon`, `Give`, `Village`, `Cave`, `View`;
  - generic types take a continuation factory `(h: ParHandle) => K`;
  - methods mirror the protocol (`take`/`skip`/`leave`/`keep`/`reroll`/…), and `either`s become `await next()` →
    a discriminated union;
  - each object can be used only once (the host's own linearity guard is the backstop).
- **Vitest tests** (Node, `initSync` with the wasm bytes):
  - scripted sessions mirroring `par-tests/game` (setup, a move, a market trade);
  - a **random-play smoke test**: a bot takes random legal options for a few hundred steps across several seeds.
    A mirror/protocol mismatch would crash the reducer, so this catches one.

**Step 4: the UI.** It keeps the current interaction model:
- **The board** highlights the positions of positional prompts. On a click: a pick of positions takes it; a turn
  maps a click to `.move` and a long-press to the interaction at that hex, as now.
- **A prompt panel** replaces the dialogue questions. It shows the current menu, reveal (keep/reroll), cave path,
  Marlon service or give amounts as buttons, and keeps a log of what happened (rolls, trades).
- **A driver hook** `useGame(seed)` walks the mirror. It awaits the user's answer for each prompt (the same
  deferred pattern as `src/ui/player.ts`) and publishes `{ view, prompt, log }`.
- **Copied, re-pointed at the view model:** `Board.tsx`, `RecipesWidget`, `LostPagesWidget`, the inventory and skills
  widgets, `utils.ts`, `public/*.svg`, `styles.css`.
- **The App** starts a game from a seed, or a random seed, as now.

**Verification:**
- Rerun all `par-tests`.
- `npm test` in `web/` runs the mirror sessions and the random-play smoke test.
- A Playwright test (`--trace off`) against `vite preview` in this environment's Chromium:
  - seed → four setup clicks → a move;
  - a market trade through the prompt panel;
  - check the inventory widget, and that no console errors appear.
- Report the size and latency numbers.

## Phase 4 as built: session transformers
- **Base game:**
  - `Game` gains `.save => (State) self` at the turn.
  - The `View` lists the turn's `.actions`, so the UI can show them before committing to `.act` (undo stays possible).
  - `Setup<k>` and `Game.SetUp` are generic in what follows the setup.
- **`Relay.par`:** one relay per sub-protocol (`Pick`, `Menu`, `Reveal`, `Outcome`, `Market`, `Merchant`, `Sage`, `Marlon`,
  `Give`, `Village`, `Cave`), each `[inner X<k1>, dual X<k2>] (k1) dual k2`, total.
- **`Transformers.par`:**
  - `AutoCollect : [Bool, Game] AutoGame` adds `.autoCollect(Bool)`.
  - `Undoable : [State, Bool] UndoGame` wraps AutoCollect.
    - It snapshots before each player action, and adds `.undo` at turns and at both endings.
    - It restarts the inner game from a snapshot, since a session can't be rewound.
- **`Main.par`:** `NewGame`, `Load` (from a saved `State`), `Sandbox`.
- **The UI:**
  - undo button and Ctrl+Z, and an autocollect checkbox;
  - a save to localStorage after every action (`{ state, log }`), resumed on reload;
  - the driver's log is cut back on undo, through checkpoints.
- **Tests:**
  - `par-tests/game/TransformersTest` (5 tests);
  - TS: undo plus a save/load round trip, and a random player that also undoes, saves/loads and toggles;
  - e2e: undo and reload.
  - `par-tests/game` peaks at ~11.8 GB: split it if the game package grows further.

## Phase 5 as built: generated protocol code
- **`tools/protogen`** (Rust, on `par-core` at the pinned rev) loads the Par workspace, reads the lowered
  type definitions, and generates:
  - `par/src/dragon/Relay.par`: one relay per protocol type of `Game.par`, by walking its structure;
  - `web/src/engine/protocol.gen.ts`: the TS mirror of everything reachable from `Main`'s exported
    definitions. `choice` → methods, `either` → `await next()` (a union tagged by `kind`, with `value`
    and `rest`), data pairs → `await receive()`, `box choice` records → `read()`; plain data through a
    registry of decoders in `data.ts`.
- `web/src/engine/protocol.ts` keeps only what isn't in the types: choosing by value from picks and
  menus, reading the view, and one game step at a time.
- `web/scripts/build-engine.sh` runs `protogen --check` first, so a stale mirror fails the build;
  `npm run protogen` regenerates both files.
- **Deploying stays manual**: `npm run deploy` in `web/` builds the engine and the app and pushes `dist/` to
  the `gh-pages` branch. No CI or GitHub Actions.
- The old TypeScript/CRA app (`src/`, the root `package.json`) is removed; `web/` is the app.

## The bot (after Phase 5)
- **In Par, against the session types** (`par-bot/`): a player of the `Game` protocol. The compiler
  holds it to the protocol (it can only choose what the game offers), and it is total like the game.
- **Fair:** it plans with `Plan.Known(view)`, the view with a fixed random generator, so it never sees
  upcoming dice.
- **Strategy** (`Plan.par`, heuristic): interactions next to it first (they take no turn), then the
  goal with the best weight per turn of travel, with travel counted in real moves (a move must end
  on a free hex; portals with the Portal Stone) over a move graph built once per decision with a
  native `BoxMap`. Plans for markets, the merchant and sages by trying offers on a copy of the state;
  Marlon's services one at a time; Golden Die rerolls when a result is below average. Every visit
  uses up a free hex next to what it visits, so it keeps Marlon's six for visits to him and makes
  each count, keeps room around its moves, and keeps Marlon and home reachable (checking a trip on
  the board as it will be after it). Skills: Hefty Pockets, Spelunking, Woodland Explorer (three
  villages stand in forest), Negotiation, Swift Boots.
- **In the browser:** `Assist` is a session transformer over the undoable game that adds `.bot`
  (play one action; what it did is in the game's history, like anything a player does) and `.hint` (the action and where it's heading).
  `par-app/` holds `Main`, which the browser plays; the UI has Hint, play-one-action, autoplay, and
  a game set up by the bot.
- **Headless:** `par run bot/Runs` plays seeds and reports how each ended, how far the recipes got,
  and the pages left; `bot/Runs.Batch0` to `Batch7` play seeds 0 to 39 five at a time.
- **Strength:** wins 8 of seeds 0 to 39 (the first version won none), in 115 turns on average; the
  others end in a dead end, half of them with two recipes made. Next: routes that serve several
  goals per trip (see `par-bot/README.md`).
- **Compiler memory:** at the pinned Par revision, every compiled package keeps a copy of all earlier
  ones, so memory grows with the square of the program (the game with the bot didn't fit in 15 GB).
  the pinned `buj/par-lang` branch `buj/compile-memory` drops the copy once a package is compiled: 8.7 GB → 0.3 GB for
  the game, with all tests passing the same.

## Phases
0. **Spike**: pin a rev; build a toy session (`Pick` + `Reveal` + one `data` record) → `par compile` → `host`
   via wasm-pack → a blank Vite page that drives it through `JsHandle`. Confirm the syntax points
   (`self@turn` in type arguments, nested iterative labels), `receive_data` on records and lists, wasm size and speed, and
   what happens on a wrong `signal`.
1. **Rules** in Par + `par test`.
2. **Game session** (next): `par/src/dragon/Game.par` is **the formal definition of the game flow**. The `Game`
   session type covers:
   - setup choices,
   - each turn's legal actions,
   - one sub-protocol per interaction (market, Marlon, sage, merchant, village, cave, portal),
   - every die roll through `Reveal` (Golden Die keep/reroll),
   - the endings `.won!` / `.deadEnd!`.

   It is implemented by a game process built on `Rules`, so the compiler holds the game to the protocol, and
   totality checking guarantees each interaction ends. A `Console.par` driver (`par run`) plays it in a terminal,
   and scripted sessions in `par-tests/` play it through the protocol. Details: "Phase 2 design" above.
3. **Host + hand-written TS mirror + React port.**
4. **Transformers**: AutoCollect, Undoable (+ localStorage save/load), History.
5. **protogen** generates the mirror and the relays; manual deploy to Pages; the TS engine is removed.

## Risks
- Par churn (syntax, runtime API, `.pvm` format): pin the rev and upgrade on purpose.
- `Handle` is public but undocumented as an embedding API, so its behaviour on misuse (wrong op for the
  current state) is unknown. Measure it in the spike, and let codegen prevent misuse.
- Wasm VM performance: the state is small, but measure it in the spike.

## Verification
- `par test --max_interactions 0` in `par-tests/` (rules plus scripted sessions with a fixed seed); a `par run` console playthrough.
- `npm run engine` (protogen check, `par compile`, wasm-bindgen); `vite build`. A Playwright smoke test on `vite preview`: seed → setup choices
  → move → market trade → Golden Die reroll → undo → reload restores the save.
- Winning is covered by the Par tests (`TestWin`, `TestUndoAWin`, from a near-finished state).
