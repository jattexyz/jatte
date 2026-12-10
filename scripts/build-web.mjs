// Builds web/ from web-src/: pages wrapped in the shared head, nav and footer; JS bundled with esbuild (code-split,
// three.js only in the lazy hero chunk); CSS minified; fonts and images copied. node scripts/build-web.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "web-src"), OUT = path.join(ROOT, "web");
const brand = JSON.parse(fs.readFileSync(path.join(ROOT, "brand.json"), "utf8"));
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "fonts"), { recursive: true });

// fonts
const nm = (p) => path.join(ROOT, "node_modules", p);
for (const [from, to] of [
  ["@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2", "newsreader.woff2"],
  ["@fontsource-variable/newsreader/files/newsreader-latin-wght-italic.woff2", "newsreader-italic.woff2"],
  ["@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2", "familjen.woff2"],
  ["@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2", "plex-mono-400.woff2"],
  ["@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2", "plex-mono-500.woff2"],
]) fs.copyFileSync(nm(from), path.join(OUT, "fonts", to));
fs.cpSync(path.join(SRC, "img"), path.join(OUT, "img"), { recursive: true });

// js + css
const js = await esbuild.build({
  entryPoints: ["home", "app", "history", "status", "site"].map((n) => path.join(SRC, "js", `${n}.js`)),
  bundle: true, splitting: true, format: "esm", minify: true, target: "es2020", outdir: path.join(OUT, "js"),
  entryNames: "[name]-[hash]", chunkNames: "c-[hash]", metafile: true, legalComments: "none",
});
const css = await esbuild.build({ entryPoints: [path.join(SRC, "css", "site.css")], bundle: true, minify: true, outdir: path.join(OUT, "css"), entryNames: "[name]-[hash]", metafile: true, external: ["/fonts/*", "/img/*"] });
const outName = (meta, base) => path.basename(Object.keys(meta.outputs).find((o) => path.basename(o).startsWith(base + "-") && o.endsWith(base === "site" && meta === css.metafile ? ".css" : ".js")));
const cssFile = path.basename(Object.keys(css.metafile.outputs).find((o) => o.endsWith(".css")));
const jsFile = (n) => outName(js.metafile, n);
// inlined: one fewer render-blocking request (the file stays in web/css for reference)
const cssText = fs.readFileSync(path.join(OUT, "css", cssFile), "utf8").trim();

// the mark (FIX-2): the flat parasol rosette, navy on the cream nav, gold on the navy rail (brand/logo/flat)
const mark = () => `<img class="mark" src="/img/brand/mark-navy.svg" width="32" height="32" alt="">`;
// Phosphor icons (light weight), inlined at build time
const icon = (n) => fs.readFileSync(nm(`@phosphor-icons/core/assets/light/${n}-light.svg`), "utf8").replace("<svg ", '<svg aria-hidden="true" focusable="false" ');
const ICONS = `<link rel="icon" href="/img/brand/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/img/brand/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/img/brand/apple-touch-icon.png">`;
const X_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/></svg>`;

const nav = (cur) => `<header class="nav" data-nav><div class="wrap">
  <a class="logo" href="/" aria-label="Jatte home">${mark()}<span>Jatte</span><small>$${brand.ticker}</small></a>
  <nav class="nav-links" aria-label="Main">${[["/app", "Board"], ["/history", "History"], ["/docs", "Docs"], ["/status", "Status"]].map(([h, t]) => `<a href="${h}"${cur === h ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</nav>
  <div class="nav-end">
    <a class="nav-x" href="https://x.com/${brand.x}" target="_blank" rel="noopener" aria-label="Jatte on X">${X_ICON}</a>
    <button class="ca" type="button" data-ca ${brand.ca ? "" : "disabled"} aria-label="${brand.ca ? "Copy contract address" : "Contract address not published yet"}">${brand.ca ? `CA ${brand.ca.slice(0, 6)}…${brand.ca.slice(-4)} <span>copy</span>` : "CA soon"}</button>
    <a class="btn btn-sm buy" data-buy href="${brand.ca ? "#" : "/docs"}" ${brand.ca ? "" : 'aria-disabled="true" title="Buy link goes live with the contract address"'}>Buy $${brand.ticker}</a>
    <a class="btn btn-sm btn-ink" href="/app">Open App</a>
  </div></div></header>`;

// ---------- the app shell (FIX-2): slim navy rail + top bar with the session clock and search ----------
const RAIL = [["/app", "Board", "squares-four"], ["/app#planner", "Planner", "calculator"], ["/history", "History", "clock-counter-clockwise"], ["/status", "Status", "pulse"], ["/docs", "Docs", "book-open"]];
const rail = (cur) => `<nav class="arail" aria-label="App">
  <a class="rail-mark" href="/" aria-label="Jatte home"><img src="/img/brand/mark-gold.svg" width="40" height="40" alt=""></a>
  <div class="rail-links">${RAIL.map(([h, t, i]) => `<a href="${h}"${cur === h ? ' aria-current="page"' : ""}${h.includes("#") ? " data-rail-planner" : ""}>${icon(i)}<span>${t}</span></a>`).join("")}</div>
  <div class="rail-end">
    <button class="rail-ca" type="button" data-ca ${brand.ca ? `data-ca-value="${brand.ca}"` : "disabled"} aria-label="${brand.ca ? "Copy the $" + brand.ticker + " contract address" : "$" + brand.ticker + " contract address not published yet"}"><b>$${brand.ticker}</b>${brand.ca ? `${brand.ca.slice(0, 6)}<span>copy</span>` : "CA soon"}</button>
    <a class="rail-buy" data-buy href="${brand.ca ? "#" : "/docs"}" ${brand.ca ? "" : 'aria-disabled="true" title="Buy link goes live with the contract address"'}>Buy</a>
  </div>
</nav>`;
const topbar = (title) => `<header class="top" data-top>
  <a class="top-mark" href="/" aria-label="Jatte home"><img src="/img/brand/mark-navy.svg" width="28" height="28" alt=""></a>
  <p class="top-title">${title}</p>
  <div class="clock" aria-live="off">
    <span class="clk-state" data-clk="state">Reading the market</span>
    <span class="clk-open"><span class="clk-k">Next open</span> <b class="num" data-clk="open">-</b> <span data-clk="openAt"></span></span>
    <span class="clk-age"><span class="clk-k">Updated</span> <b class="num" data-clk="age">-</b></span>
  </div>
  <button class="top-search" type="button" data-search-open aria-keyshortcuts="Control+K" aria-label="Search stocks (Ctrl K)">${icon("magnifying-glass")}<span>Search stocks</span><kbd>Ctrl K</kbd></button>
</header>
<dialog class="palette" data-palette aria-label="Search stocks">
  <div class="pal-in">${icon("magnifying-glass")}<label class="sr" for="pal-q">Search stocks</label><input id="pal-q" type="search" placeholder="Ticker or company" autocomplete="off" spellcheck="false" data-pal-q></div>
  <ul class="pal-list" role="listbox" aria-label="Stocks" data-pal-list></ul>
  <p class="pal-foot">Enter opens the stock on the board. Esc closes.</p>
</dialog>`;
const shellFoot = `<footer class="shell-foot"><p>Jatte reads public data and never holds funds. Every time is UTC. Pools can be thin and gaps can run; <a href="/history">the history</a> shows how often. <a href="/api/gaps">/api/gaps</a> <a href="/feed">/feed</a> <a href="https://x.com/${brand.x}" target="_blank" rel="noopener">X @${brand.x}</a></p></footer>`;

const footer = `<footer class="foot"><div class="wrap">
  <p class="foot-line">Next <em>bell</em> in <span data-next-in>-</span>.</p>
  <div class="foot-grid">
    <div><b>Jatte</b><p>${brand.one_liner}</p></div>
    <div><b>Product</b><a href="/app">Gap Board</a><a href="/app#NVDA">Planner</a><a href="/history">History</a><a href="/feed">Feed</a></div>
    <div><b>Data</b><a href="/status">Status</a><a href="/docs">Docs</a><a href="/api/gaps">/api/gaps</a><a href="/docs#limits">Limits</a></div>
    <div><b>$${brand.ticker}</b><a href="https://x.com/${brand.x}" target="_blank" rel="noopener">X @${brand.x}</a><span class="note" data-ca-text>${brand.ca || "CA soon"}</span></div>
  </div>
  <p class="foot-small">Jatte reads public data and never holds funds. Every time on this site is UTC. Pools can be thin and gaps can run; the history page shows how often.</p>
</div></footer>`;

// the layered hero still (desktop: whole painting, layers at their boxes; phones: a window of the painting)
const LJ = JSON.parse(fs.readFileSync(path.join(SRC, "img", "layers", "layers.json"), "utf8"));
const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
function layerHtml(id, alt) {
  const [x, y, w, h] = LJ.hero.layers[id];
  const fullW = Math.round(w * LJ.hero.w), smallW = Math.round(w * 1600);
  // the painting is max(100vw, 194.4vh) wide (P0 in hero-geo.js)
  const sizes = `(min-aspect-ratio: 1944/1000) ${Math.ceil(w * 100)}vw, ${Math.ceil(w * 194.4)}vh`;
  const f = `/img/layers/hero-${id}`;
  const mob = id === "right"
    ? `<source media="(max-width: 899px)" srcset="${BLANK}">`
    : `<source media="(max-width: 899px)" type="image/avif" srcset="${f}-m.avif"><source media="(max-width: 899px)" type="image/webp" srcset="${f}-m.webp">`;
  const pct = (v) => (v * 100).toFixed(3) + "%";
  return `<picture class="ly ly-${id}" style="--x:${pct(x)};--y:${pct(y)};--w:${pct(w)};--h:${pct(h)}">${mob}<source type="image/avif" srcset="${f}-s.avif ${smallW}w, ${f}.avif ${fullW}w" sizes="${sizes}"><img src="${f}-s.webp" srcset="${f}-s.webp ${smallW}w, ${f}.webp ${fullW}w" sizes="${sizes}" alt="${alt}"${id === "back" ? ' fetchpriority="high"' : ""} decoding="async" width="${fullW}" height="${Math.round(h * LJ.hero.h)}"></picture>`;
}
const heroPreload = (() => {
  const w = Math.round(LJ.hero.w), sw = 1600;
  return `<link rel="preload" as="image" type="image/avif" imagesrcset="/img/layers/hero-back-s.avif ${sw}w, /img/layers/hero-back.avif ${w}w" imagesizes="(min-aspect-ratio: 1944/1000) 100vw, 195vh" media="(min-width: 900px)" fetchpriority="high">
<link rel="preload" as="image" type="image/avif" href="/img/layers/hero-back-m.avif" media="(max-width: 899px)" fetchpriority="high">`;
})();

const pagesDir = path.join(SRC, "pages");
for (const f of fs.readdirSync(pagesDir)) {
  const raw = fs.readFileSync(path.join(pagesDir, f), "utf8");
  const meta = Object.fromEntries([...raw.matchAll(/<!-- (\w+): (.*?) -->/g)].map((m) => [m[1], m[2]]));
  const body = raw.replace(/<!-- \w+: .*? -->\n?/g, "").replace(/\{\{LAYER (\w+)\|(.*?)\}\}/g, (_, id, alt) => layerHtml(id, alt));
  const cur = f === "index.html" ? "/" : "/" + f.replace(".html", "");
  const home = meta.class === "home";
  const shell = meta.class === "shell";
  const html = `<!doctype html>
<html lang="en" class="${meta.class}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${meta.title}</title>
<meta name="description" content="${meta.desc}">
<meta name="theme-color" content="#f1efe6">
<meta property="og:title" content="${meta.title}">
<meta property="og:description" content="${meta.desc}">
<meta property="og:image" content="/img/og.jpg">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
${ICONS}
<link rel="preload" href="/fonts/newsreader.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/familjen.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/newsreader-italic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/plex-mono-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/plex-mono-500.woff2" as="font" type="font/woff2" crossorigin>
${home ? heroPreload : ""}
<style>${cssText}</style>
<script>document.documentElement.classList.add("js")</script>
</head>
<body class="${meta.class === "page" ? "page" : shell ? "shell" : ""}">
<a class="skip" href="#main">Skip to content</a>
${shell ? `<div class="app-shell">${rail(cur)}<div class="app-main">${topbar(meta.top || "")}${body}${shellFoot}</div></div>` : `${nav(cur)}
${body}
${footer}`}
<!--BOOT-->
<script type="module" src="/js/${jsFile(meta.js)}"></script>
</body>
</html>
`;
  fs.writeFileSync(path.join(OUT, f), html);
}
fs.writeFileSync(path.join(OUT, "robots.txt"), "User-agent: *\nAllow: /\n");
const sizes = Object.entries(js.metafile.outputs).map(([k, v]) => `${path.basename(k)} ${(v.bytes / 1024).toFixed(1)} KB`).join(", ");
console.log("built web/:", fs.readdirSync(OUT).join(" "), "\njs:", sizes, "\ncss:", cssFile);
