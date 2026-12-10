// Screenshots of every page at 1440 and 390 into shots/, plus horizontal-overflow and JS/console error checks.
// node scripts/shots.mjs [filter]   (needs `npm start`). Home at 1440 is shot at several scroll stops of the story.
import fs from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE || "http://127.0.0.1:5480";
const OUT = new URL(`../${process.env.SHOTS || "shots"}/`, import.meta.url);
fs.mkdirSync(OUT, { recursive: true });
const only = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const pages = [["home", "/"], ["app", "/app#NVDA"], ["history", "/history"], ["docs", "/docs"], ["status", "/status"], ["feed", "/feed"], ["404", "/nope"]];
let problems = 0;
for (const [w, h, tag, mobile] of [[1440, 900, "1440", false], [390, 844, "390", true]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  for (const [name, path] of pages) {
    if (only && !name.includes(only)) continue;
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push("pageerror " + e.message));
    page.on("console", (m) => { if (m.type() === "error" && !(name === "404" && /status of 404/.test(m.text()))) errs.push("console " + m.text()); });
    page.on("load", async () => {});
    page.on("response", (r) => { if (r.status() >= 400 && !(name === "404" && r.url().endsWith("/nope"))) errs.push(`http ${r.status()} ${r.url()}`); });
    await page.goto(BASE + path, { waitUntil: "load" });
    await page.waitForTimeout(name === "home" ? 4500 : 2500);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (name === "home" && !mobile) {
      const total = await page.evaluate(() => document.querySelector(".story").offsetHeight - innerHeight);
      for (const f of [0, 0.12, 0.25, 0.36, 0.45, 0.55, 0.66, 0.76, 0.86, 0.97]) {
        await page.evaluate((y) => { (window.lenis ? window.lenis.scrollTo(y, { immediate: true }) : scrollTo(0, y)); }, Math.round(total * f));
        await page.waitForTimeout(900);
        await page.screenshot({ path: new URL(`home-${tag}-story-${String(Math.round(f * 100)).padStart(2, "0")}.png`, OUT).pathname.slice(1) });
      }
      await page.evaluate(() => (window.lenis ? window.lenis.scrollTo(0, { immediate: true }) : scrollTo(0, 0)));
      await page.waitForTimeout(400);
    }
    // reveal everything for the full-page shot
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += innerHeight * 0.8) { (window.lenis ? window.lenis.scrollTo(y, { immediate: true }) : scrollTo(0, y)); await new Promise((r) => setTimeout(r, 120)); }
      (window.lenis ? window.lenis.scrollTo(0, { immediate: true }) : scrollTo(0, 0));
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: new URL(`${name}-${tag}.png`, OUT).pathname.slice(1), fullPage: true });
    fs.mkdirSync(new URL("dom/", OUT), { recursive: true });
    if (!mobile) fs.writeFileSync(new URL(`dom/${name}.html`, OUT), await page.content());
    console.log(`${name.padEnd(8)} ${tag}  overflow ${over}px  errors ${errs.length}${errs.length ? "\n   " + errs.join("\n   ") : ""}`);
    problems += errs.length + (over > 0 ? 1 : 0);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(problems ? `PROBLEMS: ${problems}` : "no overflow, no errors");
