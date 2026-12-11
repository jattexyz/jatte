// Re-derives each scored open print independently: binary search over the Chainlink feed rounds by raw eth_call,
// compared with /api/history on jatte.xyz. node scripts/verify-opens.mjs NVDA,TSLA,GME
const RPC = "https://rpc.mainnet.chain.robinhood.com";
const b = await (await fetch("https://jatte.xyz/api/board")).json();
const h = await (await fetch("https://jatte.xyz/api/history")).json();
async function rd(feed, id) { const j = await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: feed, data: "0x9a6fc8f5" + id.toString(16).padStart(64, "0") }, "latest"] }) })).json(); if (!j.result || j.result.length < 322) return null; const w = (i) => BigInt("0x" + j.result.slice(2 + 64 * i, 66 + 64 * i)); return { ans: w(1), at: Number(w(3)) }; }
for (const s of (process.argv[2] || "NVDA,TSLA,GME").split(",")) {
  const row = b.board.find((r) => r.symbol === s); const sc = h.perStock.find((p) => p.symbol === s).rows[0];
  const feed = row.close.feed; let hi = BigInt(row.close.roundId); let lo = hi - 3000n;
  const dec = 10 ** Number(BigInt((await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: feed, data: "0x313ce567" }, "latest"] }) })).json()).result));
  while ((await rd(feed, lo))?.at >= sc.openAt) lo -= 3000n;
  while (hi - lo > 1n) { const m = (hi + lo) / 2n; const r = await rd(feed, m); if (!r || r.at < sc.openAt) lo = m; else hi = m; }
  const r = await rd(feed, hi); const prev = await rd(feed, hi - 1n);
  console.log(s, "site open", sc.open, "at", sc.openRoundAt, "| chain first round >= open:", Number(r.ans) / dec, "at", r.at, "prev at", prev.at, "| match", Math.abs(Number(r.ans) / dec - sc.open) < 1e-6 && r.at === sc.openRoundAt);
}
