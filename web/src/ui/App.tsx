import React from "react";
import { loadProgram, type ParProgram } from "../engine/par";
import Board from "./Board";
import PromptPanel from "./PromptPanel";
import { useGame } from "./useGame";
import { InventoryWidget, LostPagesWidget, RecipesWidget, SkillsWidget } from "./widgets";

export default function App() {
  const [program, setProgram] = React.useState<ParProgram | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  React.useEffect(() => {
    loadProgram(`${import.meta.env.BASE_URL}dragon.pvm`).then(setProgram, (e: unknown) => setLoadError(String(e)));
  }, []);

  const [seedInput, setSeedInput] = React.useState("rng seed");
  const [start, setStart] = React.useState<{ seed: string; n: number } | null>(null);
  const begin = (seed: string) => setStart((s) => ({ seed, n: (s?.n ?? 0) + 1 }));
  const game = useGame(program, start);
  const { view } = game;

  return (
    <div className="app" style={{ display: "flex", flexDirection: "column", height: "95vh" }}>
      <div className="controlPanel">
        <div>
          <input id="seedInput" value={seedInput} onChange={(e) => setSeedInput(e.target.value)} />
          <button disabled={program === null} onClick={() => begin(seedInput)}>
            Start game with specified random seed
          </button>
          <button
            disabled={program === null}
            onClick={() => {
              const seed = `${Math.floor(Math.random() * 1_000_000_000)}`;
              setSeedInput(seed);
              begin(seed);
            }}
          >
            Start game with random random seed
          </button>
        </div>
        <div>{program === null ? (loadError ?? "loading the game…") : view ? `turn ${view.turn}` : ""}</div>
      </div>
      <div style={{ display: "flex", overflowY: "clip", flexGrow: 1 }}>
        <div style={{ width: "40%", height: "100%", overflowY: "auto" }}>
          <PromptPanel log={game.log} ask={game.ask} ended={game.ended} error={game.error} />
        </div>
        <Board
          world={game.world}
          turn={view?.turn ?? 0}
          pos={view?.pos ?? null}
          artifacts={view?.character.artifacts ?? []}
          lastVisitedCave={view?.lastVisitedCave}
          ask={game.ask}
        />
        <div style={{ width: "40%", height: "100%", overflowY: "auto" }}>
          {view && (
            <>
              <RecipesWidget recipes={view.recipes} generator={view.recipeGenerator} />
              <LostPagesWidget lostPages={view.lostPages} />
              <InventoryWidget character={view.character} />
              <SkillsWidget skills={view.character.skills} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
