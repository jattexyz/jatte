// The app shell shared by /app, /history and /status: the session clock in the top bar and the Ctrl K stock search.
import { $, $$, fmt, onData, store, rows, lastRead, now, esc, chipHtml, boardOrder } from "./site.js";

// ---------- session clock: NYSE state, countdown to the next open (UTC), age of the last pool read ----------
function clock() {
  const d = store.data;
  if (!d) return;
  const m = d.market;
  $('[data-clk="state"]').textContent = m.label + (d.cachedAt ? ", cached board" : "");
  $('[data-clk="open"]').textContent = m.open ? "session open" : fmt.dur(m.nextOpen - now());
  $('[data-clk="openAt"]').textContent = m.open ? "" : fmt.utc(m.nextOpen);
  const t = lastRead(d);
  const age = $('[data-clk="age"]');
  age.textContent = fmt.ago(t);
  age.classList.toggle("late", !t || now() - t > 180);
}
onData(clock);
setInterval(() => { if (!document.hidden) clock(); }, 1000);

// ---------- Ctrl K search: every stock with a pool; Enter opens it on the board ----------
const dlg = $("[data-palette]"), q = $("[data-pal-q]"), list = $("[data-pal-list]");
let hits = [], active = 0;
function render() {
  const s = q.value.trim().toLowerCase();
  const all = boardOrder(rows(store.data));
  hits = (s ? all.filter((x) => x.symbol.toLowerCase().startsWith(s) || x.name.toLowerCase().includes(s)) : all).slice(0, 9);
  active = Math.min(active, Math.max(0, hits.length - 1));
  list.innerHTML = hits.length
    ? hits.map((x, i) => `<li role="option" id="pal-${x.symbol}" aria-selected="${i === active}" data-sym="${x.symbol}">${chipHtml(x, 28)}<b>${x.symbol}</b><span>${esc(x.name)}</span><em class="${fmt.cls(x.gapBps)}">${x.gapBps === null ? "no close" : fmt.bps(x.gapBps)}</em></li>`).join("")
    : `<li class="pal-none">No stock matches "${esc(q.value)}".</li>`;
  q.setAttribute("aria-activedescendant", hits[active] ? `pal-${hits[active].symbol}` : "");
}
export function go(sym) {
  dlg.close();
  if (location.pathname === "/app") dispatchEvent(new CustomEvent("jatte:pick", { detail: { sym, scroll: true } }));
  else location.href = `/app#${sym}`;
}
export function openSearch() {
  if (dlg.open) return;
  q.value = ""; active = 0; render();
  dlg.showModal();
  q.focus();
}
$("[data-search-open]").addEventListener("click", openSearch);
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); dlg.open ? dlg.close() : openSearch(); }
});
q.addEventListener("input", () => { active = 0; render(); });
q.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); active = (active + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % Math.max(1, hits.length); render(); }
  if (e.key === "Enter" && hits[active]) { e.preventDefault(); go(hits[active].symbol); }
});
list.addEventListener("click", (e) => { const li = e.target.closest("[data-sym]"); if (li) go(li.dataset.sym); });
dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

// ---------- rail: Planner jumps to the dock on /app ----------
for (const a of $$("[data-rail-planner]")) a.addEventListener("click", (e) => {
  if (location.pathname !== "/app") return;
  e.preventDefault();
  dispatchEvent(new CustomEvent("jatte:planner"));
});
