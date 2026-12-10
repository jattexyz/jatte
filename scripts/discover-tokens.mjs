// Finds every Robinhood stock token with a Uniswap V3 pool against USDG on Robinhood Chain. Read-only.
// 1. scans the V3 factory's PoolCreated logs for pools paired with USDG;
// 2. keeps only tokens whose runtime code is byte-identical to the known stock tokens (config/tokens.json, all the same
//    beacon proxy), which drops the thousand-odd launchpad coins that also pair with USDG;
// 3. reads symbol and name. Prints one JSON line per stock token as it is found.
// node scripts/discover-tokens.mjs [fromBlock]   (PROGRESS=1 for a progress line per chunk on stderr)
import fs from "node:fs";
import { initRpc, rpc } from "../server/rpc.mjs";
import { ADDR } from "../server/chain.mjs";
await initRpc();
const TOPIC = "0x783cca1c0412dd0d695e784568c96da2e9c22ff989357a2e8b1d9b2b4e6b7118"; // PoolCreated(address,address,uint24,int24,address)
const known = JSON.parse(fs.readFileSync(new URL("../config/tokens.json", import.meta.url), "utf8")).tokens.filter((x) => x.kind === "stock");
const STOCK_CODE = await rpc("eth_getCode", [known[0].address, "latest"]);
const latest = Number(await rpc("eth_blockNumber"));
const usdg = ADDR.USDG.toLowerCase().slice(2).padStart(64, "0");
const seen = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dec = (hex) => { try { const b = Buffer.from(hex.slice(2), "hex"); if (b.length >= 96) { const n = Number(BigInt("0x" + b.subarray(32, 64).toString("hex"))); return b.subarray(64, 64 + n).toString("utf8"); } return b.toString("utf8").replace(/\0/g, ""); } catch { return "?"; } };
const retry = async (fn) => { for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i > 6) throw e; await sleep(1200 * (i + 1)); } } };
let stocks = 0;
async function check(addr, pool, block) {
  if (seen.has(addr)) return;
  seen.add(addr);
  // cheap pre-filter first (every Robinhood stock token is named "<Company> • Robinhood Token"), then the exact code
  const name = dec(await retry(() => rpc("eth_call", [{ to: addr, data: "0x06fdde03" }, "latest"])).catch(() => "0x"));
  if (!/Robinhood Token\s*$/i.test(name)) return;
  const code = await retry(() => rpc("eth_getCode", [addr, "latest"]));
  if (code !== STOCK_CODE) return;
  const symbol = dec(await retry(() => rpc("eth_call", [{ to: addr, data: "0x95d89b41" }, "latest"])));
  stocks++;
  console.log(JSON.stringify({ address: addr, symbol, name, pool, block }));
}
let step = 1_000_000, fails = 0;
const END = Math.min(latest, Number(process.argv[3] || latest));
for (let from = Number(process.argv[2] || 0); from <= END; ) {
  const to = Math.min(END, from + step - 1);
  try {
    const logs = await rpc("eth_getLogs", [{ address: ADDR.V3_FACTORY, topics: [TOPIC], fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) }]);
    const todo = [];
    for (const l of logs) {
      const t0 = "0x" + l.topics[1].slice(26), t1 = "0x" + l.topics[2].slice(26);
      const other = l.topics[1].endsWith(usdg) ? t1 : l.topics[2].endsWith(usdg) ? t0 : null;
      if (other) todo.push([other.toLowerCase(), "0x" + l.data.slice(-40), Number(l.blockNumber)]);
    }
    // 8 checks in flight
    let k = 0;
    await Promise.all(Array.from({ length: 8 }, async () => { while (k < todo.length) await check(...todo[k++]); }));
    from = to + 1; fails = 0;
    if (process.env.PROGRESS) console.error(`to ${to}/${latest} step ${step} usdg-paired ${seen.size} stocks ${stocks}`);
  } catch (e) {
    // the public endpoint answers 403 now and then (rate limit) and refuses very large ranges: wait, then narrow
    if (++fails % 3 === 0) { if (step <= 20000) throw e; step = Math.floor(step / 2); }
    await sleep(1500);
  }
}
console.error(`done: latest block ${latest}, ${seen.size} tokens paired with USDG, ${stocks} with the stock-token code`);
process.exit(0);
