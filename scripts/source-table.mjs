// Prints the per-stock source table used in REPORT.md from the live /api/board.  node scripts/source-table.mjs
const j = await fetch((process.env.BASE || "http://127.0.0.1:5480") + "/api/board").then((r) => r.json());
const hhmm = (s) => new Date(s * 1000).toISOString().slice(11, 16);
for (const r of j.board) {
  const pool = r.pool ? `${(r.pool.fee / 1e4).toFixed(2)}% ${r.pool.address.slice(0, 10)}...` : "none";
  const depth = r.pool ? "$" + r.pool.usdg.toLocaleString("en-US") : "-";
  const cost = r.pool ? `${r.pool.buy.costBps} / ${r.pool.sell.costBps}${r.pool.thin ? " (thin)" : ""}` : "-";
  const close = r.close ? `Chainlink, round ${hhmm(r.close.roundAt)} UTC` : "none";
  console.log(`| ${r.symbol} | ${pool} | ${depth} | ${cost} | ${close} | ${r.perp ? r.perp.coin : "none"} |`);
}
