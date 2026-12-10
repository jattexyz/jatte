// Adds the Chainlink US-equity feeds on Robinhood Chain that config/chainlink-feeds.json does not have yet.
// Source: the Chainlink feed directory (reference-data-directory .../feeds-robinhood-mainnet.json, saved to the path
// given as the first argument). Only entries with marketHours us_equities_24/5 are taken (the 24/7 variants keep moving
// after the close, so they are not a close), and only after the proxy answers on chain: description, decimals and a
// latest round with a positive answer. Read-only.  node scripts/add-feeds.mjs work/feeds-rh.json
import fs from "node:fs";
import { initRpc, rpc } from "../server/rpc.mjs";
import { feedReader } from "../server/chainlink.mjs";
await initRpc();
const P = new URL("../config/chainlink-feeds.json", import.meta.url);
const cfg = JSON.parse(fs.readFileSync(P, "utf8"));
const have = new Set(cfg.feeds.map((f) => f.address.toLowerCase()));
const dir = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const block = Number(await rpc("eth_blockNumber"));
const added = [];
for (const d of dir) {
  const a = d.proxyAddress;
  if (!a || have.has(a.toLowerCase())) continue;
  if (d.docs?.marketHours !== "us_equities_24/5") continue;
  // baseAsset, or the entity id (crypto-RHSGOV -> SGOV) where the directory leaves baseAsset out; RH prefix dropped
  const sym = (d.docs?.baseAsset || d.docs?.baseAssetEntityId?.split("-")[1] || "").replace(/^RH(?=[A-Z]{2,})/, "");
  if (!sym || cfg.feeds.some((f) => f.symbol === sym && f.hours === "us_equities")) continue;
  try {
    const r = feedReader(a, rpc);
    const latest = await r.latest();
    const decimals = d.decimals ?? 8;
    if (!(Number(latest.answer) > 0)) { console.error(`${sym}: no positive answer, skipped`); continue; }
    const f = {
      symbol: sym, asset: "stock", name: d.assetName || d.name, description: d.name, address: a, decimals, phaseId: Number(BigInt(latest.roundId) >> 64n),
      hours: "us_equities",
      check: { block, roundId: latest.roundId.toString(), answer: latest.answer.toString(), price: Number(latest.answer) / 10 ** decimals, updatedAt: Number(latest.updatedAt) },
      explorer: `https://robinhoodchain.blockscout.com/address/${a}`,
      addedBy: "scripts/add-feeds.mjs (FIX-1)",
    };
    cfg.feeds.push(f);
    added.push(`${sym} ${f.check.price} @ ${new Date(f.check.updatedAt * 1000).toISOString().slice(0, 16)}Z`);
  } catch (e) { console.error(`${sym}: ${e.message}`); }
}
cfg.extendedAt = new Date().toISOString();
fs.writeFileSync(P, JSON.stringify(cfg, null, 2) + "\n");
console.log(`added ${added.length} feeds:\n` + added.join("\n"));
process.exit(0);
