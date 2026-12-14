// End-to-end smoke test against a running build: `npm run build && npx vite preview --port 4173`, then
// `node e2e/smoke.mjs` (needs Playwright; `NODE_PATH=$(npm root -g)` for a global install).
// Plays the start of a game: setup on the board, a move (which auto-collects at the lily pond next to
// it), another move, and a long press on a village (which reveals its first page). Then undoes the
// village visit, and reloads the page: the saved game carries on where it was.
import { createRequire } from "node:module";

// `require` honours NODE_PATH, so a global Playwright install works too.
const { chromium } = createRequire(import.meta.url)("playwright");

const url = process.env.URL ?? "http://127.0.0.1:4173/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

// The screen point of a hex's centre, using the board's own geometry (Board.tsx).
async function hex(x, y) {
  return page.evaluate(([x, y]) => {
    const svg = document.querySelector("[data-testid=board]");
    const p = svg.createSVGPoint();
    p.x = 645 + 42.9375 * x - 21.375 * y;
    p.y = 77 + 37.3125 * y;
    const s = p.matrixTransform(svg.getScreenCTM());
    return { x: s.x, y: s.y };
  }, [x, y]);
}

async function press(x, y, ms = 50) {
  const p = await hex(x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

async function expectText(text) {
  await page.getByTestId("prompt-panel").getByText(text, { exact: false }).first().waitFor({ timeout: 15000 });
}

// New games and the settings are in the game menu, collapsed unless opened.
async function openMenu() {
  if (await page.getByTestId("menu").isHidden()) await page.getByText("☰ Game").click();
}

const t0 = Date.now();
// The log is collapsed by default; the tests read all of it.
const expandLog = async (p) => {
  const t = p.getByTestId("log-toggle");
  await t.waitFor();
  if ((await t.getAttribute("aria-expanded")) === "false") await t.click();
};
await page.goto(url);
await expandLog(page);
await page.getByText("☰ Game").waitFor();
await openMenu();
await page.getByRole("button", { name: "Start game" }).and(page.locator(":enabled")).waitFor({ timeout: 30000 });
console.log(`loaded in ${Date.now() - t0} ms`);
await page.fill("#seedInput", "e2e");
await page.getByRole("button", { name: "Start game" }).click();

await expectText("Choose your starting point");
await press(-5, 0);
await expectText("Place the beehive");
await press(0, 5);
await expectText("Place the lily pond");
await press(-3, 2);
await expectText("Place the mushroom farm");
await press(-8, 3);
await expectText("Turn 0");

await press(-4, 1);
await expectText("Turn 1");
await page.getByTestId("status").getByText('turn 1 · seed "e2e"', { exact: true }).waitFor();
if (await page.getByTestId("menu").isVisible()) throw new Error("starting a game should close the menu");

// Next to the lily pond: automatic collecting fills up on water lilies.
await page.locator(".inventory").getByText("🌺: ☐☐").waitFor();

// Two steps to (-3, 0), next to the village at (-2, 0); a long press there visits it.
await press(-3, 0);
await expectText("Turn 2");
await press(-2, 0, 400);
await expectText("has the page");

const villageHas = () => page.evaluate(() => document.querySelectorAll(".villagePage").length);
if ((await villageHas()) !== 1) throw new Error("the village should show its page");

// The log records each question with its answer, each action, and each new turn.
const logText = () => page.getByTestId("prompt-panel").innerText();
for (const line of ["❓ Choose your starting point (one of the banners). ➜ (-5, 0)", "— Turn 1 —", "Moved to (-4, 1).", "— Turn 2 —", "has the page"]) {
  if (!(await logText()).includes(line)) throw new Error(`the log should have: ${line}`);
}
console.log("questions, answers and turns in the log: ok");

// Undo the village visit (ctrl + z): the page and its log line are gone again.
await page.keyboard.press("Control+z");
await page.waitForFunction(() => document.querySelectorAll(".villagePage").length === 0);
if ((await logText()).includes("has the page")) {
  throw new Error("undo should cut the log back");
}

// Reload: the saved game carries on at turn 2, with its log.
await page.reload();
await expandLog(page);
await page.getByTestId("status").getByText('turn 2 · seed "e2e"', { exact: true }).waitFor({ timeout: 30000 });
await expectText("Turn 2");
await expectText("❓ Choose your starting point (one of the banners). ➜ (-5, 0)");
if ((await page.locator("#seedInput").inputValue()) !== "e2e") throw new Error("the seed box should show the game's seed");
if ((await logText()).split("— Turn 2 —").length !== 2) throw new Error("a reload shouldn't mark the turn again");
console.log("undo and reload (with the seed in the seed box): ok");

const log = await page.getByTestId("prompt-panel").innerText();
console.log(log.split("\n").filter(Boolean).slice(-4).join("\n"));
console.log(errors.length === 0 ? "no console errors" : `console errors:\n${errors.join("\n")}`);
await page.screenshot({ path: process.env.SHOT ?? "e2e-smoke.png" });
await browser.close();
if (errors.length > 0) process.exit(1);
