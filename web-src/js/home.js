// Home: live sections (tape, Gap.desk, how-it-works lines, top 8 board, ticker wall, stats) and the hero story.
// Desktop with a capable GPU: Lenis + GSAP ScrollTrigger drive the layered WebGL painting (lazy chunk). Everyone else:
// the sharp layered still (CSS parallax), two crops that fade in, and an SVG line chart from the same data.
import { $, $$, fmt, onData, store, ranked, rows, lastRead, now, reduced, esc, boardRow, BOARD_HEAD, boardOrder, sparks } from "./site.js";

// ---------- live sections ----------
let deskSym = location.hash.slice(1).toUpperCase() || null;
const planCache = new Map();

function tape(d) {
  const r = rows(d);
  if (!r.length) return;
  const items = r.map((x) => `<span class="tape-item"><b>${x.symbol}</b><span>${fmt.px(x.pool.mid)}</span><span class="${fmt.cls(x.gapBps)}">${fmt.bps(x.gapBps)}</span></span>`).join("");
  const t = $("[data-tape]");
  if (t.dataset.sig === items) return;
  t.dataset.sig = items;
  t.innerHTML = items + items.replace(/class="tape-item"/g, 'class="tape-item" aria-hidden="true"');
}

async function planOf(sym) {
  const c = planCache.get(sym);
  if (c && now() - c.at < 30) return c.p;
  const r = await fetch(`/api/plan?sym=${sym}&side=fade&usd=1000`).then((x) => x.json()).catch(() => null);
  planCache.set(sym, { at: now(), p: r });
  return r;
}

function setD(k, v, cls) { const e = $(`[data-d="${k}"]`); if (!e) return; e.textContent = v; if (cls !== undefined) e.className = (e.className.replace(/\b(up|down)\b/g, "").trim() + " " + cls).trim(); }

async function desk(d) {
  const top = ranked(d);
  if (!top.length) return;
  const picks = top.slice(0, 4).map((r) => r.symbol);
  if (!deskSym || !rows(d).find((r) => r.symbol === deskSym)) deskSym = picks[0];
  if (!picks.includes(deskSym)) picks[3] = deskSym;
  const pick = $("[data-desk-pick]");
  const sig = picks.join(",") + deskSym;
  if (pick.dataset.sig !== sig) {
    pick.dataset.sig = sig;
    pick.innerHTML = picks.map((s) => `<button type="button" aria-pressed="${s === deskSym}" data-sym="${s}">${s}</button>`).join("");
  }
  const r = rows(d).find((x) => x.symbol === deskSym);
  setD("poolRead", `read ${fmt.ago(r.pool.readAt)}`);
  setD("pool", fmt.px(r.pool.mid));
  setD("fee", (r.pool.fee / 10000).toFixed(2) + "%");
  setD("buyCost", `${r.pool.buy.costBps} bps${r.pool.thin ? ", thin" : ""}`);
  setD("usdg", fmt.money(r.pool.usdg));
  setD("close", r.close ? fmt.px(r.close.price) : "-");
  setD("round", r.close ? fmt.utc(r.close.roundAt) : "no feed");
  setD("mark", r.perp ? fmt.px(r.perp.mark) : "no perp");
  setD("perpGap", fmt.bps(r.perpGapBps), fmt.cls(r.perpGapBps));
  setD("gap", fmt.bps(r.gapBps), fmt.cls(r.gapBps));
  setD("tag", r.tag ? r.tag : "under 25 bps");
  setD("outNote", `${r.symbol} pool ${r.gapBps >= 0 ? "above" : "below"} its last close${r.pool.thin ? ". Thin pool: read the gap as cost, not signal." : "."}`);
  $('[data-d="planLink"]').href = `/app#${r.symbol}`;
  const p = await planOf(r.symbol);
  if (p && p.plan && deskSym === r.symbol) {
    setD("fadePnl", fmt.usd(p.plan.scenarios.closes.pnl), fmt.cls(p.plan.scenarios.closes.pnl));
    setD("perpPnl", p.plan.scenarios.perp ? fmt.usd(p.plan.scenarios.perp.pnl) : "no perp", p.plan.scenarios.perp ? fmt.cls(p.plan.scenarios.perp.pnl) : "");
  }
}
$("[data-desk-pick]").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-sym]");
  if (!b) return;
  deskSym = b.dataset.sym;
  desk(store.data);
});

function how(d) {
  const t = lastRead(d);
  const block = d.chain?.block;
  $("[data-live-read]").textContent = `${rows(d).length} pools read ${fmt.ago(t)}${block ? `, block ${block.toLocaleString("en-US")}` : ""}`;
  const top = ranked(d)[0];
  if (top) $("[data-live-compare]").textContent = `${top.symbol}: pool ${fmt.bps(top.gapBps)}, perp ${fmt.bps(top.perpGapBps)} vs the ${fmt.utc(top.close.closeAt, false)} close`;
  const m = d.market;
  $("[data-live-settle]").textContent = m.open ? `Session open now. Next scored open after the next close.` : `Next open ${fmt.utc(m.nextOpen)}, in ${fmt.dur(m.nextOpen - now())}`;
  $("[data-market-short]").textContent = m.open ? "open" : m.state === "after-hours" || m.state === "pre-market" ? m.state : "closed";
  $("[data-last-close]").textContent = `last close ${fmt.utc(m.lastClose)}`;
  $("[data-next-open]").textContent = `next open ${fmt.utc(m.nextOpen)}`;
}

$("[data-board-head]").innerHTML = BOARD_HEAD;
let homeSpark = null;
function board(d) {
  const r = boardOrder(rows(d)).slice(0, 8);
  if (!r.length) return;
  $("[data-board]").innerHTML = r.map((x) => boardRow(x, { spark: homeSpark?.series?.[x.symbol] })).join("");
  $("[data-board-meta]").innerHTML = `${esc(d.market.label)}<br>pools read ${fmt.ago(lastRead(d))}, close ${fmt.utc(d.market.lastClose)}`;
  if (!homeSpark) sparks().then((j) => { if (j) { homeSpark = j; board(store.data); } });
}
const goRow = (tr) => { location.href = "/app#" + tr.dataset.sym; };
$("[data-board]").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-sym]"); if (tr) goRow(tr); });
$("[data-board]").addEventListener("keydown", (e) => { const tr = e.target.closest("tr[data-sym]"); if (tr && e.key === "Enter") goRow(tr); });

function wall(d) {
  const r = rows(d);
  if (!r.length) return;
  const html = r.map((x) => `<a href="/app#${x.symbol}"><b>${x.symbol}</b><small>${esc(x.name)}</small><span class="g ${fmt.cls(x.gapBps)}">${fmt.bps(x.gapBps)}</span><span class="p">${fmt.px(x.pool.mid)}</span></a>`).join("");
  const w = $("[data-wall]");
  if (w.dataset.sig !== html) { w.dataset.sig = html; w.innerHTML = html; }
}

async function stats(d) {
  const r = rows(d);
  if (!r.length) return;
  const top = ranked(d)[0];
  const depth = r.reduce((a, x) => a + x.pool.usdg, 0);
  const thin = r.filter((x) => x.pool.thin).length;
  let hist = stats.hist;
  if (!hist || now() - stats.at > 120) { hist = stats.hist = await fetch("/api/history").then((x) => x.json()).catch(() => null); stats.at = now(); }
  const cells = [
    [String(r.length), "stock tokens", `with a live USDG pool; ${r.filter((x) => x.gapBps !== null).length} with a Chainlink close`],
    [top ? fmt.bps(top.gapBps, false) : "-", "widest gap, bps", top ? `${top.symbol} pool vs last close` : "-"],
    [depth >= 1e6 ? "$" + (depth / 1e6).toFixed(2) + "M" : "$" + Math.round(depth / 1e3) + "k", "USDG in the pools used", `${thin} of ${r.length} flagged thin at $1,000`],
    [hist ? String(hist.sessions) : "-", "opens scored", hist?.since ? `collecting since ${fmt.utc(hist.since)}` : "collector starting"],
    [d.market.open ? "open" : fmt.utc(d.market.nextOpen, false).replace(" UTC", ""), d.market.open ? "session" : "next open, UTC", d.market.open ? fmt.utc(d.market.lastClose) : `${fmt.utc(d.market.nextOpen).replace(/ \d\d:\d\d UTC/, "")}, in ${fmt.dur(d.market.nextOpen - now())}`],
  ];
  $("[data-stats]").innerHTML = cells.map(([b, s, m]) => `<div class="stat"><b class="num">${b}</b><span>${s}</span><small>${esc(m)}</small></div>`).join("");
}

// every section below is under the first screen: render one per task so the first paint and input stay free
const nextTask = () => (globalThis.scheduler?.yield ? scheduler.yield() : new Promise((r) => setTimeout(r, 0)));
let renderSeq = 0;
onData(async (d) => {
  if (!d) return;
  const my = ++renderSeq;
  for (const fn of [tape, desk, how, board, wall, stats]) { await nextTask(); if (my !== renderSeq) return; fn(d); }
});

// ---------- chart data (perp candles vs last close) ----------
export const CHART = { x0: 0.08, x1: 0.9, yTop: 0.3, yBot: 0.78 }; // screen fractions, y from the top
let chart = null;
async function loadChart() {
  const c = await fetch("/api/chart").then((x) => x.json()).catch(() => null);
  if (!c || !c.candles?.length || !c.close) return null;
  const pts = c.candles.map((k) => ({ t: k.t, v: (k.c / c.close - 1) * 1e4 }));
  const row = rows(store.data).find((r) => r.symbol === c.symbol);
  let lo = Math.min(0, ...pts.map((p) => p.v)), hi = Math.max(0, ...pts.map((p) => p.v));
  if (row?.gapBps !== null && row?.gapBps !== undefined) { lo = Math.min(lo, row.gapBps); hi = Math.max(hi, row.gapBps); }
  const pad = Math.max(10, (hi - lo) * 0.12);
  chart = { ...c, pts, lo: lo - pad, hi: hi + pad, t0: pts[0].t, t1: pts.at(-1).t, pool: row?.gapBps ?? null, perp: row?.perpGapBps ?? null };
  for (const e of $$("[data-chart-title]")) e.innerHTML = `${c.symbol} perp vs <em>last close</em>`;
  for (const e of $$("[data-chart-sub]")) e.textContent = `Hyperliquid ${c.coin} mark, 15 min candles, ${Math.round((chart.t1 - chart.t0) / 3600)} h, in bps vs the ${fmt.utc(c.closeAt)} Chainlink close. Pool now ${fmt.bps(chart.pool)}.`;
  return chart;
}
const xAt = (t) => CHART.x0 + ((t - chart.t0) / Math.max(1, chart.t1 - chart.t0)) * (CHART.x1 - CHART.x0);
const yAt = (v) => CHART.yTop + ((chart.hi - v) / (chart.hi - chart.lo)) * (CHART.yBot - CHART.yTop);

function chartLabels() {
  const box = $("[data-chart-labels]");
  if (!chart || !box) return;
  const step = niceStep((chart.hi - chart.lo) / 4);
  const ticks = [];
  for (let v = Math.ceil(chart.lo / step) * step; v <= chart.hi; v += step) ticks.push(v);
  const days = [];
  for (let t = Math.ceil(chart.t0 / 86400) * 86400; t <= chart.t1; t += 86400) days.push(t);
  const last = chart.pts.at(-1);
  box.innerHTML = ticks.map((v) => `<span class="yl" style="top:${(yAt(v) * 100).toFixed(2)}%">${v === 0 ? "close" : fmt.bps(v, false)}</span>`).join("")
    + days.map((t) => `<span class="xl" style="left:${(xAt(t) * 100).toFixed(2)}%">${new Date(t * 1000).toUTCString().slice(0, 11)}</span>`).join("")
    + `<span class="now" style="left:${(CHART.x1 * 100 - 1).toFixed(2)}%;top:${(yAt(last.v) * 100 - 6).toFixed(2)}%">perp ${fmt.bps(last.v)}, pool ${fmt.bps(chart.pool)}</span>`;
}
function niceStep(raw) { const p = 10 ** Math.floor(Math.log10(raw)); const n = raw / p; return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p; }

/** Path data for the perp series inside a box (y from the top), plus the zero (close) line and the fill to it. */
function seriesPath(x0, x1, y0f, y1f) {
  const X = (t) => x0 + ((t - chart.t0) / Math.max(1, chart.t1 - chart.t0)) * (x1 - x0);
  const Y = (v) => y0f + ((chart.hi - v) / (chart.hi - chart.lo)) * (y1f - y0f);
  const pts = chart.pts.map((p) => [X(p.t), Y(p.v)]);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const z = Y(0);
  const fill = `${d}L${pts.at(-1)[0].toFixed(1)} ${z.toFixed(1)}L${pts[0][0].toFixed(1)} ${z.toFixed(1)}Z`;
  return { d, fill, z, Y, last: pts.at(-1) };
}
const clips = (id, w, h, z) => `<clipPath id="${id}-up"><rect x="0" y="0" width="${w}" height="${z.toFixed(1)}"/></clipPath><clipPath id="${id}-dn"><rect x="0" y="${z.toFixed(1)}" width="${w}" height="${(h - z).toFixed(1)}"/></clipPath>`;

/** SVG line chart for phones / reduced motion: the same series, drawing itself when it scrolls in. */
function lineChart() {
  const box = $("[data-linechart]");
  if (!box || !chart) return;
  const W = 360, H = 220, s = seriesPath(6, W - 56, 10, H - 20);
  const lastV = chart.pts.at(-1).v;
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${chart.symbol} perp mark vs last close, ${fmt.bps(lastV)} now">${clips("lc", W, H, s.z)}
    <path d="${s.fill}" fill="rgba(201,150,43,.16)" clip-path="url(#lc-up)"/><path d="${s.fill}" fill="rgba(157,180,210,.26)" clip-path="url(#lc-dn)"/>
    <line class="ln-close" x1="6" x2="${W - 56}" y1="${s.z.toFixed(1)}" y2="${s.z.toFixed(1)}"/>
    <path class="ln-perp" d="${s.d}" pathLength="1"/>
    <text x="${W - 50}" y="${(s.last[1] + 4).toFixed(1)}">${fmt.bps(lastV, false)}</text><text x="${W - 50}" y="${(s.z + 4).toFixed(1)}">close</text></svg>`;
  const lc = $(".linechart");
  if (reduced) { lc.classList.add("in"); return; }
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { lc.classList.add("in"); o.disconnect(); } }, { threshold: 0.4 }).observe(lc);
}

/** The desktop chart in the pinned stage: a line in screen fractions (CHART box), drawn by scroll. */
function gapLine() {
  const svg = $("[data-gapline]");
  if (!svg || !chart) return null;
  const s = seriesPath(CHART.x0 * 1000, CHART.x1 * 1000, CHART.yTop * 1000, CHART.yBot * 1000);
  const z = s.z.toFixed(1);
  const poolY = chart.pool === null ? null : s.Y(chart.pool).toFixed(1);
  svg.innerHTML = `${clips("gp", 1000, 1000, s.z)}
    <path class="ln-up" d="${s.fill}" clip-path="url(#gp-up)"/><path class="ln-down" d="${s.fill}" clip-path="url(#gp-dn)"/>
    <line class="ln-close" x1="${CHART.x0 * 1000}" x2="${CHART.x1 * 1000}" y1="${z}" y2="${z}"/>
    ${poolY ? `<line class="ln-pool" x1="${CHART.x1 * 1000 - 40}" x2="${CHART.x1 * 1000}" y1="${poolY}" y2="${poolY}"/>` : ""}
    <path class="ln-perp" d="${s.d}" pathLength="1" style="stroke-dasharray:1;stroke-dashoffset:1"/>`;
  const perp = $(".ln-perp", svg), fills = $$(".ln-up,.ln-down,.ln-pool", svg);
  return (t) => { perp.style.strokeDashoffset = (1 - t).toFixed(4); for (const f of fills) f.style.opacity = band(t, 0.55, 1).toFixed(3); };
}

// ---------- story ----------
const story = $(".story");
const canGL = (() => {
  if (reduced || innerWidth < 900 || (navigator.hardwareConcurrency || 8) <= 4 || navigator.connection?.saveData) return false;
  // feature check only: a throwaway getContext costs ~400 ms of main thread at 4x CPU (GPU start-up); the real context
  // is created once, on first input, and a failure there falls back to the layered still
  return "WebGL2RenderingContext" in window;
})();

function splitHeadline() {
  const h = $("[data-split]");
  for (const ln of $$(".ln", h)) {
    const em = ln.querySelector("em");
    const target = em || ln;
    target.innerHTML = target.textContent.split(" ").map((w) => `<span class="w">${w}</span>`).join(" ");
  }
  return $$(".w", h);
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const band = (p, a, b) => clamp01((p - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);

/** Before WebGL is up (or when it is off on a desktop with a mouse): the DOM layers follow the pointer, eased by CSS. */
function domParallax() {
  if (reduced || innerWidth < 900 || !matchMedia("(pointer: fine)").matches) return;
  const scene = $("[data-scene]"), stage = $(".stage");
  stage.addEventListener("pointermove", (e) => {
    if (document.documentElement.classList.contains("gl-on")) return;
    scene.style.setProperty("--px", ((e.clientX / innerWidth - 0.5) * 2).toFixed(3));
    scene.style.setProperty("--py", ((e.clientY / innerHeight - 0.5) * 2).toFixed(3));
  }, { passive: true });
}

async function desktopStory() {
  domParallax();
  const [{ gsap }, { ScrollTrigger }, { default: Lenis }] = await Promise.all([import("gsap"), import("gsap/ScrollTrigger"), import("lenis")]);
  gsap.registerPlugin(ScrollTrigger);
  window.gsap = gsap; window.ScrollTrigger = ScrollTrigger;
  const lenis = new Lenis({ lerp: 0.1, anchors: true });
  window.lenis = lenis;
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);

  // headline words rise once on load
  gsap.from(splitHeadline(), { yPercent: 60, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.06, delay: 0.15 });
  // section reveals
  gsap.set(".rise", { opacity: 0, y: 18 });
  ScrollTrigger.batch(".rise", { start: "top 86%", once: true, onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 0.8, ease: "expo.out", stagger: 0.08, overwrite: true }) });
  ScrollTrigger.create({ trigger: ".tape", start: "top 64px", onToggle: (s) => $("[data-nav]").classList.toggle("solid", s.isActive || s.progress > 0), onUpdate: (s) => $("[data-nav]").classList.toggle("solid", s.progress > 0) });

  const copy = $(".hero-copy"), beats = $$("[data-beat]"), ui = $(".chart-ui"), veil = $(".veil");
  let hero = null, progress = 0, drawLine = null;
  function paint(p) {
    progress = p;
    const h = 1 - band(p, 0.01, 0.07);
    copy.style.opacity = h.toFixed(3);
    copy.style.transform = `translateY(${(-40 * (1 - h)).toFixed(1)}px)`;
    copy.style.visibility = h < 0.01 ? "hidden" : "visible";
    veil.style.opacity = h.toFixed(3);
    [[0.09, 0.27], [0.3, 0.48], [0.52, 0.7]].forEach(([a, b], i) => {
      const o = Math.min(band(p, a, a + 0.03), 1 - band(p, b - 0.03, b));
      beats[i].style.opacity = o.toFixed(3);
      beats[i].style.transform = `translateY(${(8 * (1 - o)).toFixed(1)}px)`;
    });
    // the coin has glinted and the painting lifts away: the chart draws itself as a line
    const u = band(p, 0.84, 0.9);
    ui.style.opacity = u.toFixed(3);
    ui.style.transform = `translateY(${(24 * (1 - u)).toFixed(1)}px)`;
    drawLine?.(smooth(band(p, 0.87, 0.98)));
    hero?.setProgress(p);
  }
  ScrollTrigger.create({ trigger: story, start: "top top", end: "bottom bottom", onUpdate: (s) => paint(s.progress) });
  paint(0);

  const start = async () => {
    const [{ startHero }] = await Promise.all([import("./hero-gl.js"), loadChart()]);
    if (chart) { chartLabels(); drawLine = gapLine(); paint(progress); }
    let first = true;
    hero = await startHero({ canvas: $("#gl"), stage: $(".stage"), onFrame: () => { if (first) { first = false; document.documentElement.classList.add("gl-on"); } } });
    hero.setProgress(progress);
    ScrollTrigger.refresh();
  };
  // the sharp layered still is on screen until then; the GL painting takes over on the first pointer move, wheel, scroll,
  // key or touch, so GPU start-up never blocks the load
  const EV = ["pointermove", "pointerdown", "wheel", "scroll", "keydown", "touchstart"];
  const go = () => { EV.forEach((e) => removeEventListener(e, go, true)); start().catch((e) => console.warn("hero gl off:", e.message)); };
  EV.forEach((e) => addEventListener(e, go, { capture: true, passive: true }));
}

async function plainStory() {
  document.documentElement.classList.add("no-gl");
  domParallax();
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -10% 0px" });
  $$(".crop-fade").forEach((f) => io.observe(f));
  $$(".rise").forEach((e) => e.classList.remove("rise"));
  const nav = $("[data-nav]");
  new IntersectionObserver(([e]) => nav.classList.toggle("solid", !e.isIntersecting), { rootMargin: "-64px 0px 0px 0px" }).observe($(".stage"));
  const go = async () => { await loadChart(); lineChart(); };
  ("requestIdleCallback" in window ? requestIdleCallback : (f) => setTimeout(f, 300))(go, { timeout: 2500 });
}

if (canGL) desktopStory().catch((e) => { console.warn(e); plainStory(); });
else plainStory();
