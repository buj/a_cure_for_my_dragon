import React from "react";
import { loadPlanner } from "../bot/planner";
import { loadProgram } from "../engine/par";
// Imported, so that the build names it by its content: a new deploy can't be mixed with a cached
// copy of an older compiled game (whose protocol the new code doesn't match).
import pvmUrl from "../engine/dragon.pvm?url";
import Board from "./Board";
import Tooltips from "./Tooltips";
import { buildExport, downloadExport } from "./exportGame";
import { parseGameFile } from "./loadGame";
import NewGameDialog from "./NewGameDialog";
import PromptPanel from "./PromptPanel";
import { readSave } from "./save";
import { useGame, type Engine, type Start } from "./useGame";
import { InventoryWidget, LostPagesWidget, RecipesWidget, SkillsWidget } from "./widgets";
import type { Action } from "../engine/data";
import { DEFAULT_CONFIG } from "../engine/model";
import type { GameSetup } from "./setupFile";

// Every action is on (or with) a hex.
const actionPos = (a: Action) => a.pos;

const TOOLTIPS_KEY = "dragon.tooltips";

// A fresh seed, for the seed box of the new game window.
const randomSeed = () => `${Math.floor(Math.random() * 1_000_000_000)}`;

export default function App() {
  const [engine, setEngine] = React.useState<Engine | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [start, setStart] = React.useState<Start | null>(null);
  // What the new game window holds. Kept while the page is open, so that the next game is set up alike.
  const [setup, setSetup] = React.useState<GameSetup>(() => ({ seed: randomSeed(), randomStart: false, config: DEFAULT_CONFIG }));
  const [setupOpen, setSetupOpen] = React.useState(false);
  React.useEffect(() => {
    Promise.all([loadProgram(pvmUrl), loadPlanner()]).then(
      ([program, planner]) => {
        setEngine({ program, planner });
        // Carry on with the saved game, if there is one.
        const save = readSave();
        if (save !== null) {
          setStart({ kind: "load", save, n: 0 });
          setGameSeed(save.seed);
        }
      },
      (e: unknown) => setLoadError(String(e))
    );
  }, []);

  // The game menu (new games, and the settings), collapsed unless opened.
  const [menuOpen, setMenuOpen] = React.useState(false);
  // The seed of the game being played, shown in the status (unknown for games saved before it was kept).
  const [gameSeed, setGameSeed] = React.useState<string | undefined>(undefined);
  const begin = ({ seed, randomStart, config }: GameSetup) => {
    setGameSeed(seed);
    setSetupOpen(false);
    setStart((s) => ({ kind: "new", seed, random: randomStart, config, n: (s?.n ?? 0) + 1 }));
  };
  // Whether the rules tooltips show (a setting in the menu, kept between visits).
  const [tooltips, setTooltips] = React.useState(() => localStorage.getItem(TOOLTIPS_KEY) !== "off");
  const autoCollect = React.useRef(true);
  const game = useGame(engine, start, autoCollect);
  const { view } = game;

  // Loading a game from a file (in the game menu).
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [loadNote, setLoadNote] = React.useState<string | null>(null);
  const loadFile = async (file: File) => {
    const loaded = parseGameFile(await file.text());
    if ("error" in loaded) {
      setLoadNote(loaded.error);
      return;
    }
    setLoadNote(null);
    setGameSeed(loaded.save.seed);
    setMenuOpen(false);
    setStart((s) => ({ kind: "load", save: loaded.save, n: (s?.n ?? 0) + 1 }));
  };

  // Replays the game from a row of the log, and then goes on from where it was.
  const replayFrom = (at: number) => {
    const save = game.snapshot();
    const seed = save?.seed ?? gameSeed;
    if (save === null || seed === undefined) return;
    setStart((s) => ({ kind: "replay", seed, save, from: at, snapshot: game.snapshotFor(at), n: (s?.n ?? 0) + 1 }));
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // (Not while the new game window is open: there it undoes typing.)
      if (e.key === "z" && (e.ctrlKey || e.metaKey) && game.canUndo && !setupOpen) {
        e.preventDefault();
        game.undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game, setupOpen]);

  return (
    <div className={tooltips ? "app" : "app noTooltips"} style={{ display: "flex", flexDirection: "column" }}>
      <div className="controlPanel">
        <div style={{ position: "relative" }}>
          <button onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}>
            ☰ Game {menuOpen ? "▴" : "▾"}
          </button>
          {/* Collapsed, the menu stays mounted (hidden), so its inputs keep their state. */}
          <div className="menu" data-testid="menu" hidden={!menuOpen}>
            <div>
              <button
                disabled={engine === null}
                onClick={() => {
                  // Each time the window is opened the seed box gets a new random seed (so that a game
                  // started without touching it is a random one).
                  setSetup((s) => ({ ...s, seed: randomSeed() }));
                  setMenuOpen(false);
                  setSetupOpen(true);
                }}
              >
                🐉 New game…
              </button>
            </div>
            <div>
              <input
                id="autoplay"
                type="checkbox"
                checked={game.autoplay}
                disabled={engine === null || game.ended !== null}
                onChange={(e) => game.setAutoplay(e.target.checked)}
              />
              <label htmlFor="autoplay">🤖 let the bot play</label>
            </div>
            <div>
              <input
                id="autocollectGoods"
                type="checkbox"
                defaultChecked={true}
                onChange={(e) => game.setAutoCollect(e.target.checked)}
              />
              <label htmlFor="autocollectGoods">autocollect goods</label>
            </div>
            <div>
              <input
                id="showTooltips"
                type="checkbox"
                checked={tooltips}
                onChange={(e) => {
                  setTooltips(e.target.checked);
                  localStorage.setItem(TOOLTIPS_KEY, e.target.checked ? "on" : "off");
                }}
              />
              <label htmlFor="showTooltips">show tooltips</label>
            </div>
            <div>
              <button
                disabled={view === null}
                title="Downloads the game so far (its whole history, and how it ended) as a JSON file."
                onClick={() => downloadExport(buildExport({ view, ended: game.ended, seed: gameSeed }))}
              >
                💾 Export this game
              </button>
            </div>
            <div>
              <input
                ref={fileInput}
                type="file"
                accept="application/json,.json"
                hidden
                data-testid="loadFile"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void loadFile(file);
                }}
              />
              <button disabled={engine === null} onClick={() => fileInput.current?.click()}>
                📂 Load a game…
              </button>
              {loadNote && <div className="loadNote">{loadNote}</div>}
            </div>
          </div>
        </div>
        <div>
          <button disabled={!game.atTurn || game.autoplay} onClick={game.askHint}>
            💡 Hint
          </button>
          <button disabled={!game.botCanAct || game.autoplay} onClick={game.botStep}>
            🤖 Bot: play one action
          </button>
          <button disabled={!game.canUndo} onClick={game.undo}>
            Undo (ctrl + z)
          </button>
          {game.replaying && <button onClick={game.skipReplay}>⏭ Skip to the last move</button>}
        </div>
        <div data-testid="status">
          {engine === null
            ? (loadError ?? "loading the game…")
            : view
              ? `turn ${view.turn}${gameSeed !== undefined ? ` · seed "${gameSeed}"` : ""}${game.replaying ? " · replaying" : ""}`
              : ""}
        </div>
      </div>
      {/* As in the earlier version: this container keeps the row below within the window (a flex item
          that scrolls can shrink below its content), so a long log scrolls inside its own column. */}
      <div className="game" style={{ flexGrow: 1, overflowY: "auto", display: "flex", flexDirection: "column" }}>
        {/* minHeight 0: the row keeps the height it's given, so the log and the side panels scroll in
            their own columns while the board stays where it is. */}
        <div style={{ display: "flex", overflowY: "clip", flexGrow: 1, minHeight: 0 }}>
          <PromptPanel log={game.log} ask={game.ask} ended={game.ended} error={game.error} note={game.note} onReplay={game.replaying || gameSeed === undefined ? null : replayFrom} />
          <Board
            world={game.world}
            turn={view?.turn ?? 0}
            pos={view?.pos ?? null}
            artifacts={view?.character.artifacts ?? []}
            config={game.config}
            lastVisitedCave={view?.lastVisitedCave}
            ask={game.ask}
            hint={game.hint && { action: actionPos(game.hint.action), target: game.hint.target }}
          />
          <div style={{ width: "20%", height: "100%", overflowY: "auto" }}>
            {view && (
              <>
                <RecipesWidget recipes={view.recipes} generator={view.recipeGenerator} />
                <LostPagesWidget lostPages={view.lostPages} />
                <InventoryWidget character={view.character} config={view.config} />
                <SkillsWidget skills={view.character.skills} config={view.config} />
              </>
            )}
          </div>
        </div>
      </div>
      {setupOpen && <NewGameDialog setup={setup} onChange={setSetup} onStart={() => begin(setup)} onClose={() => setSetupOpen(false)} />}
      <Tooltips enabled={tooltips} />
    </div>
  );
}
