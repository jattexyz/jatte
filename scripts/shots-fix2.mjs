// FIX-2 screenshots of the desk at 1440 and 390: app default, row selected, gap map, planner open, palette,
// plus /history, /status and home; prints horizontal overflow and console errors.  node scripts/shots-fix2.mjs
import fs from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://127.0.0.1:5480";
const OUT = "shots/fix2/";
fs.mkdirSync(OUT + "dom", { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
let problems = 0;
const SHOTS = [
  ["app-default", "/app", async () => {}],
  ["app-row-selected", "/app#NVDA", async (p) => { await p.waitForTimeout(1200); }],
  ["app-gap-map", "/app", async (p) => { await p.locator(".map").scrollIntoViewIfNeeded(); await p.evaluate(() => scrollBy(0, -80)); const t = p.locator(".tile").nth(2); if (await p.evaluate(() => matchMedia("(pointer:fine)").matches)) await t.hover(); }],
  ["app-planner-open", "/app#planner", async (p) => { await p.waitForTimeout(900); }],
  ["app-palette", "/app", async (p) => { await p.keyboard.press("Control+k"); await p.keyboard.type("ns"); await p.waitForTimeout(200); }],
  ["app-chart-hover", "/app#TSLA", async (p) => { await p.waitForTimeout(1200); const c = p.locator(".dchart"); if (await c.count() && await p.evaluate(() => matchMedia("(pointer:fine)").matches)) { const b = await c.boundingBox(); await p.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5); } }],
  ["history", "/history", async () => {}],
  ["status", "/status", async () => {}],
  ["home", "/", async () => {}],
];
for (const [w, h, tag, mobile] of [[1440, 900, "1440", false], [390, 844, "390", true]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  for (const [name, path, act] of SHOTS) {
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push("pageerror " + e.message));
    page.on("console", (m) => { if (m.type() === "error") errs.push("console " + m.text()); });
    page.on("response", (r) => { if (r.status() >= 400) errs.push(`http ${r.status()} ${r.url()}`); });
    await page.goto(BASE + path, { waitUntil: "load" });
    await page.waitForTimeout(name === "home" ? 3500 : 2200);
    await act(page);
    await page.waitForTimeout(500);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.loading !== "lazy").map((i) => i.src));
    await page.screenshot({ path: `${OUT}${name}-${tag}.png` });
    if (["app-default", "history", "status"].includes(name)) {
      await page.screenshot({ path: `${OUT}${name}-${tag}-full.png`, fullPage: true });
      if (tag === "1440") fs.writeFileSync(`${OUT}dom/${name}.html`, await page.content());
    }
    const bad = over > 0 || errs.length || broken.length;
    if (bad) problems++;
    console.log(`${name.padEnd(18)} ${tag.padEnd(5)} overflow ${over}px  errors ${errs.length}  broken-img ${broken.length}${errs.length ? "\n   " + errs.join("\n   ") : ""}${broken.length ? "\n   " + broken.join("\n   ") : ""}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(problems ? `${problems} with problems` : "no overflow, no errors, no broken images");
