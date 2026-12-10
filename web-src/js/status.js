// /status: every data source, its last update and last error; RPC endpoints; pools considered per stock.
import { $, fmt, esc, bootPage } from "./site.js";
import "./shell.js";

const S = (k) => $(`[data-s="${k}"]`);
async function load(first) {
  const s = first || await fetch("/api/status").then((r) => r.json()).catch(() => null);
  if (!s) { S("list").innerHTML = '<p class="empty">The server did not answer.</p>'; return; }
  S("list").innerHTML = s.sources.map((x) => `<div class="src"><span class="st ${x.ok ? "" : "bad"}" role="img" aria-label="${x.ok ? "ok" : "not ok"}"></span>
    <div><b>${esc(x.name)}</b><small>${esc(x.detail || "waiting for the first read")}${x.error ? `<br>last error: ${esc(x.error)}` : ""}</small></div>
    <span class="t">${x.at ? fmt.ago(x.at) : "never"}</span><span class="t">${x.at ? fmt.utc(x.at) : "-"}</span></div>`).join("");
  const r = s.rpc || {};
  S("rpc").innerHTML = `
    <article class="win"><div class="win-bar"><span>Chain.read</span><span>${s.chain?.at ? fmt.ago(s.chain.at) : "-"}</span></div><div class="win-body">
      <div class="kv">Latest block <b>${s.chain?.n ? s.chain.n.toLocaleString("en-US") : "-"}</b></div>
      <div class="kv">Endpoint in use <b>${esc(r.using || "-")}</b></div>
      <div class="kv">Mirror requests served <b>${r.mirrorServed ?? 0}</b></div>
      <div class="kv">Last RPC error <b>${esc(r.lastError || "none")}</b></div></div></article>
    <article class="win"><div class="win-bar"><span>Market.state</span><span>NYSE, UTC</span></div><div class="win-body">
      <div class="kv">Now <b>${esc(s.market.label)}</b></div>
      <div class="kv">Last close <b>${fmt.utc(s.market.lastClose)}</b></div>
      <div class="kv">Next open <b>${fmt.utc(s.market.nextOpen)}</b></div>
      <div class="kv">Server up since <b>${fmt.utc(s.startedAt)}</b></div></div></article>`;
  S("pools").innerHTML = Object.entries(s.candidates).flatMap(([sym, list]) => list.map((p, i) => `<tr><td>${i ? "" : `<b>${sym}</b>`}</td><td>${(p.fee / 10000).toFixed(2)}%</td><td><a href="https://robinhoodchain.blockscout.com/address/${p.address}" target="_blank" rel="noopener">${p.address.slice(0, 8)}…${p.address.slice(-4)}</a></td><td>${fmt.money(p.usdgBalance)}</td><td>${fmt.px(p.mid)}</td><td>${p.chosen ? '<span class="tag ride">used</span>' : ""}</td></tr>`)).join("") || '<tr><td colspan="6" class="empty">Discovery runs when the server starts.</td></tr>';
}
load(bootPage());
setInterval(() => { if (!document.hidden) load(); }, 15000);

// first render done (boot JSON): show the main area in one paint
requestAnimationFrame(() => document.getElementById("main").classList.add("ready"));
