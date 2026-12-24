// End-to-end test of the bot in the browser, against a running build (see smoke.mjs for how).
// Lets the bot set up a game (with its action button, then with the "let the bot play" checkbox), asks for a hint, lets the bot play single actions, then lets it play on
// its own for a while, and undoes its last action.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");

const url = process.env.URL ?? "http://127.0.0.1:4173/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

function check(ok, what) {
  if (!ok) throw new Error(`failed: ${what}`);
  console.log(`${what}: ok`);
}

const turn = async () => Number((await page.getByTestId("status").textContent()).split(" ")[1]);
// New games and the settings are in the game menu, collapsed unless opened.
async function openMenu() {
  if (await page.getByTestId("menu").isHidden()) await page.getByText("☰ Game").click();
}
// The seed, the random start and the start button are in the new game window.
async function openNewGame() {
  await openMenu();
  await page.getByRole("button", { name: /New game/ }).click();
}
const logText = () => page.getByTestId("prompt-panel").textContent();

// The log is collapsed by default; the tests read all of it.
const expandLog = async (p) => {
  const t = p.getByTestId("log-toggle");
  await t.waitFor();
  if ((await t.getAttribute("aria-expanded")) === "false") await t.click();
};
await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await expandLog(page);
await openNewGame();
await page.locator("#seedInput").fill("bot e2e");
await page.getByRole("button", { name: "Start game" }).click();
// The bot's action button sets up the game, one step at a time.
const botButton = page.getByText("🤖 Bot: play one action");
for (let i = 0; i < 4; i++) {
  await botButton.and(page.locator(":enabled")).waitFor();
  await botButton.click();
}
await page.getByTestId("status").getByText('turn 0 · seed "bot e2e"', { exact: true }).waitFor();
check((await logText()).includes("Choose your starting point"), "the bot sets up");

await page.getByText("💡 Hint").click();
await page.getByTestId("hint").waitFor();
check(await page.getByTestId("hint").isVisible(), "a hint, on the board");

let t0 = Date.now();
for (let i = 0; i < 5; i++) {
  const before = await page.getByTestId("prompt-panel").locator(".historyEntry").count();
  await page.getByText("🤖 Bot: play one action").click();
  await page.waitForFunction(
    (n) => document.querySelectorAll("[data-testid=prompt-panel] .historyEntry").length > n,
    before
  );
  await page.getByText("🤖 Bot: play one action").and(page.locator(":enabled")).waitFor();
}
console.log(`5 bot actions: ${Date.now() - t0} ms`);
check((await logText()).includes("🤖"), "the bot's actions are logged");

await openMenu();
await page.locator("#autoplay").check();
t0 = Date.now();
await page.waitForFunction(() => Number(document.querySelector("[data-testid=status]").textContent.split(" ")[1]) >= 12, null, { timeout: 120_000 });
console.log(`autoplay to turn 12: ${Date.now() - t0} ms`);
await page.locator("#autoplay").uncheck();
await page.getByText("🤖 Bot: play one action").and(page.locator(":enabled")).waitFor();
const at = await turn();
await page.getByText("Undo (ctrl + z)").click();
await page.waitForFunction((n) => Number(document.querySelector("[data-testid=status]").textContent.split(" ")[1]) < n, at);
check((await turn()) < at, "the bot's action can be undone");

// A random start: no setup to play, and the same seed gives the same game.
const startRandom = async () => {
  await openNewGame();
  await page.locator("#seedInput").fill("random e2e");
  await page.locator("#randomStart").check();
  await page.getByRole("button", { name: "Start game" }).click();
  await page.getByTestId("status").getByText('turn 0 · seed "random e2e"', { exact: true }).waitFor();
  return page.getByTestId("board").innerHTML().catch(() => page.content());
};
const first = await startRandom();
check((await logText()).includes("Choose your starting point"), "a random start plays the setup by itself");
check((await startRandom()) === first, "the same seed gives the same random start");

await page.screenshot({ path: process.env.SHOT ?? "e2e-bot.png" });
check(errors.length === 0, `no console errors ${errors.join("; ")}`);
await browser.close();
