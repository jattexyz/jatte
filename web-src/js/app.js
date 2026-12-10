// /app: the desk. KPI row (real numbers + sparklines from the collector), the gap map, the Gap Board with a detail
// panel per selected row (pool price / last close / perp mark since the close, gap history, depth and $1k cost),
// and Planner.gap docked on the right. Deep links: /app#NVDA selects a stock, /app#planner opens the planner.
import { $, $$, fmt, onData, store, rows, ranked, lastRead, esc, now, reduced, boardRow, DESK_HEAD, boardOrder, sparks, chipHtml, bootPage } from "./site.js";
import { kpiSpark, detailChart, gapChart } from "./charts.js";
import "./shell.js";

const P = (k) => $(`[data-p="${k}"]`);
const hash = location.hash.slice(1);
const state = { sel: hash && hash !== "planner" ? hash.toUpperCase() : null, plan: null, side: "fade", usd: 1000, filter: "all", find: "" };
let spark = null, hist = null, kpi = bootPage()?.kpi || null, seq = 0;
const prevGap = new Map();
$("[data-board-head]").innerHTML = DESK_HEAD;

// ---------- formatting ----------
const usdShort = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
const tShort = (t) => new Date(t * 1000).toISOString().slice(11, 16) + " UTC";
const tLong = (t) => fmt.utc(t);
const signed = (v) => (v === null || v === undefined ? "-" : `${v > 0 ? "+" : v < 0 ? "-" : ""}${Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))}`);

/** Numbers tick to their new value (420 ms ease-out); instant under reduced motion. */
function tick(el, to, format) {
  const from = Number(el.dataset.val);
  el.dataset.val = String(to);
  if (reduced || !isFinite(from) || from === to || to === null) { el.textContent = format(to); return; }
  const t0 = performance.now(), D = 420;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
    el.textContent = format(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- KPI row ----------
function kpiNow(d) {
  const r = rows(d);
  let up = null, down = null, depth = 0;
  for (const x of r) {
    depth += x.pool.usdg || 0;
    if (x.gapBps === null) continue;
    if (x.gapBps > 0 && (!up || x.gapBps > up.gapBps)) up = x;
    if (x.gapBps < 0 && (!down || x.gapBps < down.gapBps)) down = x;
  }
  const gs = r.map((x) => x.gapBps).filter((g) => g !== null).sort((a, b) => a - b);
  const med = gs.length ? (gs.length % 2 ? gs[gs.length >> 1] : (gs[gs.length / 2 - 1] + gs[gs.length / 2]) / 2) : null;
  return { up, down, med, n: gs.length, depth, pools: r.length };
}
function renderKpis(d) {
  const k = kpiNow(d);
  const tile = (key) => $(`[data-kpi="${key}"]`);
  const set = (key, v, fmtV, note, cls) => {
    const t = tile(key), b = $("[data-v]", t);
    b.className = `num-d ${cls || ""}`;
    tick(b, v, fmtV);
    $("[data-n]", t).innerHTML = note;
  };
  set("up", k.up?.gapBps ?? null, signed, k.up ? `${chipHtml(k.up, 20)}<span><b>${k.up.symbol}</b> pool above its ${tShort(k.up.close.closeAt)} close</span>` : "no stock above its close", "up");
  set("down", k.down?.gapBps ?? null, signed, k.down ? `${chipHtml(k.down, 20)}<span><b>${k.down.symbol}</b> pool below its ${tShort(k.down.close.closeAt)} close</span>` : "no stock below its close", "down");
  set("median", k.med, signed, `<span>across the ${k.n} stocks with a Chainlink close</span>`, fmt.cls(k.med));
  set("depth", Math.round(k.depth), usdShort, `<span>in ${k.pools} pools, read ${fmt.ago(lastRead(d))}</span>`);
  if (!kpi) return;
  const s = kpi.series;
  const ft = (t) => tLong(t);
  kpiSpark($("[data-s]", tile("up")), s.up, { fmtV: (v) => `${signed(v)} bps`, fmtT: ft, tone: "up", label: "Widest above close" });
  kpiSpark($("[data-s]", tile("down")), s.down, { fmtV: (v) => `${signed(v)} bps`, fmtT: ft, tone: "down", label: "Widest below close" });
  kpiSpark($("[data-s]", tile("median")), s.median, { fmtV: (v) => `${signed(v)} bps`, fmtT: ft, tone: "ink", label: "Median gap" });
  kpiSpark($("[data-s]", tile("depth")), s.depth, { fmtV: (v) => fmt.money(v), fmtT: ft, tone: "ink", label: "USDG in the pools" });
}
async function loadKpi() {
  try { kpi = await fetch("/api/kpi").then((r) => r.json()); } catch { /* keep the last series */ }
  if (store.data) renderKpis(store.data);
}

// ---------- gap map ----------
const bin = (g) => { const a = Math.abs(g); return a < 10 ? 0 : a < 25 ? 1 : a < 50 ? 2 : a < 100 ? 3 : a < 200 ? 4 : 5; };
function renderMap(d) {
  const r = rows(d);
  const live = r.filter((x) => x.gapBps !== null).sort((a, b) => b.gapBps - a.gapBps);
  const rest = r.filter((x) => x.gapBps === null).sort((a, b) => a.symbol.localeCompare(b.symbol));
  $("[data-map]").innerHTML = live.map((x) => {
    const g = x.gapBps, b = bin(g) === 0 ? "z-0" : `${g > 0 ? "a" : "b"}-${bin(g)}`;
    const lab = `${x.symbol}: ${fmt.bps(g)} ${g >= 0 ? "above" : "below"} the close${x.pool.thin ? ", thin pool" : ""}`;
    return `<button type="button" class="tile ${b}${x.pool.thin ? " thin" : ""}${x.symbol === state.sel ? " on" : ""}" data-sym="${x.symbol}" aria-label="${esc(lab)}" title="${esc(x.name)}">${chipHtml(x, 22)}<b>${x.symbol}</b><span class="num">${signed(g)}</span></button>`;
  }).join("");
  // stocks without a close have no gap to colour: a quiet strip under the map, still one click from their row
  $("[data-map-rest]").innerHTML = rest.map((x) => `<button type="button" class="rest${x.symbol === state.sel ? " on" : ""}" data-sym="${x.symbol}" title="${esc(x.name)}: no close feed">${chipHtml(x, 18)}${x.symbol}</button>`).join("");
  $("[data-rest-l]").textContent = `No Chainlink close yet, ${rest.length} stocks`;
  $("[data-map-meta]").textContent = `${live.length} stocks against their last close, widest above on the left, widest below on the right. Thin pools are hatched.`;
}

// ---------- board ----------
const FILTERS = { all: () => true, above: (x) => x.gapBps !== null && x.gapBps > 0, below: (x) => x.gapBps !== null && x.gapBps < 0, thin: (x) => x.pool.thin };
const detailTr = document.createElement("tr");
detailTr.className = "detail";
detailTr.innerHTML = `<td colspan="7"><div class="dt" data-dt></div></td>`;
function renderBoard(d) {
  const all = boardOrder(rows(d));
  if (!all.length) return;
  for (const [k, fn] of Object.entries(FILTERS)) $(`[data-count="${k}"]`).textContent = String(all.filter(fn).length);
  const q = state.find.trim().toLowerCase();
  const r = all.filter(FILTERS[state.filter]).filter((x) => !q || x.symbol.toLowerCase().includes(q) || x.name.toLowerCase().includes(q));
  const tb = $("[data-board]");
  tb.innerHTML = r.length
    ? r.map((x) => boardRow(x, { spark: spark?.series?.[x.symbol], selected: x.symbol === state.sel, desk: true })).join("")
    : `<tr><td colspan="7" class="empty">No stock matches${q ? ` "${esc(state.find)}"` : ""} in this filter.</td></tr>`;
  // a row whose gap moved since the last read gets a short gold wash
  for (const x of r) {
    const was = prevGap.get(x.symbol);
    if (was !== undefined && was !== x.gapBps) $(`tr[data-sym="${x.symbol}"]`, tb)?.classList.add("fresh");
  }
  for (const x of all) prevGap.set(x.symbol, x.gapBps);
  const selTr = state.sel && $(`tr[data-sym="${state.sel}"]`, tb);
  if (selTr) selTr.after(detailTr);
  $("[data-board-meta]").textContent = `${d.market.label}. Pools read ${fmt.ago(lastRead(d))}; last close ${fmt.utc(d.market.lastClose)}; next open ${fmt.utc(d.market.nextOpen)}${spark?.since ? `; sparklines since ${fmt.utc(spark.since)}` : ""}${d.cachedAt ? "; showing the cached board from " + fmt.utc(d.cachedAt) : ""}.`;
  const sel = P("sym");
  const opts = all.map((x) => `<option value="${x.symbol}">${x.symbol}: ${esc(x.name)}${x.gapBps === null ? " (no close feed)" : ""}</option>`).join("");
  if (sel.dataset.sig !== opts) { sel.dataset.sig = opts; sel.innerHTML = opts; }
  if (!state.plan || !all.find((x) => x.symbol === state.plan)) state.plan = state.sel || ranked(d)[0]?.symbol || all[0].symbol;
  sel.value = state.plan;
}

// ---------- detail panel ----------
async function renderDetail(open = false) {
  const box = $("[data-dt]", detailTr);
  const x = rows(store.data).find((r) => r.symbol === state.sel);
  if (!x) { detailTr.remove(); return; }
  const hasClose = x.close && !x.close.stale;
  const rt = (x.pool.buy.costBps + x.pool.sell.costBps);
  box.innerHTML = `<header class="dt-head">${chipHtml(x, 52)}
      <div class="dt-id"><h3>${x.symbol}</h3><p>${esc(x.name)}</p></div>
      <div class="dt-gap"><b class="num-d ${fmt.cls(x.gapBps)}">${hasClose ? signed(x.gapBps) : "-"}</b><span>${hasClose ? `bps vs the ${tShort(x.close.closeAt)} close` : x.close ? "feed round too old" : "no close feed"}</span></div>
      <button type="button" class="dt-x" data-dt-close aria-label="Close the ${x.symbol} panel"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.4"/></svg></button>
    </header>
    <div class="dt-grid">
      <figure class="dt-fig">
        <figcaption><span>Since the last close</span><span class="lg"><i class="c-pool"></i>Pool price<i class="c-mark"></i>Perp mark<i class="c-close"></i>Last close</span></figcaption>
        <div class="chart-wrap" data-dc><div class="sk sk-chart"></div></div>
      </figure>
      <dl class="dt-facts">
        <div><dt>Pool depth</dt><dd>${fmt.money(x.pool.usdg)} USDG<small>${x.pool.tokens.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${x.symbol} on the other side${x.pool.thin ? ', <span class="thin-flag">thin</span>' : ""}</small></dd></div>
        <div><dt>$1k round trip</dt><dd>${fmt.usd(-rt / 10, 2).replace("-", "")}<small>${x.pool.buy.costBps} bps in, ${x.pool.sell.costBps} bps out, ${(x.pool.fee / 1e4).toFixed(2)}% fee tier</small></dd></div>
        <div><dt>Last close</dt><dd>${hasClose ? fmt.px(x.close.price) : "-"}<small>${hasClose ? `Chainlink round ${tLong(x.close.roundAt)}` : "no Chainlink close for this stock"}</small></dd></div>
        <div><dt>Perp mark</dt><dd>${x.perp ? fmt.px(x.perp.mark) : "-"}<small>${x.perp ? `${x.perp.coin} on Hyperliquid${x.perpGapBps !== null ? `, ${fmt.bps(x.perpGapBps)} vs close` : ""}` : x.perpMismatch ? "perp is a different instrument" : "no matching perp"}</small></dd></div>
        <div class="dt-acts">${hasClose ? `<button type="button" class="btn btn-sm btn-ink" data-plan-this>Plan this gap</button>` : ""}<a class="link" href="${x.pool.explorer}" target="_blank" rel="noopener">Pool on Blockscout</a></div>
      </dl>
    </div>
    <figure class="dt-hist">
      <figcaption><span>Gap history</span><span data-hn>-</span></figcaption>
      <div class="chart-wrap" data-gc><div class="sk sk-chart short"></div></div>
    </figure>`;
  if (open && !reduced) { box.classList.remove("in"); void box.offsetWidth; box.classList.add("in"); }
  const [sp, h] = await Promise.all([sparks(), histData()]);
  spark = sp;
  if (state.sel !== x.symbol) return;
  const dc = $("[data-dc]", box);
  detailChart(dc, { pool: sp?.series?.[x.symbol], mark: sp?.marks?.[x.symbol], close: hasClose ? x.close.price : null, fmtV: fmt.px, fmtT: tLong, fmtAxisT: tShort });
  const pts = (h?.last || []).map((s) => [s.t, s.rows.find((r) => r.s === x.symbol)?.g]).filter((p) => p[1] !== null && p[1] !== undefined);
  gapChart($("[data-gc]", box), pts, { fmtT: tLong, fmtAxisT: tShort });
  const per = h?.perStock?.find((p) => p.symbol === x.symbol);
  $("[data-hn]", box).textContent = h
    ? `${pts.length} snapshots since ${h.since ? tLong(h.since) : "-"}; ${per ? `${per.closed} opens closed, ${per.ran} ran, ${per.flat} flat` : `${h.sessions} opens scored so far`}`
    : "history unavailable (/api/history did not answer)";
}
const histStore = { at: 0, data: null };
async function histData() {
  if (histStore.data && now() - histStore.at < 60) return histStore.data;
  try { histStore.data = await fetch("/api/history").then((r) => r.json()); histStore.at = now(); } catch { /* inline note says so */ }
  return histStore.data;
}

function select(sym, { scroll = false } = {}) {
  const same = state.sel === sym;
  state.sel = same ? null : sym;
  history.replaceState(null, "", state.sel ? "#" + state.sel : location.pathname);
  for (const tr of $$("[data-board] tr[data-sym]")) tr.setAttribute("aria-selected", String(tr.dataset.sym === state.sel));
  for (const t of $$("[data-map] .tile, [data-map-rest] .rest")) t.classList.toggle("on", t.dataset.sym === state.sel);
  if (!state.sel) { detailTr.remove(); return; }
  const tr = $(`[data-board] tr[data-sym="${sym}"]`);
  if (!tr) { state.filter = "all"; state.find = ""; $("[data-find]").value = ""; for (const b of $$("[data-filter]")) b.setAttribute("aria-pressed", String(b.dataset.filter === "all")); renderBoard(store.data); }
  $(`[data-board] tr[data-sym="${sym}"]`)?.after(detailTr);
  renderDetail(true);
  if (scroll) $(`[data-board] tr[data-sym="${sym}"]`)?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
  if (rows(store.data).find((r) => r.symbol === sym)?.gapBps !== null) { state.plan = sym; P("sym").value = sym; plan(); }
}

// ---------- planner (unchanged maths: /api/plan) ----------
function sideHelp() {
  const r = rows(store.data).find((x) => x.symbol === state.plan);
  if (!r || r.gapBps === null) { P("sideHelp").textContent = r && !r.close ? `${r.symbol} has no Chainlink close feed, so there is no gap to plan.` : r?.close?.stale ? `${r.symbol}'s last Chainlink round is more than 8 hours older than the close, so there is no gap to plan.` : "No gap to plan right now."; return; }
  const rich = r.gapBps >= 0;
  P("sideHelp").textContent = state.side === "fade"
    ? `${r.symbol} pool is ${rich ? "above" : "below"} the close: fade = ${rich ? "sell tokens now, buy back" : "buy now, sell"} after the open. Wins if the open lands near the close.`
    : `Ride = ${rich ? "buy now, sell" : "sell tokens now, buy back"} after the open. Wins only if the open lands past the pool price.`;
}
const money = (v) => `<span class="${fmt.cls(v)}">${fmt.usd(v)}</span>`;
async function plan() {
  if (!state.plan) return;
  sideHelp();
  const my = ++seq;
  P("res").style.opacity = ".55";
  const p = await fetch(`/api/plan?sym=${state.plan}&side=${state.side}&usd=${state.usd}`).then((r) => r.json()).catch(() => ({ error: "the planner endpoint (/api/plan) did not answer" }));
  if (my !== seq) return;
  P("res").style.opacity = "1";
  if (!p || p.error) { P("entry").textContent = "-"; P("s1").textContent = "-"; P("s1n").textContent = p?.error || "no plan for this stock"; return; }
  const pl = p.plan;
  P("when").textContent = `quote ${fmt.utc(p.at, false)}`;
  P("entry").textContent = `${pl.action} ${pl.tokens.toFixed(4)} @ ${fmt.px(pl.entryPx)}`;
  P("cost").textContent = `${p.entry.costBps} / ${p.exit.costBps} bps`;
  P("close").textContent = `${fmt.px(p.close.price)}, ${fmt.utc(p.close.roundAt, false)}`;
  P("mark").textContent = p.perp ? `${fmt.px(p.perp.mark)} (${fmt.bps(p.perpGapBps)})` : "no perp";
  P("be").textContent = fmt.px(pl.breakEvenOpen);
  P("s1").innerHTML = money(pl.scenarios.closes.pnl);
  P("s1n").textContent = `${state.side === "fade" ? "Fade" : "Ride"} ${fmt.money(state.usd)} of ${state.plan}, open at ${fmt.px(pl.scenarios.closes.open)}, fees and impact both ways included.`;
  P("s2").innerHTML = pl.scenarios.perp ? money(pl.scenarios.perp.pnl) : "-";
  P("s2n").textContent = pl.scenarios.perp ? `open at ${fmt.px(pl.scenarios.perp.open)}, where the perp trades now` : "no matching perp";
  P("s3").innerHTML = money(pl.scenarios.worst.pnl);
  P("s3n").textContent = `open at ${fmt.px(pl.scenarios.worst.open)}: ${state.side === "fade" ? "the gap doubles" : "the gap flips as far the other way"}. Not a floor.`;
  const thin = P("thin"), partial = p.entry.partial || p.exit.partial;
  thin.hidden = !(p.thin || partial);
  thin.textContent = partial ? `This pool cannot fill ${fmt.money(state.usd)} inside its loaded liquidity. Try a smaller size.` : `Thin pool: ${fmt.money(p.pool.usdg)} USDG, ${p.entry.costBps} bps to enter at this size. The gap may be the cost of trading here.`;
  P("swap").href = p.trade.swap;
  P("pool").href = p.trade.pool;
}
function dock(open, focus = false) {
  const t = $("[data-dock-toggle]");
  t.setAttribute("aria-expanded", String(open));
  $("[data-dock]").classList.toggle("shut", !open);
  if (open && focus) { $("[data-dock]").scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" }); P("sym").focus({ preventScroll: true }); }
}

// ---------- events ----------
P("sym").addEventListener("change", (e) => { state.plan = e.target.value; plan(); });
$("[data-board]").addEventListener("click", (e) => {
  if (e.target.closest("[data-dt-close]")) { select(state.sel); return; }
  if (e.target.closest("[data-plan-this]")) { state.plan = state.sel; P("sym").value = state.plan; plan(); dock(true, true); return; }
  const tr = e.target.closest("tr[data-sym]");
  if (tr) select(tr.dataset.sym);
});
$("[data-board]").addEventListener("keydown", (e) => { const tr = e.target.closest("tr[data-sym]"); if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(tr.dataset.sym); } });
for (const m of $$("[data-map], [data-map-rest]")) m.addEventListener("click", (e) => { const b = e.target.closest("[data-sym]"); if (b && state.sel !== b.dataset.sym) select(b.dataset.sym, { scroll: true }); });
for (const b of $$("[data-side]")) b.addEventListener("click", () => { state.side = b.dataset.side; for (const x of $$("[data-side]")) x.setAttribute("aria-pressed", String(x === b)); plan(); });
for (const b of $$("[data-filter]")) b.addEventListener("click", () => { state.filter = b.dataset.filter; for (const x of $$("[data-filter]")) x.setAttribute("aria-pressed", String(x === b)); renderBoard(store.data); });
$("[data-find]").addEventListener("input", (e) => { state.find = e.target.value; renderBoard(store.data); });
let t = 0;
P("usd").addEventListener("input", (e) => { const v = Number(e.target.value); if (v >= 10 && v <= 250000) { state.usd = v; clearTimeout(t); t = setTimeout(plan, 250); } });
$("[data-dock-toggle]").addEventListener("click", () => dock($("[data-dock-toggle]").getAttribute("aria-expanded") !== "true"));
addEventListener("jatte:pick", (e) => { if (state.sel !== e.detail.sym) select(e.detail.sym, { scroll: true }); else $(`[data-board] tr[data-sym="${e.detail.sym}"]`)?.scrollIntoView({ block: "start" }); });
addEventListener("jatte:planner", () => dock(true, true));
addEventListener("hashchange", () => { const s = location.hash.slice(1); if (s === "planner") dock(true, true); else if (s && s.toUpperCase() !== state.sel) select(s.toUpperCase(), { scroll: true }); });
// phones start with the planner folded under the board; desktop shows it docked
if (matchMedia("(max-width: 1100px)").matches && hash !== "planner") dock(false);
if (hash === "planner") setTimeout(() => dock(true, true), 50);

let planned = 0, first = true;
onData(async (d) => {
  if (!d || !rows(d).length) return;
  renderKpis(d); renderMap(d); renderBoard(d);
  if (first && state.sel) { first = false; renderDetail(true); setTimeout(() => $(`[data-board] tr[data-sym="${state.sel}"]`)?.scrollIntoView({ block: "center" }), 60); }
  else if (state.sel) renderDetail(false);
  if (now() - planned > 25) { planned = now(); plan(); }
  const sp = await sparks();
  if (sp !== spark) { spark = sp; renderBoard(store.data); }
});
loadKpi();
setInterval(() => { if (!document.hidden) loadKpi(); }, 60000);

// first render done (boot JSON): show the main area in one paint
requestAnimationFrame(() => document.getElementById("main").classList.add("ready"));
