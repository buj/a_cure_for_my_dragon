// Timing of moves and replay in Node against the compiled engine (`npm run engine` first):
//   BENCH_SAVE=/path/to/export-or-save.json npx vitest run bench/bench.test.ts
// Not part of the normal test run (it does nothing without BENCH_SAVE).
import { readFileSync } from "node:fs";
import { beforeAll, describe, it } from "vitest";
import { gameView } from "../src/engine/data";
import { loadProgramSync, type ParProgram } from "../src/engine/par";
import { load, step } from "../src/engine/protocol";
import { replay, resume } from "../src/ui/driver";
import { parseGameFile } from "../src/ui/loadGame";
import type { AskSpec, Bridge } from "../src/ui/prompts";

const file = process.env.BENCH_SAVE;
let program: ParProgram;
beforeAll(() => {
  program = loadProgramSync(
    readFileSync(new URL("../src/engine/host/dragon_host_bg.wasm", import.meta.url)),
    readFileSync(new URL("../src/engine/dragon.pvm", import.meta.url))
  );
});

const now = () => performance.now();

function bridge(over: Partial<Bridge>): Bridge {
  const b: Bridge = {
    board() {}, setup() {}, show() {}, botActs() {}, over() {}, checkpoint() {}, rewind() {}, saved() {}, savedEnded() {},
    autoCollect: () => true, hint() {}, snapshot() {}, replayPause: async () => true, endReplay() {},
    ask: async () => { throw new Error("unexpected ask"); },
    ...over,
  };
  return b;
}

describe.skipIf(!file)("timing", () => {
  it("moves and replay", async () => {
    const parsed = parseGameFile(readFileSync(file!, "utf8"));
    if (!("save" in parsed)) throw new Error(parsed.error);
    const { save } = parsed;
    const seed = save.seed ?? "";
    const out: string[] = [];
    const log = (s: string) => { out.push(s); process.stderr.write(s + "\n"); };

    // --- load + first view
    let t = now();
    const game = load(program, save.state);
    const s = await step(game);
    const tStep = now() - t;
    t = now();
    const raw = await s.view.read();
    const tRead = now() - t;
    t = now();
    const view = gameView(raw);
    const tDecode = now() - t;
    log(`load+step ${tStep.toFixed(0)} ms; view.read ${tRead.toFixed(0)} ms; decode ${tDecode.toFixed(0)} ms; history ${view.history.length} events`);

    // --- moves: play N moves through the driver, timing from the answer to the next ask
    const N = Number(process.env.BENCH_MOVES ?? 8);
    const moveTimes: number[] = [];
    let answeredAt = 0;
    let count = 0;
    let stop!: () => void;
    const done = new Promise<void>((r) => (stop = r));
    resume(program, save.state, undefined, bridge({
      ask: (async (spec: AskSpec) => {
        if (spec.kind !== "action") throw new Error("unexpected " + spec.kind);
        if (answeredAt) moveTimes.push(now() - answeredAt);
        if (count++ >= N) { stop(); return new Promise(() => {}); }
        const a = spec.actions.find((x) => x.kind === "move") ?? spec.actions[0]!;
        answeredAt = now();
        return { kind: "action", action: a };
      }) as Bridge["ask"],
    })).catch((e) => { throw e; });
    await done;
    log(`moves (answer -> next question), ms: ${moveTimes.map((x) => x.toFixed(0)).join(" ")}`);

    // --- replay from the beginning, with no pauses (BENCH_REPLAY_STEPS steps at most)
    const maxSteps = Number(process.env.BENCH_REPLAY_STEPS ?? 1e9);
    t = now();
    let shows = 0;
    let last = t;
    const stepTimes: number[] = [];
    await replay(program, seed, save.state, save.ended, 0, undefined, bridge({
      show() { shows++; stepTimes.push(now() - last); last = now(); },
      replayPause: async () => shows < maxSteps,
      endReplay(note) { log(`replay end: ${note}`); },
      ask: (async () => new Promise(() => {})) as Bridge["ask"],
    }));
    log(`replay from start: ${(now() - t).toFixed(0)} ms, ${shows} steps; per step (ms): ${stepTimes.map((x) => x.toFixed(0)).join(" ")}`);
    console.log("\n" + out.join("\n"));
  }, 3_600_000);
});
