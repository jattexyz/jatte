// Lists every Uniswap V3 USDG pool of every stock token on Robinhood Chain and the one Jatte would use at $1k.
// Read-only. node scripts/discover-pools.mjs
import fs from "node:fs";
import { initRpc } from "../server/rpc.mjs";
import { discoverPools, readPool, bestPool, quote } from "../server/pools.mjs";

const tokens = JSON.parse(fs.readFileSync(new URL("../config/tokens.json", import.meta.url), "utf8")).tokens.filter((t) => t.kind === "stock");
await initRpc();
for (const t of tokens) {
  const found = await discoverPools(t);
  const reads = (await Promise.allSettled(found.map((p) => readPool(p.address, t)))).filter((r) => r.status === "fulfilled").map((r) => r.value);
  const best = bestPool(reads, 1000);
  console.log(`${t.symbol.padEnd(6)} ${reads.length} pool(s)`);
  for (const r of reads) {
    const b = quote(r, "buy", 1000), s = quote(r, "sell", 1000);
    console.log(`   ${(r.fee / 1e4).toFixed(2)}%  ${r.address}  mid ${r.mid.toFixed(2)}  USDG ${Math.round(r.usdgBalance)}  $1k cost ${b.costBps.toFixed(1)}/${s.costBps.toFixed(1)} bps${best?.p.address === r.address ? "  <- used" : ""}`);
  }
}
process.exit(0);
