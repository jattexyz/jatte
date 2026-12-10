// Merges the stock tokens found by scripts/discover-tokens.mjs (JSON lines, path as the first argument) into
// config/tokens.json. A token is added only with a live USDG pool: at least one of its V3 USDG pools has liquidity > 0
// and holds at least $50 of USDG right now. Decimals are read on chain. Read-only on chain; writes the config file.
// node scripts/merge-tokens.mjs work/tokens-found.jsonl
import fs from "node:fs";
import { initRpc, rpc } from "../server/rpc.mjs";
import { ADDR } from "../server/chain.mjs";
await initRpc();
const P = new URL("../config/tokens.json", import.meta.url);
const cfg = JSON.parse(fs.readFileSync(P, "utf8"));
const have = new Set(cfg.tokens.map((t) => t.address.toLowerCase()));
const haveSym = new Set(cfg.tokens.map((t) => t.symbol));
const found = fs.readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const word = (a) => a.toLowerCase().slice(2).padStart(64, "0");
const call = (to, data) => rpc("eth_call", [{ to, data }, "latest"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const retry = async (fn) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i > 5) throw e; await sleep(1000 * (i + 1)); } } };
const out = { added: [], dropped: [] };
for (const f of found) {
  if (have.has(f.address) || haveSym.has(f.symbol)) continue;
  // every fee tier: getPool(token, USDG, fee)
  let best = 0, live = null;
  for (const fee of [100, 500, 3000, 10000]) {
    const pool = "0x" + (await retry(() => call(ADDR.V3_FACTORY, "0x1698ee82" + word(f.address) + word(ADDR.USDG) + fee.toString(16).padStart(64, "0")))).slice(26);
    if (/^0x0+$/.test(pool)) continue;
    const liq = BigInt(await retry(() => call(pool, "0x1a686502")));
    const usdg = Number(BigInt(await retry(() => call(ADDR.USDG, "0x70a08231" + word(pool))))) / 1e6;
    if (liq > 0n && usdg > best) { best = usdg; live = pool; }
  }
  const name = f.name.replace(/\s*•\s*Robinhood Token\s*$/i, "").trim();
  if (!live || best < 50) { out.dropped.push(`${f.symbol} (${name}): best USDG pool holds $${best.toFixed(0)}`); continue; }
  const decimals = Number(BigInt(await retry(() => call(f.address, "0x313ce567"))));
  cfg.tokens.push({ symbol: f.symbol, name, address: f.address, decimals, kind: "stock", foundBy: "scripts/discover-tokens.mjs (FIX-1)" });
  haveSym.add(f.symbol);
  out.added.push(`${f.symbol} ($${best.toFixed(0)} USDG)`);
}
cfg.extendedAt = new Date().toISOString();
fs.writeFileSync(P, JSON.stringify(cfg, null, 2) + "\n");
console.log(`added ${out.added.length}: ${out.added.join(", ")}`);
console.log(`dropped ${out.dropped.length} (no live USDG pool): ${out.dropped.join("; ")}`);
process.exit(0);
