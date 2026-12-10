// /history: collector summary, gap lines since collecting began, scored opens. Real counts only.
import { $, fmt, esc, bootPage } from "./site.js";
import "./shell.js";

const H = (k) => $(`[data-h="${k}"]`);
const COLORS = ["#1d2340", "#c9962b", "#2f5a8a", "#8fa585", "#a99ac4", "#7d5a10"];

function spark(last) {
  if (!last.length) { H("spark").innerHTML = '<p class="empty">The first snapshot lands within 5 minutes of the server starting.</p>'; return; }
  const syms = {};
  for (const s of last) for (const r of s.rows) if (r.g !== null) (syms[r.s] ||= []).push([s.t, r.g]);
  // the 6 stocks with the widest latest gap
  // among stocks seen in at least half the snapshots (new listings would draw a stub at the right edge)
  const pick = Object.entries(syms).filter(([, v]) => v.length >= Math.max(2, last.length / 2)).sort((a, b) => Math.abs(b[1].at(-1)[1]) - Math.abs(a[1].at(-1)[1])).slice(0, 6);
  const t0 = last[0].t, t1 = Math.max(last.at(-1).t, t0 + 600);
  const all = pick.flatMap(([, v]) => v.map((x) => x[1]));
  const lo = Math.min(0, ...all) - 10, hi = Math.max(0, ...all) + 10;
  const W = 1000, Hh = 300, X = (t) => 10 + ((t - t0) / (t1 - t0)) * (W - 130), Y = (v) => 10 + ((hi - v) / (hi - lo)) * (Hh - 30);
  let svg = `<line x1="10" x2="${W - 120}" y1="${Y(0)}" y2="${Y(0)}" stroke="#a99ac4" stroke-dasharray="2 5"/><text x="${W - 112}" y="${Y(0) + 4}" font-family="monospace" font-size="12" fill="#555b78">close</text>`;
  // end labels, pushed apart so they never overlap
  const labels = pick.map(([sym, v], i) => ({ sym, v: v.at(-1)[1], y: Y(v.at(-1)[1]) + 4, c: COLORS[i % COLORS.length] })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 15);
  pick.forEach(([sym, v], i) => {
    const c = COLORS[i % COLORS.length];
    const pts = v.map(([t, g]) => `${X(t).toFixed(1)},${Y(g).toFixed(1)}`).join(" ");
    svg += `<polyline points="${pts}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  });
  for (const l of labels) svg += `<text x="${W - 112}" y="${l.y.toFixed(1)}" font-family="monospace" font-size="12" fill="${l.c}">${l.sym} ${fmt.bps(l.v, false)}</text>`;
  svg += `<text x="10" y="${Hh - 4}" font-family="monospace" font-size="12" fill="#555b78">${fmt.utc(t0)}</text><text x="${W - 120}" y="${Hh - 4}" text-anchor="end" font-family="monospace" font-size="12" fill="#555b78">${fmt.utc(t1)}</text>`;
  H("spark").innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Gap in bps per stock since collecting began">${svg}</svg>`;
  H("sparkNote").textContent = `Pool vs last close, bps, one line per stock through every 5 minute snapshot, ${last.length} snapshots shown. The six widest gaps right now.`;
}

async function load(first) {
  const h = first || await fetch("/api/history").then((r) => r.json()).catch(() => null);
  if (!h) return;
  const since = h.since ? fmt.utc(h.since) : "not yet";
  H("since").textContent = `Collecting since ${since}: ${h.snapshots} snapshots, ${h.sessions} ${h.sessions === 1 ? "open" : "opens"} scored. Jatte snapshots every pool, close and perp mark every 5 minutes and, after each 09:30 New York open, checks whether the open sided with the close (closed) or with the pool (ran). Nothing is back-filled.`;
  const tot = h.totals;
  const n = tot.closed + tot.ran;
  H("stats").innerHTML = [
    [String(h.snapshots), "snapshots", `since ${since}`],
    [String(h.sessions), "opens scored", h.sessions < 10 ? "too few to mean much yet" : "across all stocks"],
    [String(tot.closed), "gaps closed", n ? `${Math.round((tot.closed / n) * 100)}% of scored gaps` : "none scored yet"],
    [String(tot.ran), "gaps ran", n ? `${Math.round((tot.ran / n) * 100)}% of scored gaps` : "none scored yet"],
  ].map(([b, s, m]) => `<div class="stat"><b class="num">${b}</b><span>${s}</span><small>${esc(m)}</small></div>`).join("");
  spark(h.last);
  const rowsHtml = h.perStock.flatMap((p) => p.rows).sort((a, b) => b.openAt - a.openAt).map((r) => `<tr>
    <td><b>${r.s}</b></td><td>${fmt.utc(r.openAt)}</td><td>${fmt.px(r.close)}</td><td>${fmt.px(r.pool)}</td><td>${fmt.px(r.open)}</td>
    <td class="${fmt.cls(r.preGapBps)}">${fmt.bps(r.preGapBps)}</td><td class="${fmt.cls(r.openGapBps)}">${fmt.bps(r.openGapBps)}</td>
    <td><span class="tag ${r.result === "closed" ? "fade" : r.result === "ran" ? "ride" : "none"}">${r.result}</span></td></tr>`).join("");
  H("rows").innerHTML = rowsHtml || `<tr><td colspan="8" class="empty">No open scored yet. The first one is scored 10 minutes after the next 09:30 New York open, from the last snapshot taken in the hour before it.</td></tr>`;
}
load(bootPage());
setInterval(() => { if (!document.hidden) load(); }, 60000);

// first render done (boot JSON): show the main area in one paint
requestAnimationFrame(() => document.getElementById("main").classList.add("ready"));
