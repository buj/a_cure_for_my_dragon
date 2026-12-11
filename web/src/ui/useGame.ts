// Runs the driver for one game and turns its requests into React state.
import React from "react";
import type { GameView, World } from "../engine/model";
import type { ParProgram } from "../engine/par";
import { play } from "./driver";
import type { Answer, Ask, AskSpec, Bridge } from "./prompts";

export type GameUi = {
  world: World | null;
  view: GameView | null;
  ask: Ask | null;
  log: string[];
  ended: "won" | "deadEnd" | null;
  error: string | null;
};

const empty: GameUi = { world: null, view: null, ask: null, log: [], ended: null, error: null };

// `start` identifies a game: a new value starts a new game with its seed.
export function useGame(program: ParProgram | null, start: { seed: string; n: number } | null): GameUi {
  const [ui, setUi] = React.useState<GameUi>(empty);

  React.useEffect(() => {
    if (program === null || start === null) return;
    // Updates from a game that was replaced (or from React's double effects in dev) are ignored.
    let live = true;
    const update = (f: (u: GameUi) => GameUi) => {
      if (live) setUi(f);
    };
    setUi(empty);
    const bridge: Bridge = {
      board: (world) => update((u) => ({ ...u, world })),
      show: (view) => update((u) => ({ ...u, view, world: view.world })),
      log: (line) => update((u) => ({ ...u, log: [...u.log, line] })),
      over: (ended) => update((u) => ({ ...u, ended, ask: null })),
      ask: <S extends AskSpec>(spec: S) =>
        new Promise<Answer<S>>((resolve) => {
          const answer = (value: unknown) => {
            update((u) => ({ ...u, ask: null }));
            resolve(value as Answer<S>);
          };
          update((u) => ({ ...u, ask: { ...spec, answer } as Ask }));
        }),
    };
    play(program, start.seed, bridge).catch((e: unknown) => {
      console.error(e);
      update((u) => ({ ...u, error: String(e) }));
    });
    return () => {
      live = false;
    };
  }, [program, start]);

  return ui;
}
