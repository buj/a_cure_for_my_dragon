// Plays whole games with the bot, in Node, and says how each ended. Needs `npm run engine` first.
//   npm run bot -- [first seed] [one after the last] [random]      (0 to 40 if not given; one process per core)
// The bot sets up the games itself, or with "random" they have a random start, as in the app.
import { fork } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const [first, end] = [Number(process.argv[2] ?? 0), Number(process.argv[3] ?? 40)];
const random = process.argv[4] === "random";

if (process.send) {
  const vite = await createServer({
    root: fileURLToPath(new URL("..", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: "custom",
    logLevel: "error",
  });
  const { botSetUp, loadEngineSync, playOut, randomStart } = await vite.ssrLoadModule("/src/bot/games.ts");
  const { Bot } = await vite.ssrLoadModule("/src/bot/bot.ts");
  const { program, planner } = loadEngineSync();
  process.on("message", async (seed) => {
    const bot = new Bot(planner);
    const started = performance.now();
    const game = await (random ? randomStart(program, String(seed)) : botSetUp(program, bot, String(seed)));
    const ended = await playOut(bot, game);
    process.send({ seed, ...ended, ms: performance.now() - started });
  });
  process.send("ready");
} else {
  let next = first;
  const results = [];
  const workers = Array.from({ length: Math.min(availableParallelism(), end - first) }, () => {
    const worker = fork(fileURLToPath(import.meta.url), process.argv.slice(2));
    worker.on("message", (m) => {
      if (m !== "ready") {
        results.push(m);
        console.log(`seed ${m.seed}: ${m.kind} on turn ${m.turn} (${(m.ms / 1000).toFixed(1)} s)`);
      }
      if (next < end) worker.send(next++);
      else worker.kill();
    });
    return new Promise((resolve) => worker.on("exit", resolve));
  });
  await Promise.all(workers);
  const won = results.filter((r) => r.kind === "won");
  const by = (turn) => won.filter((r) => r.turn <= turn).length;
  const average = won.reduce((sum, r) => sum + r.turn, 0) / Math.max(1, won.length);
  console.log(`won ${won.length} of ${end - first} (${by(80)} by turn 80, ${by(70)} by turn 70), on turn ${average.toFixed(1)} on average`);
  if (results.length < end - first) process.exitCode = 1;
}
