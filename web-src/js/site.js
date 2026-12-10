import LOGOS from "../img/logos/logos.json";
// Shared by every page: the live board store (boot JSON, then /api/board every 20 s while the tab is visible),
// formatters, the live pill, the CA button, the footer countdown.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const now = () => Math.floor(Date.now() / 1000);
export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

export const fmt = {
  px(v) { if (v === null || v === undefined || !isFinite(v)) return "-"; return v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : v.toFixed(2); },
  bps(v, unit = true) { if (v === null || v === undefined || !isFinite(v)) return "-"; const s = (v > 0 ? "+" : v < 0 ? "-" : "") + Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0); return unit ? s + " bps" : s; },
  usd(v, dp = 2) { if (v === null || v === undefined || !isFinite(v)) return "-"; const s = Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: dp, minimumFractionDigits: dp }); return (v < 0 ? "-$" : v > 0 && dp ? "+$" : "$") + s; },
  money(v) { return v === null || v === undefined ? "-" : "$" + Math.round(v).toLocaleString("en-US"); },
  ago(t) { if (!t) return "-"; const d = Math.max(0, now() - t); return d < 90 ? `${d} s ago` : d < 5400 ? `${Math.round(d / 60)} min ago` : `${Math.round(d / 3600)} h ago`; },
  utc(t, withDate = true) { if (!t) return "-"; const d = new Date(t * 1000); const hm = d.toISOString().slice(11, 16); return withDate ? `${d.toUTCString().slice(0, 3)} ${d.getUTCDate()} ${d.toUTCString().slice(8, 11)} ${hm} UTC` : `${hm} UTC`; },
  dur(s) { if (s <= 0) return "now"; const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${String(m).padStart(2, "0")} m` : `${m} m`; },
  cls(v) { return v > 0 ? "up" : v < 0 ? "down" : ""; },
};

// ---------- store ----------
const listeners = new Set();
export const store = { data: null };
try { store.data = JSON.parse($("#boot")?.textContent || "null"); } catch { store.data = null; }
// page payload the server embeds on /history and /status, used once for the first render
export function bootPage() { try { return JSON.parse($("#boot-page")?.textContent || "null"); } catch { return null; } }
export function onData(fn) { listeners.add(fn); if (store.data) fn(store.data); }
function emit() { for (const fn of listeners) fn(store.data); }
export async function refresh() {
  try {
    const r = await fetch("/api/board", { cache: "no-store" });
    if (r.ok) { store.data = await r.json(); emit(); }
  } catch { /* keep the last data; the pill shows its age */ }
}
let timer = null;
function schedule() { clearInterval(timer); if (!document.hidden) timer = setInterval(refresh, 20000); }
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); schedule(); });
schedule();
if (!store.data || !store.data.board?.length) setTimeout(refresh, 1500);

export const rows = (d) => (d?.board || []).filter((r) => r.pool);
export const ranked = (d) => rows(d).filter((r) => r.gapBps !== null).sort((a, b) => Math.abs(b.gapBps) - Math.abs(a.gapBps));
export function lastRead(d) { return Math.max(0, ...rows(d).map((r) => r.pool.readAt || 0)); }

// ---------- live pill + countdowns (1 s tick, text only) ----------
function pill(d) {
  const top = ranked(d)[0];
  for (const el of $$("[data-live-pill]")) {
    const t = lastRead(d);
    $("[data-market]", el).textContent = `${d.market.label}, ${d.cachedAt ? "cached " : ""}${fmt.ago(t)}`;
    $("[data-top-gap]", el).textContent = top ? `${top.symbol} gap ${fmt.bps(top.gapBps)}` : "no gap yet";
    $("i", el).classList.toggle("stale", !t || now() - t > 180 || !!d.cachedAt);
  }
}
function tick() {
  const d = store.data;
  if (!d) return;
  pill(d);
  for (const el of $$("[data-next-in]")) el.textContent = d.market.open ? "session open" : fmt.dur(d.market.nextOpen - now());
}
onData(tick);
setInterval(() => { if (!document.hidden) tick(); }, 1000);

// ---------- CA copy ----------
for (const b of $$("[data-ca]")) {
  if (b.disabled) continue;
  b.addEventListener("click", async () => {
    const ca = b.dataset.caValue || b.textContent;
    try { await navigator.clipboard.writeText(ca); const s = b.querySelector("span"); if (s) { s.textContent = "copied"; s.className = "copied"; setTimeout(() => { s.textContent = "copy"; s.className = ""; }, 1600); } } catch { /* clipboard blocked */ }
  });
}
for (const b of $$("[data-buy][aria-disabled='true']")) b.addEventListener("click", (e) => e.preventDefault());

// ---------- small helpers ----------
export function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Tag cell for a row. */
export const tagHtml = (r) => (r.tag ? `<span class="tag ${r.tag.toLowerCase()}">${r.tag}</span>` : `<span class="tag none">-</span>`);
/** Tiny centred bar for a gap (no track): 50 bps = full half. */
export function barHtml(v) {
  if (v === null || v === undefined) return "";
  const w = Math.min(50, Math.abs(v) / 6);
  return `<span class="bar" aria-hidden="true"><i class="${v >= 0 ? "up" : "down"}" style="width:${w}%"></i></span>`;
}

// ---------- Gap Board rows (shared by /app and the home board) ----------
/** Round chip with the company's logo (fetched once into /img/logos, nominative use to identify the stock);
 *  stocks without a usable logo get an engraved monogram: serif initial on cream inside a gold hairline ring. */
export const monoHtml = (x) => `<span class="chip chip-mono" aria-hidden="true">${esc((x.name || x.symbol).trim()[0])}</span>`;
export function chipHtml(x, size = 40) {
  const st = LOGOS.style[x.symbol];
  if (!st) return monoHtml(x);
  return `<span class="chip lg-${st}" aria-hidden="true" data-mono="${esc((x.name || x.symbol).trim()[0])}"><img src="/img/logos/${x.symbol}.webp" alt="" width="${size}" height="${size}" loading="lazy" decoding="async"></span>`;
}
// a logo that fails to load turns back into the monogram, so there is never a broken image
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  const chip = img.closest(".chip[data-mono]");
  if (!chip) return;
  chip.className = "chip chip-mono";
  chip.textContent = chip.dataset.mono;
}, true);
/** Diverging bar centred on zero, no track: gold right of the hairline for above the close, Seine blue left for below. */
export function divergeHtml(v) {
  if (v === null || v === undefined || !isFinite(v)) return `<span class="dv dv-none" aria-hidden="true"></span>`;
  const w = Math.min(50, Math.sqrt(Math.abs(v) / 400) * 50);
  return `<span class="dv" aria-hidden="true"><i class="${v >= 0 ? "up" : "down"}" style="width:${w.toFixed(1)}%"></i></span>`;
}
/** Sparkline of the pool mid since the last close (real 5 minute snapshots), with the close as a dashed line. */
export function sparkHtml(pts, close) {
  if (!pts || pts.length < 2) return `<span class="spark-empty">collecting</span>`;
  const W = 104, H = 30, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (close && close > lo - (hi - lo) * 1.5 && close < hi + (hi - lo) * 1.5) { lo = Math.min(lo, close); hi = Math.max(hi, close); }
  if (hi - lo < 1e-9) { hi += 0.5; lo -= 0.5; }
  const t0 = xs[0], t1 = xs.at(-1) || t0 + 1;
  const X = (t) => 1 + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2), Y = (v) => 2 + ((hi - v) / (hi - lo)) * (H - 4);
  const d = pts.map(([t, v], i) => `${i ? "L" : "M"}${X(t).toFixed(1)} ${Y(v).toFixed(1)}`).join("");
  const c = close && close >= lo && close <= hi ? `<line x1="0" x2="${W}" y1="${Y(close).toFixed(1)}" y2="${Y(close).toFixed(1)}" class="sp-close"/>` : "";
  // gold above the close, Seine below, ink when there is no close to compare with
  const tone = close ? (ys.at(-1) >= close ? "up" : "down") : "flat";
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none" aria-hidden="true">${c}<path d="${d}" class="sp-line ${tone}"/></svg>`;
}
/** One board row. */
export function boardRow(x, { spark = null, selected = false, desk = false } = {}) {
  const hasClose = x.close && !x.close.stale;
  return `<tr data-sym="${x.symbol}" tabindex="0"${selected ? ' aria-selected="true"' : ' aria-selected="false"'} class="${hasClose ? "" : "no-close"}">
    <th scope="row"><span class="stk">${chipHtml(x)}<span><b>${x.symbol}</b><small title="${esc(x.name)}">${esc(x.name)}</small></span></span></th>
    <td class="num">${fmt.px(x.pool.mid)}<small>${fmt.money(x.pool.usdg)} USDG${desk && x.pool.thin ? ' <span class="thin-flag">thin</span>' : ""}</small></td>
    <td class="num">${hasClose ? fmt.px(x.close.price) : "-"}<small>${hasClose ? "Chainlink " + fmt.utc(x.close.roundAt, false) : x.close ? "feed round too old" : "no close feed"}</small></td>
    <td class="gap"><span class="num ${fmt.cls(x.gapBps)}">${fmt.bps(x.gapBps, false)}</span>${divergeHtml(x.gapBps)}</td>
    <td class="sp">${sparkHtml(spark, hasClose ? x.close.price : null)}</td>
    <td class="num">${x.perp ? fmt.px(x.perp.mark) : "-"}<small class="${fmt.cls(x.perpGapBps)}">${x.perp ? (x.perpGapBps === null ? "no close" : fmt.bps(x.perpGapBps) + " vs close") : x.perpMismatch ? "perp mismatch" : "no perp"}</small></td>
    ${desk ? "" : `<td class="num">${x.pool.buy.costBps}<small>${x.pool.thin ? '<span class="thin-flag">thin</span>' : "bps at $1k"}</small></td>`}
    <td class="tg">${tagHtml(x)}</td></tr>`;
}
export const DESK_HEAD = `<tr><th scope="col">Stock</th><th scope="col">Pool</th><th scope="col">Last close</th><th scope="col" class="gap">Gap, bps</th><th scope="col" class="sp">Since the close</th><th scope="col">Perp mark</th><th scope="col" class="tg">Tag</th></tr>`;
export const BOARD_HEAD = `<tr><th scope="col">Stock</th><th scope="col">Pool</th><th scope="col">Last close</th><th scope="col" class="gap">Gap, bps</th><th scope="col" class="sp">Since the close</th><th scope="col">Perp mark</th><th scope="col">$1k cost</th><th scope="col" class="tg">Tag</th></tr>`;
/** Live-close rows first (widest gap first), then stocks without a close feed. */
export const boardOrder = (rs) => [...rs].sort((a, b) => (a.gapBps === null) - (b.gapBps === null) || Math.abs(b.gapBps ?? 0) - Math.abs(a.gapBps ?? 0) || a.symbol.localeCompare(b.symbol));
/** Pool mid series since the last close, shared and refreshed at most once a minute. */
const sparkStore = { at: 0, data: null, pending: null };
export async function sparks() {
  if (sparkStore.data && now() - sparkStore.at < 60) return sparkStore.data;
  if (!sparkStore.pending) sparkStore.pending = fetch("/api/spark").then((r) => r.json()).then((j) => { sparkStore.data = j; sparkStore.at = now(); return j; }).catch(() => sparkStore.data).finally(() => { sparkStore.pending = null; });
  return sparkStore.pending;
}
