// Where one move's time goes, phase by phase. BENCH_SAVE=... npx vitest run bench/phases.test.ts
import { readFileSync } from "node:fs";
import { beforeAll, describe, it } from "vitest";
import { loadProgramSync, type ParProgram } from "../src/engine/par";
import { load, openPick, readView, step } from "../src/engine/protocol";
import { parseGameFile } from "../src/ui/loadGame";

const file = process.env.BENCH_SAVE;
let program: ParProgram;
beforeAll(() => {
  program = loadProgramSync(
    readFileSync(new URL("../src/engine/host/dragon_host_bg.wasm", import.meta.url)),
    readFileSync(new URL("../src/engine/dragon.pvm", import.meta.url))
  );
});
const now = () => performance.now();
const w = (s: string) => process.stderr.write(s + "\n");

describe.skipIf(!file)("phases", () => {
  it("one move at a time", async () => {
    const parsed = parseGameFile(readFileSync(file!, "utf8"));
    if (!("save" in parsed)) throw new Error(parsed.error);
    let game = load(program, parsed.save.state);
    for (let i = 0; i < 8; i++) {
      const T: Record<string, number> = {};
      let t = now();
      const lap = (k: string) => { const n = now(); T[k] = n - t; t = n; };
      const s = await step(game);
      if (s.kind !== "turn") throw new Error("ended");
      lap("step");
      const view = await readView(s.view);
      lap("readView");
      const [, again] = await s.turn.save();
      const s2 = await step(again);
      if (s2.kind !== "turn") throw new Error("ended");
      lap("save+step");
      const open = await openPick(s2.turn.act());
      lap("openPick");
      const a = view.actions.find((x) => x.kind === "move") ?? view.actions[0]!;
      const idx = open.options.findIndex((x) => JSON.stringify(x) === JSON.stringify(a));
      const [, outcome] = await open.take(a);
      lap(`take(#${idx} of ${open.options.length})`);
      const h = await outcome.next();
      lap("outcome");
      if (h.kind !== "moved") throw new Error(h.kind);
      game = h.rest;
      w(`move ${i}: ` + Object.entries(T).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", "));
    }
  }, 600_000);
});
