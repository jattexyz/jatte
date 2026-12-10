// One full live pass without the server: prints the board. node scripts/once.mjs
import { initRpc } from "../server/rpc.mjs";
import * as L from "../server/live.mjs";
await initRpc();
const t0 = Date.now();
await L.start();
console.log("first pass", Date.now() - t0, "ms", L.state.market.label);
for (const r of L.state.board) console.log(r.symbol.padEnd(6), "pool", r.pool?.mid.toFixed(2), "fee", r.pool?.fee, "usdg", r.pool?.usdg, "thin", r.pool?.thin, "| close", r.close?.price, r.close && new Date(r.close.roundAt*1000).toISOString().slice(0,16), "stale", r.close?.stale, "| mark", r.perp?.mark, "| gap", r.gapBps, "perpGap", r.perpGapBps, r.tag);
console.log(JSON.stringify(L.statusReport().sources, null, 1));
process.exit(0);
