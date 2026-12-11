// Independent spot-check of live jatte.xyz numbers: raw JSON-RPC + Hyperliquid info, no project code.
// node scripts/verify-live.mjs [BASE]   (SYMS=TSLA,NVDA env to choose stocks; default https://jatte.xyz)
const BASE = process.argv[2] || "https://jatte.xyz";
const RPCS = ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood-rpc.publicnode.com"];
const SYMS = (process.env.SYMS || "TSLA,NVDA,AAPL,GME,MSTR,COIN,AMZN").split(",");
let id = 1;
async function call(to, data, rpc = RPCS[0]) {
  for (const url of [rpc, ...RPCS.filter((r) => r !== rpc)]) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method: "eth_call", params: [{ to, data }, "latest"] }), signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      if (j.result) return { hex: j.result, via: url };
    } catch {}
  }
  throw new Error("rpc failed " + to + " " + data);
}
const word = (hex, i) => BigInt("0x" + hex.slice(2 + 64 * i, 2 + 64 * (i + 1)));
const signed = (v) => (v >= 1n << 255n ? v - (1n << 256n) : v);
const addr = (hex) => "0x" + hex.slice(26, 66);
const bps = (a, b) => ((a / b - 1) * 1e4).toFixed(1);

const board = await (await fetch(BASE + "/api/board")).json();
const hlr = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "metaAndAssetCtxs", dex: "xyz" }) });
const [meta, ctxs] = await hlr.json();
const marks = Object.fromEntries(meta.universe.map((u, i) => [u.name, +ctxs[i].markPx]));
const out = [];
for (const s of SYMS) {
  const row = board.board.find((r) => r.symbol === s);
  if (!row) { out.push({ s, error: "not on board" }); continue; }
  const p = row.pool.address;
  const slot0 = await call(p, "0x3850c7bd");
  const t0 = addr((await call(p, "0x0dfe1681")).hex), t1 = addr((await call(p, "0xd21220a7")).hex);
  const d0 = Number(word((await call(t0, "0x313ce567")).hex, 0)), d1 = Number(word((await call(t1, "0x313ce567")).hex, 0));
  const sq = Number(word(slot0.hex, 0)) / 2 ** 96;
  const p01 = sq * sq * 10 ** (d0 - d1);
  const stockIs0 = t0.toLowerCase() === row.token.toLowerCase();
  const mid = stockIs0 ? p01 : 1 / p01;
  const res = { s, poolSite: +row.pool.mid.toFixed(4), poolChain: +mid.toFixed(4), poolDiffBps: bps(row.pool.mid, mid), poolAgeAtFetchSec: board.now - row.pool.readAt, via: slot0.via.replace("https://", "") };
  if (row.close) {
    const f = row.close.feed;
    const dec = Number(word((await call(f, "0x313ce567")).hex, 0));
    const rid = BigInt(row.close.roundId).toString(16).padStart(64, "0");
    const rd = (await call(f, "0x9a6fc8f5" + rid)).hex;
    const ans = Number(signed(word(rd, 1))) / 10 ** dec, upd = Number(word(rd, 3));
    const lr = (await call(f, "0xfeaf968c")).hex;
    Object.assign(res, { closeSite: row.close.price, closeChain: ans, closeRoundAtSite: row.close.roundAt, closeRoundAtChain: upd, closeMatch: ans === row.close.price && upd === row.close.roundAt, roundBeforeClose: upd <= row.close.closeAt, latestFeed: Number(signed(word(lr, 1))) / 10 ** dec, latestAt: new Date(Number(word(lr, 3)) * 1e3).toISOString(), gapSite: row.gapBps, gapRecomputed: bps(row.pool.mid, row.close.price) });
  }
  if (row.perp) Object.assign(res, { markSite: row.perp.mark, markHL: marks[row.perp.coin], markDiffBps: bps(row.perp.mark, marks[row.perp.coin]), perpGapSite: row.perpGapBps, perpGapRecomputed: row.close ? bps(row.perp.mark, row.close.price) : null });
  out.push(res);
}
console.log(JSON.stringify({ boardAt: new Date(board.now * 1e3).toISOString(), checkedAt: new Date().toISOString(), rows: out }, null, 1));
