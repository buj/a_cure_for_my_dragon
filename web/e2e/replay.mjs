// End-to-end test of replaying and loading, against a running build: `npm run build && npx vite preview
// --port 4173`, then `node e2e/replay.mjs` (needs Playwright; `NODE_PATH=$(npm root -g)` for a global install).
// Plays a few actions (a move, a move, a village visit that rolls for a page), then plays the game again
// from the first move through the log's button; skips to the last move and carries on playing. Then exports
// the game and loads the file in a fresh page, and tries a file from other rules.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.env.URL ?? "http://127.0.0.1:4173/";
const browser = await chromium.launch();
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1600, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

const check = (ok, what) => {
  if (!ok) throw new Error(`failed: ${what}`);
  console.log(`${what}: ok`);
};
async function hex(p, x, y) {
  return p.evaluate(([x, y]) => {
    const svg = document.querySelector("[data-testid=board]");
    const q = svg.createSVGPoint();
    q.x = 645 + 42.9375 * x - 21.375 * y;
    q.y = 77 + 37.3125 * y;
    const s = q.matrixTransform(svg.getScreenCTM());
    return { x: s.x, y: s.y };
  }, [x, y]);
}
async function press(p, x, y, ms = 50) {
  const h = await hex(p, x, y);
  await p.mouse.move(h.x, h.y);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  await p.mouse.up();
}
const expectText = (p, text) => p.getByTestId("prompt-panel").getByText(text, { exact: false }).first().waitFor({ timeout: 20000 });
const status = (p) => p.getByTestId("status").innerText();
async function openMenu(p) {
  if (await p.getByTestId("menu").isHidden()) await p.getByText("☰ Game").click();
}

// The log is collapsed by default; the tests read all of it.
const expandLog = async (p) => {
  const t = p.getByTestId("log-toggle");
  await t.waitFor();
  if ((await t.getAttribute("aria-expanded")) === "false") await t.click();
};
await page.goto(url);
await expandLog(page);
await page.getByText("☰ Game").waitFor();
await openMenu(page);
const newGame = page.getByRole("button", { name: /New game/ });
await newGame.and(page.locator(":enabled")).waitFor({ timeout: 30000 });
await newGame.click();
const startButton = page.getByRole("button", { name: "Start game" });
await page.fill("#seedInput", "replay e2e");
await startButton.click();
await expectText(page, "Choose your starting point");
await press(page, -5, 0);
await expectText(page, "Place the beehive");
await press(page, 0, 5);
await expectText(page, "Place the lily pond");
await press(page, -3, 2);
await expectText(page, "Place the mushroom farm");
await press(page, -8, 3);
await expectText(page, "Turn 0");
await press(page, -4, 1);
await expectText(page, "Turn 1");
await press(page, -3, 0);
await expectText(page, "Turn 2");
await press(page, -2, 0, 400);
await expectText(page, "has the page");
const before = await status(page);
check(before.includes("turn 2"), "played to turn 2 with a page revealed");
const village = await page.evaluate(() => document.querySelectorAll(".villagePage").length);

// Replay from the first move, by the button on its log row.
const row = page.locator(".logRow", { hasText: "Moved to (-4, 1)." });
await row.hover();
await row.locator(".replayFrom").click();
await page.getByText("⏭ Skip to the last move").waitFor({ timeout: 20000 });
check((await status(page)).includes("replaying"), "the replay is on (and says so)");
await page.getByText("⏭ Skip to the last move").click();
// Back at the last move: playing again, the board and the log as they were.
await page.waitForFunction(() => !document.querySelector("[data-testid=status]").textContent.includes("replaying"), null, { timeout: 60000 });
await expectText(page, "Turn 2: click a hex");
check((await status(page)) === before, "the replay ends where the game was");
check((await page.evaluate(() => document.querySelectorAll(".villagePage").length)) === village, "with the page the village had");
const log = await page.getByTestId("prompt-panel").innerText();
check(log.includes("Moved to (-4, 1).") && log.includes("has the page"), "and its log");

// Playing goes on.
// (A move to the first hex the board offers.)
const offered = await page.locator('[data-testid=board] circle[fill="#008800"]').first().boundingBox();
await page.mouse.move(offered.x + offered.width / 2, offered.y + offered.height / 2);
await page.mouse.down();
await page.waitForTimeout(50);
await page.mouse.up();
await expectText(page, "Turn 3");
check((await status(page)).includes("turn 3"), "the game goes on after the replay");

// Export, and load the file in a fresh page.
await openMenu(page);
const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Export this game/ }).click()]);
const file = path.join(os.tmpdir(), download.suggestedFilename());
await download.saveAs(file);
const exported = JSON.parse(fs.readFileSync(file, "utf8"));
check(exported.rulesVersion === 1 && exported.history.length > 4, "the export is stamped with the rules version");

const other = await context.newPage();
other.on("console", (m) => m.type() === "error" && errors.push(m.text()));
other.on("pageerror", (e) => errors.push(String(e)));
await other.goto(url);
await other.evaluate(() => localStorage.clear());
await other.reload();
await expandLog(other);
await other.getByText("☰ Game").waitFor();
await openMenu(other);
await other.getByRole("button", { name: /Load a game/ }).and(other.locator(":enabled")).waitFor({ timeout: 30000 });
await other.getByTestId("loadFile").setInputFiles(file);
await other.getByTestId("status").getByText(/turn \d+ · seed "replay e2e"/).waitFor({ timeout: 30000 });
const loaded = await status(other);
check(loaded.startsWith("turn "), `the file loads (${loaded})`);
// And it can be replayed from its log.
const loadedRow = other.locator(".logRow", { hasText: "Moved to (-4, 1)." });
await loadedRow.hover();
await loadedRow.locator(".replayFrom").click();
await other.getByText("⏭ Skip to the last move").waitFor({ timeout: 20000 });
await other.getByText("⏭ Skip to the last move").click();
await other.waitForFunction(() => !document.querySelector("[data-testid=status]").textContent.includes("replaying"), null, { timeout: 60000 });
check((await status(other)) === loaded, "the loaded game replays to where it was");

// A file from other rules is refused, and the game stays as it is.
const bad = path.join(os.tmpdir(), "other-rules.json");
fs.writeFileSync(bad, JSON.stringify({ ...exported, rulesVersion: 999 }));
await openMenu(other);
await other.getByTestId("loadFile").setInputFiles(bad);
await other.getByText("another version of the rules").waitFor({ timeout: 10000 });
check((await status(other)) === loaded, "a file from other rules is refused");

check(errors.length === 0, `no console errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await browser.close();
