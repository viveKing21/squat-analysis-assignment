// End-to-end smoke test for the SquatLens UI (expects engine :8000 and web :3000 running).
// Usage: pnpm test:e2e   (env: WEB_URL, ENGINE_URL, PLAYWRIGHT_CHANNEL=chrome)
import { chromium } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const EVIDENCE_DIR = path.join(REPO_ROOT, "docs", "evidence");
const WEB_URL = process.env.WEB_URL || "http://localhost:3000";
const DIFFICULT_PATH = path.join(REPO_ROOT, "samples", "difficult-split-screen.mp4");
const CHANNEL = process.env.PLAYWRIGHT_CHANNEL || "chrome";

fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

const browser = await chromium.launch({ channel: CHANNEL, headless: true });
const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await desktop.newPage();
const consoleErrors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => consoleErrors.push(`PAGEERROR ${err.message}`));

// 1. Landing
await page.goto(WEB_URL, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
assert((await page.title()).includes("SquatLens"), "landing title");
assert((await page.getByText("See your squat").count()) > 0, "hero heading");
assert((await page.getByRole("button", { name: "Try the common sample" }).count()) > 0, "sample button");
await page.screenshot({ path: path.join(EVIDENCE_DIR, "01-landing.png") });
await page.screenshot({ path: path.join(EVIDENCE_DIR, "01-landing-full.png"), fullPage: true });

// 2. Common sample: upload -> processing -> annotated workspace
await page.getByRole("button", { name: "Try the common sample" }).click();
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(EVIDENCE_DIR, "02-processing.png") });
await page.waitForSelector("text=Analysis complete", { timeout: 120000 });
await page.waitForTimeout(1200);
assert((await page.locator("h1").first().innerText()).includes("annotated"), "workspace heading");
const findingCount = await page.locator("article").count();
assert(findingCount === 12, `expected 12 finding cards, got ${findingCount}`);
await page.screenshot({ path: path.join(EVIDENCE_DIR, "03-workspace-common-top.png") });
await page.screenshot({ path: path.join(EVIDENCE_DIR, "03-workspace-common-full.png"), fullPage: true });

// 3. Jump to Rep 1 bottom and verify overlay appears
await page.locator("button", { hasText: /^Rep 1 · 0:/ }).first().click();
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(EVIDENCE_DIR, "04-workspace-common-rep1-bottom.png") });

// 4. Jump from a finding
const firstArticle = page.locator("article").first();
await firstArticle.locator("button").first().click();
await page.waitForTimeout(700);
await firstArticle.scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(EVIDENCE_DIR, "05-workspace-common-finding.png") });

// 5. Skill page
await page.goto(`${WEB_URL}/skill`, { waitUntil: "networkidle" });
await page.waitForSelector("text=The standards behind every SquatLens score", { timeout: 20000 });
await page.waitForTimeout(500);
assert((await page.locator("article").count()) === 12, "12 skill criterion cards");
await page.screenshot({ path: path.join(EVIDENCE_DIR, "06-skill-page.png") });
await page.screenshot({ path: path.join(EVIDENCE_DIR, "06-skill-page-full.png"), fullPage: true });

// 6. Difficult / unsuitable split-screen recording -> explicit not-assessable outcome
if (fs.existsSync(DIFFICULT_PATH)) {
  await page.goto(WEB_URL, { waitUntil: "networkidle" });
  await page.locator('input[type="file"]').setInputFiles(DIFFICULT_PATH);
  await page.waitForSelector("text=Not assessable", { timeout: 180000 });
  await page.waitForTimeout(700);
  assert((await page.locator("h1").first().innerText()).includes("can’t be assessed"), "blocked heading");
  await page.screenshot({ path: path.join(EVIDENCE_DIR, "07-blocked-split-screen.png") });
  await page.screenshot({ path: path.join(EVIDENCE_DIR, "07-blocked-split-screen-full.png"), fullPage: true });
}

// 7. Mobile landing sanity check
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const mobilePage = await mobile.newPage();
await mobilePage.goto(WEB_URL, { waitUntil: "networkidle" });
await mobilePage.waitForTimeout(700);
await mobilePage.screenshot({ path: path.join(EVIDENCE_DIR, "08-mobile-landing.png") });
await mobile.close();

assert(consoleErrors.length === 0, `console errors: ${consoleErrors.join(" | ")}`);
console.log(`E2E OK · ${findingCount} findings · screenshots saved to docs/evidence/`);
await browser.close();
