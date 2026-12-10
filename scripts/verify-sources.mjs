// Which close source works for which stock, checked live. Read-only.
// Chainlink: the last round at or before the last regular-session close. Hyperliquid: is the oracle frozen after the
// close (usable as a close) or still moving? Sampled twice, 45 s apart.  node scripts/verify-sources.mjs
import fs from "node:fs";
import { initRpc, rpc } from "../server/rpc.mjs";
import { feedFor, readClose } from "../server/chainlink.mjs";
import { readPerps } from "../server/hl.mjs";
import { marketState, fmtUtc } from "../server/session.mjs";

const tokens = JSON.parse(fs.readFileSync(new URL("../config/tokens.json", import.meta.url), "utf8")).tokens.filter((t) => t.kind === "stock");
await initRpc();
const m = marketState(Math.floor(Date.now() / 1000));
console.log(`${m.label}; last close ${fmtUtc(m.lastClose)}`);
const a = await readPerps();
await new Promise((r) => setTimeout(r, 45000));
const b = await readPerps();
for (const t of tokens) {
  const f = feedFor(t.symbol);
  const c = f ? await readClose(f, m.lastClose, rpc).catch((e) => ({ error: e.message })) : null;
  const cl = !f ? "no feed" : c?.error ? `error ${c.error}` : c ? `${c.price.toFixed(2)} round ${fmtUtc(c.updatedAt)}${c.stale ? " STALE" : ""}` : "no round";
  const p0 = a[t.symbol], p1 = b[t.symbol];
  const hl = !p0 ? "no perp" : m.open ? `oracle ${p1.oracle} (market open: not a close)` : `oracle ${p0.oracle} -> ${p1.oracle} ${p0.oracle === p1.oracle ? "(unchanged in 45 s)" : "(moves after the close: not a close)"}`;
  console.log(`${t.symbol.padEnd(6)} Chainlink ${cl} | Hyperliquid ${hl} | close used: ${c && !c.error && !c.stale ? "Chainlink" : "none"}`);
}
process.exit(0);
