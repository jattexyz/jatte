// Small SVG charts for the desk: KPI sparklines and the detail chart, each with a hover crosshair + tooltip
// (dataviz rules: 2px lines, one y axis, recessive grid, legend + direct labels for 2+ series, text in ink tokens).
import { esc } from "./site.js";

const NS = "http://www.w3.org/2000/svg";
const f1 = (v) => v.toFixed(1);

/** Scales for a set of series [{pts:[[t,v]]}] plus optional flat reference values. */
function scales(series, refs, W, H, pad) {
  const ts = series.flatMap((s) => s.pts.map((p) => p[0]));
  const vs = series.flatMap((s) => s.pts.map((p) => p[1])).concat(refs.filter((r) => r !== null && r !== undefined));
  let t0 = Math.min(...ts), t1 = Math.max(...ts);
  if (t1 - t0 < 1) t1 = t0 + 1;
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (hi - lo < 1e-9) { hi += Math.abs(hi) * 0.002 || 0.5; lo -= Math.abs(lo) * 0.002 || 0.5; }
  const span = hi - lo; lo -= span * 0.1; hi += span * 0.1;
  const X = (t) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const Y = (v) => pad.t + ((hi - v) / (hi - lo)) * (H - pad.t - pad.b);
  return { X, Y, t0, t1, lo, hi };
}
const pathOf = (pts, X, Y) => pts.map(([t, v], i) => `${i ? "L" : "M"}${f1(X(t))} ${f1(Y(v))}`).join("");

/** Nearest point at or before t (series are sorted by time). */
function at(pts, t) {
  let best = null;
  for (const p of pts) { if (p[0] <= t + 1) best = p; else break; }
  return best || pts[0];
}

/** Attach a crosshair + tooltip to an <svg> inside a positioned wrapper. rows(t) -> [[label, value, cls]]. */
function hover(wrap, svg, { X, t0, t1, W, pad, times, rows, title }) {
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.hidden = true;
  wrap.append(tip);
  const cross = document.createElementNS(NS, "line");
  cross.setAttribute("class", "cross");
  cross.setAttribute("y1", String(pad.t)); cross.setAttribute("y2", String(svg.viewBox.baseVal.height - pad.b));
  cross.style.display = "none";
  svg.append(cross);
  const move = (e) => {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const t = t0 + ((x - pad.l) / (W - pad.l - pad.r)) * (t1 - t0);
    let near = times[0];
    for (const tt of times) if (Math.abs(tt - t) < Math.abs(near - t)) near = tt;
    const cx = X(near);
    cross.setAttribute("x1", f1(cx)); cross.setAttribute("x2", f1(cx));
    cross.style.display = "";
    tip.innerHTML = `<b>${esc(title(near))}</b>` + rows(near).map(([k, v, c]) => `<span><i class="${c || ""}"></i>${esc(k)}<em>${esc(v)}</em></span>`).join("");
    tip.hidden = false;
    const px = (cx / W) * r.width;
    tip.style.left = `${Math.min(Math.max(px, 70), r.width - 70)}px`;
  };
  const leave = () => { tip.hidden = true; cross.style.display = "none"; };
  svg.addEventListener("pointermove", move);
  svg.addEventListener("pointerleave", leave);
}

/** KPI sparkline: one series, area-free 2px line, last point marked, hover shows the value at that snapshot. */
export function kpiSpark(el, pts, { fmtV, fmtT, tone = "ink", label }) {
  el.textContent = "";
  if (!pts || pts.length < 2) { el.innerHTML = `<span class="spark-empty">collecting, ${pts?.length || 0} of 2 points</span>`; return; }
  const W = 220, H = 44, pad = { l: 2, r: 6, t: 6, b: 6 };
  const s = scales([{ pts }], [], W, H, pad);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "ks");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${label}: ${pts.length} snapshots, now ${fmtV(pts.at(-1)[1])}`);
  const last = pts.at(-1);
  svg.innerHTML = `<path class="ks-line ${tone}" d="${pathOf(pts, s.X, s.Y)}"/><circle class="ks-dot ${tone}" cx="${f1(s.X(last[0]))}" cy="${f1(s.Y(last[1]))}" r="2.6"/>`;
  el.append(svg);
  hover(el, svg, { ...s, W, pad, times: pts.map((p) => p[0]), title: fmtT, rows: (t) => [[label, fmtV(at(pts, t)[1]), tone]] });
}

/** Detail chart: pool price, last close (flat reference), perp mark, since the last close. */
export function detailChart(el, { pool, mark, close, closeAt, fmtV, fmtT, fmtAxisT }) {
  el.textContent = "";
  const series = [{ key: "pool", label: "Pool price", pts: pool || [], cls: "c-pool" }, { key: "mark", label: "Perp mark", pts: mark || [], cls: "c-mark" }].filter((s) => s.pts.length >= 2);
  if (!series.length) { el.innerHTML = `<p class="empty">Collecting: fewer than two snapshots since the close for this stock.</p>`; return; }
  const W = 640, H = 240, pad = { l: 8, r: 74, t: 14, b: 28 };
  const s = scales(series, [close], W, H, pad);
  const ticks = [s.lo + (s.hi - s.lo) * 0.18, (s.lo + s.hi) / 2, s.hi - (s.hi - s.lo) * 0.18];
  const tt = [s.t0, s.t0 + (s.t1 - s.t0) / 2, s.t1];
  const end = (sr) => sr.pts.at(-1);
  // direct labels at the line ends, nudged apart when they would collide
  const labs = series.map((sr) => ({ y: s.Y(end(sr)[1]), sr }));
  if (close) labs.push({ y: s.Y(close), sr: { label: "Last close", cls: "c-close" } });
  labs.sort((a, b) => a.y - b.y);
  // direct labels only when the line ends sit apart; when they crowd, the legend above the chart names them
  const crowded = labs.some((l, i) => i && l.y - labs[i - 1].y < 20);
  if (crowded) labs.length = 0;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "dchart");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Since the last close: ${series.map((x) => `${x.label} now ${fmtV(end(x)[1])}`).join(", ")}${close ? `, last close ${fmtV(close)}` : ""}.`);
  svg.innerHTML =
    ticks.map((v) => `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${f1(s.Y(v))}" y2="${f1(s.Y(v))}"/><text class="ax" x="${W - pad.r + 8}" y="${f1(s.Y(v) + 3.5)}">${esc(fmtV(v))}</text>`).join("") +
    tt.map((t, i) => `<text class="ax" x="${f1(s.X(t))}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === 2 ? "end" : "middle"}">${esc(fmtAxisT(t))}</text>`).join("") +
    (close ? `<line class="c-close" x1="${pad.l}" x2="${W - pad.r}" y1="${f1(s.Y(close))}" y2="${f1(s.Y(close))}"/>` : "") +
    series.map((sr) => `<path class="ln ${sr.cls}" d="${pathOf(sr.pts, s.X, s.Y)}"/>`).join("") +
    labs.map((l) => `<text class="dl ${l.sr.cls}" x="${W - pad.r + 8}" y="${f1(l.y + 3.5)}"></text>`).join("");
  // value labels sit on the right axis band; we print the series name only (values are in the tooltip/legend)
  [...svg.querySelectorAll("text.dl")].forEach((t, i) => { t.textContent = labs[i].sr.label.replace("Last close", "Close"); });
  // the axis tick labels and the direct labels share the band: hide tick labels that collide with a direct label
  for (const ax of svg.querySelectorAll("text.ax[x='" + (W - pad.r + 8) + "']")) {
    const y = +ax.getAttribute("y");
    if (labs.some((l) => Math.abs(l.y + 3.5 - y) < 12)) ax.remove();
  }
  el.append(svg);
  const times = [...new Set(series.flatMap((x) => x.pts.map((p) => p[0])))].sort((a, b) => a - b);
  hover(el, svg, { ...s, W, pad, times, title: fmtT, rows: (t) => [...series.map((x) => [x.label, fmtV(at(x.pts, t)[1]), x.cls]), ...(close ? [["Last close", fmtV(close), "c-close"]] : [])] });
}

/** Gap history for one stock: bps vs a zero baseline, every snapshot Jatte has taken. */
export function gapChart(el, pts, { fmtT, fmtAxisT }) {
  el.textContent = "";
  if (!pts || pts.length < 2) { el.innerHTML = `<p class="empty">Collecting: fewer than two snapshots with a gap for this stock.</p>`; return; }
  const W = 640, H = 130, pad = { l: 8, r: 74, t: 10, b: 24 };
  const s = scales([{ pts }], [0], W, H, pad);
  const z = s.Y(0);
  const d = pathOf(pts, s.X, s.Y);
  const area = `${d}L${f1(s.X(pts.at(-1)[0]))} ${f1(z)}L${f1(s.X(pts[0][0]))} ${f1(z)}Z`;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "gchart");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Gap history: ${pts.length} snapshots, now ${pts.at(-1)[1]} bps`);
  svg.innerHTML = `<defs><clipPath id="gc-up"><rect x="0" y="0" width="${W}" height="${f1(z)}"/></clipPath><clipPath id="gc-dn"><rect x="0" y="${f1(z)}" width="${W}" height="${f1(H - z)}"/></clipPath></defs>
    <path class="g-area up" clip-path="url(#gc-up)" d="${area}"/><path class="g-area down" clip-path="url(#gc-dn)" d="${area}"/>
    <line class="zero" x1="${pad.l}" x2="${W - pad.r}" y1="${f1(z)}" y2="${f1(z)}"/><text class="ax" x="${W - pad.r + 8}" y="${f1(z + 3.5)}">0 bps</text>
    <text class="ax" x="${W - pad.r + 8}" y="${f1(s.Y(pts.at(-1)[1]) + 3.5)}">${pts.at(-1)[1] > 0 ? "+" : ""}${Math.round(pts.at(-1)[1])}</text>
    <path class="ln c-gap" d="${d}"/>
    <text class="ax" x="${pad.l}" y="${H - 5}">${esc(fmtAxisT(s.t0))}</text><text class="ax" x="${W - pad.r}" y="${H - 5}" text-anchor="end">${esc(fmtAxisT(s.t1))}</text>`;
  el.append(svg);
  hover(el, svg, { ...s, W, pad, times: pts.map((p) => p[0]), title: fmtT, rows: (t) => { const v = at(pts, t)[1]; return [["Gap", `${v > 0 ? "+" : ""}${v} bps`, v >= 0 ? "c-up" : "c-down"]]; } });
}
